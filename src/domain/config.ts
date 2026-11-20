import { z } from 'zod';

export const ENGINE_VERSION = 'm3.0.0';
export const MODEL_VERSION = 3;

const positiveInt = (max: number) => z.number().int().min(1).max(max);
const nonnegativeInt = (max: number) => z.number().int().min(0).max(max);

const capacity = positiveInt(1_000);
const queueCapacity = nonnegativeInt(100_000);
const durationMs = positiveInt(1_000_000_000);
const horizonMs = nonnegativeInt(1_000_000_000);
const gapMs = positiveInt(1_000_000_000);

const limitsSchema = z.strictObject({
  maxDrainMs: nonnegativeInt(1_000_000_000),
  maxProcessedEvents: positiveInt(300_000),
  maxScheduledEvents: positiveInt(300_000),
  maxPendingEvents: positiveInt(100_000),
  maxRequests: positiveInt(100_000),
});

const fixedServiceSchema = z.strictObject({ capacity, queueCapacity, durationMs });

const legacyScenarioSchema = z.strictObject({
  modelVersion: z.literal(1),
  seed: positiveInt(0xffff_ffff),
  arrival: z.strictObject({ horizonMs, gapMs }),
  api: fixedServiceSchema,
  database: fixedServiceSchema,
  limits: limitsSchema,
});

const durationSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('fixed'), durationMs }),
  z.strictObject({
    kind: z.literal('discrete_uniform'),
    minMs: durationMs,
    maxMs: durationMs,
  }).refine((duration) => duration.minMs < duration.maxMs, {
    path: ['maxMs'], message: 'Uniform maximum must exceed minimum',
  }),
]);

const variableServiceSchema = z.strictObject({ capacity, queueCapacity, duration: durationSchema });

const arrivalSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('fixed'), horizonMs, gapMs }),
  z.strictObject({
    kind: z.literal('quantized_exponential'),
    horizonMs,
    ratePerSecond: z.number().finite().min(0.001).max(100),
  }),
  z.strictObject({
    kind: z.literal('phased'), horizonMs,
    phases: z.array(z.strictObject({ startMs: horizonMs, gapMs })).min(1).max(8),
  }).superRefine((arrival, context) => {
    arrival.phases.forEach((phase, index) => {
      const previous = arrival.phases[index - 1];
      if ((index === 0 && phase.startMs !== 0) ||
          (previous && phase.startMs <= previous.startMs) ||
          (index > 0 && phase.startMs >= arrival.horizonMs)) {
        context.addIssue({ code: 'custom', path: ['phases', index, 'startMs'], message: 'Phases must start at zero, increase strictly, and begin before the horizon' });
      }
    });
  }),
]);

const scenarioV2Schema = z.strictObject({
  modelVersion: z.literal(2),
  seed: positiveInt(0xffff_ffff),
  arrival: arrivalSchema,
  api: variableServiceSchema,
  database: variableServiceSchema,
  limits: limitsSchema,
});

const outageSchema = z.strictObject({
  failureAtMs: nonnegativeInt(2_000_000_000),
  recoveryAtMs: nonnegativeInt(2_000_000_000),
});
const scenarioV3Schema = scenarioV2Schema.extend({
  modelVersion: z.literal(MODEL_VERSION),
  outages: z.strictObject({ api: outageSchema.nullable(), database: outageSchema.nullable() }),
});

export const scenarioSchema = z.discriminatedUnion('modelVersion', [legacyScenarioSchema, scenarioV2Schema, scenarioV3Schema]).superRefine((config, context) => {
  const arrival = config.arrival;
  let estimate: number;
  if (config.modelVersion === 1) {
    estimate = arrival.horizonMs === 0 ? 0 : Math.floor((arrival.horizonMs - 1) / config.arrival.gapMs) + 1;
  } else if (config.arrival.kind === 'fixed') {
    estimate = arrival.horizonMs === 0 ? 0 : Math.floor((arrival.horizonMs - 1) / config.arrival.gapMs) + 1;
  } else if (config.arrival.kind === 'quantized_exponential') {
    estimate = arrival.horizonMs * config.arrival.ratePerSecond / 1_000;
  } else {
    const phased = config.arrival;
    estimate = phased.phases.reduce((total, phase, index) => {
      const endMs = phased.phases[index + 1]?.startMs ?? phased.horizonMs;
      const span = Math.max(0, endMs - phase.startMs);
      return total + (span === 0 ? 0 : Math.floor((span - 1) / phase.gapMs) + 1);
    }, 0);
  }
  if (estimate > 100_000) {
    context.addIssue({ code: 'custom', path: ['arrival'], message: 'Arrival cohort exceeds the 100,000 request safety cap' });
  }
  if (!Number.isSafeInteger(arrival.horizonMs + config.limits.maxDrainMs)) {
    context.addIssue({ code: 'custom', path: ['limits', 'maxDrainMs'], message: 'Drain cutoff must be a safe integer' });
  }
  if (config.modelVersion === 3) {
    for (const service of ['api', 'database'] as const) {
      const outage = config.outages[service];
      if (outage === null) continue;
      if (outage.recoveryAtMs <= outage.failureAtMs) {
        context.addIssue({ code: 'custom', path: ['outages', service, 'recoveryAtMs'], message: 'Recovery must be after failure' });
      }
      if (outage.recoveryAtMs > arrival.horizonMs + config.limits.maxDrainMs) {
        context.addIssue({ code: 'custom', path: ['outages', service, 'recoveryAtMs'], message: 'Recovery must be within the horizon plus drain limit' });
      }
    }
  }
});

export type ScenarioConfig = z.infer<typeof scenarioSchema>;
export type ScenarioV1Config = Extract<ScenarioConfig, { modelVersion: 1 }>;
export type ScenarioV2Config = Extract<ScenarioConfig, { modelVersion: 2 }>;
export type ScenarioV3Config = Extract<ScenarioConfig, { modelVersion: 3 }>;

export function parseScenario(input: unknown): ScenarioConfig {
  return scenarioSchema.parse(input);
}
