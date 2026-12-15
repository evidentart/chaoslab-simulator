import { describe, expect, it } from 'vitest';
import { resultSchema } from '../src/application/worker-protocol.js';
import {
  isCompleteInvestigationRun, saturationOffered, saturationScenarios, saturationWindowCounts,
} from '../src/features/simulation/investigation.js';
import { runScenario, SimulationEngine } from '../src/simulation/engine.js';

const { incident, replay } = saturationScenarios;

describe('guided database saturation', () => {
  it('changes only queue size and isolates the bottleneck with a processing-capacity control', () => {
    expect(incident.database.queueCapacity).toBe(4);
    expect(replay).toEqual({ ...incident, database: { ...incident.database, queueCapacity: 12 } });
    const extraSlot = runScenario({ ...incident, database: { ...incident.database, capacity: 2 } }, { invariantChecks: true });
    expect(extraSlot).toMatchObject({
      status: 'complete', offered: 192, completed: 192, rejected: 0, failed: 0, unfinished: 0,
      latencyMs: { mean: 40 }, database: { peakActive: 2, peakWaiting: 0, utilization: 0.5 },
    });
  });

  it.each([
    { attempt: 'incident', completed: 132, rejected: 60, queue: 4, meanQueue: 1.375, busy: 4224, wait: 64, mean: 104, max: 168, firstRejection: 2176, events: 516 },
    { attempt: 'replay', completed: 140, rejected: 52, queue: 12, meanQueue: 4.375, busy: 4480, wait: 192, mean: 232, max: 424, firstRejection: 2432, events: 524 },
  ] as const)('replays $attempt with the expected workload, bounds and metric populations', ({
    attempt, completed, rejected, queue, meanQueue, busy, wait, mean, max, firstRejection, events,
  }) => {
    const config = saturationScenarios[attempt];
    const result = runScenario(config, { invariantChecks: true });
    expect(result).toMatchObject({
      status: 'complete', offered: 192, completed, completedWithinWindow: completed, rejected, failed: 0, unfinished: 0,
      stopTimeMs: 6120, observedUntilMs: 6144, processedEvents: events, scheduledEvents: events, peakPendingEvents: 3,
      api: { outage: null, accepted: 192, rejected: 0, peakWaiting: 0, utilization: 0.25 },
      database: {
        outage: null, rejected, rejectedUnavailable: 0, peakActive: 1, peakWaiting: queue, meanQueueLength: meanQueue,
        utilization: busy / 6144, waitMs: { count: completed, mean: wait },
      },
      latencyMs: { count: completed, mean, max }, traffic: { bucketWidthMs: 64 },
    });
    expect(result.offered).toBe(result.completed + result.rejected + result.failed + result.unfinished);
    expect(result.traffic.buckets.find((bucket) => bucket.rejected > 0)).toMatchObject({ startMs: firstRejection, endMs: firstRejection + 64 });
    expect(saturationWindowCounts(result)).toEqual({ offered: 64, completed: 32, rejected: 32 });
    expect(resultSchema.parse(result)).toEqual(result);
    expect(isCompleteInvestigationRun(result, config, saturationOffered)).toBe(true);
    for (const stepSize of [1, 17, 256]) {
      const engine = new SimulationEngine(config, { invariantChecks: true });
      while (!engine.done) engine.step(stepSize);
      expect(engine.result()).toEqual(result);
    }
  });

  it('excludes mismatched and interrupted runs and declines an incomplete evidence interval', () => {
    const engine = new SimulationEngine(incident);
    engine.step(200);
    engine.cancel();
    const cancelled = engine.result();
    const truncated = runScenario({ ...replay, limits: { ...replay.limits, maxProcessedEvents: 200 } });
    expect(isCompleteInvestigationRun(cancelled, incident, saturationOffered)).toBe(false);
    expect(saturationWindowCounts(cancelled)).toBeNull();
    expect(truncated.status).toBe('truncated');
    expect(isCompleteInvestigationRun(truncated, replay, saturationOffered)).toBe(false);
    expect(isCompleteInvestigationRun(runScenario(incident), replay, saturationOffered)).toBe(false);
  });
});
