/**
 * Exercise 1 (checkpoint 5.5): a deadline for any async call, that also honors the caller's signal.
 *
 * A call without a timeout can hold a socket, a pool connection and the customer's request for as
 * long as the dependency hangs. A timeout that only stops waiting, while the work runs on, still
 * spends the dependency's capacity, so the signal has to reach the work: pass it to `fetch`, to
 * your HTTP client, or check it between steps. And a request has one budget: when the customer goes
 * away or the request's own deadline passes, every call made for it should stop too. Combining the
 * caller's signal with this call's timeout gives that: a nested call can never outlive its caller.
 *
 * TODO: `withTimeout(timers, fn, { timeoutMs, signal })` calls `fn(signal)` with a signal that aborts
 * after timeoutMs (from `timers.timeoutSignal`, which aborts with a DOMException named
 * 'TimeoutError', like AbortSignal.timeout) or when the caller's `signal` aborts, whichever happens
 * first (AbortSignal.any combines them).
 * - When fn settles first, resolves or rejects the way fn did. A synchronous throw from fn is a
 *   rejection, never a throw from withTimeout.
 * - As soon as the combined signal aborts, rejects with its reason: the TimeoutError at the
 *   deadline, or the caller's own reason. Don't wait for fn: it may ignore the signal.
 * - A caller signal that has already aborted: rejects with its reason without calling fn.
 * - timeoutMs must be a positive finite number; otherwise rejects with RangeError.
 *
 * Docs: https://nodejs.org/docs/latest-v24.x/api/globals.html#static-method-abortsignalanysignals,
 * https://nodejs.org/docs/latest-v24.x/api/globals.html#static-method-abortsignaltimeoutdelay
 */
import { todo } from '../../todo.ts';
import type { Timers } from './fake-time.ts';

export interface TimeoutOptions {
  readonly timeoutMs: number;
  /** The caller's signal, for example the incoming request's. Aborting it cancels this call too. */
  readonly signal?: AbortSignal;
}

export function withTimeout<T>(
  timers: Timers,
  fn: (signal: AbortSignal) => Promise<T>,
  options: TimeoutOptions,
): Promise<T> {
  return todo('5.5', 'withTimeout', timers, fn, options);
}
