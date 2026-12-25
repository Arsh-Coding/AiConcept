/** Reference solution for lab 5.4, exercise 2. */
import { percentile } from './percentiles.ts';

export interface TailComparison {
  readonly recorded: number;
  readonly corrected: number;
  readonly syntheticSamples: number;
}

export function correctCoordinatedOmission(samples: readonly number[], expectedIntervalMs: number): number[] {
  if (!Number.isFinite(expectedIntervalMs) || expectedIntervalMs <= 0) {
    throw new RangeError(`The expected interval must be a positive number of ms, got ${expectedIntervalMs}`);
  }
  const corrected: number[] = [];
  for (const value of samples) {
    if (!Number.isFinite(value) || value < 0) throw new RangeError(`Not a latency: ${value}`);
    corrected.push(value);
    // The same loop as HdrHistogram's recordValueWithExpectedInterval: while the generator waited
    // `value` ms, the requests due every `expectedIntervalMs` would have waited a little less each.
    for (
      let missing = value - expectedIntervalMs;
      missing >= expectedIntervalMs;
      missing -= expectedIntervalMs
    ) {
      corrected.push(missing);
    }
  }
  return corrected;
}

export function compareTail(
  samples: readonly number[],
  expectedIntervalMs: number,
  p: number,
): TailComparison {
  const corrected = correctCoordinatedOmission(samples, expectedIntervalMs);
  return {
    recorded: percentile(samples, p),
    corrected: percentile(corrected, p),
    syntheticSamples: corrected.length - samples.length,
  };
}
