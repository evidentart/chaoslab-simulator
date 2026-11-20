import { describe, expect, it, vi } from 'vitest';
import { parseScenario, type ScenarioV2Config } from '../src/domain/config.js';
import { parseDraft, presetDraft } from '../src/features/simulation/form.js';
import { trafficPresentation } from '../src/features/simulation/trafficPresentation.js';
import { SimulationEngine, runScenario } from '../src/simulation/engine.js';
import { XorShift32 } from '../src/simulation/prng.js';
import { stochasticFixture } from './fixture.js';

function phased(): ScenarioV2Config {
  return stochasticFixture({
    arrival: { kind: 'phased', horizonMs: 15, phases: [{ startMs: 0, gapMs: 4 }, { startMs: 5, gapMs: 2 }, { startMs: 10, gapMs: 7 }] },
    api: { capacity: 2, queueCapacity: 0, duration: { kind: 'fixed', durationMs: 1 } },
    database: { capacity: 2, queueCapacity: 0, duration: { kind: 'fixed', durationMs: 1 } },
  });
}
function surge(): ScenarioV2Config {
  const parsed = parseDraft(presetDraft('surge'));
  if (!parsed.ok || parsed.config.modelVersion !== 2) throw new Error('Invalid Traffic surge preset');
  return parsed.config;
}

describe('phased arrival validation', () => {
  it.each([
    [], [{ startMs: 1, gapMs: 2 }], [{ startMs: 0, gapMs: 0 }],
    [{ startMs: 0, gapMs: 1.5 }], [{ startMs: -1, gapMs: 2 }],
    [{ startMs: 0, gapMs: 2 }, { startMs: 2.5, gapMs: 1 }],
    [{ startMs: 0, gapMs: 2 }, { startMs: 0, gapMs: 3 }],
    [{ startMs: 0, gapMs: 2 }, { startMs: 5, gapMs: 1 }, { startMs: 4, gapMs: 2 }],
    [{ startMs: 0, gapMs: 2 }, { startMs: 15, gapMs: 1 }],
    [{ startMs: 0, gapMs: 2, unknown: true }],
    Array.from({ length: 9 }, (_, startMs) => ({ startMs, gapMs: 1 })),
  ].map((phases) => ({ phases })))('rejects malformed or unbounded phases: $phases', ({ phases }) => {
    expect(() => parseScenario({ ...phased(), arrival: { kind: 'phased', horizonMs: 15, phases } })).toThrow();
  });

  it('accepts an empty horizon and enforces the exact aggregate arrival cap', () => {
    expect(runScenario({ ...phased(), arrival: { kind: 'phased', horizonMs: 0, phases: [{ startMs: 0, gapMs: 1 }] } }).offered).toBe(0);
    expect(() => parseScenario({ ...phased(), arrival: { kind: 'phased', horizonMs: 100000, phases: [{ startMs: 0, gapMs: 1 }] } })).not.toThrow();
    expect(() => parseScenario({ ...phased(), arrival: { kind: 'phased', horizonMs: 100001, phases: [{ startMs: 0, gapMs: 1 }] } })).toThrow();
  });
});

