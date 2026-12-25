/**
 * Exercise 4 (checkpoint 5.5): a bulkhead with a bounded queue.
 *
 * Without a limit, a slow dependency collects requests. At 50 orders per second and 2 s per FakePay
 * call, 100 calls are in flight (Little's Law), each holding memory, a socket and maybe a database
 * connection, until something shared runs out and every endpoint fails. A bulkhead caps the calls
 * to one dependency, lets a few more wait in order, and rejects the rest at once: the damage stays in
 * one compartment, and the caller gets a fast answer it can turn into `503` with `Retry-After`.
 * Keep the queue short: waiting adds latency without adding capacity.
 *
 * TODO: `createBulkhead({ maxConcurrent, maxQueue })` returns { execute, active, queued }:
 * - `execute(fn, signal?)` calls fn at once while fewer than maxConcurrent calls are running.
 *   Otherwise the call waits in a FIFO queue of at most maxQueue calls and starts, oldest first,
 *   when a running call finishes. When the queue is full as well, it rejects at once with
 *   BulkheadFullError (errors.ts) and never calls fn.
 * - It resolves or rejects with fn's outcome, unchanged. A call frees its slot when fn settles,
 *   whether it succeeded, failed or threw synchronously.
 * - `signal`: when it's already aborted, execute rejects at once with its reason; when it aborts
 *   while the call waits, the call leaves the queue, rejects with the reason, and fn never runs.
 *   Once fn has started, the signal is fn's business.
 * - `active` and `queued` are the current counts, for metrics and tests.
 * - Throws RangeError when maxConcurrent isn't an integer >= 1 or maxQueue isn't an integer >= 0.
 *
 * Docs: https://learn.microsoft.com/en-us/azure/architecture/patterns/bulkhead,
 * https://sre.google/sre-book/handling-overload/
 */
import { todo } from '../../todo.ts';

export interface BulkheadOptions {
  readonly maxConcurrent: number;
  readonly maxQueue: number;
}

export interface Bulkhead {
  execute<T>(fn: () => Promise<T>, signal?: AbortSignal): Promise<T>;
  readonly active: number;
  readonly queued: number;
}

export function createBulkhead(options: BulkheadOptions): Bulkhead {
  return todo('5.5', 'createBulkhead', options);
}
