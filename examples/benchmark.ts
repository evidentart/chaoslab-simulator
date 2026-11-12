import { cpus } from 'node:os';
import { performance } from 'node:perf_hooks';
import type { ScenarioV1Config, ScenarioV2Config } from '../src/domain/config.js';
import { runScenario } from '../src/simulation/engine.js';

const sizes = [1_000, 10_000, 50_000] as const;
const repetitions = 5;
const limits = {
  maxDrainMs: 1_000,
  maxProcessedEvents: 300_000,
  maxScheduledEvents: 300_000,
  maxPendingEvents: 100_000,
  maxRequests: 100_000,
};

function fixedScenario(expectedRequests: number): ScenarioV1Config {
  return {
    modelVersion: 1,
    seed: 1,
    arrival: { horizonMs: expectedRequests * 20, gapMs: 20 },
    api: { capacity: 2, queueCapacity: 100, durationMs: 2 },
    database: { capacity: 2, queueCapacity: 100, durationMs: 4 },
    limits,
  };
}

function stochasticScenario(expectedRequests: number): ScenarioV2Config {
  return {
    modelVersion: 2,
    seed: 1,
    arrival: { kind: 'quantized_exponential', horizonMs: expectedRequests * 20, ratePerSecond: 50 },
    api: { capacity: 2, queueCapacity: 100, duration: { kind: 'discrete_uniform', minMs: 1, maxMs: 3 } },
    database: { capacity: 2, queueCapacity: 100, duration: { kind: 'discrete_uniform', minMs: 3, maxMs: 5 } },
    limits,
  };
}

function median(values: readonly number[]): number {
  const ordered = [...values].sort((a, b) => a - b);
  const middle = Math.floor(ordered.length / 2);
  const value = ordered[middle];
  if (value === undefined) throw new Error('Cannot compute median of empty samples');
  return value;
}

const cases = [];
for (const expectedRequests of sizes) {
  for (const kind of ['fixed', 'stochastic'] as const) {
    const config = kind === 'fixed' ? fixedScenario(expectedRequests) : stochasticScenario(expectedRequests);
    const warmup = runScenario(config);
    if (warmup.status !== 'complete') throw new Error(`${kind} warmup for ${expectedRequests} requests stopped: ${warmup.stopReason}`);
    const samples = [];
    for (let repetition = 1; repetition <= repetitions; repetition++) {
      const heapBeforeBytes = process.memoryUsage().heapUsed;
      const startedAt = performance.now();
      const result = runScenario(config);
      const elapsedMs = performance.now() - startedAt;
      const memory = process.memoryUsage();
      if (result.status !== 'complete') throw new Error(`${kind} measurement for ${expectedRequests} requests stopped: ${result.stopReason}`);
      samples.push({
        repetition,
        offered: result.offered,
        processedEvents: result.processedEvents,
        elapsedMs,
        eventsPerSecond: result.processedEvents / (elapsedMs / 1_000),
        heapBeforeBytes,
        heapAfterBytes: memory.heapUsed,
        rssAfterBytes: memory.rss,
      });
    }
    cases.push({
      kind,
      expectedRequests,
      config,
      medianElapsedMs: median(samples.map((sample) => sample.elapsedMs)),
      medianEventsPerSecond: median(samples.map((sample) => sample.eventsPerSecond)),
      samples,
    });
  }
}

console.log(JSON.stringify({
  node: process.version,
  platform: process.platform,
  architecture: process.arch,
  cpuModel: cpus()[0]?.model ?? 'unknown',
  warmupRunsPerCase: 1,
  measuredRunsPerCase: repetitions,
  cases,
}, null, 2));
