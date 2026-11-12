import { XorShift32 } from './prng.js';

const UINT32_RANGE = 0x1_0000_0000;

export function deriveStreamSeed(seed: number, salt: number): number {
  if (!Number.isInteger(seed) || seed < 1 || seed > 0xffff_ffff) throw new RangeError('Seed must be a nonzero uint32');
  if (!Number.isInteger(salt) || salt < 0 || salt > 0xffff_ffff) throw new RangeError('Stream salt must be a uint32');
  let x = (seed ^ salt) >>> 0;
  x ^= x >>> 16;
  x = Math.imul(x, 0x85ebca6b);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35);
  x ^= x >>> 16;
  return (x >>> 0) || 1;
}

export function createRandomStreams(seed: number): {
  readonly arrival: XorShift32;
  readonly api: XorShift32;
  readonly database: XorShift32;
} {
  return {
    arrival: new XorShift32(deriveStreamSeed(seed, 0x9e3779b9)),
    api: new XorShift32(deriveStreamSeed(seed, 0x243f6a88)),
    database: new XorShift32(deriveStreamSeed(seed, 0xb7e15162)),
  };
}

export function quantizedExponentialGap(random: XorShift32, ratePerSecond: number): number {
  if (!Number.isFinite(ratePerSecond) || ratePerSecond < 0.001 || ratePerSecond > 100) {
    throw new RangeError('Rate must be finite and between 0.001 and 100 requests/second');
  }
  const q = ratePerSecond / 1_000;
  const hazardPerMs = -Math.log1p(-q);
  const unit = (random.nextWord() + 0.5) / UINT32_RANGE;
  const gap = Math.ceil(-Math.log(unit) / hazardPerMs);
  if (!Number.isSafeInteger(gap) || gap < 1) throw new RangeError('Sampled gap is not a positive safe integer');
  return gap;
}
