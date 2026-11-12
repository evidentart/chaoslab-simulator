export class SamplingLimitError extends Error {
  constructor() { super('Rejection sampling exceeded 32 words'); }
}

export class XorShift32 {
  private state: number;

  constructor(seed: number) {
    if (!Number.isInteger(seed) || seed < 1 || seed > 0xffff_ffff) throw new RangeError('Seed must be a nonzero uint32');
    this.state = seed >>> 0;
  }

  nextWord(): number {
    let x = this.state;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.state = x >>> 0;
    return this.state;
  }

  uniformInt(min: number, max: number): number {
    const range = max - min + 1;
    if (!Number.isSafeInteger(min) || !Number.isSafeInteger(max) || !Number.isSafeInteger(range) || range < 1 || range > 0x1_0000_0000) {
      throw new RangeError('Uniform integer range must contain 1 to 2^32 safe integers');
    }
    const limit = 0x1_0000_0000 - (0x1_0000_0000 % range);
    for (let attempt = 0; attempt < 32; attempt++) {
      const word = this.nextWord();
      if (word < limit) return min + (word % range);
    }
    throw new SamplingLimitError();
  }
}
