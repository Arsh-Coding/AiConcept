/**
 * Exercise 1 (checkpoint 5.4): percentiles you can defend.
 *
 * A load test records thousands of latencies and the report shows a handful of numbers. The mean
 * hides the slow requests users remember, so reports quote percentiles: p99 is the latency that 1 in
 * 100 requests exceeds. Tools use different definitions, so know which one produced your number:
 * - nearest rank: sort ascending and take the sample at rank ceil(p × n / 100), counting from 1
 *   (the minimum for p = 0). Every answer is a latency that really happened.
 * - linear interpolation (what k6 reports for `p(95)`, and NumPy's default): h = (n - 1) × p / 100,
 *   then x[floor(h)] + (h - floor(h)) × (x[floor(h) + 1] - x[floor(h)]), indexing from 0.
 * Multiply before dividing: 7 / 100 × 100 is 7.000000000000001 in floating point, and its ceiling is 8.
 *
 * Percentiles don't merge. The p99 of two load generators' samples together isn't any average of
 * their two p99s; you need the raw samples (or histograms, checkpoint 5.3). Count, min, max and the
 * mean do merge exactly, if you weight each mean by its count.
 *
 * TODO: implement the three functions.
 * - `percentile(samples, p, method = 'linear')`: samples in any order. Don't sort or change the
 *   input array (sort a copy). A single sample is every percentile.
 * - `summarize(samples)`: count, min, max, mean and the linear p50, p90, p95 and p99.
 * - `mergeStats(parts)`: combines statistics from several generators (summaries or earlier merges)
 *   into the ones that merge exactly: count, min, max and the count-weighted mean. The result has
 *   only those four fields.
 * Both `percentile` and `summarize` throw RangeError when there are no samples, when a sample isn't
 * a finite number, or (for `percentile`) when p isn't a number from 0 to 100. `mergeStats` throws
 * RangeError for an empty list.
 *
 * Docs: https://grafana.com/docs/k6/latest/javascript-api/k6-metrics/trend/,
 * https://numpy.org/doc/stable/reference/generated/numpy.percentile.html
 */
import { todo } from '../../todo.ts';

export type PercentileMethod = 'nearest-rank' | 'linear';

/** The statistics that merge exactly across load generators. */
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

export function percentile(
  samples: readonly number[],
  p: number,
  method: PercentileMethod = 'linear',
): number {
  return todo('5.4', 'percentile', samples, p, method);
}

export function summarize(samples: readonly number[]): Summary {
  return todo('5.4', 'summarize', samples);
}

export function mergeStats(parts: readonly MergeableStats[]): MergeableStats {
  return todo('5.4', 'mergeStats', parts);
}
