import { describe, expect, it } from 'vitest';
import { BROWSER_LIMITS, browserScenarioSchema } from '../src/application/worker-protocol.js';
import { parseDraft, presetDraft } from '../src/features/simulation/form.js';
import { runScenario } from '../src/simulation/engine.js';
import { fixture } from './fixture.js';

describe('simulation form', () => {
  it('treats a typed signed zero as logical zero in the submitted configuration', () => {
    const parsed = parseDraft({ ...presetDraft('fixed'), horizonMs: '-0', apiQueueCapacity: '-0' });
    if (!parsed.ok) throw new Error('Expected valid zero values');
    expect(parsed.config.arrival.horizonMs).toBe(0);
    expect(parsed.config.api.queueCapacity).toBe(0);
  });
  it('submits version 3 only when enabled and ignores disabled outage text', () => {
    const disabled = parseDraft({ ...presetDraft('fixed'), apiFailureAtMs: '', databaseRecoveryAtMs: 'invalid' });
    expect(disabled.ok && disabled.config.modelVersion).toBe(2);
    const enabled = parseDraft({ ...presetDraft('fixed'), databaseOutageEnabled: true });
    expect(enabled.ok && enabled.config.modelVersion === 3 && enabled.config.outages).toEqual({ api: null, database: { failureAtMs: 3, recoveryAtMs: 6 } });
    for (const preset of ['fixed', 'stochastic', 'surge'] as const) {
      expect(presetDraft(preset).apiOutageEnabled).toBe(false);
      expect(presetDraft(preset).databaseOutageEnabled).toBe(false);
    }
  });

  it('associates interval and cutoff validation with the recovery field', () => {
    for (const [failure, recovery, message] of [['3', '3', 'Recovery must be after failure'], ['3', '10011', 'Recovery must be within the horizon plus drain limit']]) {
      const parsed = parseDraft({ ...presetDraft('fixed'), databaseOutageEnabled: true, databaseFailureAtMs: failure ?? '', databaseRecoveryAtMs: recovery ?? '' });
      expect(parsed.ok).toBe(false);
      if (!parsed.ok) expect(parsed.errors).toContainEqual(expect.objectContaining({ field: 'databaseRecoveryAtMs', message }));
    }
    const blank = parseDraft({ ...presetDraft('fixed'), apiOutageEnabled: true, apiFailureAtMs: '' });
    if (blank.ok) throw new Error('Expected validation error');
    expect(blank.errors).toContainEqual({ field: 'apiFailureAtMs', message: 'Enter a value.' });
  });
  it.each(['fixed', 'stochastic', 'surge'] as const)('produces a valid %s preset with the browser limits', (preset) => {
    const parsed = parseDraft(presetDraft(preset));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) throw new Error('Invalid preset');
    expect(browserScenarioSchema.safeParse(parsed.config).success).toBe(true);
    expect(parsed.config.limits).toEqual(BROWSER_LIMITS);
    expect(runScenario(parsed.config).status).toBe('complete');
  });

  it('uses the same simulated fixed model as the original version 1 example', () => {
    const parsed = parseDraft(presetDraft('fixed'));
    if (!parsed.ok) throw new Error('Invalid preset');
    const legacy = fixture({
      arrival: { horizonMs: 10, gapMs: 3 }, api: { capacity: 1, queueCapacity: 1, durationMs: 2 },
      database: { capacity: 1, queueCapacity: 1, durationMs: 4 }, limits: { ...BROWSER_LIMITS },
    });
    const { config: _legacyConfig, ...legacyResult } = runScenario(legacy);
    const { config: _newConfig, ...newResult } = runScenario(parsed.config);
    expect(newResult).toEqual(legacyResult);
  });

  it.each(['', ' ', 'NaN', 'Infinity', '0x10', '9007199254740992'])('rejects invalid or unsafe numeric text %j', (value) => {
    const parsed = parseDraft({ ...presetDraft('fixed'), seed: value });
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.errors.some((error) => error.field === 'seed')).toBe(true);
  });

  it('uses domain validation for integer, rate, distribution and cohort boundaries', () => {
    for (const [draft, field] of [
      [{ ...presetDraft('fixed'), apiCapacity: '1.5' }, 'apiCapacity'],
      [{ ...presetDraft('fixed'), databaseQueueCapacity: '-1' }, 'databaseQueueCapacity'],
      [{ ...presetDraft('stochastic'), ratePerSecond: '101' }, 'ratePerSecond'],
      [{ ...presetDraft('stochastic'), apiMinMs: '5', apiMaxMs: '5' }, 'apiMaxMs'],
      [{ ...presetDraft('fixed'), horizonMs: '1000000000', gapMs: '1' }, 'arrival'],
    ] as const) {
      const parsed = parseDraft(draft);
      expect(parsed.ok).toBe(false);
      if (!parsed.ok) expect(parsed.errors.some((error) => error.field === field)).toBe(true);
    }
  });

  it.each(['1.0000000000000001', '1e-400', '1.5', '1e2'])('rejects non-integer text for integer fields without rounding: %s', (value) => {
    const parsed = parseDraft({ ...presetDraft('fixed'), horizonMs: value });
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.errors).toContainEqual({ field: 'horizonMs', message: 'Enter a whole number using digits.' });
  });

  it('parses decimal rates and ignores inactive fields', () => {
    const draft = { ...presetDraft('stochastic'), ratePerSecond: '0.125', gapMs: '', apiDurationMs: '' };
    const parsed = parseDraft(draft);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.config.arrival).toMatchObject({ kind: 'quantized_exponential', ratePerSecond: 0.125 });
  });

  it('scales surge phase starts with the horizon and rejects windows too short for five phases', () => {
    const parsed = parseDraft({ ...presetDraft('surge'), horizonMs: '101', gapMs: '', ratePerSecond: '' });
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.config.arrival).toEqual({ kind: 'phased', horizonMs: 101, phases: [
      { startMs: 0, gapMs: 100 }, { startMs: 20, gapMs: 40 }, { startMs: 40, gapMs: 10 }, { startMs: 60, gapMs: 40 }, { startMs: 80, gapMs: 100 },
    ] });
    const short = parseDraft({ ...presetDraft('surge'), horizonMs: '4' });
    expect(short.ok).toBe(false);
    if (!short.ok) expect(short.errors.some((e) => e.field === 'horizonMs')).toBe(true);
  });
});
