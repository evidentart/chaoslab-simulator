import { BROWSER_LIMITS, browserScenarioSchema } from '../../application/browser-scenario.js';
import type { ScenarioV2Config, ScenarioV3Config } from '../../domain/config.js';

export type Preset = 'fixed' | 'stochastic' | 'surge';
export type ArrivalKind = 'fixed' | 'quantized_exponential' | 'phased';
export type DurationKind = 'fixed' | 'discrete_uniform';
export interface Draft {
  apiOutageEnabled: boolean;
  apiFailureAtMs: string;
  apiRecoveryAtMs: string;
  databaseOutageEnabled: boolean;
  databaseFailureAtMs: string;
  databaseRecoveryAtMs: string;
  seed: string;
  horizonMs: string;
  arrivalKind: ArrivalKind;
  gapMs: string;
  ratePerSecond: string;
  apiCapacity: string;
  apiQueueCapacity: string;
  apiDurationKind: DurationKind;
  apiDurationMs: string;
  apiMinMs: string;
  apiMaxMs: string;
  databaseCapacity: string;
  databaseQueueCapacity: string;
  databaseDurationKind: DurationKind;
  databaseDurationMs: string;
  databaseMinMs: string;
  databaseMaxMs: string;
}
export type NumericField = Exclude<keyof Draft, 'arrivalKind' | 'apiDurationKind' | 'databaseDurationKind' | 'apiOutageEnabled' | 'databaseOutageEnabled'>;
export interface FormError { readonly field: NumericField | 'arrival'; readonly message: string; readonly dependsOn?: NumericField }
export type FormResult = { readonly ok: true; readonly config: ScenarioV2Config | ScenarioV3Config } | { readonly ok: false; readonly errors: readonly FormError[] };

export const fieldLabels: Record<NumericField, string> = {
  apiFailureAtMs: 'API failure time', apiRecoveryAtMs: 'API recovery time',
  databaseFailureAtMs: 'Database failure time', databaseRecoveryAtMs: 'Database recovery time',
  seed: 'Random seed', horizonMs: 'Simulation horizon', gapMs: 'Arrival gap', ratePerSecond: 'Arrival rate',
  apiCapacity: 'API capacity', apiQueueCapacity: 'API queue size', apiDurationMs: 'API duration', apiMinMs: 'API minimum duration', apiMaxMs: 'API maximum duration',
  databaseCapacity: 'Database capacity', databaseQueueCapacity: 'Database queue size', databaseDurationMs: 'Database duration', databaseMinMs: 'Database minimum duration', databaseMaxMs: 'Database maximum duration',
};

/** Values correspond to examples/run.ts; fixed inputs are expressed in model version 2. */
export function presetDraft(preset: Preset): Draft {
  const noOutages = { apiOutageEnabled: false, apiFailureAtMs: '3', apiRecoveryAtMs: '6', databaseOutageEnabled: false, databaseFailureAtMs: '3', databaseRecoveryAtMs: '6' };
  if (preset === 'surge') return {
    ...noOutages,
    seed: '1', horizonMs: '10000', arrivalKind: 'phased', gapMs: '100', ratePerSecond: '20',
    apiCapacity: '2', apiQueueCapacity: '8', apiDurationKind: 'fixed', apiDurationMs: '8', apiMinMs: '2', apiMaxMs: '5',
    databaseCapacity: '1', databaseQueueCapacity: '12', databaseDurationKind: 'fixed', databaseDurationMs: '25', databaseMinMs: '3', databaseMaxMs: '7',
  };
  if (preset === 'fixed') return {
    ...noOutages,
    seed: '1', horizonMs: '10', arrivalKind: 'fixed', gapMs: '3', ratePerSecond: '20',
    apiCapacity: '1', apiQueueCapacity: '1', apiDurationKind: 'fixed', apiDurationMs: '2', apiMinMs: '2', apiMaxMs: '5',
    databaseCapacity: '1', databaseQueueCapacity: '1', databaseDurationKind: 'fixed', databaseDurationMs: '4', databaseMinMs: '3', databaseMaxMs: '7',
  };
  return {
    ...noOutages,
    seed: '1', horizonMs: '500', arrivalKind: 'quantized_exponential', gapMs: '3', ratePerSecond: '20',
    apiCapacity: '1', apiQueueCapacity: '2', apiDurationKind: 'discrete_uniform', apiDurationMs: '2', apiMinMs: '2', apiMaxMs: '5',
    databaseCapacity: '1', databaseQueueCapacity: '2', databaseDurationKind: 'discrete_uniform', databaseDurationMs: '4', databaseMinMs: '3', databaseMaxMs: '7',
  };
}

