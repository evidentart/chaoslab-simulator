import { browserScenarioSchema } from '../../application/browser-scenario.js';
import { ENGINE_VERSION, type ScenarioConfig, type ScenarioV3Config } from '../../domain/config.js';
import type { RunResult } from '../../domain/types.js';

const incident = {
  modelVersion: 3,
  seed: 42,
  arrival: { kind: 'fixed', horizonMs: 8192, gapMs: 64 },
  api: { capacity: 1, queueCapacity: 4, duration: { kind: 'fixed', durationMs: 8 } },
  database: { capacity: 2, queueCapacity: 4, duration: { kind: 'fixed', durationMs: 80 } },
  outages: { api: null, database: { failureAtMs: 3072, recoveryAtMs: 5120 } },
  limits: { maxDrainMs: 256, maxProcessedEvents: 512, maxScheduledEvents: 512, maxPendingEvents: 16, maxRequests: 128 },
} satisfies ScenarioV3Config;

export const incidentRecoveryAtMs = incident.outages.database.recoveryAtMs;
export const earlierRecoveryAtMs = 3584;

export const investigationScenarios = {
  incident: browserScenarioSchema.parse(incident),
  replay: browserScenarioSchema.parse({
    ...incident,
    outages: { ...incident.outages, database: { ...incident.outages.database, recoveryAtMs: earlierRecoveryAtMs } },
  }),
};

export const outageOffered = Math.ceil(incident.arrival.horizonMs / incident.arrival.gapMs);

const saturation = {
  modelVersion: 3,
  seed: 42,
  arrival: { kind: 'phased', horizonMs: 6144, phases: [
    { startMs: 0, gapMs: 64 }, { startMs: 2048, gapMs: 16 }, { startMs: 4096, gapMs: 64 },
  ] },
  api: { capacity: 1, queueCapacity: 4, duration: { kind: 'fixed', durationMs: 8 } },
  database: { capacity: 1, queueCapacity: 4, duration: { kind: 'fixed', durationMs: 32 } },
  outages: { api: null, database: null },
  limits: { maxDrainMs: 512, maxProcessedEvents: 768, maxScheduledEvents: 768, maxPendingEvents: 16, maxRequests: 384 },
} satisfies ScenarioV3Config;

export const saturationScenarios = {
  incident: browserScenarioSchema.parse(saturation),
  replay: browserScenarioSchema.parse({
    ...saturation,
    database: { ...saturation.database, queueCapacity: 12 },
  }),
};

export const saturationOffered = 192;
const latency = {
  modelVersion: 3,
  seed: 42,
  arrival: { kind: 'phased', horizonMs: 6144, phases: [
    { startMs: 0, gapMs: 128 }, { startMs: 2048, gapMs: 32 }, { startMs: 3072, gapMs: 128 },
  ] },
  api: { capacity: 1, queueCapacity: 16, duration: { kind: 'fixed', durationMs: 48 } },
  database: { capacity: 1, queueCapacity: 4, duration: { kind: 'fixed', durationMs: 16 } },
  outages: { api: null, database: null },
  limits: { maxDrainMs: 512, maxProcessedEvents: 384, maxScheduledEvents: 384, maxPendingEvents: 16, maxRequests: 128 },
} satisfies ScenarioV3Config;

export const latencyScenarios = {
  incident: browserScenarioSchema.parse(latency),
  replay: browserScenarioSchema.parse({ ...latency, api: { ...latency.api, capacity: 2 } }),
};

export const latencyOffered = 72;

export const saturationComparisonWindow = { startMs: 3072, endMs: 4096 };

/** Adds observations from whole source buckets covering this interval. */
export function saturationWindowCounts({ traffic }: RunResult) {
  const { startMs, endMs } = saturationComparisonWindow;
  const buckets = traffic.buckets.filter((bucket) => bucket.startMs >= startMs && bucket.endMs <= endMs);
  if (buckets[0]?.startMs !== startMs || buckets.at(-1)?.endMs !== endMs) return null;
  return buckets.reduce((total, bucket) => ({
    offered: total.offered + bucket.offered,
    completed: total.completed + bucket.completed,
    rejected: total.rejected + bucket.rejected,
  }), { offered: 0, completed: 0, rejected: 0 });
}

/** Checks whether a controller-validated result belongs to this experiment. */
export function isCompleteInvestigationRun(
  result: RunResult | null, expected: ScenarioConfig, expectedOffered: number,
): result is RunResult {
  return result !== null
    && result.status === 'complete' && result.unfinished === 0
    && result.engineVersion === ENGINE_VERSION
    && result.observedUntilMs === expected.arrival.horizonMs && result.offered === expectedOffered
    && JSON.stringify(result.config) === JSON.stringify(expected);
}
