import { describe, expect, it } from 'vitest';
import { MAX_TRAFFIC_BUCKETS, type RunResult } from '../src/domain/types.js';
import { SimulationEngine, runScenario } from '../src/simulation/engine.js';
import { TrafficAccumulator } from '../src/simulation/traffic.js';
import { fixture, stochasticFixture } from './fixture.js';

function totals(result: RunResult) {
  return result.traffic.buckets.reduce((sum, bucket) => ({ offered: sum.offered + bucket.offered, completed: sum.completed + bucket.completed, rejected: sum.rejected + bucket.rejected }), { offered: 0, completed: 0, rejected: 0 });
}
function agrees(result: RunResult) {
  expect(totals(result)).toEqual({ offered: result.offered, completed: result.completed, rejected: result.rejected });
  expect(result.traffic.buckets.length).toBeLessThanOrEqual(MAX_TRAFFIC_BUCKETS);
  expect(result.offered).toBe(result.completed + result.rejected + result.unfinished);
}

describe('bounded traffic aggregation', () => {
  it('counts time zero, boundary events, and merges adjacent buckets without losing counts', () => {
    const traffic = new TrafficAccumulator();
    traffic.record('offered', 0);
    traffic.record('completed', 127);
    traffic.record('rejected', 128);
    const result = traffic.snapshot(130);
    expect(result.bucketWidthMs).toBe(2);
    expect(result.buckets[0]).toEqual({ startMs: 0, endMs: 2, offered: 1, completed: 0, rejected: 0, failed: 0 });
    expect(result.buckets[63]).toMatchObject({ startMs: 126, endMs: 128, completed: 1, rejected: 0 });
    expect(result.buckets[64]).toMatchObject({ startMs: 128, endMs: 130, completed: 0, rejected: 1 });
    const wider = traffic.snapshot(1_001);
    expect(wider.bucketWidthMs).toBe(8);
    expect(wider.buckets.at(-1)?.endMs).toBe(1_001);
    expect(wider.buckets.reduce((n, b) => n + b.offered + b.completed + b.rejected, 0)).toBe(3);
    // Previously returned snapshots do not alias the collector.
    expect(result.bucketWidthMs).toBe(2);
  });

  it('handles sparse safe-integer timestamps and rejects unrepresentable or backward observations', () => {
    const traffic = new TrafficAccumulator();
    traffic.record('offered', 0);
    traffic.record('completed', Number.MAX_SAFE_INTEGER - 1);
    const result = traffic.snapshot(Number.MAX_SAFE_INTEGER);
    expect(result.buckets).toHaveLength(MAX_TRAFFIC_BUCKETS);
    expect(result.buckets.at(-1)).toMatchObject({ endMs: Number.MAX_SAFE_INTEGER, completed: 1 });
    expect(result.buckets.every((b) => Number.isSafeInteger(b.startMs) && Number.isSafeInteger(b.endMs) && b.startMs < b.endMs)).toBe(true);
    expect(() => traffic.record('offered', Number.MAX_SAFE_INTEGER)).toThrow(RangeError);
    expect(() => traffic.record('offered', 1)).toThrow(RangeError);
    expect(() => traffic.snapshot(Number.MAX_SAFE_INTEGER - 1)).toThrow(RangeError);
  });

  it.each([-1, NaN, Infinity, 0.5])('rejects invalid timestamps %s', (time) => {
    expect(() => new TrafficAccumulator().record('offered', time)).toThrow(RangeError);
  });
});

