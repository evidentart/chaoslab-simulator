import { ENGINE_VERSION, type ScenarioConfig } from '../domain/config.js';
import { BROWSER_LIMITS, browserScenarioSchema } from './browser-scenario.js';
import { scanScenarioJson } from './scenario-json.js';

export const SCENARIO_FORMAT_VERSION = 1;
export const MAX_SCENARIO_FILE_BYTES = 16_384;
type ErrorCode = 'size' | 'encoding' | 'syntax' | 'structure' | 'version' | 'config' | 'export';
export type ScenarioFileError = { readonly ok: false; readonly code: ErrorCode; readonly message: string };
type FileResult<T> = { readonly ok: true; readonly value: T } | ScenarioFileError;

const failure = (code: ErrorCode, message: string): ScenarioFileError => ({ ok: false, code, message });
export const oversizedScenarioFile = () => failure('size', 'Scenario files can be at most 16,384 bytes.');

const knownKeys = new Set([
  'formatVersion', 'engineVersion', 'config', 'modelVersion', 'seed', 'arrival', 'api', 'database', 'outages', 'limits',
  'kind', 'horizonMs', 'gapMs', 'ratePerSecond', 'phases', 'startMs', 'capacity', 'queueCapacity', 'duration',
  'durationMs', 'minMs', 'maxMs', 'failureAtMs', 'recoveryAtMs', ...Object.keys(BROWSER_LIMITS),
]);

function fieldPath(path: readonly PropertyKey[]): string {
  let label = '';
  for (const part of path) {
    if (typeof part === 'number') label += `[${part}]`;
    else if (typeof part === 'string' && knownKeys.has(part)) label += label ? `.${part}` : part;
    else break;
  }
  return label;
}

function validateConfig(input: unknown): FileResult<ScenarioConfig> {
  const parsed = browserScenarioSchema.safeParse(input);
  if (parsed.success) return { ok: true, value: parsed.data };
  const issue = parsed.error.issues[0];
  const path = fieldPath(['config', ...(issue?.path ?? [])]);
  if (issue?.code === 'unrecognized_keys') return failure('config', `${path} contains an unexpected field.`);
  if (issue?.code === 'custom') {
    const key = issue.path[1];
    if (issue.path[0] === 'limits' && issue.message === 'Exceeds browser safety limit'
      && typeof key === 'string' && Object.hasOwn(BROWSER_LIMITS, key)) {
      return failure('config', `${path} exceeds the browser limit (${BROWSER_LIMITS[key as keyof typeof BROWSER_LIMITS].toLocaleString('en-US')}).`);
    }
    // These refinements emit only fixed text from the shared schemas.
    return failure('config', `${path} · ${issue.message}.`);
  }
  if (issue?.code === 'too_small' || issue?.code === 'too_big') {
    const bound = issue.code === 'too_small' ? issue.minimum : issue.maximum;
    return failure('config', `${path} must be ${issue.code === 'too_small' ? 'at least' : 'at most'} ${bound}.`);
  }
  return failure('config', `${path} is missing or has an invalid value.`);
}

const unsignedInteger = (token: string) => /^(?:0|[1-9][0-9]*)$/.test(token) && Number.isSafeInteger(Number(token));

export function decodeScenarioFile(bytes: Uint8Array): FileResult<ScenarioConfig> {
  if (bytes.byteLength > MAX_SCENARIO_FILE_BYTES) return oversizedScenarioFile();
  let source: string;
  try {
    source = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return failure('encoding', 'The scenario file must use valid UTF-8.');
  }
  const scan = scanScenarioJson(source);
  if (!scan.ok) {
    const reasons = {
      syntax: 'Malformed JSON', root: 'Expected one JSON object', depth: 'JSON exceeds five levels of nesting',
      array: 'JSON arrays can contain at most eight entries', duplicate: 'Duplicate JSON member name',
    };
    return failure(scan.code === 'syntax' ? 'syntax' : 'structure', `${reasons[scan.code]} at character ${scan.offset + 1}.`);
  }
  const format = scan.rootMembers.get('formatVersion');
  const engine = scan.rootMembers.get('engineVersion');
  if (!format || !engine || !scan.rootMembers.has('config') || scan.rootMembers.size !== 3) {
    return failure('structure', 'The scenario must contain exactly formatVersion, engineVersion, and config.');
  }
  const formatToken = source.slice(format.start, format.end);
  if (!unsignedInteger(formatToken)) return failure('structure', 'formatVersion must be a safe unsigned integer.');
  if (Number(formatToken) !== SCENARIO_FORMAT_VERSION) return failure('version', `Unsupported scenario format version. Expected ${SCENARIO_FORMAT_VERSION}.`);
  if (source[engine.start] !== '"' || JSON.parse(source.slice(engine.start, engine.end)) !== ENGINE_VERSION) {
    return failure('version', `Incompatible scenario engine version. Expected ${ENGINE_VERSION}.`);
  }
  const model = scan.modelVersion;
  const modelToken = model && source.slice(model.start, model.end);
  if (modelToken === undefined || !unsignedInteger(modelToken)) return failure('config', 'config.modelVersion must be a safe unsigned integer.');
  if (modelToken !== '1' && modelToken !== '2' && modelToken !== '3') {
    return failure('version', 'Unsupported scenario model version. Expected 1, 2, or 3.');
  }
  for (const token of scan.numbers) {
    const path = fieldPath(token.path);
    const raw = source.slice(token.start, token.end);
    if (token.path.length === 3 && path === 'config.arrival.ratePerSecond') {
      const rate = Number(raw);
      if (rate < 0.001 || rate > 100) return failure('config', `${path} must be between 0.001 and 100.`);
    } else if (!unsignedInteger(raw)) {
      return failure('config', `${path || 'This field'} requires a safe unsigned integer token.`);
    }
  }
  const document: { config: unknown } = JSON.parse(source);
  return validateConfig(document.config);
}

export function encodeScenarioFile(config: ScenarioConfig): FileResult<string> {
  const parsed = validateConfig(config);
  if (!parsed.ok) return parsed;
  let signedZero: string | undefined;
  const findSignedZero = (value: unknown, path: PropertyKey[]): void => {
    if (Object.is(value, -0)) signedZero ??= fieldPath(path);
    else if (Array.isArray(value)) value.forEach((entry, index) => findSignedZero(entry, [...path, index]));
    else if (value !== null && typeof value === 'object') {
      for (const [key, entry] of Object.entries(value)) findSignedZero(entry, [...path, key]);
    }
  };
  findSignedZero(parsed.value, ['config']);
  if (signedZero !== undefined) return failure('export', `${signedZero} contains signed zero, which scenario files cannot represent.`);

  const serialized = JSON.stringify({ formatVersion: SCENARIO_FORMAT_VERSION, engineVersion: ENGINE_VERSION, config: parsed.value }, null, 2) + '\n';
  const bytes = new TextEncoder().encode(serialized);
  if (bytes.byteLength > MAX_SCENARIO_FILE_BYTES) return failure('size', 'Export exceeds the 16,384-byte scenario file limit.');
  const roundTrip = decodeScenarioFile(bytes);
  if (!roundTrip.ok || JSON.stringify(roundTrip.value) !== JSON.stringify(parsed.value)) {
    return failure('export', 'This configuration cannot be exported without losing values.');
  }
  return { ok: true, value: serialized };
}
