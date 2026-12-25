/**
 * Exercise 2 (checkpoint 5.4): coordinated omission.
 *
 * A closed-loop load generator sends a request, waits for the answer, then sends the next. When
 * the server stalls for a second, the generator waits with it: it records one slow request where
 * users, who don't wait for each other, would have sent a hundred. The slow samples that would show
 * the stall are never recorded, and the p99 looks fine. Gil Tene named this coordinated omission.
 *
 * HdrHistogram corrects it while recording: `recordValueWithExpectedInterval(value, interval)`
 * records the value and, when it's longer than the expected interval between requests, also the
 * requests that should have been sent during the wait: value - interval, value - 2 × interval, and
 * so on while the value is at least the interval. The correction is only as good as the interval
 * you give it, so use the interval your generator was configured with.
 *
 * TODO: implement both functions.
 * - `correctCoordinatedOmission(samples, expectedIntervalMs)` returns a new array: each recorded
 *   value, followed by its synthetic values in decreasing order (35 with an interval of 10 gives
 *   35, 25, 15; 40 gives 40, 30, 20, 10; 19.5 gives only 19.5). Don't change the input.
 *   Throws RangeError when the interval isn't a positive finite number (HdrHistogram treats an
 *   interval of 0 or less as "no correction"; here it's a mistake) or a sample isn't a finite
 *   number of at least 0.
 * - `compareTail(samples, expectedIntervalMs, p)` returns the linear p-th percentile of the
 *   recording as it is (`recorded`) and after the correction (`corrected`), and how many synthetic
 *   samples the correction added. Use your `percentile` from exercise 1.
 *
 * Docs: https://hdrhistogram.github.io/HdrHistogram/JavaDoc/org/HdrHistogram/AbstractHistogram.html,
 * https://grafana.com/docs/k6/latest/using-k6/scenarios/concepts/open-vs-closed/
 */
import { todo } from '../../todo.ts';

export interface TailComparison {
  readonly recorded: number;
  readonly corrected: number;
  readonly syntheticSamples: number;
}

export function correctCoordinatedOmission(samples: readonly number[], expectedIntervalMs: number): number[] {
  return todo('5.4', 'correctCoordinatedOmission', samples, expectedIntervalMs);
}

export function compareTail(
  samples: readonly number[],
  expectedIntervalMs: number,
  p: number,
): TailComparison {
  return todo('5.4', 'compareTail', samples, expectedIntervalMs, p);
}