describe('engine event-derived traffic', () => {
  it('matches the 100-request baseline with actual arrival and completion offsets', () => {
    const result = runScenario(fixture({ seed: 42, arrival: { horizonMs: 10_000, gapMs: 100 }, api: { capacity: 2, queueCapacity: 20, durationMs: 20 }, database: { capacity: 2, queueCapacity: 20, durationMs: 10 }, limits: { ...fixture().limits, maxRequests: 1_000, maxProcessedEvents: 1_000, maxScheduledEvents: 1_000 } }));
    expect(result).toMatchObject({ offered: 100, completed: 100, rejected: 0, stopTimeMs: 9_930, windowThroughputPerSecond: 10, latencyMs: { mean: 30 } });
    expect(result.traffic).toMatchObject({ bucketWidthMs: 128, endMs: 10_000 });
    expect(result.traffic.buckets[0]).toEqual({ startMs: 0, endMs: 128, offered: 2, completed: 1, rejected: 0, failed: 0 });
    expect(result.traffic.buckets[1]).toEqual({ startMs: 128, endMs: 256, offered: 1, completed: 2, rejected: 0, failed: 0 });
    agrees(result);
  });

  it('preserves the half-open arrival window and includes terminal events at and after the horizon', () => {
    const result = runScenario(fixture({ arrival: { horizonMs: 2, gapMs: 1 }, api: { capacity: 1, queueCapacity: 0, durationMs: 1 }, database: { capacity: 1, queueCapacity: 0, durationMs: 5 } }));
    expect(result.traffic.buckets[0]?.offered).toBe(1);
    expect(result.traffic.buckets[1]?.offered).toBe(1);
    expect(result.traffic.buckets[2]).toMatchObject({ startMs: 2, endMs: 3, offered: 0, rejected: 1 });
    expect(result.traffic.buckets[6]).toMatchObject({ startMs: 6, endMs: 7, completed: 1 });
    expect(result.traffic.endMs).toBe(7);
    agrees(result);
  });

  it('counts each terminal request once, independently of stage acceptance and diagnostic limits', () => {
    const config = fixture({ arrival: { horizonMs: 12, gapMs: 1 }, api: { capacity: 1, queueCapacity: 1, durationMs: 2 }, database: { capacity: 1, queueCapacity: 0, durationMs: 5 } });
    const result = runScenario(config, { diagnosticLimit: 200, invariantChecks: true });
    expect(result.api.rejected).toBeGreaterThan(0);
    expect(result.database.rejected).toBeGreaterThan(0);
    const expected = result.traffic.buckets.map((b) => ({ ...b, offered: 0, completed: 0, rejected: 0 }));
    for (const event of result.diagnosticTransitions) {
      const key = event.to === 'created' ? 'offered' : event.to === 'completed' ? 'completed' : event.to === 'rejected' ? 'rejected' : null;
      if (key) {
        const bucket = expected.find((b) => b.startMs <= event.atMs && event.atMs < b.endMs);
        if (!bucket) throw new Error('Missing reference bucket');
        bucket[key]++;
      }
    }
    expect(result.traffic.buckets).toEqual(expected);
    expect(runScenario(config).traffic).toEqual(result.traffic);
    agrees(result);
  });

  it('represents an empty window and a long, sparse workload with bounded data', () => {
    expect(runScenario(fixture({ arrival: { horizonMs: 0, gapMs: 1 } })).traffic).toEqual({ bucketWidthMs: 1, endMs: 0, buckets: [] });
    const idle = runScenario(stochasticFixture({ arrival: { kind: 'quantized_exponential', horizonMs: 1, ratePerSecond: 0.001 } }));
    expect(idle.traffic).toEqual({ bucketWidthMs: 1, endMs: 1, buckets: [{ startMs: 0, endMs: 1, offered: 0, completed: 0, rejected: 0, failed: 0 }] });
    const result = runScenario(fixture({ arrival: { horizonMs: 1_000_000_000, gapMs: 1_000_000_000 } }));
    expect(result.traffic.endMs).toBe(1_000_000_000);
    agrees(result);
  });

  it('replays across step sizes without changing timeline resolution or counts', () => {
    const config = stochasticFixture();
    const direct = runScenario(config);
    const stepped = new SimulationEngine(config);
    while (!stepped.done) stepped.step(1);
    expect(stepped.result()).toEqual(direct);
    agrees(direct);
  });

  it('retains only processed observations when cancelled, including before the first event', () => {
    const engine = new SimulationEngine(fixture({ arrival: { horizonMs: 100, gapMs: 1 } }));
    engine.step(1); engine.cancel();
    expect(engine.result()).toMatchObject({ status: 'cancelled', traffic: { endMs: 1, buckets: [{ startMs: 0, endMs: 1, offered: 1, completed: 0, rejected: 0 }] } });
    agrees(engine.result());
    const before = new SimulationEngine(fixture()); before.cancel();
    expect(totals(before.result())).toEqual({ offered: 0, completed: 0, rejected: 0 });
  });

  it.each(['maxProcessedEvents', 'maxScheduledEvents', 'maxRequests', 'maxPendingEvents'] as const)('preserves partial accounting for %s', (limit) => {
    const result = runScenario(fixture({ arrival: { horizonMs: 20, gapMs: 1 }, limits: { ...fixture().limits, [limit]: 1 } }));
    expect(result.status).toBe('truncated');
    expect(result.traffic.endMs).toBe(result.stopTimeMs + 1);
    agrees(result);
  });

  it('includes zero-observation time up to the drain cutoff without inventing completions', () => {
    const result = runScenario(fixture({ limits: { ...fixture().limits, maxDrainMs: 0 } }));
    expect(result).toMatchObject({ status: 'truncated', stopReason: 'drain_limit', stopTimeMs: 1, completed: 0 });
    expect(result.traffic.endMs).toBe(2);
    agrees(result);
  });
});
