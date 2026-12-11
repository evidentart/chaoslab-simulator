import { browserScenarioSchema } from '../../application/browser-scenario.js';
import { ENGINE_VERSION, type ScenarioV3Config } from '../../domain/config.js';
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

const expectedOffered = Math.ceil(incident.arrival.horizonMs / incident.arrival.gapMs);

/** Checks whether a controller-validated result belongs to this experiment. */
export function isCompleteInvestigationRun(
  result: RunResult | null, attempt: keyof typeof investigationScenarios,
): result is RunResult {
  return result !== null
    && result.status === 'complete' && result.unfinished === 0
    && result.engineVersion === ENGINE_VERSION
    && result.observedUntilMs === incident.arrival.horizonMs && result.offered === expectedOffered
    && JSON.stringify(result.config) === JSON.stringify(investigationScenarios[attempt]);
}
