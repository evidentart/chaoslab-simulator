import { describe, expect, it } from 'vitest';
import { parseScenario } from '../src/domain/config.js';
import { fixture } from './fixture.js';
import { stochasticFixture } from './fixture.js';

describe('versioned scenario validation', () => {
  it('rejects wrong version, unknown fields, negative, fractional, and oversized values', () => {
    const base = fixture();
    for (const invalid of [
      { ...base, modelVersion: 2 },
      { ...base, extra: true },
      { ...base, seed: 0 },
      { ...base, arrival: { ...base.arrival, horizonMs: -1 } },
      { ...base, arrival: { ...base.arrival, gapMs: 0 } },
      { ...base, arrival: { ...base.arrival, gapMs: 1.5 } },
      { ...base, api: { ...base.api, capacity: -1 } },
      { ...base, database: { ...base.database, durationMs: Number.MAX_SAFE_INTEGER } },
      { ...base, limits: { ...base.limits, maxPendingEvents: 0 } },
      { ...base, arrival: { horizonMs: 1_000_000_000, gapMs: 1 } },
    ]) expect(() => parseScenario(invalid)).toThrow();
  });
});

describe('M2 scenario validation', () => {
  it('accepts both versions and strict fixed or stochastic choices', () => {
    expect(parseScenario(fixture())).toEqual(fixture());
    expect(parseScenario(stochasticFixture())).toEqual(stochasticFixture());
    const fixed = stochasticFixture({
      arrival: { kind: 'fixed', horizonMs: 4, gapMs: 2 },
      api: { capacity: 1, queueCapacity: 0, duration: { kind: 'fixed', durationMs: 2 } },
      database: { capacity: 1, queueCapacity: 0, duration: { kind: 'fixed', durationMs: 3 } },
    });
    expect(parseScenario(fixed)).toEqual(fixed);
  });

  it('rejects unsafe rates, uniform ranges, unknown fields, and excessive expected traffic', () => {
    const base = stochasticFixture();
    for (const rate of [0, -1, 0.0009, 100.001, Infinity, NaN]) {
      expect(() => parseScenario({ ...base, arrival: { kind: 'quantized_exponential', horizonMs: 500, ratePerSecond: rate } })).toThrow();
    }
    for (const duration of [
      { kind: 'discrete_uniform', minMs: 0, maxMs: 2 },
      { kind: 'discrete_uniform', minMs: 4, maxMs: 4 },
      { kind: 'discrete_uniform', minMs: 5, maxMs: 4 },
      { kind: 'discrete_uniform', minMs: 1.5, maxMs: 4 },
      { kind: 'discrete_uniform', minMs: 1, maxMs: Number.MAX_SAFE_INTEGER },
    ]) {
      expect(() => parseScenario({ ...base, api: { ...base.api, duration } })).toThrow();
    }
    expect(() => parseScenario({ ...base, arrival: { ...base.arrival, unknown: true } })).toThrow();
    expect(() => parseScenario({ ...base, arrival: { kind: 'quantized_exponential', horizonMs: 1_000_000_000, ratePerSecond: 100 } })).toThrow();
    expect(() => parseScenario({ ...base, modelVersion: 3 })).toThrow();
  });
});
