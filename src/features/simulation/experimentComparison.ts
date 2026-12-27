import type { ScenarioConfig } from '../../domain/config.js';
import type { RunResult } from '../../domain/types.js';

export interface ExperimentRun {
  readonly runId: number;
  readonly result: RunResult;
}

type Setting = string | number | null;
type ConfigNode = Setting | readonly ConfigNode[] | { readonly [key: string]: ConfigNode };
interface ConfigDifference {
  readonly path: string;
  readonly baseline: Setting | undefined;
  readonly latest: Setting | undefined;
}

// Only used with validated scenario configs. Every supported leaf is a number, string, or null.
function settings(config: ScenarioConfig): Map<string, Setting> {
  const values = new Map<string, Setting>();
  function visit(value: ConfigNode, path: string): void {
    if (value === null || typeof value !== 'object') values.set(path, value);
    else if (Array.isArray(value)) value.forEach((item: ConfigNode, index) => visit(item, `${path}[${index}]`));
    else for (const [key, child] of Object.entries(value)) visit(child, path ? `${path}.${key}` : key);
  }
  visit(config, '');
  return values;
}

export function configDifferences(baseline: ScenarioConfig, latest: ScenarioConfig): readonly ConfigDifference[] {
  const before = settings(baseline);
  const after = settings(latest);
  return [...new Set([...before.keys(), ...after.keys()])].sort().flatMap((path) => {
    const baseline = before.get(path);
    const latest = after.get(path);
    return Object.is(baseline, latest) ? [] : [{ path, baseline, latest }];
  });
}

export function isCompleteExperimentResult(result: RunResult): boolean {
  return result.status === 'complete' && result.stopReason === null && result.unfinished === 0
    && result.observedUntilMs === result.config.arrival.horizonMs;
}

const serviceIds = ['api', 'database'] as const;
const serviceLabels = { api: 'API', database: 'Database' } as const;

interface Metric {
  readonly label: string;
  readonly unit: 'count' | 'share' | 'ms' | 'requests' | 'requests/s';
  readonly read: (result: RunResult) => number | null;
}

export interface ExperimentMetric extends Pick<Metric, 'label' | 'unit'> {
  readonly baseline: number | null;
  readonly latest: number | null;
  readonly delta: number | null;
}

function serviceMetrics(id: typeof serviceIds[number]): readonly Metric[] {
  const label = serviceLabels[id];
  return [
    { label: `${label} window utilization`, unit: 'share', read: (result) => result[id].utilization },
    { label: `${label} window mean queue length`, unit: 'requests', read: (result) => result[id].meanQueueLength },
    { label: `${label} peak waiting`, unit: 'requests', read: (result) => result[id].peakWaiting },
    { label: `${label} queue wait samples`, unit: 'count', read: (result) => result[id].waitMs.count },
    { label: `${label} mean queue wait`, unit: 'ms', read: (result) => result[id].waitMs.mean },
  ];
}

export const experimentMetrics: readonly Metric[] = [
  { label: 'Offered', unit: 'count', read: (result) => result.offered },
  { label: 'Completed', unit: 'count', read: (result) => result.completed },
  { label: 'Completed share', unit: 'share', read: (result) => result.completionFraction },
  { label: 'Rejected', unit: 'count', read: (result) => result.rejected },
  { label: 'Rejected share', unit: 'share', read: (result) => result.rejectionFraction },
  { label: 'Failed', unit: 'count', read: (result) => result.failed },
  { label: 'Failed share', unit: 'share', read: (result) => result.failureFraction },
  { label: 'Unfinished', unit: 'count', read: (result) => result.unfinished },
  { label: 'Window throughput', unit: 'requests/s', read: (result) => result.windowThroughputPerSecond },
  { label: 'Completed latency samples', unit: 'count', read: (result) => result.latencyMs.count },
  { label: 'Minimum completed latency', unit: 'ms', read: (result) => result.latencyMs.min },
  { label: 'Mean completed latency', unit: 'ms', read: (result) => result.latencyMs.mean },
  { label: 'Maximum completed latency', unit: 'ms', read: (result) => result.latencyMs.max },
  ...serviceIds.flatMap(serviceMetrics),
];

function usesUniformService(config: ScenarioConfig): boolean {
  return config.modelVersion !== 1 && serviceIds.some((id) => config[id].duration.kind === 'discrete_uniform');
}

export function compareExperiments(baseline: ExperimentRun, latest: ExperimentRun) {
  const before = baseline.result;
  const after = latest.result;
  const differences = configDifferences(before.config, after.config);
  const reasons: string[] = [];
  if (baseline.runId === latest.runId) reasons.push('Run the simulation again to compare with this baseline.');
  if (!isCompleteExperimentResult(before) || !isCompleteExperimentResult(after)) {
    reasons.push('Both runs must finish naturally with no unfinished requests and a fully observed arrival window.');
  }
  if (before.engineVersion !== after.engineVersion) reasons.push('The engine versions differ.');
  if (before.config.modelVersion !== after.config.modelVersion) reasons.push('The model versions differ.');
  if (before.config.seed !== after.config.seed) reasons.push('The random seeds differ.');
  if (!Object.is(before.config.arrival.horizonMs, after.config.arrival.horizonMs)) reasons.push('The arrival windows differ.');
  if (differences.some(({ path }) => path.startsWith('arrival.') && path !== 'arrival.horizonMs')) reasons.push('The arrival workload settings differ.');
  if (reasons.length === 0 && before.offered !== after.offered) reasons.push('The offered request counts differ despite matching arrival settings.');

  return {
    differences,
    reasons,
    metrics: reasons.length === 0 ? experimentMetrics.map(({ label, unit, read }): ExperimentMetric => {
      const baseline = read(before);
      const latest = read(after);
      return { label, unit, baseline, latest, delta: latest === null || baseline === null ? null : latest - baseline };
    }) : [],
    changedServiceTiming: serviceIds.filter((id) => differences.some(({ path }) => path.startsWith(`${id}.duration`))).map((id) => serviceLabels[id]),
    stochasticService: usesUniformService(before.config) || usesUniformService(after.config),
    stochasticArrivals: [before.config, after.config].some((config) => config.modelVersion !== 1 && config.arrival.kind === 'quantized_exponential'),
  };
}
