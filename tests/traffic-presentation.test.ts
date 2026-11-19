import { describe, expect, it } from 'vitest';
import type { RunResult } from '../src/domain/types.js';
import { trafficPresentation, trafficScale } from '../src/features/simulation/trafficPresentation.js';
import { runScenario, SimulationEngine } from '../src/simulation/engine.js';
import { fixture, stochasticFixture } from './fixture.js';

const keys = ['offered', 'completed', 'rejected'] as const;
const healthy = () => fixture({
  arrival: { horizonMs: 1000, gapMs: 20 },
  api: { capacity: 1, queueCapacity: 1, durationMs: 5 },
  database: { capacity: 1, queueCapacity: 1, durationMs: 8 },
  limits: { ...fixture().limits, maxProcessedEvents: 1000, maxScheduledEvents: 1000, maxRequests: 1000, maxDrainMs: 10000 },
});

/** Independent range filtering checks the numerator, not just the returned indices. */
function verify(result: RunResult) {
  const before = structuredClone(result);
  const view = trafficPresentation(result);
  expect(view).toEqual(trafficPresentation(result));
  expect(view.sourceBuckets).toBe(result.traffic.buckets);
  expect(view.sourceBuckets.length).toBeLessThanOrEqual(128);
  expect(view.rateWindows.length).toBeLessThanOrEqual(24);
  for (const key of keys) expect(view.sourceBuckets.reduce((n, b) => n + b[key], 0)).toBe(result[key]);
  let previousEnd = -1;
  for (const w of view.rateWindows) {
    expect(w.endMs).toBeGreaterThan(previousEnd);
    previousEnd = w.endMs;
    const included = result.traffic.buckets.filter((b) => b.startMs >= w.startMs && b.endMs <= w.endMs);
    expect(included[0]?.startMs).toBe(w.startMs);
    expect(included.at(-1)?.endMs).toBe(w.endMs);
    expect(result.traffic.buckets.slice(w.sourceStartIndex, w.sourceEndIndexExclusive)).toEqual(included);
    expect(w.durationMs).toBe(w.endMs - w.startMs);
    expect(w.durationMs).toBeGreaterThan(0);
    for (const key of keys) {
      const total = included.reduce((n, b) => n + b[key], 0);
      expect(w[key]).toBe(total);
      expect(w.rates[key]).toBe(total * 1000 / w.durationMs);
      expect(Number.isFinite(w.rates[key])).toBe(true);
    }
    if (result.status !== 'complete') expect(w.endMs).toBeLessThanOrEqual(result.stopTimeMs);
  }
  expect(result).toEqual(before);
  return view;
}

