import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { decorrelatedJitter, fullJitter } from '#impl/4.5-outbox/backoff.ts';

const options = { baseMs: 1_000, maxMs: 60_000 };
const fixed = (value: number) => () => value;
const unit = fc.double({ min: 0, max: 1, maxExcluded: true, noNaN: true });

describe('4. backoff', () => {
  it('full jitter: random × min(max, base × 2^attempt), rounded down', () => {
    expect(fullJitter(0, options, fixed(0.5))).toBe(500);
    expect(fullJitter(1, options, fixed(0.5))).toBe(1_000);
    expect(fullJitter(3, options, fixed(0.25))).toBe(2_000);
    expect(fullJitter(2, options, fixed(0.3333))).toBe(1_333);
  });

  it('full jitter: capped at max, even for huge attempts', () => {
    expect(fullJitter(6, options, fixed(0.5))).toBe(30_000); // 64 000 is above the cap
    expect(fullJitter(1_100, options, fixed(0.5))).toBe(30_000); // 2^1100 is Infinity
    expect(fullJitter(1_100, options, fixed(0.999_999))).toBeLessThan(60_000);
  });

  it('full jitter: 0 when random() is 0, and always below the ceiling', async () => {
    expect(fullJitter(5, options, fixed(0))).toBe(0);
    await fc.assert(
      fc.property(fc.integer({ min: 0, max: 2_000 }), unit, (attempt, r) => {
        const delay = fullJitter(attempt, options, fixed(r));
        const ceiling = Math.min(options.maxMs, options.baseMs * 2 ** attempt);
        return Number.isInteger(delay) && delay >= 0 && delay < ceiling;
      }),
    );
  });

  it('full jitter: spreads delays over the whole range instead of one value', () => {
    const delays = [0, 0.2, 0.4, 0.6, 0.8, 0.99].map((r) => fullJitter(4, options, fixed(r)));
    expect(delays).toEqual([0, 3_200, 6_400, 9_600, 12_800, 15_840]);
  });

  it('decorrelated jitter: between base and 3 × the previous delay, capped at max', () => {
    expect(decorrelatedJitter(1_000, options, fixed(0))).toBe(1_000);
    expect(decorrelatedJitter(1_000, options, fixed(0.5))).toBe(2_000);
    expect(decorrelatedJitter(4_000, options, fixed(0.5))).toBe(6_500);
    expect(decorrelatedJitter(40_000, options, fixed(0.9))).toBe(60_000);
  });

  it('decorrelated jitter: a previous delay below base counts as base', () => {
    expect(decorrelatedJitter(0, options, fixed(0.5))).toBe(2_000);
    expect(decorrelatedJitter(10, options, fixed(0))).toBe(1_000);
  });

  it('decorrelated jitter: a sequence stays within [base, max]', async () => {
    expect(decorrelatedJitter(options.baseMs, options, fixed(0.999_999))).toBeLessThan(3_000);
    await fc.assert(
      fc.property(fc.array(unit, { minLength: 1, maxLength: 40 }), (draws) => {
        let previous = options.baseMs;
        for (const r of draws) {
          const next = decorrelatedJitter(previous, options, fixed(r));
          if (!Number.isInteger(next) || next < options.baseMs || next > options.maxMs) return false;
          if (next > Math.max(options.baseMs, 3 * previous)) return false;
          previous = next;
        }
        return true;
      }),
    );
  });

  it('rejects inputs that make no sense', () => {
    const random = fixed(0.5);
    expect(fullJitter(0, options, random), 'a valid call first').toBe(500);
    expect(() => fullJitter(-1, options, random)).toThrow(RangeError);
    expect(() => fullJitter(1.5, options, random)).toThrow(RangeError);
    expect(() => fullJitter(Number.NaN, options, random)).toThrow(RangeError);
    expect(() => fullJitter(1, { baseMs: 0, maxMs: 10 }, random)).toThrow(RangeError);
    expect(() => fullJitter(1, { baseMs: 2.5, maxMs: 10 }, random)).toThrow(RangeError);
    expect(() => fullJitter(1, { baseMs: 100, maxMs: 50 }, random)).toThrow(RangeError);
    expect(() => decorrelatedJitter(-5, options, random)).toThrow(RangeError);
    expect(() => decorrelatedJitter(Number.POSITIVE_INFINITY, options, random)).toThrow(RangeError);
    expect(() => decorrelatedJitter(1_000, { baseMs: 100, maxMs: 50 }, random)).toThrow(RangeError);
  });

  it('never calls Math.random', () => {
    const original = Math.random;
    Math.random = () => {
      throw new Error('Math.random was called: use the injected random');
    };
    try {
      fullJitter(3, options, fixed(0.5));
      decorrelatedJitter(2_000, options, fixed(0.5));
    } finally {
      Math.random = original;
    }
  });
});
