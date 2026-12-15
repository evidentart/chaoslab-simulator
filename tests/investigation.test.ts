import { describe, expect, it } from 'vitest';
import { resultSchema } from '../src/application/worker-protocol.js';
import type { ScenarioV3Config } from '../src/domain/config.js';
import { investigationScenarios, isCompleteInvestigationRun, outageOffered } from '../src/features/simulation/investigation.js';
import { runScenario, SimulationEngine } from '../src/simulation/engine.js';

const { incident, replay } = investigationScenarios;

describe('guided database investigation', () => {
  it('changes only the database recovery time', () => {
    if (incident.modelVersion !== 3) throw new Error('Expected an outage scenario');
    expect(replay).toEqual({
      ...incident,
      outages: { api: null, database: { failureAtMs: 3072, recoveryAtMs: 3584 } },
    });
    expect(incident.outages.database?.recoveryAtMs).toBe(5120);
  });

  it.each([
    { attempt: 'incident', completed: 95, rejected: 32, downtime: 2048, recoveryAtMs: 5120, processedEvents: 353 },
    { attempt: 'replay', completed: 119, rejected: 8, downtime: 512, recoveryAtMs: 3584, processedEvents: 377 },
  ] as const)('replays $attempt and preserves bounds and conservation', ({ attempt, completed, rejected, downtime, recoveryAtMs, processedEvents }) => {
    const config = investigationScenarios[attempt];
    const result = runScenario(config, { invariantChecks: true });
    expect(result).toMatchObject({
      status: 'complete', stopTimeMs: 8216, offered: 128, completed, rejected, failed: 1, unfinished: 0,
      completedWithinWindow: completed - 1, latencyMs: { count: completed, mean: 88 },
      api: { accepted: 128, rejected: 0, peakWaiting: 0 },
      database: {
        rejectedUnavailable: rejected, failedActive: 1, failedQueued: 0,
        outage: { failedAtMs: 3072, recoveredAtMs: recoveryAtMs, windowDowntimeMs: downtime },
      },
      processedEvents, scheduledEvents: processedEvents + 1, peakPendingEvents: 5, peakLiveRequests: 2,
      traffic: { bucketWidthMs: 128 },
    });
    expect(result.offered).toBe(result.completed + result.rejected + result.failed + result.unfinished);
    expect(resultSchema.parse(result)).toEqual(result);
    expect(isCompleteInvestigationRun(result, config, outageOffered)).toBe(true);
    const bucketAt = (startMs: number) => result.traffic.buckets.find((bucket) => bucket.startMs === startMs);
    expect(bucketAt(2944)).toMatchObject({ offered: 2, completed: 2, rejected: 0, failed: 0 });
    expect(bucketAt(3072)).toMatchObject({ offered: 2, completed: 0, rejected: 2, failed: 1 });
    expect(bucketAt(recoveryAtMs - 128)).toMatchObject({ offered: 2, completed: 0, rejected: 2, failed: 0 });
    expect(bucketAt(recoveryAtMs)).toMatchObject({ offered: 2, completed: 1, rejected: 0, failed: 0 });
    for (const size of [1, 17, 256]) {
      const engine = new SimulationEngine(config, { invariantChecks: true });
      while (!engine.done) engine.step(size);
      expect(engine.result()).toEqual(result);
    }
  });

  it('isolates database unavailability from API capacity', () => {
    if (incident.modelVersion !== 3) throw new Error('Expected an outage scenario');
    const withMoreApiSlots = runScenario({ ...incident, api: { ...incident.api, capacity: 2 } });
    expect(withMoreApiSlots).toMatchObject({ offered: 128, completed: 95, rejected: 32, failed: 1 });
    const alwaysAvailable = { ...incident, outages: { ...incident.outages, database: null } } satisfies ScenarioV3Config;
    expect(runScenario(alwaysAvailable)).toMatchObject({ offered: 128, completed: 128, rejected: 0, failed: 0 });
  });

  it('refuses partial results and mismatched attempts, cohorts, windows, and engine versions', () => {
    const engine = new SimulationEngine(incident);
    engine.step(17);
    engine.cancel();
    const truncated = runScenario({ ...incident, limits: { ...incident.limits, maxProcessedEvents: 17 } });
    const baseline = runScenario(incident);
    expect(isCompleteInvestigationRun(null, incident, outageOffered)).toBe(false);
    expect(isCompleteInvestigationRun(baseline, replay, outageOffered)).toBe(false);
    expect(isCompleteInvestigationRun(runScenario(replay), incident, outageOffered)).toBe(false);
    for (const result of [
      engine.result(), truncated,
      { ...baseline, engineVersion: 'm2.2.0' },
      { ...baseline, observedUntilMs: 8191 },
      { ...baseline, offered: 127 },
      { ...baseline, unfinished: 1 },
      { ...baseline, config: { ...incident, seed: 43 } },
    ]) {
      expect(isCompleteInvestigationRun(result, incident, outageOffered)).toBe(false);
    }
  });
});
