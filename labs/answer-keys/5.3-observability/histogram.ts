/** Reference solution for lab 5.3-observability, exercise 3. */

export interface Histogram {
  readonly bounds: readonly number[];
  readonly counts: readonly number[];
  readonly count: number;
  readonly sum: number;
}

export function createHistogram(bounds: readonly number[]): Histogram {
  if (bounds.length === 0) throw new RangeError('A histogram needs at least one bucket bound');
  bounds.forEach((bound, index) => {
    const previous = bounds[index - 1];
    if (!Number.isFinite(bound) || (previous !== undefined && bound <= previous)) {
      throw new RangeError(`Bucket bounds must be finite and strictly increasing, got ${bounds.join(', ')}`);
    }
  });
  return { bounds: [...bounds], counts: new Array<number>(bounds.length + 1).fill(0), count: 0, sum: 0 };
}

export function record(histogram: Histogram, value: number): Histogram {
  if (!Number.isFinite(value)) throw new RangeError(`Cannot record ${value}`);
  // Upper bounds are inclusive; findIndex returns -1 for the +Inf bucket.
  const found = histogram.bounds.findIndex((bound) => value <= bound);
  const bucket = found === -1 ? histogram.bounds.length : found;
  return {
    bounds: histogram.bounds,
    counts: histogram.counts.map((count, index) => (index === bucket ? count + 1 : count)),
    count: histogram.count + 1,
    sum: histogram.sum + value,
  };
}

export function merge(a: Histogram, b: Histogram): Histogram {
  if (a.bounds.length !== b.bounds.length || a.bounds.some((bound, index) => bound !== b.bounds[index])) {
    throw new RangeError('Only histograms with the same bucket bounds can be merged');
  }
  return {
    bounds: a.bounds,
    counts: a.counts.map((count, index) => count + (b.counts[index] ?? 0)),
    count: a.count + b.count,
    sum: a.sum + b.sum,
  };
}

export function quantile(histogram: Histogram, q: number): number {
  if (Number.isNaN(q)) return Number.NaN;
  if (q < 0) return Number.NEGATIVE_INFINITY;
  if (q > 1) return Number.POSITIVE_INFINITY;
  if (histogram.count === 0) return Number.NaN;

  const rank = q * histogram.count;
  let cumulative = 0;
  for (const [index, bound] of histogram.bounds.entries()) {
    const inBucket = histogram.counts[index] ?? 0;
    if (cumulative + inBucket >= rank) {
      if (index === 0 && bound <= 0) return bound;
      const lower = index === 0 ? 0 : (histogram.bounds[index - 1] ?? 0);
      // The values in a bucket are assumed to be spread evenly between its bounds.
      return lower + (bound - lower) * ((rank - cumulative) / inBucket);
    }
    cumulative += inBucket;
  }
  // The rank lies in the +Inf bucket, which has no upper bound to interpolate towards.
  return histogram.bounds.at(-1) ?? Number.NaN;
}