const paths: Record<string, NumericField | 'arrival'> = {
  'outages.api.failureAtMs': 'apiFailureAtMs', 'outages.api.recoveryAtMs': 'apiRecoveryAtMs',
  'outages.database.failureAtMs': 'databaseFailureAtMs', 'outages.database.recoveryAtMs': 'databaseRecoveryAtMs',
  seed: 'seed', 'arrival.horizonMs': 'horizonMs', 'arrival.gapMs': 'gapMs', 'arrival.ratePerSecond': 'ratePerSecond', arrival: 'arrival',
  'api.capacity': 'apiCapacity', 'api.queueCapacity': 'apiQueueCapacity', 'api.duration.durationMs': 'apiDurationMs', 'api.duration.minMs': 'apiMinMs', 'api.duration.maxMs': 'apiMaxMs',
  'database.capacity': 'databaseCapacity', 'database.queueCapacity': 'databaseQueueCapacity', 'database.duration.durationMs': 'databaseDurationMs', 'database.duration.minMs': 'databaseMinMs', 'database.duration.maxMs': 'databaseMaxMs',
};

export function parseDraft(draft: Draft): FormResult {
  const errors: FormError[] = [];
  const numeric = (field: NumericField): number => {
    const raw = draft[field].trim();
    if (raw === '') { errors.push({ field, message: 'Enter a value.' }); return NaN; }
    if (field !== 'ratePerSecond' && !/^[+-]?\d+$/.test(raw)) {
      errors.push({ field, message: 'Enter a whole number using digits.' }); return NaN;
    }
    const value = Number(raw);
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(raw) || !Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER) {
      errors.push({ field, message: 'Enter a finite number within the safe integer range.' }); return NaN;
    }
    return value === 0 ? 0 : value;
  };
  const horizon = numeric('horizonMs');
  if (draft.arrivalKind === 'phased' && Number.isFinite(horizon) && horizon < 5) {
    errors.push({ field: 'horizonMs', message: 'Traffic surge needs at least 5 ms for its five phases.' });
  }
  const arrival = draft.arrivalKind === 'phased'
    ? { kind: 'phased', horizonMs: horizon, phases: [100, 40, 10, 40, 100].map((gapMs, index) => ({ startMs: Math.floor(index * horizon / 5), gapMs })) }
    : draft.arrivalKind === 'fixed'
      ? { kind: 'fixed', horizonMs: horizon, gapMs: numeric('gapMs') }
      : { kind: 'quantized_exponential', horizonMs: horizon, ratePerSecond: numeric('ratePerSecond') };
  const duration = (service: 'api' | 'database') => {
    if (service === 'api') return draft.apiDurationKind === 'fixed'
      ? { kind: 'fixed', durationMs: numeric('apiDurationMs') }
      : { kind: 'discrete_uniform', minMs: numeric('apiMinMs'), maxMs: numeric('apiMaxMs') };
    return draft.databaseDurationKind === 'fixed'
      ? { kind: 'fixed', durationMs: numeric('databaseDurationMs') }
      : { kind: 'discrete_uniform', minMs: numeric('databaseMinMs'), maxMs: numeric('databaseMaxMs') };
  };
  const outages = {
    api: draft.apiOutageEnabled ? { failureAtMs: numeric('apiFailureAtMs'), recoveryAtMs: numeric('apiRecoveryAtMs') } : null,
    database: draft.databaseOutageEnabled ? { failureAtMs: numeric('databaseFailureAtMs'), recoveryAtMs: numeric('databaseRecoveryAtMs') } : null,
  };
  const input = {
    ...(draft.apiOutageEnabled || draft.databaseOutageEnabled ? { modelVersion: 3, outages } : { modelVersion: 2 }),
    seed: numeric('seed'), arrival,
    api: { capacity: numeric('apiCapacity'), queueCapacity: numeric('apiQueueCapacity'), duration: duration('api') },
    database: { capacity: numeric('databaseCapacity'), queueCapacity: numeric('databaseQueueCapacity'), duration: duration('database') },
    limits: { ...BROWSER_LIMITS },
  };
  if (errors.length > 0) return { ok: false, errors };
  const parsed = browserScenarioSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, errors: parsed.error.issues.map((issue) => {
      const path = issue.path.join('.');
      const field = paths[path] ?? 'arrival';
      const dependsOn = issue.code === 'custom' && path === 'api.duration.maxMs' ? 'apiMinMs'
        : issue.code === 'custom' && path === 'database.duration.maxMs' ? 'databaseMinMs'
          : issue.code === 'custom' && path === 'outages.api.recoveryAtMs' ? (issue.message === 'Recovery must be after failure' ? 'apiFailureAtMs' : 'horizonMs')
            : issue.code === 'custom' && path === 'outages.database.recoveryAtMs' ? (issue.message === 'Recovery must be after failure' ? 'databaseFailureAtMs' : 'horizonMs') : undefined;
      return dependsOn === undefined ? { field, message: issue.message } : { field, message: issue.message, dependsOn };
    }) };
  }
  if (parsed.data.modelVersion === 1) throw new Error('Expected version 2 or 3 scenario');
  return { ok: true, config: parsed.data };
}
