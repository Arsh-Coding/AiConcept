import { describe, expect, it } from 'vitest';
import {
  closedLoopRate,
  inFlight,
  maxRateFor,
  mm1,
  poolThroughput,
  vusNeeded,
} from '#impl/5.4-load/capacity.ts';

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

describe("3. Little's Law", () => {
  it('turns a rate and a latency into requests in flight', () => {
    expect(inFlight(500, 200)).toBeCloseTo(100, 10);
    expect(inFlight(50, 2_000), 'a slow dependency at a modest rate').toBeCloseTo(100, 10);
    expect(inFlight(0, 200)).toBe(0);
  });

  it('gives the throughput of a closed test: VUs / (response time + think time)', () => {
    expect(closedLoopRate(1_000, 200, 1_000)).toBeCloseTo(833.333, 3);
    expect(closedLoopRate(100, 50, 0)).toBeCloseTo(2_000, 10);
    // The same VUs against a server that slowed down to 2 s: the test backs off.
    expect(closedLoopRate(1_000, 2_000, 1_000)).toBeCloseTo(333.333, 3);
  });

  it('gives the VUs a closed test needs for a rate, rounded up', () => {
    expect(vusNeeded(500, 200, 3_000)).toBe(1_600);
    expect(vusNeeded(333, 100, 0)).toBe(34);
    expect(vusNeeded(300, 100, 0), 'multiply before dividing').toBe(30);
    expect(vusNeeded(0, 100, 0)).toBe(0);
  });

  it('caps a pool at poolSize / hold time', () => {
    expect(poolThroughput(10, 20)).toBeCloseTo(500, 10);
    // A FakePay call inside a transaction holds the connection for 2 s: 5 orders per second.
    expect(poolThroughput(10, 2_000)).toBeCloseTo(5, 10);
  });

  it('throws RangeError for impossible inputs', () => {
    expect(thrown(() => inFlight(-1, 200))).toBeInstanceOf(RangeError);
    expect(thrown(() => inFlight(Number.NaN, 200))).toBeInstanceOf(RangeError);
    expect(thrown(() => closedLoopRate(10, 0, 0))).toBeInstanceOf(RangeError);
    expect(thrown(() => vusNeeded(100, -5, 0))).toBeInstanceOf(RangeError);
    expect(thrown(() => poolThroughput(0, 20))).toBeInstanceOf(RangeError);
    expect(thrown(() => poolThroughput(2.5, 20))).toBeInstanceOf(RangeError);
    expect(thrown(() => poolThroughput(10, 0))).toBeInstanceOf(RangeError);
  });
});

describe('3. M/M/1 latency and utilization', () => {
  it('doubles the service time at 50% utilization', () => {
    const estimate = mm1(10, 50);
    expect(estimate.utilization).toBeCloseTo(0.5, 10);
    expect(estimate.meanLatencyMs).toBeCloseTo(20, 10);
    expect(estimate.percentileLatencyMs).toBeCloseTo(20 * Math.log(100), 8);
    expect(estimate.meanInSystem).toBeCloseTo(1, 10);
  });

  it('climbs sharply as utilization approaches 1', () => {
    expect(mm1(10, 90).meanLatencyMs).toBeCloseTo(100, 8);
    expect(mm1(10, 90).meanInSystem).toBeCloseTo(9, 8);
    expect(mm1(10, 99).meanLatencyMs).toBeCloseTo(1_000, 6);
    expect(mm1(10, 99).percentileLatencyMs).toBeCloseTo(4_605.17, 1);
  });

  it('returns the service time itself on an idle server', () => {
    const estimate = mm1(10, 0);
    expect(estimate.utilization).toBe(0);
    expect(estimate.meanLatencyMs).toBeCloseTo(10, 10);
    expect(estimate.meanInSystem).toBe(0);
  });

  it('uses the requested percentile', () => {
    expect(mm1(10, 50, 50).percentileLatencyMs).toBeCloseTo(20 * Math.log(2), 8);
    expect(mm1(10, 50, 99.9).percentileLatencyMs).toBeCloseTo(20 * Math.log(1_000), 6);
  });

  it('reports an unstable queue as Infinity', () => {
    for (const rate of [100, 150]) {
      const estimate = mm1(10, rate);
      expect(estimate.utilization).toBeCloseTo(rate / 100, 10);
      expect(estimate.meanLatencyMs).toBe(Number.POSITIVE_INFINITY);
      expect(estimate.percentileLatencyMs).toBe(Number.POSITIVE_INFINITY);
      expect(estimate.meanInSystem).toBe(Number.POSITIVE_INFINITY);
    }
  });

  it('never gets faster as the rate grows', () => {
    let previous = 0;
    for (let rate = 0; rate < 100; rate += 7) {
      const latency = mm1(10, rate).meanLatencyMs;
      expect(latency).toBeGreaterThan(previous);
      previous = latency;
    }
  });

  it('throws RangeError for a service time that is not positive or a percentile outside (0, 100)', () => {
    expect(thrown(() => mm1(0, 10))).toBeInstanceOf(RangeError);
    expect(thrown(() => mm1(10, -1))).toBeInstanceOf(RangeError);
    expect(thrown(() => mm1(10, 10, 0))).toBeInstanceOf(RangeError);
    expect(thrown(() => mm1(10, 10, 100))).toBeInstanceOf(RangeError);
  });
});

describe('3. the highest rate that meets a latency target', () => {
  it('finds the rate where the p99 reaches the target', () => {
    const rate = maxRateFor(10, 100);
    expect(rate).toBeCloseTo(100 * (1 - Math.log(100) / 10), 3);
    expect(mm1(10, rate).percentileLatencyMs).toBeCloseTo(100, 3);
    expect(mm1(10, rate * 1.01).percentileLatencyMs).toBeGreaterThan(100);
  });

  it('allows more load for a looser percentile', () => {
    expect(maxRateFor(10, 100, 50)).toBeCloseTo(100 * (1 - Math.log(2) / 10), 3);
    expect(maxRateFor(10, 100, 50)).toBeGreaterThan(maxRateFor(10, 100, 99));
  });

  it('returns 0 when even an idle server misses the target', () => {
    // An idle server's p99 is 10 ms × ln(100), about 46 ms.
    expect(maxRateFor(10, 40)).toBe(0);
  });

  it('throws RangeError for a target or service time that is not positive', () => {
    expect(thrown(() => maxRateFor(10, 0))).toBeInstanceOf(RangeError);
    expect(thrown(() => maxRateFor(0, 100))).toBeInstanceOf(RangeError);
  });
});
