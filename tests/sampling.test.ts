import { describe, expect, it } from 'vitest';
import { createRandomStreams, quantizedExponentialGap } from '../src/simulation/sampling.js';

describe('quantized exponential sampling', () => {
  it('pins the first seeded gaps and arrival timestamps', () => {
    const random = createRandomStreams(1).arrival;
    const gaps = Array.from({ length: 8 }, () => quantizedExponentialGap(random, 20));
    expect(gaps).toEqual([4, 58, 67, 17, 145, 8, 79, 47]);
    let atMs = -1;
    expect(gaps.map((gap) => (atMs += gap))).toEqual([3, 61, 128, 145, 290, 298, 377, 424]);
  });

  it('returns safe positive gaps at the rate limits and rejects invalid rates', () => {
    for (const rate of [0.001, 100]) {
      const random = createRandomStreams(7).arrival;
      for (let i = 0; i < 1_000; i++) {
        const gap = quantizedExponentialGap(random, rate);
        expect(Number.isSafeInteger(gap)).toBe(true);
        expect(gap).toBeGreaterThanOrEqual(1);
      }
    }
    for (const rate of [0, 0.0009, 100.001, Infinity, NaN]) {
      expect(() => quantizedExponentialGap(createRandomStreams(1).arrival, rate)).toThrow(RangeError);
    }
  });

  it('rounds a sub-millisecond sample up and keeps the longest finite draw safe', () => {
    const random = createRandomStreams(1).arrival;
    random.nextWord = () => 0xffff_ffff;
    expect(quantizedExponentialGap(random, 100)).toBe(1);
    random.nextWord = () => 0;
    expect(quantizedExponentialGap(random, 0.001)).toBe(22_873_846);
  });

  it('has means consistent with the stated discrete models for fixed seeded draws', () => {
    const count = 50_000;
    const rate = 20;
    const q = rate / 1_000;
    const gapRandom = createRandomStreams(27).arrival;
    let gapSum = 0;
    for (let i = 0; i < count; i++) gapSum += quantizedExponentialGap(gapRandom, rate);
    const gapVariance = (1 - q) / (q * q);
    expect(Math.abs(gapSum / count - 1 / q)).toBeLessThan(6 * Math.sqrt(gapVariance / count));

    const durationRandom = createRandomStreams(27).api;
    let durationSum = 0;
    for (let i = 0; i < count; i++) durationSum += durationRandom.uniformInt(2, 9);
    const durationVariance = (8 * 8 - 1) / 12;
    expect(Math.abs(durationSum / count - 5.5)).toBeLessThan(6 * Math.sqrt(durationVariance / count));
  });
});
