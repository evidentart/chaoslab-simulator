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
const summary = z.strictObject({ count, sum: count, min: count.nullable(), max: count.nullable(), mean: nullableFinite });
const service = z.strictObject({
  accepted: count, rejected: count, waitMs: summary, busySlotMs: count.nullable(), queueLengthMs: count.nullable(),
  utilization: nullableFinite, meanQueueLength: nullableFinite, peakActive: count, peakWaiting: count,
});
const stopReason = z.enum(['cancelled', 'drain_limit', 'max_processed_events', 'max_scheduled_events', 'max_pending_events', 'max_requests', 'sampling_limit']);
const traffic = z.strictObject({
  bucketWidthMs: count.min(1), endMs: count,
  buckets: z.array(z.strictObject({ startMs: count, endMs: count, offered: count, completed: count, rejected: count })).max(MAX_TRAFFIC_BUCKETS),
});
export const resultSchema: z.ZodType<RunResult> = z.strictObject({
  engineVersion: z.literal(ENGINE_VERSION), config: browserScenarioSchema,
  status: z.enum(['complete', 'truncated', 'cancelled']), stopReason: stopReason.nullable(),
  stopTimeMs: count, observedUntilMs: count, processedEvents: count, scheduledEvents: count,
  peakPendingEvents: count, peakLiveRequests: count, offered: count, completed: count,
  rejected: count, unfinished: count, completedWithinWindow: count,
  completionFraction: nullableFinite, rejectionFraction: nullableFinite, windowThroughputPerSecond: nullableFinite,
  latencyMs: summary, api: service, database: service, diagnosticTransitions: z.array(z.never()).max(0),
  traffic,
}).superRefine((result, context) => {
  const timeline = result.traffic;
  const endMs = result.status === 'complete'
    ? Math.max(result.config.arrival.horizonMs, result.offered === 0 ? 0 : result.stopTimeMs + 1)
    : result.stopTimeMs + 1;
  let width = 1;
  while (Math.ceil(endMs / width) > MAX_TRAFFIC_BUCKETS) width *= 2;
  const totals = { offered: 0, completed: 0, rejected: 0 };
  const invalidBuckets = timeline.buckets.some((bucket, index) => {
    totals.offered += bucket.offered; totals.completed += bucket.completed; totals.rejected += bucket.rejected;
    return bucket.startMs !== index * width || bucket.endMs !== Math.min((index + 1) * width, endMs);
  });
  if (timeline.endMs !== endMs || timeline.bucketWidthMs !== width || timeline.buckets.length !== Math.ceil(endMs / width) || invalidBuckets ||
      totals.offered !== result.offered || totals.completed !== result.completed || totals.rejected !== result.rejected) {
    context.addIssue({ code: 'custom', message: 'Inconsistent traffic timeline' });
  }
  if (result.offered !== result.completed + result.rejected + result.unfinished ||
      result.processedEvents > result.scheduledEvents || result.completedWithinWindow > result.completed ||
      result.processedEvents > result.config.limits.maxProcessedEvents ||
      result.scheduledEvents > result.config.limits.maxScheduledEvents ||
      result.peakPendingEvents > result.config.limits.maxPendingEvents ||
      result.offered > result.config.limits.maxRequests || result.peakLiveRequests > result.offered ||
      result.stopTimeMs > result.config.arrival.horizonMs + result.config.limits.maxDrainMs ||
      result.observedUntilMs !== (result.status === 'complete' ? result.config.arrival.horizonMs : Math.min(result.stopTimeMs, result.config.arrival.horizonMs)) ||
      result.api.accepted + result.api.rejected !== result.offered ||
      result.api.rejected + result.database.rejected !== result.rejected ||
      result.database.accepted + result.database.rejected > result.api.accepted ||
      result.api.peakActive > result.config.api.capacity || result.database.peakActive > result.config.database.capacity ||
      result.api.peakWaiting > result.config.api.queueCapacity || result.database.peakWaiting > result.config.database.queueCapacity ||
      (result.status === 'complete' && (result.stopReason !== null || result.unfinished !== 0)) ||
      (result.status === 'cancelled' && result.stopReason !== 'cancelled') ||
      (result.status === 'truncated' && (result.stopReason === null || result.stopReason === 'cancelled'))) {
    context.addIssue({ code: 'custom', message: 'Inconsistent simulation result' });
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
