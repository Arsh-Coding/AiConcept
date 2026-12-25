/**
 * Exercise 3 (checkpoint 5.5): a count-based circuit breaker.
 *
 * When FakePay is down, every call waits for its timeout while holding a connection, a bulkhead
 * slot and the customer's request, and adds load to a service that's trying to recover. A breaker
 * notices the failures and fails calls at once for a while (open), then lets a few trial calls
 * through (half-open) to find out whether the dependency is back.
 *
 * TODO: `createCircuitBreaker(clock, options)` returns { state, execute, onStateChange }:
 * - closed: every call runs, and its outcome goes into a window of the last `windowSize` outcomes.
 *   When the window holds at least `minimumCalls` outcomes and at least `failureRateThreshold`
 *   percent of them are failures, the breaker opens.
 * - open: `execute` rejects with CircuitOpenError (errors.ts) without calling fn; its
 *   `retryAfterMs` is the time left until `openMs` has passed since the breaker opened. The first
 *   call made after that moves the breaker to half-open and runs as a trial. (As in Resilience4j's
 *   default, nothing changes until a call arrives.)
 * - half-open: up to `halfOpenCalls` trials run; other calls reject with CircuitOpenError with a
 *   retryAfterMs of 0. One failed trial opens the breaker again (with a fresh openMs). Once
 *   `halfOpenCalls` trials have succeeded, it closes.
 * - Every transition starts afresh: an empty window and no trials. The outcome of a call that
 *   started before the latest transition is ignored: a slow call from the closed state that fails
 *   after the breaker opened doesn't count, and a slow trial that succeeds after another trial
 *   reopened the breaker doesn't close it.
 * - A failure is an error for which `isFailure(error)` is true (by default, every error). Other
 *   errors count as successes: a declined card proves FakePay is up. `execute` always resolves with
 *   fn's value or rejects with fn's error, unchanged (a synchronous throw from fn is a rejection).
 * - `state` is the current state. `onStateChange(listener)` calls the listener with { from, to,
 *   at: clock.now() } on every transition and returns a function that unsubscribes it.
 * - Throws RangeError when windowSize or halfOpenCalls isn't an integer >= 1, minimumCalls isn't an
 *   integer from 1 to windowSize, failureRateThreshold isn't greater than 0 and at most 100, or
 *   openMs isn't a positive finite number.
 *
 * Docs: https://resilience4j.readme.io/docs/circuitbreaker, https://martinfowler.com/bliki/CircuitBreaker.html
 */
import { todo } from '../../todo.ts';
import type { Clock } from './fake-time.ts';

export type BreakerState = 'closed' | 'open' | 'half-open';

export interface BreakerOptions {
  /** How many of the latest outcomes the closed state looks at. */
  readonly windowSize: number;
  /** Outcomes the window needs before the failure rate counts. */
  readonly minimumCalls: number;
  /** Percent of failures in the window that opens the breaker, for example 50. */
  readonly failureRateThreshold: number;
  /** How long the breaker stays open before a trial call. */
  readonly openMs: number;
  /** Trial calls in the half-open state; all must succeed to close. */
  readonly halfOpenCalls: number;
  readonly isFailure?: (error: unknown) => boolean;
}

export interface StateChange {
  readonly from: BreakerState;
  readonly to: BreakerState;
  readonly at: number;
}

export interface CircuitBreaker {
  readonly state: BreakerState;
  execute<T>(fn: () => Promise<T>): Promise<T>;
  onStateChange(listener: (change: StateChange) => void): () => void;
}

export function createCircuitBreaker(clock: Clock, options: BreakerOptions): CircuitBreaker {
  return todo('5.5', 'createCircuitBreaker', clock, options);
}
