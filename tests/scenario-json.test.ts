import { describe, expect, it } from 'vitest';
import { scanScenarioJson } from '../src/application/scenario-json.js';

describe('scenario JSON scanner', () => {
  it('retains numeric tokens and decodes escaped names independently of their spelling', () => {
    const source = String.raw`{"conf\u0069g":{"model\u0056ersion":3,"text":"α 🐝 \" \\ \/ \b\f\n\r\t \ud83d\udc1d","values":[-0,1.0000000000000001,1E+2]}}`;
    const scan = scanScenarioJson(source);
    if (!scan.ok) throw new Error(JSON.stringify(scan));
    expect(JSON.parse(source).config.text).toBe('α 🐝 " \\ / \b\f\n\r\t 🐝');
    expect([...scan.rootMembers.keys()]).toEqual(['config']);
    expect(scan.modelVersion?.path).toEqual(['config', 'modelVersion']);
    expect(scan.numbers.map(({ path, start, end }) => [path, source.slice(start, end)])).toEqual([
      [['config', 'modelVersion'], '3'],
      [['config', 'values', 0], '-0'],
      [['config', 'values', 1], '1.0000000000000001'],
      [['config', 'values', 2], '1E+2'],
    ]);
  });

  it.each([
    String.raw`{"seed":1,"s\u0065ed":2}`,
    String.raw`{"a":{"\uD83D\uDC1D":1,"🐝":2}}`,
    String.raw`{"a":{"\n":1,"\u000a":2}}`,
    String.raw`{"a":{"\\":1,"\u005c":2}}`,
  ])('rejects duplicate decoded names in %s', (source) => {
    const result = scanScenarioJson(source);
    expect(result).toMatchObject({ ok: false, code: 'duplicate' });
    expect(scanScenarioJson(source)).toEqual(result);
  });

  it.each([
    String.raw`{"x":"\u000z"}`, String.raw`{"x":"\x41"}`, String.raw`{"x":"\v"}`,
    '{"x":"\\', '{"x":"\u0000"}', '{"x":01}', '{"x":+1}', '{"x":.1}', '{"x":1.}', '{"x":1e+}',
    '{"x":true,}', '{"x":[1,]}', '{"x":1} {}', '{"x" 1}', '{"x":undefined}', '{\u00a0}',
  ])('rejects malformed JSON %j', (source) => {
    expect(() => JSON.parse(source)).toThrow();
    expect(scanScenarioJson(source)).toMatchObject({ ok: false, code: 'syntax' });
  });

  it('enforces both structural boundaries and accepts separate objects with the same member names', () => {
    expect(scanScenarioJson('{"a":{"b":{"c":[{"x":1},{"x":2}]}}}').ok).toBe(true);
    expect(scanScenarioJson('{"a":{"b":{"c":[{"x":{}}]}}}')).toMatchObject({ ok: false, code: 'depth' });
    expect(scanScenarioJson('{"a":[0,1,2,3,4,5,6,7]}').ok).toBe(true);
    expect(scanScenarioJson('{"a":[0,1,2,3,4,5,6,7,8]}')).toMatchObject({ ok: false, code: 'array' });
    expect(scanScenarioJson('[]')).toEqual({ ok: false, code: 'root', offset: 0 });
  });
});