describe('event-derived phased workloads', () => {
  it('restarts the cadence at boundaries and never schedules an arrival at the horizon', () => {
    const result = runScenario(phased(), { diagnosticLimit: 200, invariantChecks: true });
    const times = result.diagnosticTransitions.filter((t) => t.to === 'created').map((t) => t.atMs);
    expect(times).toEqual([0, 4, 5, 7, 9, 10]);
    expect(result).toMatchObject({ status: 'complete', offered: 6, completed: 6, rejected: 0, unfinished: 0 });
    const exactBoundary = runScenario({ ...phased(), arrival: { kind: 'phased', horizonMs: 10, phases: [{ startMs: 0, gapMs: 5 }, { startMs: 5, gapMs: 2 }] } }, { diagnosticLimit: 200 });
    expect(exactBoundary.diagnosticTransitions.filter((t) => t.to === 'created').map((t) => t.atMs)).toEqual([0, 5, 7, 9]);
  });

  it('consumes no random words with fixed services', () => {
    const draws = vi.spyOn(XorShift32.prototype, 'nextWord');
    try { runScenario(surge()); expect(draws).not.toHaveBeenCalled(); }
    finally { draws.mockRestore(); }
  });

  it('preserves stochastic service draws when a single phase equals a fixed cadence', () => {
    const fixed = stochasticFixture({ arrival: { kind: 'fixed', horizonMs: 100, gapMs: 7 } });
    const a = runScenario(fixed, { diagnosticLimit: 200, invariantChecks: true });
    const b = runScenario({ ...fixed, arrival: { kind: 'phased', horizonMs: 100, phases: [{ startMs: 0, gapMs: 7 }] } }, { diagnosticLimit: 200, invariantChecks: true });
    expect({ ...b, config: a.config }).toEqual(a);
  });

  it('produces reproducible surge, saturation, rejections and recovery under browser budgets', () => {
    const config = surge();
    const result = runScenario(config, { invariantChecks: true });
    expect(result).toMatchObject({ status: 'complete', offered: 340, completed: 232, rejected: 108, unfinished: 0, processedEvents: 912 });
    expect(result.processedEvents).toBeLessThan(config.limits.maxProcessedEvents);
    const stepped = new SimulationEngine(config, { invariantChecks: true });
    while (!stepped.done) stepped.step(1);
    expect(stepped.result()).toEqual(result);
    expect(runScenario(config)).toEqual(result);
    const otherSeed = runScenario({ ...config, seed: 42 });
    expect(otherSeed.traffic).toEqual(result.traffic);
    expect(result.traffic.buckets.filter((b) => b.startMs >= 8000).every((b) => b.rejected === 0)).toBe(true);
    const presentation = trafficPresentation(result);
    const windows = presentation.rateWindows;
    expect(windows[0]?.rates.offered).toBeLessThan(15);
    expect(Math.max(...windows.map((w) => w.rates.offered))).toBeGreaterThan(90);
    expect(Math.max(...windows.map((w) => w.rates.completed))).toBeGreaterThan(39);
    expect(Math.max(...windows.map((w) => w.rates.completed))).toBeLessThan(41);
    expect(Math.max(...windows.map((w) => w.rates.rejected))).toBeGreaterThan(50);
    expect(windows.at(-1)?.rates.offered).toBeLessThan(11);
    expect(windows.at(-1)?.rates.rejected).toBe(0);
    for (const key of ['offered', 'completed', 'rejected'] as const) {
      expect(presentation.sourceBuckets.reduce((n, b) => n + b[key], 0)).toBe(result[key]);
      for (const w of windows) {
        const count = result.traffic.buckets.filter((b) => b.startMs >= w.startMs && b.endMs <= w.endMs).reduce((n, b) => n + b[key], 0);
        expect(w.rates[key]).toBe(count * 1000 / (w.endMs - w.startMs));
      }
    }
  });

  it.each(['maxProcessedEvents', 'maxScheduledEvents', 'maxRequests', 'maxPendingEvents'] as const)('honors %s for phased traffic', (limit) => {
    const config = surge();
    const result = runScenario({ ...config, limits: { ...config.limits, [limit]: 1 } }, { invariantChecks: true });
    expect(result.status).toBe('truncated');
    expect(result.offered).toBe(result.completed + result.rejected + result.unfinished);
    expect(trafficPresentation(result).rateWindows.every((w) => w.endMs <= result.stopTimeMs)).toBe(true);
  });

  it('honors cancellation and the drain cutoff', () => {
    const config = surge();
    const engine = new SimulationEngine(config, { invariantChecks: true });
    engine.step(50); engine.cancel();
    expect(engine.result().status).toBe('cancelled');
    expect(engine.result().offered).toBe(engine.result().completed + engine.result().rejected + engine.result().unfinished);
    const limited = runScenario({ ...phased(), limits: { ...phased().limits, maxDrainMs: 0 } });
    // The final arrival at 10 completes before T; force service to extend past T.
    const cutoff = runScenario({ ...phased(), database: { capacity: 1, queueCapacity: 20, duration: { kind: 'fixed', durationMs: 100 } }, limits: { ...phased().limits, maxDrainMs: 0 } });
    expect(limited.status).toBe('complete');
    expect(cutoff).toMatchObject({ status: 'truncated', stopReason: 'drain_limit', stopTimeMs: 15 });
  });
});
