/**
 * Exercise 3 (checkpoint 5.4): capacity math you can do at a whiteboard.
 *
 * Little's Law holds for any stable system, whatever the distributions: the average number of
 * requests in the system (L) equals the arrival rate (λ) times the average time each spends in it
 * (W). It answers the questions a load test raises: how many requests are in flight, how many VUs a
 * closed test needs, how many orders a pool of connections can carry. Queueing theory adds how
 * latency grows with utilization. In an M/M/1 queue (random arrivals, one server, random service
 * times) with mean service time S and utilization ρ = λ × S, the mean time in the system is
 * W = S / (1 - ρ), and that time is exponentially distributed, so its p-th percentile is
 * W × ln(100 / (100 - p)). Real servers aren't M/M/1, but the shape is the lesson: latency explodes
 * as utilization approaches 1.
 *
 * Units: rates per second, times in milliseconds. Every input must be a finite number of at least 0
 * (and greater than 0 where noted); otherwise the function throws RangeError.
 *
 * TODO: implement the functions.
 * - `inFlight(ratePerSecond, latencyMs)`: L = λ × W.
 * - `closedLoopRate(vus, responseTimeMs, thinkTimeMs)`: the requests per second a closed test
 *   produces when each VU waits for the response, then thinks: vus / (R + Z). R + Z must be > 0.
 * - `vusNeeded(ratePerSecond, responseTimeMs, thinkTimeMs)`: the VUs that produce that rate, rounded
 *   up to a whole VU. Compute rate × (R + Z) / 1000 in that order: 300 × (100 / 1000) is
 *   30.000000000000004, and its ceiling is 31.
 * - `poolThroughput(poolSize, holdTimeMs)`: the most operations per second a pool serves when each
 *   operation holds a connection for holdTimeMs. poolSize: an integer of at least 1; holdTimeMs > 0.
 * - `mm1(serviceTimeMs, ratePerSecond, percentile = 99)`: the utilization, the mean latency, the
 *   percentile latency and the mean number of requests in the system, ρ / (1 - ρ). When ρ >= 1 the
 *   queue grows without bound: both latencies and the number in the system are Infinity.
 *   serviceTimeMs > 0; percentile strictly between 0 and 100.
 * - `maxRateFor(serviceTimeMs, targetMs, percentile = 99)`: the highest arrival rate at which the
 *   M/M/1 percentile latency stays at or below targetMs, or 0 when even an idle server is slower.
 *   Use the closed form, or a binary search on the rate (latency only grows with the rate).
 *   serviceTimeMs > 0, targetMs > 0.
 *
 * Docs: https://en.wikipedia.org/wiki/Little%27s_law, https://en.wikipedia.org/wiki/M/M/1_queue,
 * https://www.brendangregg.com/usemethod.html
 */
import { todo } from '../../todo.ts';

export interface QueueEstimate {
  /** ρ = λ × S. */
  readonly utilization: number;
  readonly meanLatencyMs: number;
  readonly percentileLatencyMs: number;
  readonly meanInSystem: number;
}

export function inFlight(ratePerSecond: number, latencyMs: number): number {
  return todo('5.4', 'inFlight', ratePerSecond, latencyMs);
}

export function closedLoopRate(vus: number, responseTimeMs: number, thinkTimeMs: number): number {
  return todo('5.4', 'closedLoopRate', vus, responseTimeMs, thinkTimeMs);
}

export function vusNeeded(ratePerSecond: number, responseTimeMs: number, thinkTimeMs: number): number {
  return todo('5.4', 'vusNeeded', ratePerSecond, responseTimeMs, thinkTimeMs);
}

export function poolThroughput(poolSize: number, holdTimeMs: number): number {
  return todo('5.4', 'poolThroughput', poolSize, holdTimeMs);
}

export function mm1(serviceTimeMs: number, ratePerSecond: number, percentile = 99): QueueEstimate {
  return todo('5.4', 'mm1', serviceTimeMs, ratePerSecond, percentile);
}

export function maxRateFor(serviceTimeMs: number, targetMs: number, percentile = 99): number {
  return todo('5.4', 'maxRateFor', serviceTimeMs, targetMs, percentile);
}
