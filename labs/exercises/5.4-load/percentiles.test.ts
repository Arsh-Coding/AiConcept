import { describe, expect, it } from 'vitest';
import { mergeStats, percentile, summarize } from '#impl/5.4-load/percentiles.ts';

/** Returns what `fn` throws. A stub's "Not implemented yet" error fails the test instead of passing it. */
function thrown(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('Not implemented yet')) throw error;
    return error;
  }
  throw new Error('Expected an error, but nothing was thrown');
}

const range = (from: number, to: number): number[] =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);
const repeat = (value: number, times: number): number[] => Array.from({ length: times }, () => value);

const SAMPLES = Object.freeze([15, 20, 35, 40, 50]);

describe('1. percentiles', () => {
  it('nearest rank answers with a sample that really happened', () => {
    expect(percentile(SAMPLES, 5, 'nearest-rank')).toBe(15);
    expect(percentile(SAMPLES, 30, 'nearest-rank')).toBe(20);
    expect(percentile(SAMPLES, 40, 'nearest-rank')).toBe(20);
    expect(percentile(SAMPLES, 50, 'nearest-rank')).toBe(35);
    expect(percentile(SAMPLES, 100, 'nearest-rank')).toBe(50);
    expect(percentile(SAMPLES, 0, 'nearest-rank'), 'p0 is the minimum').toBe(15);
  });

  it('linear interpolation matches k6 and NumPy', () => {
    expect(percentile(SAMPLES, 40, 'linear')).toBeCloseTo(29, 10);
    expect(percentile(SAMPLES, 50, 'linear')).toBe(35);
    expect(percentile(SAMPLES, 75, 'linear')).toBe(40);
    expect(percentile(SAMPLES, 90, 'linear')).toBeCloseTo(46, 10);
    expect(percentile(SAMPLES, 0, 'linear')).toBe(15);
    expect(percentile(SAMPLES, 100, 'linear')).toBe(50);
  });

  it('uses linear interpolation by default', () => {
    expect(percentile(SAMPLES, 40)).toBeCloseTo(29, 10);
  });

  it('accepts samples in any order and leaves the input array alone', () => {
    const unsorted = Object.freeze([50, 15, 40, 20, 35]);
    expect(percentile(unsorted, 40)).toBeCloseTo(29, 10);
    expect(percentile(unsorted, 50, 'nearest-rank')).toBe(35);
    expect(unsorted).toEqual([50, 15, 40, 20, 35]);
  });

  it('treats a single sample as every percentile', () => {
    for (const method of ['linear', 'nearest-rank'] as const) {
      expect(percentile([42], 0, method)).toBe(42);
      expect(percentile([42], 99, method)).toBe(42);
      expect(percentile([42], 100, method)).toBe(42);
    }
  });

  it('computes p99 of 1,000 samples with both definitions', () => {
    const samples = range(1, 1000);
    expect(percentile(samples, 99, 'nearest-rank')).toBe(990);
    expect(percentile(samples, 99, 'linear')).toBeCloseTo(990.01, 8);
  });

  it('multiplies before dividing, so integer ranks stay exact', () => {
    // 7 / 100 * 100 is 7.000000000000001: its ceiling would pick the 8th sample.
    expect(percentile(range(1, 100), 7, 'nearest-rank')).toBe(7);
  });

  it('throws RangeError for no samples, a non-finite sample or p outside 0-100', () => {
    expect(thrown(() => percentile([], 50))).toBeInstanceOf(RangeError);
    expect(thrown(() => percentile([1, Number.NaN], 50))).toBeInstanceOf(RangeError);
    expect(thrown(() => percentile([1, Number.POSITIVE_INFINITY], 50))).toBeInstanceOf(RangeError);
    expect(thrown(() => percentile([1, 2], -1))).toBeInstanceOf(RangeError);
    expect(thrown(() => percentile([1, 2], 100.5))).toBeInstanceOf(RangeError);
    expect(thrown(() => percentile([1, 2], Number.NaN))).toBeInstanceOf(RangeError);
  });
});

describe('1. summary', () => {
  it('summarizes the way k6 reports a Trend', () => {
    const summary = summarize(range(1, 100));
    expect(summary.count).toBe(100);
    expect(summary.min).toBe(1);
    expect(summary.max).toBe(100);
    expect(summary.mean).toBeCloseTo(50.5, 10);
    expect(summary.p50).toBeCloseTo(50.5, 10);
    expect(summary.p90).toBeCloseTo(90.1, 10);
    expect(summary.p95).toBeCloseTo(95.05, 10);
    expect(summary.p99).toBeCloseTo(99.01, 10);
  });

  it('shows why the mean misleads: no request took 218 ms', () => {
    const summary = summarize([...repeat(20, 90), ...repeat(2000, 10)]);
    expect(summary.mean).toBeCloseTo(218, 10);
    expect(summary.p50).toBe(20);
    expect(summary.p95).toBe(2000);
    expect(summary.p99).toBe(2000);
  });

  it('throws RangeError for no samples or a non-finite sample', () => {
    expect(thrown(() => summarize([]))).toBeInstanceOf(RangeError);
    expect(thrown(() => summarize([3, Number.NaN]))).toBeInstanceOf(RangeError);
  });
});

describe('1. merging results from several load generators', () => {
  it('merges count, min, max and the count-weighted mean exactly', () => {
    const merged = mergeStats([summarize([10, 20, 30]), summarize([5, 100])]);
    expect(merged.count).toBe(5);
    expect(merged.min).toBe(5);
    expect(merged.max).toBe(100);
    expect(merged.mean, 'weighted by count, not (20 + 52.5) / 2').toBeCloseTo(33, 10);
    expect(Object.keys(merged).sort(), 'percentiles are not mergeable').toEqual([
      'count',
      'max',
      'mean',
      'min',
    ]);
  });

  it('merges earlier merges the same way', () => {
    const a = summarize([1, 2, 3]);
    const b = summarize([10, 20]);
    const c = summarize([7]);
    const stepwise = mergeStats([mergeStats([a, b]), c]);
    const atOnce = mergeStats([a, b, c]);
    expect(stepwise.count).toBe(atOnce.count);
    expect(stepwise.min).toBe(atOnce.min);
    expect(stepwise.max).toBe(atOnce.max);
    expect(stepwise.mean).toBeCloseTo(atOnce.mean, 10);
    expect(atOnce.mean).toBeCloseTo(43 / 6, 10);
  });

  it('averaging p99s is wrong: only the raw samples give the combined p99', () => {
    const generatorA = repeat(20, 1000);
    const generatorB = [...repeat(20, 980), ...repeat(1000, 20)]; // 2% slow
    const p99A = summarize(generatorA).p99;
    const p99B = summarize(generatorB).p99;
    expect(p99A).toBe(20);
    expect(p99B).toBe(1000);

    const combined = percentile([...generatorA, ...generatorB], 99); // 1% slow overall
    expect(combined).toBeCloseTo(29.8, 8);
    expect(Math.abs((p99A + p99B) / 2 - combined), 'the average of the p99s').toBeGreaterThan(400);
    expect(
      Math.max(p99A, p99B) / combined,
      'the worst p99 is an upper bound, not the answer',
    ).toBeGreaterThan(30);
  });

  it('throws RangeError for an empty list', () => {
    expect(thrown(() => mergeStats([]))).toBeInstanceOf(RangeError);
  });
});
