import { describe, expect, it } from 'vitest';
import {
  createHistogram,
  merge,
  quantile,
  record,
  type Histogram,
} from '#impl/5.3-observability/histogram.ts';

/** Milliseconds, like a latency histogram with a handful of buckets. */
const BOUNDS = [10, 25, 50, 100, 250, 500, 1000, 2500];

function withValues(bounds: readonly number[], values: readonly number[]): Histogram {
  return values.reduce((histogram, value) => record(histogram, value), createHistogram(bounds));
}

function repeat(value: number, times: number): number[] {
  return Array.from({ length: times }, () => value);
}

function thrownBy(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('Not implemented yet')) throw error;
    return error;
  }
  return undefined;
}

/** Deterministic pseudo-random numbers (a linear congruential generator), so the data is the same every run. */
function lcg(seed: number): () => number {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

describe('3. recording', () => {
  it('starts empty with one more bucket than bounds', () => {
    expect(createHistogram([100, 200, 300])).toEqual({
      bounds: [100, 200, 300],
      counts: [0, 0, 0, 0],
      count: 0,
      sum: 0,
    });
  });

  it('puts values in the first bucket whose bound is at least the value', () => {
    const histogram = withValues([100, 200, 300], [0, 100, 100.5, 200, 299, 300, 301, 5000]);
    expect(histogram.counts).toEqual([2, 2, 2, 2]);
    expect(histogram.count).toBe(8);
    expect(histogram.sum).toBeCloseTo(6300.5, 6);
  });

  it('returns a new histogram and leaves the old one as it was', () => {
    const empty = createHistogram([100]);
    const one = record(empty, 50);
    expect(empty).toEqual({ bounds: [100], counts: [0, 0], count: 0, sum: 0 });
    expect(one).toEqual({ bounds: [100], counts: [1, 0], count: 1, sum: 50 });
  });

  it.each([[[]], [[100, 100]], [[200, 100]], [[1, Number.POSITIVE_INFINITY]], [[Number.NaN]]])(
    'rejects the bounds %j',
    (bounds) => {
      expect(thrownBy(() => createHistogram(bounds))).toBeInstanceOf(RangeError);
    },
  );

  it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
    'rejects recording %d',
    (value) => {
      expect(thrownBy(() => record(createHistogram([100]), value))).toBeInstanceOf(RangeError);
    },
  );
});

describe('3. quantile', () => {
  // Built inside each test, so a stub's error fails the tests instead of the whole file.
  const even = () => withValues([100, 200, 300], [...repeat(50, 10), ...repeat(150, 10), ...repeat(250, 10)]);

  it.each([
    [0.5, 150],
    [0.9, 270],
    [1, 300],
    [0.1, 30],
    [1 / 3, 100],
  ])('interpolates inside the bucket: q=%d gives %d', (q, expected) => {
    expect(quantile(even(), q)).toBeCloseTo(expected, 9);
  });

  it('assumes 0 as the lower bound of the first bucket', () => {
    expect(quantile(withValues([100, 200], repeat(80, 10)), 0.5)).toBeCloseTo(50, 9);
  });

  it('returns the first bound when it is not positive and the quantile falls there', () => {
    expect(quantile(withValues([0, 10], [...repeat(0, 5), ...repeat(5, 5)]), 0.25)).toBe(0);
  });

  it('returns the highest finite bound when the quantile is in the +Inf bucket', () => {
    expect(quantile(withValues([100, 200, 300], [10, ...repeat(9000, 9)]), 0.5)).toBe(300);
  });

  it('follows histogram_quantile for empty histograms and out-of-range q', () => {
    expect(quantile(createHistogram([100]), 0.5)).toBeNaN();
    expect(quantile(even(), Number.NaN)).toBeNaN();
    expect(quantile(even(), -0.01)).toBe(Number.NEGATIVE_INFINITY);
    expect(quantile(even(), 1.01)).toBe(Number.POSITIVE_INFINITY);
  });

  it('stays inside the bucket that holds the exact percentile', () => {
    const next = lcg(20300115);
    // Skewed latencies between about 7 and 240 ms, most of them around 40 ms.
    const samples = Array.from({ length: 10_000 }, () =>
      Math.round(40 * Math.exp(1.2 * (next() + next() + next() - 1.5))),
    );
    const histogram = withValues(BOUNDS, samples);
    const sorted = [...samples].sort((a, b) => a - b);
    for (const q of [0.5, 0.9, 0.95, 0.99]) {
      const exact = sorted[Math.ceil(q * sorted.length) - 1] ?? Number.NaN; // nearest rank
      const upper = BOUNDS.find((bound) => exact <= bound) ?? Number.POSITIVE_INFINITY;
      const lower = [...BOUNDS].reverse().find((bound) => bound < exact) ?? 0;
      const estimate = quantile(histogram, q);
      expect(estimate, `p${q * 100}: exact ${exact}`).toBeGreaterThanOrEqual(lower);
      expect(estimate, `p${q * 100}: exact ${exact}`).toBeLessThanOrEqual(upper);
    }
  });
});

describe('3. merging', () => {
  it('adds counts, count and sum', () => {
    const a = withValues([100, 200], [10, 150, 500]);
    const b = withValues([100, 200], [20, 30]);
    expect(merge(a, b)).toEqual({ bounds: [100, 200], counts: [3, 1, 1], count: 5, sum: 710 });
    expect(merge(b, a)).toEqual(merge(a, b));
  });

  it('refuses histograms with different bounds', () => {
    expect(thrownBy(() => merge(createHistogram([100, 200]), createHistogram([100, 250])))).toBeInstanceOf(
      RangeError,
    );
    expect(thrownBy(() => merge(createHistogram([100]), createHistogram([100, 200])))).toBeInstanceOf(
      RangeError,
    );
  });

  it('shows why averaging the p95 of each instance is wrong', () => {
    // Instance A serves 1,000 fast requests; instance B serves 100 slow ones (a cold cache).
    const a = withValues(BOUNDS, [...repeat(15, 960), ...repeat(60, 40)]);
    const b = withValues(BOUNDS, repeat(900, 100));
    const pA = quantile(a, 0.95);
    const pB = quantile(b, 0.95);
    expect(pA).toBeCloseTo(10 + 15 * (950 / 960), 9);
    expect(pB).toBeCloseTo(975, 9);

    // 100 of 1,100 requests (9%) took 900 ms, so the real p95 is a slow request.
    const fleet = quantile(merge(a, b), 0.95);
    expect(fleet).toBeCloseTo(725, 9);
    const average = (pA + pB) / 2;
    const weighted = (pA * a.count + pB * b.count) / (a.count + b.count);
    expect(fleet - average).toBeGreaterThan(200);
    expect(fleet - weighted).toBeGreaterThan(500);
  });
});
