type Path = readonly (string | number)[];
type Token = { readonly path: Path; readonly start: number; readonly end: number };
export type JsonScanError = 'syntax' | 'root' | 'depth' | 'array' | 'duplicate';
export type JsonScanResult =
  | { readonly ok: true; readonly rootMembers: ReadonlyMap<string, Token>; readonly modelVersion: Token | undefined; readonly numbers: readonly Token[] }
  | { readonly ok: false; readonly code: JsonScanError; readonly offset: number };

class InvalidJson extends Error {
  constructor(readonly code: JsonScanError, readonly offset: number) { super(code); }
}

/** Scan one size-checked scenario document without building objects or converting numbers. */
export function scanScenarioJson(source: string): JsonScanResult {
  const whitespace = /[\x20\t\r\n]*/y;
  const string = /"(?:[^"\\\x00-\x1f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"/y;
  const number = /-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/y;
  const literal = /true|false|null/y;
  const rootMembers = new Map<string, Token>();
  const numbers: Token[] = [];
  let modelVersion: Token | undefined;
  let offset = 0;

  const fail = (code: JsonScanError = 'syntax', at = offset): never => { throw new InvalidJson(code, at); };
  const read = (pattern: RegExp): string | undefined => {
    pattern.lastIndex = offset;
    const token = pattern.exec(source)?.[0];
    if (token !== undefined) offset = pattern.lastIndex;
    return token;
  };
  const skip = () => { read(whitespace); };
  const consume = (character: string): boolean => {
    if (source[offset] !== character) return false;
    offset++;
    return true;
  };
  const expect = (character: string) => { if (!consume(character)) fail(); };

  function object(path: Path, depth: number): void {
    const names = new Set<string>();
    skip();
    if (consume('}')) return;
    do {
      skip();
      const keyOffset = offset;
      const raw = read(string) ?? fail();
      const name: string = JSON.parse(raw);
      if (names.has(name)) fail('duplicate', keyOffset);
      names.add(name);
      skip();
      expect(':');
      const member = value([...path, name], depth);
      if (depth === 1) rootMembers.set(name, member);
      if (depth === 2 && path[0] === 'config' && name === 'modelVersion') modelVersion = member;
      skip();
    } while (consume(','));
    expect('}');
  }

  function array(path: Path, depth: number): void {
    skip();
    if (consume(']')) return;
    let index = 0;
    do {
      skip();
      if (index >= 8) fail('array');
      value([...path, index], depth);
      index++;
      skip();
    } while (consume(','));
    expect(']');
  }

  function value(path: Path, parentDepth: number): Token {
    skip();
    const start = offset;
    const next = source[offset];
    if (next === '{' || next === '[') {
      if (parentDepth >= 5) fail('depth');
      offset++;
      if (next === '{') object(path, parentDepth + 1);
      else array(path, parentDepth + 1);
    } else if (next === '"') {
      read(string) ?? fail();
    } else if (read(number) !== undefined) {
      numbers.push({ path, start, end: offset });
    } else {
      read(literal) ?? fail();
    }
    return { path, start, end: offset };
  }

  try {
    skip();
    if (source[offset] !== '{') fail('root');
    value([], 0);
    skip();
    if (offset !== source.length) fail();
    return { ok: true, rootMembers, modelVersion, numbers };
  } catch (error) {
    if (!(error instanceof InvalidJson)) throw error;
    return { ok: false, code: error.code, offset: error.offset };
  }
}
