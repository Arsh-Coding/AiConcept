/**
 * Exercise 3 (checkpoint 5.3): latency percentiles from a bucketed histogram.
 *
 * Services can't keep every request duration, so they count them into buckets and the backend
 * estimates percentiles from the counts. That's what `histogram_quantile(0.95, sum by (le)
 * (rate(http_server_request_duration_seconds_bucket[5m])))` does in Prometheus and Grafana. Two
 * consequences show up in interviews: the estimate is only as good as the bucket it falls in, and
 * histograms from many instances can be added up before estimating, while percentiles can't be
 * averaged.
 *
 * A histogram here is immutable: functions return a new one.
 * - `createHistogram(bounds)`: `bounds` are the upper bounds of the finite buckets, finite and
 *   strictly increasing, at least one; otherwise RangeError. `counts` has one entry per bound plus
 *   one more for values above the last bound (the `+Inf` bucket), all 0; `count` and `sum` are 0.
 * - `record(histogram, value)`: `value` goes into the first bucket whose bound is ≥ value (upper
 *   bounds are inclusive, like Prometheus `le`), or the `+Inf` bucket. Updates `count` and `sum`.
 *   A value that isn't a finite number throws RangeError.
 * - `merge(a, b)`: adds counts, `count` and `sum`. Different bounds throw RangeError.
 * - `quantile(histogram, q)` works like Prometheus `histogram_quantile` for classic histograms:
 *   NaN when q is NaN or the histogram is empty, -Infinity for q < 0, +Infinity for q > 1.
 *   Otherwise rank = q × count; take the first finite bucket whose cumulative count is ≥ rank.
 *   When there is none, the quantile lies in the `+Inf` bucket: return the last finite bound.
 *   When it's the first bucket and its bound is ≤ 0, return that bound. Otherwise interpolate
 *   linearly inside the bucket, assuming its values are spread evenly: lower bound (the previous
 *   bound, or 0 for the first bucket) + (upper − lower) × (rank − cumulative count before the
 *   bucket) / (count in the bucket).
 *
 * Docs: https://prometheus.io/docs/prometheus/latest/querying/functions/#histogram_quantile,
 * https://prometheus.io/docs/practices/histograms/,
 * https://opentelemetry.io/docs/specs/otel/metrics/data-model/#histogram
 */
import { todo } from '../../todo.ts';

export interface Histogram {
  readonly bounds: readonly number[];
  /** One count per bound, then the `+Inf` bucket. Not cumulative. */
  readonly counts: readonly number[];
  readonly count: number;
  readonly sum: number;
}

export function createHistogram(bounds: readonly number[]): Histogram {
  return todo('5.3', 'createHistogram', bounds);
}

export function record(histogram: Histogram, value: number): Histogram {
  return todo('5.3', 'record', histogram, value);
}

export function merge(a: Histogram, b: Histogram): Histogram {
  return todo('5.3', 'merge', a, b);
}

export function quantile(histogram: Histogram, q: number): number {
  return todo('5.3', 'quantile', histogram, q);
}
