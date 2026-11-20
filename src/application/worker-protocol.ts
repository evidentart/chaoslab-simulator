import { z } from 'zod';
import { ENGINE_VERSION, scenarioSchema } from '../domain/config.js';
import { MAX_TRAFFIC_BUCKETS, type RunResult } from '../domain/types.js';

export const PROTOCOL_VERSION = 1 as const;
export const BROWSER_LIMITS = {
  maxDrainMs: 10_000,
  maxProcessedEvents: 30_000,
  maxScheduledEvents: 30_000,
  maxPendingEvents: 2_048,
  maxRequests: 10_000,
} as const;

export const browserScenarioSchema = scenarioSchema.superRefine((config, context) => {
  for (const key of Object.keys(BROWSER_LIMITS) as (keyof typeof BROWSER_LIMITS)[]) {
    if (config.limits[key] > BROWSER_LIMITS[key]) {
      context.addIssue({ code: 'custom', path: ['limits', key], message: 'Exceeds browser safety limit' });
    }
  }
});

const count = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const finite = z.number().finite().nonnegative();
const nullableFinite = finite.nullable();
const nullableFraction = finite.max(1).nullable();
const summary = z.strictObject({ count, sum: count, min: count.nullable(), max: count.nullable(), mean: nullableFinite });
const service = z.strictObject({
  accepted: count, rejected: count, waitMs: summary, busySlotMs: count.nullable(), queueLengthMs: count.nullable(),
  utilization: nullableFinite, meanQueueLength: nullableFinite, peakActive: count, peakWaiting: count,
  failedActive: count, failedQueued: count, rejectedUnavailable: count,
  outage: z.strictObject({ failedAtMs: count.nullable(), recoveredAtMs: count.nullable(), windowDowntimeMs: count.nullable() }).nullable(),
});
const stopReason = z.enum(['cancelled', 'drain_limit', 'max_processed_events', 'max_scheduled_events', 'max_pending_events', 'max_requests', 'sampling_limit']);
const traffic = z.strictObject({
  bucketWidthMs: count.min(1), endMs: count,
  buckets: z.array(z.strictObject({ startMs: count, endMs: count, offered: count, completed: count, rejected: count, failed: count })).max(MAX_TRAFFIC_BUCKETS),
});
export const resultSchema: z.ZodType<RunResult> = z.strictObject({
  engineVersion: z.literal(ENGINE_VERSION), config: browserScenarioSchema,
  status: z.enum(['complete', 'truncated', 'cancelled']), stopReason: stopReason.nullable(),
  stopTimeMs: count, observedUntilMs: count, processedEvents: count, scheduledEvents: count,
  peakPendingEvents: count, peakLiveRequests: count, offered: count, completed: count,
  rejected: count, unfinished: count, completedWithinWindow: count,
  completionFraction: nullableFraction, rejectionFraction: nullableFraction, windowThroughputPerSecond: nullableFinite,
  failed: count, failureFraction: nullableFraction,
  latencyMs: summary, api: service, database: service, diagnosticTransitions: z.array(z.never()).max(0),
  traffic,
}).superRefine((result, context) => {
  for (const [fraction, numerator] of [
    ['completionFraction', result.completed], ['rejectionFraction', result.rejected], ['failureFraction', result.failed],
  ] as const) {
    if (result[fraction] !== (result.offered === 0 ? null : numerator / result.offered)) {
      context.addIssue({ code: 'custom', path: [fraction], message: 'Fraction does not match request counts' });
    }
  }
  const timeline = result.traffic;
  const endMs = result.status === 'complete'
    ? Math.max(result.config.arrival.horizonMs, result.offered === 0 ? 0 : result.stopTimeMs + 1)
    : result.stopTimeMs + 1;
  let width = 1;
  while (Math.ceil(endMs / width) > MAX_TRAFFIC_BUCKETS) width *= 2;
  const totals = { offered: 0, completed: 0, rejected: 0, failed: 0 };
  const invalidBuckets = timeline.buckets.some((bucket, index) => {
    totals.offered += bucket.offered; totals.completed += bucket.completed; totals.rejected += bucket.rejected;
    totals.failed += bucket.failed;
    return bucket.startMs !== index * width || bucket.endMs !== Math.min((index + 1) * width, endMs);
  });
  if (timeline.endMs !== endMs || timeline.bucketWidthMs !== width || timeline.buckets.length !== Math.ceil(endMs / width) || invalidBuckets ||
      totals.offered !== result.offered || totals.completed !== result.completed || totals.rejected !== result.rejected || totals.failed !== result.failed) {
    context.addIssue({ code: 'custom', message: 'Inconsistent traffic timeline' });
  }
  const apiFailed = result.api.failedActive + result.api.failedQueued;
  const databaseFailed = result.database.failedActive + result.database.failedQueued;
  const databaseAttempts = result.database.accepted + result.database.rejected;
  if (result.offered !== result.completed + result.rejected + result.failed + result.unfinished ||
      result.failed !== apiFailed + databaseFailed ||
      result.completed + databaseFailed > result.database.accepted ||
      result.processedEvents > result.scheduledEvents || result.completedWithinWindow > result.completed ||
      result.processedEvents > result.config.limits.maxProcessedEvents ||
      result.scheduledEvents > result.config.limits.maxScheduledEvents ||
      result.peakPendingEvents > result.config.limits.maxPendingEvents ||
      result.offered > result.config.limits.maxRequests || result.peakLiveRequests > result.offered ||
      result.stopTimeMs > result.config.arrival.horizonMs + result.config.limits.maxDrainMs ||
      result.observedUntilMs !== (result.status === 'complete' ? result.config.arrival.horizonMs : Math.min(result.stopTimeMs, result.config.arrival.horizonMs)) ||
      result.api.accepted + result.api.rejected !== result.offered ||
      result.api.rejected + result.database.rejected !== result.rejected ||
      databaseAttempts + apiFailed > result.api.accepted ||
      result.api.peakActive > result.config.api.capacity || result.database.peakActive > result.config.database.capacity ||
      result.api.peakWaiting > result.config.api.queueCapacity || result.database.peakWaiting > result.config.database.queueCapacity ||
      (result.status === 'complete' && (result.stopReason !== null || result.unfinished !== 0 ||
        databaseAttempts + apiFailed !== result.api.accepted || result.completed + databaseFailed !== result.database.accepted)) ||
      (result.status === 'cancelled' && result.stopReason !== 'cancelled') ||
      (result.status === 'truncated' && (result.stopReason === null || result.stopReason === 'cancelled'))) {
    context.addIssue({ code: 'custom', message: 'Inconsistent simulation result' });
  }
  for (const id of ['api', 'database'] as const) {
    const stage = result[id];
    const planned = result.config.modelVersion === 3 ? result.config.outages[id] : null;
    const observed = stage.outage;
    let invalid = stage.failedActive > stage.peakActive || stage.failedQueued > stage.peakWaiting ||
      stage.failedActive + stage.failedQueued > stage.accepted || stage.rejectedUnavailable > stage.rejected;
    if (planned === null) {
      invalid ||= observed !== null || stage.failedActive !== 0 || stage.failedQueued !== 0 || stage.rejectedUnavailable !== 0;
    } else if (observed === null) {
      invalid = true;
    } else {
      const { failedAtMs, recoveredAtMs, windowDowntimeMs } = observed;
      const T = result.config.arrival.horizonMs;
      const fullWindow = result.observedUntilMs >= T;
      const downtime = failedAtMs === null ? 0 : Math.max(0, Math.min(recoveredAtMs ?? T, T) - Math.min(failedAtMs, T));
      invalid ||= (failedAtMs !== null && (failedAtMs !== planned.failureAtMs || failedAtMs > result.stopTimeMs)) ||
        (recoveredAtMs !== null && (failedAtMs === null || recoveredAtMs !== planned.recoveryAtMs || recoveredAtMs > result.stopTimeMs)) ||
        (failedAtMs === null && (planned.failureAtMs < result.stopTimeMs || stage.failedActive !== 0 || stage.failedQueued !== 0 || stage.rejectedUnavailable !== 0)) ||
        (recoveredAtMs === null && planned.recoveryAtMs < result.stopTimeMs) ||
        (result.status === 'complete' && (failedAtMs === null || recoveredAtMs === null)) ||
        windowDowntimeMs !== (fullWindow ? downtime : null);
    }
    if (invalid) context.addIssue({ code: 'custom', path: [id], message: 'Inconsistent outage result' });
  }
});

const envelope = { protocolVersion: z.literal(PROTOCOL_VERSION), runId: count.min(1) };
export const requestSchema = z.discriminatedUnion('type', [
  z.strictObject({ ...envelope, type: z.literal('start'), config: browserScenarioSchema, engineVersion: z.literal(ENGINE_VERSION) }),
  z.strictObject({ ...envelope, type: z.literal('cancel') }),
]);
export const responseSchema = z.discriminatedUnion('type', [
  z.strictObject({ ...envelope, type: z.literal('started') }),
  z.strictObject({ ...envelope, type: z.literal('progress'), processedEvents: count, nowMs: count }),
  z.strictObject({ ...envelope, type: z.literal('finished'), result: resultSchema }),
  z.strictObject({ ...envelope, type: z.literal('error'), code: z.enum(['validation_error', 'protocol_error', 'execution_error']), message: z.string().min(1).max(200) }),
]);
export const runIdSchema = z.strictObject({ runId: count.min(1) }).loose();
export type WorkerRequest = z.infer<typeof requestSchema>;
export type WorkerResponse = z.infer<typeof responseSchema>;
