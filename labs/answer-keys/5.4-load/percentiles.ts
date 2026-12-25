/** Reference solution for lab 5.4, exercise 1. */
export type PercentileMethod = 'nearest-rank' | 'linear';

export interface MergeableStats {
  readonly count: number;
  readonly min: number;
  readonly max: number;
  readonly mean: number;
}

export interface Summary extends MergeableStats {
  readonly p50: number;
  readonly p90: number;
  readonly p95: number;
  readonly p99: number;
}

/** Validates and sorts a copy: the caller's array (maybe frozen, maybe shared) stays as it was. */
function sortedCopy(samples: readonly number[]): number[] {
  if (samples.length === 0) throw new RangeError('No samples');
  for (const sample of samples) {
    if (!Number.isFinite(sample)) throw new RangeError(`Not a finite sample: ${sample}`);
  }
  return [...samples].sort((a, b) => a - b);
}

function at(sorted: readonly number[], index: number): number {
  const value = sorted[index];
  if (value === undefined) throw new RangeError(`No sample at index ${index}`);
  return value;
}

function fromSorted(sorted: readonly number[], p: number, method: PercentileMethod): number {
  const n = sorted.length;
  if (method === 'nearest-rank') {
    // Multiplying first keeps p × n exact for integer inputs (7 / 100 * 100 is not 7).
    const rank = Math.max(1, Math.ceil((p * n) / 100));
    return at(sorted, rank - 1);
  }
  // k6's TrendSink.P: h = pct × (count - 1), then interpolate between the neighbors.
  const h = ((n - 1) * p) / 100;
  const lower = Math.floor(h);
  const below = at(sorted, lower);
  const above = at(sorted, Math.min(lower + 1, n - 1));
  return below + (h - lower) * (above - below);
}

export function percentile(
  samples: readonly number[],
  p: number,
  method: PercentileMethod = 'linear',
): number {
  // `!(p >= 0 && p <= 100)` is also true for NaN, which every comparison rejects.
  if (!(p >= 0 && p <= 100)) throw new RangeError(`p must be from 0 to 100, got ${p}`);
  return fromSorted(sortedCopy(samples), p, method);
}

export function summarize(samples: readonly number[]): Summary {
  const sorted = sortedCopy(samples); // sort once for all four percentiles
  const sum = sorted.reduce((total, sample) => total + sample, 0);
  return {
    count: sorted.length,
    min: at(sorted, 0),
    max: at(sorted, sorted.length - 1),
    mean: sum / sorted.length,
    p50: fromSorted(sorted, 50, 'linear'),
    p90: fromSorted(sorted, 90, 'linear'),
    p95: fromSorted(sorted, 95, 'linear'),
    p99: fromSorted(sorted, 99, 'linear'),
  };
}

export function mergeStats(parts: readonly MergeableStats[]): MergeableStats {
  if (parts.length === 0) throw new RangeError('Nothing to merge');
  let count = 0;
  let weightedSum = 0;
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (const part of parts) {
    count += part.count;
    // Each mean stands for `count` samples; averaging the means would weight a 10-sample
    // generator like a 10,000-sample one.
    weightedSum += part.mean * part.count;
    min = Math.min(min, part.min);
    max = Math.max(max, part.max);
  }
  // Percentiles are left out on purpose: no formula over p99s gives the combined p99.
  return { count, min, max, mean: weightedSum / count };
}
