import { describe, expect, it } from 'vitest';
import { BROWSER_LIMITS, browserScenarioSchema } from '../src/application/browser-scenario.js';
import { decodeScenarioFile, encodeScenarioFile, MAX_SCENARIO_FILE_BYTES } from '../src/application/scenario-file.js';
import { ENGINE_VERSION, scenarioSchema } from '../src/domain/config.js';
import { runScenario } from '../src/simulation/engine.js';
import { fixture, outageFixture, stochasticFixture } from './fixture.js';

const utf8 = new TextEncoder();
const envelope = (config: unknown) => JSON.stringify({ formatVersion: 1, engineVersion: ENGINE_VERSION, config });
const decode = (source: string) => decodeScenarioFile(utf8.encode(source));
const legacy = envelope(fixture());
const complex = outageFixture({
  seed: 4294967295,
  arrival: { kind: 'phased', horizonMs: 30, phases: Array.from({ length: 8 }, (_, index) => ({ startMs: index * 3, gapMs: index + 1 })) },
  outages: { api: { failureAtMs: 2, recoveryAtMs: 3 }, database: { failureAtMs: 20, recoveryAtMs: 32 } },
  limits: { ...BROWSER_LIMITS },
});

describe('scenario file codec', () => {
  it.each([
    fixture({ limits: { ...fixture().limits, maxRequests: 1 }, arrival: { horizonMs: 10, gapMs: 1 } }),
    stochasticFixture({ seed: 4294967295 }),
    complex,
    outageFixture({ outages: { api: null, database: null } }),
  ])('preserves model $modelVersion and seeded replay on round-trip and re-export', (config) => {
    const encoded = encodeScenarioFile(config);
    if (!encoded.ok) throw new Error(encoded.message);
    expect(utf8.encode(encoded.value).byteLength).toBeLessThanOrEqual(MAX_SCENARIO_FILE_BYTES);
    expect(encoded.value).toMatch(/^\{\n  "formatVersion": 1,\n  "engineVersion": "[^"]+",\n  "config": \{/);
    expect(encoded.value.endsWith('\n')).toBe(true);
    expect(encodeScenarioFile(config)).toEqual(encoded);
    const decoded = decode(encoded.value);
    if (!decoded.ok) throw new Error(decoded.message);
    expect(decoded.value).toStrictEqual(config);
    expect(encodeScenarioFile(decoded.value)).toEqual(encoded);
    expect(runScenario(decoded.value)).toStrictEqual(runScenario(config));
    if (config.limits.maxRequests === 1) expect(runScenario(decoded.value).stopReason).toBe('max_requests');
  });

  it('produces stable key order independent of input insertion order', () => {
    const { api, arrival, database, limits, modelVersion, outages, seed } = complex;
    const reordered = {
      outages, limits, modelVersion, seed, database, arrival,
      api: { duration: api.duration, queueCapacity: api.queueCapacity, capacity: api.capacity },
    };
    expect(encodeScenarioFile(reordered)).toEqual(encodeScenarioFile(complex));
  });

  it('checks actual UTF-8 byte size including whitespace and strictly rejects invalid encoding and BOM', () => {
    const padded = legacy.padEnd(MAX_SCENARIO_FILE_BYTES);
    expect(decode(padded).ok).toBe(true);
    expect(decode(padded + ' ')).toMatchObject({ code: 'size' });
    expect(decode(padded.slice(0, -1) + 'é')).toMatchObject({ code: 'size' });
    expect(decodeScenarioFile(Uint8Array.of(0x7b, 0xc3, 0x28, 0x7d))).toMatchObject({ code: 'encoding' });
    expect(decode('\ufeff' + legacy)).toMatchObject({ code: 'structure' });
    expect(decode(legacy.slice(0, -1) + ',}')).toMatchObject({ code: 'syntax' });
  });

  it.each(['0', '4294967296', '9007199254740992', '-0', '-1', '1e0', '1.0', '1.0000000000000001', '"1"', 'null'])(
    'rejects a seed spelled %s', (token) => {
      expect(decode(legacy.replace('"seed":1', `"seed":${token}`))).toMatchObject({ code: 'config', message: expect.stringContaining('config.seed') });
    },
  );

  it('rejects in-memory signed zero without changing representable zero', () => {
    const config = fixture({ arrival: { horizonMs: -0, gapMs: 1 } });
    expect(browserScenarioSchema.safeParse(config).success).toBe(true);
    expect(encodeScenarioFile(config)).toMatchObject({ code: 'export', message: expect.stringContaining('config.arrival.horizonMs') });
    expect(encodeScenarioFile(fixture({ arrival: { horizonMs: 0, gapMs: 1 } })).ok).toBe(true);
  });

  it('checks the envelope before invalid model and config fields and reports unsupported models separately', () => {
    expect(decode('{"formatVersion":2,"engineVersion":"old","config":{"modelVersion":4.0}}')).toMatchObject({ code: 'version', message: expect.stringContaining('format') });
    expect(decode('{"formatVersion":1,"engineVersion":"old","config":{"modelVersion":4.0}}')).toMatchObject({ code: 'version', message: expect.stringContaining('engine') });
    expect(decode(envelope({ modelVersion: 4 }))).toMatchObject({ code: 'version', message: expect.stringContaining('model') });
    expect(decode(envelope({ modelVersion: '1' }))).toMatchObject({ code: 'config' });
    expect(decode(legacy.replace('"formatVersion":1', '"formatVersion":1e0'))).toMatchObject({ code: 'structure' });
    expect(decode(legacy.replace('"formatVersion":1', '"formatVersion":1,"other":0'))).toMatchObject({ code: 'structure' });
    expect(decode(legacy.replace('"formatVersion":1,', ''))).toMatchObject({ code: 'structure' });
    expect(decode(String.raw`{"formatV\u0065rsion":1,"formatVersion":1,"engineVersion":"m3.0.0","config":{}}`)).toMatchObject({ code: 'structure', message: expect.stringContaining('Duplicate') });
    expect(decode(legacy.replace('"seed"', String.raw`"s\u0065ed"`)).ok).toBe(true);
  });

  it('allows exponent spelling for fractional rates alone and enforces finite binary64 bounds', () => {
    const source = envelope(stochasticFixture({ arrival: { kind: 'quantized_exponential', horizonMs: 500, ratePerSecond: 20.5 } }));
    for (const rate of ['2.05e1', '1e-3', '1e2']) expect(decode(source.replace('20.5', rate)).ok).toBe(true);
    for (const rate of ['1e9999', '100.0001', '9e-4', '"20.5"']) {
      expect(decode(source.replace('20.5', rate))).toMatchObject({ code: 'config', message: expect.stringContaining('config.arrival.ratePerSecond') });
    }
  });

  it.each(Object.entries(BROWSER_LIMITS))('shares the browser limit for %s', (key, max) => {
    expect(decode(envelope(fixture({ limits: { ...BROWSER_LIMITS, [key]: max } }))).ok).toBe(true);
    const tooHigh = fixture({ limits: { ...BROWSER_LIMITS, [key]: max + 1 } });
    expect(scenarioSchema.safeParse(tooHigh).success).toBe(true);
    expect(browserScenarioSchema.safeParse(tooHigh).success).toBe(false);
    expect(decode(envelope(tooHigh))).toMatchObject({ code: 'config', message: expect.stringContaining(`config.limits.${key} exceeds the browser limit`) });
    expect(encodeScenarioFile(tooHigh).ok).toBe(false);
  });

  it('matches shared validators on canonical configs and avoids echoing unknown or prototype-related properties', () => {
    const invalid: unknown[] = [
      { ...fixture(), seed: undefined },
      { ...complex, outages: { api: { failureAtMs: 5, recoveryAtMs: 5 }, database: null } },
      { ...complex, arrival: { kind: 'phased', horizonMs: 10, phases: [{ startMs: 1, gapMs: 1 }] } },
      { ...fixture(), arrival: { horizonMs: 100001, gapMs: 1 } },
      ...['__proto__', 'prototype', 'constructor', '<script>private</script>'].map((key) => ({
        ...fixture(), api: { ...fixture().api, [key]: { polluted: true } },
      })),
    ];
    for (const input of [fixture(), stochasticFixture(), complex, ...invalid]) {
      const materialized: unknown = JSON.parse(envelope(input)).config;
      const expected = browserScenarioSchema.safeParse(materialized);
      const decoded = decode(envelope(input));
      expect(decoded.ok).toBe(expected.success);
      if (expected.success) expect(decoded).toEqual({ ok: true, value: expected.data });
      if (!decoded.ok) expect(decoded.message).not.toMatch(/private|__proto__|prototype|constructor/);
    }
    expect(Object.getPrototypeOf({})).not.toHaveProperty('polluted');
  });
});
