import { describe, expect, it, vi } from 'vitest';
import { parseScenario } from '../src/domain/config.js';
import type { RunResult } from '../src/domain/types.js';
import { browserScenarioSchema, resultSchema } from '../src/application/worker-protocol.js';
import { SimulationEngine, runScenario } from '../src/simulation/engine.js';
import { XorShift32 } from '../src/simulation/prng.js';
import { trafficPresentation } from '../src/features/simulation/trafficPresentation.js';
import { outageFixture, stochasticFixture } from './fixture.js';

const checked = { invariantChecks: true, diagnosticLimit: 200 };
function agrees(result: RunResult) {
  expect(result.offered).toBe(result.completed + result.rejected + result.failed + result.unfinished);
  expect(result.failed).toBe(result.api.failedActive + result.api.failedQueued + result.database.failedActive + result.database.failedQueued);
  expect(result.traffic.buckets.length).toBeLessThanOrEqual(128);
  for (const key of ['offered', 'completed', 'rejected', 'failed'] as const) {
    expect(result.traffic.buckets.reduce((sum, b) => sum + b[key], 0)).toBe(result[key]);
  }
  expect(resultSchema.safeParse({ ...result, diagnosticTransitions: [] }).success).toBe(true);
}

describe('scheduled outage validation', () => {
  it.each([
    { failureAtMs: -1, recoveryAtMs: 6 }, { failureAtMs: 0.5, recoveryAtMs: 6 },
    { failureAtMs: 3, recoveryAtMs: 6.5 }, { failureAtMs: 3, recoveryAtMs: 3 },
    { failureAtMs: 6, recoveryAtMs: 3 }, { failureAtMs: 3, recoveryAtMs: 1011 },
    { failureAtMs: 3, recoveryAtMs: Infinity }, { failureAtMs: NaN, recoveryAtMs: 6 },
    { failureAtMs: 3, recoveryAtMs: Number.MAX_SAFE_INTEGER },
    { failureAtMs: Number.MAX_SAFE_INTEGER + 1, recoveryAtMs: 6 },
    { failureAtMs: 3, recoveryAtMs: 6, extra: true }, { failureAtMs: 3 },
  ])('rejects invalid interval %j', (database) => {
    expect(() => parseScenario({ ...outageFixture(), outages: { api: null, database } })).toThrow();
  });

  it('keeps old schemas strict and rejects missing, unknown, or multiple intervals', () => {
    expect(() => parseScenario({ ...stochasticFixture(), outages: { api: null, database: null } })).toThrow();
    for (const outages of [{ database: null }, { api: null, database: null, extra: null }, { api: null, database: [{ failureAtMs: 3, recoveryAtMs: 6 }] }, undefined]) {
      expect(() => parseScenario({ ...outageFixture(), outages })).toThrow();
    }
  });

  it('accepts the domain maximum cutoff and retains tighter browser limits', () => {
    const config = outageFixture({ arrival: { kind: 'fixed', horizonMs: 1_000_000_000, gapMs: 1_000_000_000 },
      limits: { ...outageFixture().limits, maxDrainMs: 1_000_000_000 },
      outages: { api: { failureAtMs: 1_999_999_999, recoveryAtMs: 2_000_000_000 }, database: null } });
    expect(parseScenario(config)).toEqual(config);
    expect(browserScenarioSchema.safeParse(config).success).toBe(false);
    const result = runScenario(config, checked);
    expect(result).toMatchObject({ status: 'complete', stopTimeMs: 2_000_000_000, api: { outage: { windowDowntimeMs: 0 } } });
  });
});

