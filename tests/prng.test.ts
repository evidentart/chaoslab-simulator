import { describe, expect, it } from 'vitest';
import { SamplingLimitError, XorShift32 } from '../src/simulation/prng.js';
import { createRandomStreams, deriveStreamSeed } from '../src/simulation/sampling.js';

describe('xorshift32', () => {
  it('matches the documented unsigned reference vector', () => {
    const random = new XorShift32(1);
    expect(Array.from({ length: 5 }, () => random.nextWord())).toEqual([
      270369, 67634689, 2647435461, 307599695, 2398689233,
    ]);
  });

  it('repeats by seed and maps a bounded inclusive integer range', () => {
    const a = new XorShift32(12_345);
    const b = new XorShift32(12_345);
    const samples = Array.from({ length: 100 }, () => a.uniformInt(3, 7));
    expect(samples).toEqual(Array.from({ length: 100 }, () => b.uniformInt(3, 7)));
    expect(samples.every((value) => value >= 3 && value <= 7)).toBe(true);
    expect(new XorShift32(9).uniformInt(4, 4)).toBe(4);
  });

  it('rejects zero seed and invalid integer ranges', () => {
    expect(() => new XorShift32(0)).toThrow(RangeError);
    expect(() => new XorShift32(1.5)).toThrow(RangeError);
    expect(() => new XorShift32(1).uniformInt(1, 0)).toThrow(RangeError);
    expect(() => new XorShift32(1).uniformInt(0, 0x1_0000_0000)).toThrow(RangeError);
  });
});

describe('M2 random streams', () => {
  it('pins the three derived seeds and independent word sequences', () => {
    expect([
      deriveStreamSeed(1, 0x9e3779b9),
      deriveStreamSeed(1, 0x243f6a88),
      deriveStreamSeed(1, 0xb7e15162),
    ]).toEqual([920564995, 4153841264, 192991645]);
    const streams = createRandomStreams(1);
    expect(Array.from({ length: 3 }, () => streams.arrival.nextWord())).toEqual([4020896444, 1346862338, 1124809937]);
    expect(Array.from({ length: 3 }, () => streams.api.nextWord())).toEqual([2387091292, 970516525, 3212186147]);
    expect(Array.from({ length: 3 }, () => streams.database.nextWord())).toEqual([668750276, 292839926, 873923891]);
    expect(() => deriveStreamSeed(0, 0x9e3779b9)).toThrow(RangeError);
    expect(() => deriveStreamSeed(1.5, 0x9e3779b9)).toThrow(RangeError);
  });

  it('bounds rejection attempts without returning a biased fallback', () => {
    const random = new XorShift32(1);
    let draws = 0;
    random.nextWord = () => { draws++; return 0xffff_ffff; };
    expect(() => random.uniformInt(2, 4)).toThrow(SamplingLimitError);
    expect(draws).toBe(32);
  });
});
