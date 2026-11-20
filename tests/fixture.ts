import type { ScenarioV1Config, ScenarioV2Config, ScenarioV3Config } from '../src/domain/config.js';

export function outageFixture(overrides: Partial<ScenarioV3Config> = {}): ScenarioV3Config {
  return {
    ...stochasticFixture(), modelVersion: 3,
    arrival: { kind: 'fixed', horizonMs: 10, gapMs: 2 },
    api: { capacity: 1, queueCapacity: 2, duration: { kind: 'fixed', durationMs: 1 } },
    database: { capacity: 1, queueCapacity: 2, duration: { kind: 'fixed', durationMs: 4 } },
    outages: { api: null, database: { failureAtMs: 3, recoveryAtMs: 6 } },
    ...overrides,
  };
}

export function fixture(overrides: Partial<ScenarioV1Config> = {}): ScenarioV1Config {
  const base: ScenarioV1Config = {
    modelVersion: 1,
    seed: 1,
    arrival: { horizonMs: 1, gapMs: 1 },
    api: { capacity: 1, queueCapacity: 0, durationMs: 2 },
    database: { capacity: 1, queueCapacity: 0, durationMs: 3 },
    limits: {
      maxDrainMs: 20,
      maxProcessedEvents: 100,
      maxScheduledEvents: 100,
      maxPendingEvents: 100,
      maxRequests: 100,
    },
  };
  return { ...base, ...overrides };
}

export function stochasticFixture(overrides: Partial<ScenarioV2Config> = {}): ScenarioV2Config {
  const base: ScenarioV2Config = {
    modelVersion: 2,
    seed: 1,
    arrival: { kind: 'quantized_exponential', horizonMs: 500, ratePerSecond: 20 },
    api: { capacity: 1, queueCapacity: 2, duration: { kind: 'discrete_uniform', minMs: 2, maxMs: 5 } },
    database: { capacity: 1, queueCapacity: 2, duration: { kind: 'discrete_uniform', minMs: 3, maxMs: 7 } },
    limits: {
      maxDrainMs: 1_000,
      maxProcessedEvents: 1_000,
      maxScheduledEvents: 1_000,
      maxPendingEvents: 1_000,
      maxRequests: 1_000,
    },
  };
  return { ...base, ...overrides };
}
