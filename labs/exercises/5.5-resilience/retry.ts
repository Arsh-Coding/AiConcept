/**
 * Exercise 2 (checkpoint 5.5): retries that help a flaky dependency instead of finishing it off.
 *
 * A retry turns a transient failure (a dropped connection, a 503 during a deploy) into a success.
 * Done carelessly it does the opposite: when FakePay is down, every caller retrying 3 times sends it
 * three times the traffic, in synchronized waves, just as it tries to recover. Four habits prevent that:
 * - retry only errors that can succeed next time, and only operations that are safe to repeat
 *   (reads, or writes with an idempotency key);
 * - wait a random time, "full jitter": random() × min(maxDelayMs, baseDelayMs × 2^(n - 1)) before
 *   retry n (n = 1 for the first retry), so callers that failed together don't retry together;
 * - wait at least as long as the server's Retry-After;
 * - share one retry budget per dependency: retries are allowed while they stay below a percentage
 *   of recent requests (Google's SRE book uses 10%), so an outage adds at most that much load.
 *
 * TODO: implement the three functions.
 * - `createRetryBudget(clock, { percent, minRetries, windowMs })`: `recordRequest()` counts one
 *   original call (not a retry) at clock.now(). `tryAcquireRetry()` returns true and counts a retry
 *   when the retries in the window are fewer than minRetries + floor(requests in the window ×
 *   percent / 100); otherwise it returns false and counts nothing. A request or retry recorded at
 *   time t is in the window while now - t < windowMs. Throws RangeError when percent isn't from 0 to
 *   100, minRetries isn't an integer >= 0, or windowMs isn't a positive finite number.
 * - `retry(deps, fn, options)` calls fn(1), fn(2), ... and resolves with the first success.
 *   - When it starts, it records one request in `options.budget` (if there is one).
 *   - After a failure it rethrows that same error, without waiting, when: that was attempt
 *     maxAttempts; `isRetryable(error)` is false; `retryAfterMs(error)` asks for longer than
 *     maxDelayMs (waiting that long would outlast the caller); or the budget refuses the retry.
 *   - Otherwise it waits max(jittered delay, retryAfterMs(error) ?? 0) with
 *     `deps.timers.sleep(ms, signal)`, using `deps.random()` for the jitter, then tries again.
 *   - `signal`: if it's aborted before an attempt, or while waiting, retry rejects at once with
 *     the signal's reason and doesn't call fn again.
 *   - Rejects with RangeError when maxAttempts isn't an integer >= 1, or the delays aren't finite
 *     numbers with 0 <= baseDelayMs <= maxDelayMs.
 * - `parseRetryAfter(header, nowMs)`: the delay in ms that a Retry-After value asks for. Accepts
 *   delay-seconds (digits only: "120" is 120000 ms) and an IMF-fixdate ("Fri, 31 Dec 1999 23:59:59
 *   GMT": the time from nowMs until then, 0 if it has passed), ignoring surrounding whitespace.
 *   Everything else gives undefined: undefined, "", "1.5", "-1", "soon", ISO 8601 dates. (RFC 9110
 *   also asks recipients to accept two obsolete date formats; this lab leaves them out.)
 *
 * Docs: https://aws.amazon.com/blogs/architecture/exponential-backoff-and-jitter/,
 * https://sre.google/sre-book/handling-overload/, https://www.rfc-editor.org/rfc/rfc9110.html#name-retry-after
 */
import { todo } from '../../todo.ts';
import type { Clock, Timers } from './fake-time.ts';

export interface RetryBudgetOptions {
  /** Retries allowed per 100 requests in the window, for example 10. */
  readonly percent: number;
  /** Retries always allowed in a window, so a quiet service can still retry a blip. */
  readonly minRetries: number;
  readonly windowMs: number;
}

export interface RetryBudget {
  /** Counts one original call. */
  recordRequest(): void;
  /** Counts and allows one retry, or refuses it. */
  tryAcquireRetry(): boolean;
}

export interface RetryDeps {
  readonly timers: Timers;
  /** Like Math.random: 0 <= x < 1. */
  readonly random: () => number;
}

export interface RetryOptions {
  /** Attempts in total, the first one included. */
  readonly maxAttempts: number;
  readonly baseDelayMs: number;
  readonly maxDelayMs: number;
  /** Whether another attempt can succeed: a timeout or a 503, yes; a 402 decline or a 400, no. */
  readonly isRetryable: (error: unknown) => boolean;
  /** The delay the server asked for with this error (its Retry-After), if any. */
  readonly retryAfterMs?: (error: unknown) => number | undefined;
  /** Shared by every call to the same dependency. */
  readonly budget?: RetryBudget;
  readonly signal?: AbortSignal;
}

export function createRetryBudget(clock: Clock, options: RetryBudgetOptions): RetryBudget {
  return todo('5.5', 'createRetryBudget', clock, options);
}

export function retry<T>(
  deps: RetryDeps,
  fn: (attempt: number) => Promise<T>,
  options: RetryOptions,
): Promise<T> {
  return todo('5.5', 'retry', deps, fn, options);
}

export function parseRetryAfter(header: string | undefined, nowMs: number): number | undefined {
  return todo('5.5', 'parseRetryAfter', header, nowMs);
}