describe('deterministic service outages', () => {
  it('matches hand-calculated loss, admission, recovery and metric results', () => {
    const result = runScenario(outageFixture(), checked);
    expect(result).toMatchObject({ status: 'complete', offered: 5, completed: 2, rejected: 2, failed: 1, unfinished: 0,
      stopTimeMs: 15, processedEvents: 14, scheduledEvents: 15, failureFraction: 0.2,
      latencyMs: { count: 2, sum: 12, min: 5, max: 7, mean: 6 },
      database: { accepted: 3, rejected: 2, failedActive: 1, failedQueued: 0, rejectedUnavailable: 2,
        busySlotMs: 5, queueLengthMs: 1, utilization: 0.5,
        waitMs: { count: 3, sum: 2 }, outage: { failedAtMs: 3, recoveredAtMs: 6, windowDowntimeMs: 3 } } });
    expect(result.diagnosticTransitions.filter((t) => t.to === 'failed')).toEqual([
      { requestId: 'r1', atMs: 3, from: 'running_db', to: 'failed', reason: 'database_service_failure' },
    ]);
    expect(result.diagnosticTransitions.filter((t) => t.to === 'rejected').map((t) => [t.requestId, t.atMs, t.reason])).toEqual([
      ['r2', 3, 'database_unavailable'], ['r3', 5, 'database_unavailable'],
    ]);
    expect(result.diagnosticTransitions.filter((t) => t.to === 'running_db').map((t) => [t.requestId, t.atMs])).toEqual([['r1', 1], ['r4', 7], ['r5', 11]]);
    agrees(result);
    for (const w of trafficPresentation(result).rateWindows) {
      const failed = result.traffic.buckets.filter((b) => b.startMs >= w.startMs && b.endMs <= w.endMs).reduce((sum, b) => sum + b.failed, 0);
      expect(w.rates.failed).toBe(failed * 1000 / w.durationMs);
    }
  });

  it.each(['api', 'database'] as const)('clears active and FIFO queued work at %s without promotion', (id) => {
    const config = outageFixture({ arrival: { kind: 'fixed', horizonMs: 10, gapMs: 1 },
      [id]: { capacity: 2, queueCapacity: 2, duration: { kind: 'fixed', durationMs: 10 } },
      outages: { api: id === 'api' ? { failureAtMs: 4, recoveryAtMs: 6 } : null,
        database: id === 'database' ? { failureAtMs: 5, recoveryAtMs: 7 } : null } });
    const result = runScenario(config, checked);
    expect(result[id]).toMatchObject({ failedActive: 2, failedQueued: 2, rejectedUnavailable: 2 });
    expect(result.diagnosticTransitions.filter((t) => t.to === 'failed').map((t) => t.requestId)).toEqual(['r1', 'r2', 'r3', 'r4']);
    expect(result.diagnosticTransitions.filter((t) => t.to === 'completed').some((t) => ['r1','r2','r3','r4'].includes(t.requestId))).toBe(false);
    const resumed = result.diagnosticTransitions.filter((t) => t.to === (id === 'api' ? 'running_api' : 'running_db') && t.atMs >= (id === 'api' ? 6 : 7));
    expect(resumed.map((t) => t.requestId)).toEqual(['r7', 'r8', 'r9', 'r10']);
    agrees(result);
  });

  it('failure wins a completion tie and recovery precedes tied arrival', () => {
    const result = runScenario(outageFixture({ arrival: { kind: 'fixed', horizonMs: 7, gapMs: 3 },
      api: { capacity: 1, queueCapacity: 0, duration: { kind: 'fixed', durationMs: 3 } },
      outages: { api: { failureAtMs: 3, recoveryAtMs: 6 }, database: null } }), checked);
    expect(result.diagnosticTransitions.filter((t) => t.to === 'failed').map((t) => [t.requestId, t.atMs])).toEqual([['r1', 3]]);
    expect(result.diagnosticTransitions.filter((t) => t.to === 'running_api').map((t) => [t.requestId, t.atMs])).toEqual([['r1', 0], ['r3', 6]]);
    expect(result.rejected).toBe(1);
    agrees(result);
  });

  it('failure wins a database completion tie and recovery precedes API handoff', () => {
    const result = runScenario(outageFixture({ outages: { api: null, database: { failureAtMs: 5, recoveryAtMs: 7 } } }), checked);
    expect(result.database).toMatchObject({ failedActive: 1, failedQueued: 1, rejectedUnavailable: 1 });
    expect(result.diagnosticTransitions.some((t) => t.to === 'running_db' && t.atMs === 7)).toBe(true);
    agrees(result);
  });

  it('leaves database work intact when the API fails', () => {
    const result = runScenario(outageFixture({ outages: { api: { failureAtMs: 2, recoveryAtMs: 6 }, database: null } }), checked);
    expect(result.failed).toBe(0);
    expect(result.diagnosticTransitions.find((t) => t.requestId === 'r1' && t.to === 'completed')?.atMs).toBe(5);
    agrees(result);
  });

  it('starts down at zero, observes idle recovery, and handles an empty horizon', () => {
    const result = runScenario(outageFixture({ arrival: { kind: 'fixed', horizonMs: 1, gapMs: 1 },
      outages: { api: { failureAtMs: 0, recoveryAtMs: 8 }, database: null } }), checked);
    expect(result).toMatchObject({ offered: 1, completed: 0, rejected: 1, failed: 0, unfinished: 0, stopTimeMs: 8, status: 'complete' });
    agrees(result);
    const empty = runScenario(outageFixture({ arrival: { kind: 'fixed', horizonMs: 0, gapMs: 1 },
      outages: { api: { failureAtMs: 0, recoveryAtMs: 1 }, database: null } }), checked);
    expect(empty).toMatchObject({ stopTimeMs: 1, offered: 0, failureFraction: null, traffic: { endMs: 0, buckets: [] }, api: { outage: { windowDowntimeMs: 0 } } });
    agrees(empty);
  });

  it('handles failure at the horizon and recovery at the drain cutoff', () => {
    const result = runScenario(outageFixture({ arrival: { kind: 'fixed', horizonMs: 2, gapMs: 2 },
      api: { capacity: 1, queueCapacity: 0, duration: { kind: 'fixed', durationMs: 2 } },
      limits: { ...outageFixture().limits, maxDrainMs: 3 },
      outages: { api: { failureAtMs: 2, recoveryAtMs: 5 }, database: null } }), checked);
    expect(result).toMatchObject({ status: 'complete', stopTimeMs: 5, failed: 1, api: { busySlotMs: 2, outage: { windowDowntimeMs: 0 } } });
    agrees(result);
  });

  it('removes aborted completions beyond the cutoff without false truncation', () => {
    const result = runScenario(outageFixture({ arrival: { kind: 'fixed', horizonMs: 1, gapMs: 1 },
      api: { capacity: 1, queueCapacity: 0, duration: { kind: 'fixed', durationMs: 1000 } },
      limits: { ...outageFixture().limits, maxDrainMs: 2 }, outages: { api: { failureAtMs: 1, recoveryAtMs: 3 }, database: null } }), checked);
    expect(result).toMatchObject({ status: 'complete', failed: 1, stopTimeMs: 3, processedEvents: 3, scheduledEvents: 4 });
    agrees(result);
  });

  it('reports drain truncation when the other service still owns work', () => {
    const result = runScenario(outageFixture({ arrival: { kind: 'fixed', horizonMs: 2, gapMs: 2 },
      database: { capacity: 1, queueCapacity: 0, duration: { kind: 'fixed', durationMs: 100 } },
      limits: { ...outageFixture().limits, maxDrainMs: 3 }, outages: { api: { failureAtMs: 2, recoveryAtMs: 3 }, database: null } }), checked);
    expect(result).toMatchObject({ status: 'truncated', stopReason: 'drain_limit', stopTimeMs: 5, unfinished: 1 });
    agrees(result);
  });

  it('replays overlapping outages and preserves conservation and bounds across batch sizes', () => {
    for (const seed of [1, 42, 0xffff_ffff]) {
      const config = outageFixture({ ...stochasticFixture({ seed, arrival: { kind: 'quantized_exponential', horizonMs: 500, ratePerSecond: 100 } }),
        modelVersion: 3, outages: { api: { failureAtMs: 100, recoveryAtMs: 200 }, database: { failureAtMs: 150, recoveryAtMs: 250 } } });
      const result = new SimulationEngine(config, checked).runToEnd(1);
      agrees(result);
      for (const batch of [1, 7, 256, 1024]) expect(new SimulationEngine(config, checked).runToEnd(batch)).toEqual(result);
      expect(runScenario(config)).toEqual({ ...result, diagnosticTransitions: [] });
    }
  });

  it('preserves stochastic initial offsets and random draws without outages', () => {
    const config = stochasticFixture();
    const legacy = runScenario(config, checked);
    const next = runScenario({ ...config, modelVersion: 3, outages: { api: null, database: null } }, checked);
    expect({ ...next, config: legacy.config }).toEqual(legacy);
    const spy = vi.spyOn(XorShift32.prototype, 'nextWord');
    try { runScenario(outageFixture()); expect(spy).not.toHaveBeenCalled(); }
    finally { spy.mockRestore(); }
  });

  it.each(['maxPendingEvents', 'maxScheduledEvents', 'maxProcessedEvents', 'maxRequests'] as const)('honors %s budget with outage controls', (limit) => {
    const config = outageFixture();
    const result = runScenario({ ...config, limits: { ...config.limits, [limit]: 1 } }, checked);
    expect(result.status).toBe('truncated');
    agrees(result);
  });

  it('cancels before and during failure without inventing recovery', () => {
    const before = new SimulationEngine(outageFixture(), checked); before.cancel();
    expect(before.result().database.outage).toEqual({ failedAtMs: null, recoveredAtMs: null, windowDowntimeMs: null });
    agrees(before.result());
    const during = new SimulationEngine(outageFixture(), checked);
    while (!during.done && during.step(1).lastEvent?.kind !== 'service_failure') { /* advance to failure */ }
    during.cancel(); during.cancel();
    expect(during.result()).toMatchObject({ status: 'cancelled', stopTimeMs: 3, failed: 1, unfinished: 1,
      database: { outage: { failedAtMs: 3, recoveredAtMs: null, windowDowntimeMs: null } } });
    agrees(during.result());
  });

  it('orders equal-time service controls API first and allows partial observations', () => {
    const config = outageFixture({ outages: { api: { failureAtMs: 3, recoveryAtMs: 6 }, database: { failureAtMs: 3, recoveryAtMs: 6 } } });
    const engine = new SimulationEngine(config, checked);
    while (!engine.done && engine.step(1).lastEvent?.kind !== 'service_failure') { /* advance to failure */ }
    engine.cancel();
    expect(engine.result().api.outage?.failedAtMs).toBe(3);
    expect(engine.result().database.outage?.failedAtMs).toBeNull();
    agrees(engine.result());
  });

  it('clears a near-maximum browser live cohort with bounded output', () => {
    const result = runScenario(outageFixture({ arrival: { kind: 'fixed', horizonMs: 10001, gapMs: 1 },
      api: { capacity: 1000, queueCapacity: 9000, duration: { kind: 'fixed', durationMs: 20000 } },
      outages: { api: { failureAtMs: 9999, recoveryAtMs: 10000 }, database: null },
      limits: { maxRequests: 10000, maxPendingEvents: 2048, maxProcessedEvents: 30000, maxScheduledEvents: 30000, maxDrainMs: 10000 } }));
    expect(result).toMatchObject({ status: 'truncated', stopReason: 'max_requests', offered: 10000, failed: 9999, unfinished: 0,
      api: { failedActive: 1000, failedQueued: 8999 } });
    agrees(result);
  });
});
