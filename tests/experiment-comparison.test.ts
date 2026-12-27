import { describe, expect, it } from 'vitest';
import type { RunResult } from '../src/domain/types.js';
import { compareExperiments, configDifferences, isCompleteExperimentResult } from '../src/features/simulation/experimentComparison.js';
import { runScenario, SimulationEngine } from '../src/simulation/engine.js';
import { fixture, outageFixture, stochasticFixture } from './fixture.js';

const compare = (baseline: RunResult, latest: RunResult, latestId = 2) =>
  compareExperiments({ runId: 1, result: baseline }, { runId: latestId, result: latest });

describe('sandbox experiment comparison', () => {
  it('diffs exact validated settings, including optional settings, all versions, and ordered phases', () => {
    const legacy = runScenario(fixture()).config;
    const stochastic = runScenario(stochasticFixture()).config;
    expect(configDifferences(legacy, stochastic)).toEqual(expect.arrayContaining([
      { path: 'modelVersion', baseline: 1, latest: 2 },
      { path: 'arrival.gapMs', baseline: 1, latest: undefined },
      { path: 'api.durationMs', baseline: 2, latest: undefined },
      { path: 'api.duration.kind', baseline: undefined, latest: 'discrete_uniform' },
    ]));
    const withoutOutage = outageFixture({ outages: { api: null, database: null } });
    const outage = outageFixture();
    expect(configDifferences(withoutOutage, outage)).toEqual([
      { path: 'outages.database', baseline: null, latest: undefined },
      { path: 'outages.database.failureAtMs', baseline: undefined, latest: 3 },
      { path: 'outages.database.recoveryAtMs', baseline: undefined, latest: 6 },
    ]);
    const phased = outageFixture({ arrival: { kind: 'phased', horizonMs: 10, phases: [{ startMs: 0, gapMs: 2 }, { startMs: 4, gapMs: 3 }] } });
    const changed = outageFixture({ arrival: { kind: 'phased', horizonMs: 10, phases: [{ startMs: 0, gapMs: 2 }, { startMs: 5, gapMs: 3 }, { startMs: 8, gapMs: 2 }] } });
    expect(configDifferences(phased, changed)).toEqual([
      { path: 'arrival.phases[1].startMs', baseline: 4, latest: 5 },
      { path: 'arrival.phases[2].gapMs', baseline: undefined, latest: 2 },
      { path: 'arrival.phases[2].startMs', baseline: undefined, latest: 8 },
    ]);
    const { seed, ...rest } = phased;
    expect(configDifferences(phased, { ...rest, seed })).toEqual([]);
    const exactRate = 20.000000000000004;
    const precise = stochasticFixture({ arrival: { kind: 'quantized_exponential', horizonMs: 500, ratePerSecond: exactRate } });
    expect(configDifferences(stochastic, precise)).toEqual([{ path: 'arrival.ratePerSecond', baseline: 20, latest: exactRate }]);
  });

  it('blocks identity, engine, model, seed, window, workload, and unexpected count mismatches', () => {
    const baseline = runScenario(fixture());
    const cases: readonly [string, RunResult, number?][] = [
      ['Run the simulation again', baseline, 1],
      ['engine versions', { ...baseline, engineVersion: 'other' }],
      ['model versions', runScenario(stochasticFixture())],
      ['random seeds', runScenario(fixture({ seed: 2 }))],
      ['arrival windows', runScenario(fixture({ arrival: { horizonMs: 2, gapMs: 1 } }))],
      ['arrival workload', runScenario(fixture({ arrival: { horizonMs: 1, gapMs: 2 } }))],
      ['offered request counts', { ...baseline, offered: baseline.offered + 1 }],
      ['fully observed', { ...baseline, observedUntilMs: 0 }],
      ['no unfinished requests', { ...baseline, unfinished: 1 }],
    ];
    for (const [reason, latest, id] of cases) {
      const result = compare(baseline, latest, id);
      expect(result.reasons.join(' ')).toContain(reason);
      expect(result.metrics).toEqual([]);
    }
    const replay = compare(baseline, runScenario(fixture()));
    expect(replay.reasons).toEqual([]);
    expect(replay.differences).toEqual([]);
    expect(replay.metrics.every(({ delta }) => delta === 0 || delta === null)).toBe(true);
  });

  it('blocks cancelled and truncated runs even when drain truncation has a full arrival window', () => {
    const input = fixture();
    const baseline = runScenario(input);
    const engine = new SimulationEngine(input);
    engine.cancel();
    const cancelled = engine.result();
    const truncated = runScenario(fixture({ limits: { ...input.limits, maxDrainMs: 2 } }));
    expect(truncated).toMatchObject({ status: 'truncated', stopReason: 'drain_limit', observedUntilMs: input.arrival.horizonMs });
    for (const result of [cancelled, truncated]) {
      expect(isCompleteExperimentResult(result)).toBe(false);
      expect(compare(baseline, result).metrics).toEqual([]);
    }
    expect(compare(baseline, truncated).differences).toEqual([{ path: 'limits.maxDrainMs', baseline: 20, latest: 2 }]);
  });

  it('allows service and budget changes across different natural drain lengths and uses native aggregate denominators', () => {
    const baseline = runScenario(fixture({ arrival: { horizonMs: 5, gapMs: 1 } }));
    const api = { capacity: 2, queueCapacity: 1, durationMs: 1 };
    const latest = runScenario(fixture({ arrival: { horizonMs: 5, gapMs: 1 }, api, limits: { ...baseline.config.limits, maxDrainMs: 40 } }));
    expect(baseline.stopTimeMs).not.toBe(latest.stopTimeMs);
    const comparison = compare(baseline, latest);
    expect(comparison.reasons).toEqual([]);
    const metric = (label: string) => comparison.metrics.find((row) => row.label === label);
    expect(metric('Completed share')).toMatchObject({ baseline: baseline.completed / baseline.offered, latest: latest.completed / latest.offered });
    expect(metric('Window throughput')).toMatchObject({ baseline: baseline.completedWithinWindow / 0.005, latest: latest.completedWithinWindow / 0.005 });
    expect(metric('API window utilization')).toMatchObject({ latest: latest.api.busySlotMs! / (api.capacity * 5) });
    expect(metric('API window mean queue length')).toMatchObject({ latest: latest.api.queueLengthMs! / 5 });
    expect(metric('API peak waiting')).toMatchObject({ latest: latest.api.peakWaiting });
    expect(metric('Database queue wait samples')).toMatchObject({ latest: latest.database.waitMs.count });
    expect(metric('Database mean queue wait')).toMatchObject({ latest: latest.database.waitMs.mean });
    expect(metric('Completed latency samples')).toMatchObject({ latest: latest.completed });
    expect(metric('Mean completed latency')).toMatchObject({ latest: latest.latencyMs.sum / latest.completed, delta: latest.latencyMs.mean! - baseline.latencyMs.mean! });
  });

  it('reports zero counts and unavailable deltas for zero windows or empty samples', () => {
    const empty = runScenario(fixture({ arrival: { horizonMs: 0, gapMs: 1 } }));
    const result = compare(empty, empty);
    expect(result.reasons).toEqual([]);
    expect(result.metrics.find(({ label }) => label === 'Offered')).toMatchObject({ baseline: 0, latest: 0, delta: 0 });
    for (const label of ['Completed share', 'Window throughput', 'API window utilization', 'Database window mean queue length', 'Mean completed latency', 'API mean queue wait']) {
      expect(result.metrics.find((row) => row.label === label)).toMatchObject({ baseline: null, latest: null, delta: null });
    }
    const outage = outageFixture({ arrival: { kind: 'fixed', horizonMs: 2, gapMs: 1 }, outages: { api: null, database: { failureAtMs: 0, recoveryAtMs: 3 } } });
    const noCompletions = runScenario(outage);
    const healthy = runScenario({ ...outage, outages: { api: null, database: null } });
    expect(compare(noCompletions, healthy).metrics.find(({ label }) => label === 'Mean completed latency')).toMatchObject({ baseline: null, latest: expect.any(Number), delta: null });
  });

  it('permits fixed and stochastic service interventions with matching workload and labels stochastic sampling', () => {
    const stochastic = stochasticFixture();
    const baseline = runScenario(stochastic);
    const matched = compare(baseline, runScenario({ ...stochastic, api: { ...stochastic.api, capacity: 2 } }));
    expect(matched).toMatchObject({ reasons: [], changedServiceTiming: [], stochasticArrivals: true, stochasticService: true });
    const timingChange = runScenario({ ...stochastic, api: { ...stochastic.api, duration: { kind: 'fixed', durationMs: 7 } } });
    expect(compare(baseline, timingChange)).toMatchObject({ reasons: [], changedServiceTiming: ['API'], stochasticService: true });
    const differentArrival = runScenario({ ...stochastic, arrival: { kind: 'quantized_exponential', ratePerSecond: 25, horizonMs: 500 } });
    expect(compare(baseline, differentArrival).metrics).toEqual([]);
    const phased = outageFixture({ arrival: { kind: 'phased', horizonMs: 12, phases: [{ startMs: 0, gapMs: 2 }, { startMs: 8, gapMs: 1 }] } });
    const recoveryChange = runScenario({ ...phased, outages: { api: null, database: { failureAtMs: 3, recoveryAtMs: 5 } } });
    expect(compare(runScenario(phased), recoveryChange)).toMatchObject({ reasons: [], stochasticArrivals: false, stochasticService: false });
  });
});
