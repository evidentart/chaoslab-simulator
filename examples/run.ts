import { runScenario } from '../src/simulation/engine.js';

const fixed = runScenario({
  modelVersion: 1,
  seed: 1,
  arrival: { horizonMs: 10, gapMs: 3 },
  api: { capacity: 1, queueCapacity: 1, durationMs: 2 },
  database: { capacity: 1, queueCapacity: 1, durationMs: 4 },
  limits: {
    maxDrainMs: 20,
    maxProcessedEvents: 100,
    maxScheduledEvents: 100,
    maxPendingEvents: 100,
    maxRequests: 100,
  },
});

const stochastic = runScenario({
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
});

console.log(JSON.stringify({ fixed, stochastic }, null, 2));
