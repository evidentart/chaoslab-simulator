import { expect, it } from 'vitest';
import { resultSchema } from '../src/application/worker-protocol.js';
import { isCompleteInvestigationRun, latencyOffered, latencyScenarios } from '../src/features/simulation/investigation.js';
import { runScenario, SimulationEngine } from '../src/simulation/engine.js';

const { incident, replay } = latencyScenarios;

it('targets API capacity while database slots and extra waiting space leave latency unchanged', () => {
  expect(replay).toEqual({ ...incident, api: { ...incident.api, capacity: 2 } });
  const baseline = runScenario(incident);
  const databaseSlots = runScenario({ ...incident, database: { ...incident.database, capacity: 2 } });
  const largerQueue = runScenario({ ...incident, api: { ...incident.api, queueCapacity: 32 } });
  for (const control of [databaseSlots, largerQueue]) {
    expect(control).toMatchObject({ completed: 72, rejected: 0, failed: 0, unfinished: 0, latencyMs: baseline.latencyMs });
  }
  expect(databaseSlots.database.utilization).toBe(0.09375);
});

it.each([
  { attempt: 'incident', wait: 9840, peak: 11, utilization: 0.5625, max: 576, pending: 3 },
  { attempt: 'replay', wait: 0, peak: 0, utilization: 0.28125, max: 64, pending: 4 },
] as const)('reproduces all-success outcomes and queue latency for $attempt', ({ attempt, wait, peak, utilization, max, pending }) => {
  const config = latencyScenarios[attempt];
  const result = runScenario(config, { invariantChecks: true });
  const latencySum = 72 * 64 + wait;
  expect(result).toMatchObject({
    status: 'complete', offered: 72, completed: 72, completedWithinWindow: 72, rejected: 0, failed: 0, unfinished: 0,
    stopTimeMs: 6080, observedUntilMs: 6144, processedEvents: 216, scheduledEvents: 216, peakPendingEvents: pending,
    windowThroughputPerSecond: 11.71875, latencyMs: { count: 72, sum: latencySum, min: 64, max, mean: latencySum / 72 },
    api: { accepted: 72, peakWaiting: peak, busySlotMs: 3456, utilization, waitMs: { count: 72, sum: wait, mean: wait / 72 } },
    database: { accepted: 72, peakWaiting: 0, utilization: 0.1875, waitMs: { count: 72, mean: 0 } },
  });
  expect(resultSchema.parse(result)).toEqual(result);
  expect(isCompleteInvestigationRun(result, config, latencyOffered)).toBe(true);
  for (const batch of [1, 17, 256]) {
    const engine = new SimulationEngine(config, { invariantChecks: true });
    while (!engine.done) engine.step(batch);
    expect(engine.result()).toEqual(result);
  }
});

it('excludes partial runs and results from the other latency configuration', () => {
  const engine = new SimulationEngine(incident);
  engine.step(100);
  engine.cancel();
  expect(isCompleteInvestigationRun(engine.result(), incident, latencyOffered)).toBe(false);
  const truncated = runScenario({ ...incident, limits: { ...incident.limits, maxProcessedEvents: 100 } });
  expect(truncated.status).toBe('truncated');
  expect(isCompleteInvestigationRun(truncated, incident, latencyOffered)).toBe(false);
  expect(isCompleteInvestigationRun(runScenario(replay), incident, latencyOffered)).toBe(false);
});
