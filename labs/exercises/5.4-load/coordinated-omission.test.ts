import { describe, expect, it } from 'vitest';
import { compareTail, correctCoordinatedOmission } from '#impl/5.4-load/coordinated-omission.ts';
import { percentile } from '#impl/5.4-load/percentiles.ts';
import { closedLoop, openLoop } from './simulate.ts';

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

const ascending = (values: readonly number[]): number[] => [...values].sort((a, b) => a - b);

// 1 ms answers, except that everything sent between 1 s and 2 s waits until 2 s.
const SERVER = { serviceMs: 1, stallStartMs: 1_000, stallEndMs: 2_000 };
const RUN = { intervalMs: 10, durationMs: 3_000 };

describe('2. coordinated omission correction', () => {
  it('records values at or below the expected interval as they are', () => {
    expect(correctCoordinatedOmission([1, 5, 10], 10)).toEqual([1, 5, 10]);
  });

  it('adds the requests a waiting generator never sent, as HdrHistogram does', () => {
    expect(correctCoordinatedOmission([35], 10)).toEqual([35, 25, 15]);
    expect(correctCoordinatedOmission([40], 10), 'down to the interval itself').toEqual([40, 30, 20, 10]);
    expect(correctCoordinatedOmission([19.5], 10), '9.5 is below the interval').toEqual([19.5]);
  });

  it('follows each recorded value with its synthetic values, in recording order', () => {
    expect(correctCoordinatedOmission([3, 25, 4, 31], 10)).toEqual([3, 25, 15, 4, 31, 21, 11]);
  });

  it('leaves the input array alone', () => {
    const samples = Object.freeze([2, 50, 3]);
    expect(correctCoordinatedOmission(samples, 20)).toEqual([2, 50, 30, 3]);
    expect(samples).toEqual([2, 50, 3]);
  });

  it('throws RangeError for an interval that is not positive and finite, or an invalid sample', () => {
    expect(thrown(() => correctCoordinatedOmission([5], 0))).toBeInstanceOf(RangeError);
    expect(thrown(() => correctCoordinatedOmission([5], -10))).toBeInstanceOf(RangeError);
    expect(thrown(() => correctCoordinatedOmission([5], Number.NaN))).toBeInstanceOf(RangeError);
    expect(thrown(() => correctCoordinatedOmission([5], Number.POSITIVE_INFINITY))).toBeInstanceOf(
      RangeError,
    );
    expect(thrown(() => correctCoordinatedOmission([5, -1], 10))).toBeInstanceOf(RangeError);
    expect(thrown(() => correctCoordinatedOmission([5, Number.NaN], 10))).toBeInstanceOf(RangeError);
  });
});

describe('2. the tail before and after a one-second stall', () => {
  const closed = closedLoop(SERVER, RUN);
  const open = openLoop(SERVER, RUN);

  it('(provided simulation) the closed loop recorded one slow request where users sent a hundred', () => {
    expect(closed).toHaveLength(201);
    expect(closed.filter((latency) => latency > 1)).toEqual([1_001]);
    expect(open).toHaveLength(300);
    expect(open.filter((latency) => latency > 1)).toHaveLength(100);
  });

  it('the closed-loop recording hides the stall at p99', () => {
    const tail = compareTail(closed, RUN.intervalMs, 99);
    expect(tail.recorded).toBe(1);
  });

  it('the corrected recording matches what an open-loop generator measured', () => {
    expect(ascending(correctCoordinatedOmission(closed, RUN.intervalMs))).toEqual(ascending(open));

    const tail = compareTail(closed, RUN.intervalMs, 99);
    expect(tail.syntheticSamples).toBe(99);
    expect(tail.corrected).toBeCloseTo(971.1, 8);
    expect(tail.corrected).toBeCloseTo(percentile(open, 99), 8);
  });

  it('is only as good as the interval you give it', () => {
    // Claiming requests were due every 1 ms invents 1,000 slow requests instead of 99.
    const tail = compareTail(closed, 1, 50);
    expect(tail.syntheticSamples).toBe(1_000);
    expect(tail.recorded).toBe(1);
    expect(tail.corrected).toBe(401);
    expect(percentile(open, 50), 'what users saw at the median').toBe(1);
  });

  it('changes nothing when no answer took longer than the interval', () => {
    const steady = [3, 4, 5, 2, 3, 9];
    const tail = compareTail(steady, 10, 99);
    expect(tail.syntheticSamples).toBe(0);
    expect(tail.corrected).toBe(tail.recorded);
  });
});
