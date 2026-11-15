import { z } from 'zod';

export const ENGINE_VERSION = 'm2.1.0';
export const MODEL_VERSION = 2;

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
]);

const scenarioV2Schema = z.strictObject({
  modelVersion: z.literal(MODEL_VERSION),
  seed: positiveInt(0xffff_ffff),
  arrival: arrivalSchema,
  api: variableServiceSchema,
  database: variableServiceSchema,
  limits: limitsSchema,
});

export const scenarioSchema = z.discriminatedUnion('modelVersion', [legacyScenarioSchema, scenarioV2Schema]).superRefine((config, context) => {
  const arrival = config.arrival;
  let estimate: number;
  if (config.modelVersion === 1) {
    estimate = arrival.horizonMs === 0 ? 0 : Math.floor((arrival.horizonMs - 1) / config.arrival.gapMs) + 1;
  } else if (config.arrival.kind === 'fixed') {
    estimate = arrival.horizonMs === 0 ? 0 : Math.floor((arrival.horizonMs - 1) / config.arrival.gapMs) + 1;
  } else {
    estimate = arrival.horizonMs * config.arrival.ratePerSecond / 1_000;
  }
  if (estimate > 100_000) {
    context.addIssue({ code: 'custom', path: ['arrival'], message: 'Arrival cohort exceeds the 100,000 request safety cap' });
  }
  if (!Number.isSafeInteger(arrival.horizonMs + config.limits.maxDrainMs)) {
    context.addIssue({ code: 'custom', path: ['limits', 'maxDrainMs'], message: 'Drain cutoff must be a safe integer' });
  }
});

export type ScenarioConfig = z.infer<typeof scenarioSchema>;
export type ScenarioV1Config = Extract<ScenarioConfig, { modelVersion: 1 }>;
export type ScenarioV2Config = Extract<ScenarioConfig, { modelVersion: 2 }>;

export function parseScenario(input: unknown): ScenarioConfig {
  return scenarioSchema.parse(input);
}