describe('traffic rate presentation', () => {
  it('shows healthy regular arrivals and completions as exactly 50 requests/s', () => {
    const result = runScenario(healthy());
    expect(result).toMatchObject({ offered: 50, completed: 50, rejected: 0, stopTimeMs: 993 });
    const view = verify(result);
    expect(view.nominalWindowMs).toBe(200);
    expect(view.rateWindows).toHaveLength(24);
    expect(view.rateWindows[0]).toMatchObject({ startMs: 0, endMs: 200, offered: 10, completed: 10 });
    expect(view.rateWindows.at(-1)).toMatchObject({ startMs: 800, endMs: 1000 });
    expect(view.rateWindows.every((w) => w.rates.offered === 50 && w.rates.completed === 50 && w.rates.rejected === 0)).toBe(true);
    // Rolling numerators overlap; their sum is deliberately not a run total.
    expect(view.rateWindows.reduce((n, w) => n + w.offered, 0)).toBeGreaterThan(result.offered);
  });

  it('rounds a desired duration to source boundaries and normalizes a shortened drain window', () => {
    const result = runScenario({ ...healthy(), database: { capacity: 1, queueCapacity: 2, durationMs: 50 } });
    expect(result).toMatchObject({ offered: 50, completed: 22, rejected: 28, traffic: { bucketWidthMs: 16, endMs: 1106 } });
    const view = verify(result);
    expect(view.nominalWindowMs).toBe(208);
    expect(view.rateWindows[0]).toMatchObject({ startMs: 0, endMs: 208, offered: 11, completed: 4, rejected: 4 });
    const last = view.rateWindows.at(-1);
    expect(last).toMatchObject({ startMs: 912, endMs: 1106, durationMs: 194, completed: 4 });
    expect(last?.rates.completed).toBe(4000 / 194);
    expect(view.rateWindows.some((w) => w.startMs < 1000 && w.endMs > 1000)).toBe(true);
  });

  it('retains stochastic variation and replays across engine step sizes', () => {
    const config = stochasticFixture({ arrival: { kind: 'quantized_exponential', horizonMs: 1000, ratePerSecond: 50 } });
    const direct = runScenario(config);
    const stepped = new SimulationEngine(config);
    while (!stepped.done) stepped.step(1);
    expect(stepped.result()).toEqual(direct);
    const view = verify(direct);
    expect(trafficPresentation(stepped.result())).toEqual(view);
    expect(new Set(view.rateWindows.map((w) => w.rates.offered)).size).toBeGreaterThan(1);
  });

  it('keeps a four-request run sparse without inventing event times', () => {
    const result = runScenario(fixture({ arrival: { horizonMs: 10, gapMs: 3 }, api: { capacity: 1, queueCapacity: 1, durationMs: 2 }, database: { capacity: 1, queueCapacity: 1, durationMs: 4 } }));
    const view = verify(result);
    expect(result.offered).toBe(4);
    expect(view.isSparse).toBe(true);
    expect(view.nominalWindowMs).toBe(2);
    expect(view.rateWindows[0]).toMatchObject({ startMs: 0, endMs: 2, offered: 1, rates: { offered: 500 } });
  });

  it('distinguishes an empty horizon from positive observed zero traffic', () => {
    const empty = verify(runScenario(fixture({ arrival: { horizonMs: 0, gapMs: 1 } })));
    expect(empty.rateWindows).toEqual([]);
    expect(empty.nominalWindowMs).toBeNull();
    const idle = verify(runScenario(stochasticFixture({ arrival: { kind: 'quantized_exponential', horizonMs: 1, ratePerSecond: 0.001 } })));
    expect(idle.rateWindows).toHaveLength(1);
    expect(idle.rateWindows[0]).toMatchObject({ startMs: 0, endMs: 1, rates: { offered: 0, completed: 0, rejected: 0 } });
  });

  it.each([0, 1, 7])('retains counts but excludes the incomplete bucket after cancellation at %s events', (steps) => {
    const engine = new SimulationEngine(healthy());
    if (steps > 0) engine.step(steps);
    engine.cancel();
    const result = engine.result();
    const view = verify(result);
    expect(view.omittedPartialBucket).toEqual(result.traffic.buckets.at(-1));
    if (steps <= 1) {
      expect(view.rateWindows).toEqual([]);
      expect(view.nominalWindowMs).toBeNull();
    } else {
      expect(result.stopTimeMs).toBe(40);
      expect(view.rateWindows.at(-1)?.endMs).toBe(40);
      expect(result.traffic.endMs).toBe(41);
    }
  });

  it.each(['maxProcessedEvents', 'maxScheduledEvents', 'maxRequests', 'maxPendingEvents'] as const)('preserves partial accounting for %s', (limit) => {
    const config = healthy();
    const result = runScenario({ ...config, limits: { ...config.limits, [limit]: limit === 'maxPendingEvents' ? 1 : 7 } });
    expect(result.status).toBe('truncated');
    verify(result);
  });

  it('excludes the final bucket at a drain cutoff without fabricating terminal events', () => {
    const result = runScenario(fixture({ limits: { ...fixture().limits, maxDrainMs: 0 } }));
    expect(result).toMatchObject({ status: 'truncated', stopReason: 'drain_limit', completed: 0 });
    verify(result);
  });

  it('clamps a long-drain window to coarse source resolution', () => {
    const config = healthy();
    const result = runScenario({ ...config, arrival: { horizonMs: 1, gapMs: 20 }, database: { capacity: 1, queueCapacity: 1, durationMs: 1000000 }, limits: { ...config.limits, maxDrainMs: 1000010 } });
    const view = verify(result);
    expect(result.status).toBe('complete');
    expect(view.nominalWindowMs).toBe(result.traffic.bucketWidthMs);
    expect(view.rateWindows.at(-1)?.endMs).toBe(result.traffic.endMs);
  });
});

describe('traffic chart scale', () => {
  it.each([0, 0.000001, 0.001, 0.1, 1, 50, 500, 100000000])('bounds ticks and leaves headroom for rate peak %s', (peak) => {
    const scale = trafficScale(peak, false);
    expect(scale.ticks[0]).toBe(0);
    expect(scale.ticks.at(-1)).toBe(scale.ceiling);
    expect(scale.ceiling).toBeGreaterThanOrEqual(peak === 0 ? 1 : peak * 1.1);
    expect(scale.ticks.length).toBeLessThanOrEqual(6);
  });
  it('uses integer ticks for counts and a defined all-zero scale', () => {
    expect(trafficScale(0, true)).toEqual({ ceiling: 1, ticks: [0, 1] });
    expect(trafficScale(1, true).ticks.every(Number.isInteger)).toBe(true);
    expect(trafficScale(0.001, false).ticks.some((tick) => tick > 0 && tick < 1)).toBe(true);
  });
});
