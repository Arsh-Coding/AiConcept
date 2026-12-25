/**
 * Exercise 2 (checkpoint 1.1): a generic Result type.
 *
 * Functions that can fail in expected ways (validation, "not found", business rules) return a
 * Result instead of throwing, so the caller's type checker forces them to handle the failure.
 * Unexpected failures (bugs, a database outage) still throw.
 *
 * The types below are done. TODO: make every function generic so types flow through.
 * The stubs use `unknown`, which loses all type information; type-tests/result.test-d.ts
 * describes the signatures you need. Then implement the bodies (result.test.ts).
 */
import { todo } from '../../todo.ts';

export interface Ok<T> {
  readonly ok: true;
  readonly value: T;
}

export interface Err<E> {
  readonly ok: false;
  readonly error: E;
}

export type Result<T, E> = Ok<T> | Err<E>;

/** Wraps a success value. */
export function ok(value: unknown): Ok<unknown> {
  return todo('1.1', 'ok', value);
}

/** Wraps an expected failure. */
export function err(error: unknown): Err<unknown> {
  return todo('1.1', 'err', error);
}

/** Transforms the success value; passes failures through unchanged. */
export function map(
  result: Result<unknown, unknown>,
  fn: (value: unknown) => unknown,
): Result<unknown, unknown> {
  return todo('1.1', 'map', result, fn);
}

/** Transforms the failure value; passes successes through unchanged. */
export function mapErr(
  result: Result<unknown, unknown>,
  fn: (error: unknown) => unknown,
): Result<unknown, unknown> {
  return todo('1.1', 'mapErr', result, fn);
}

/**
 * Chains a step that can itself fail. The returned error type must be the union of both
 * steps' error types.
 */
export function andThen(
  result: Result<unknown, unknown>,
  fn: (value: unknown) => Result<unknown, unknown>,
): Result<unknown, unknown> {
  return todo('1.1', 'andThen', result, fn);
}

/** Returns the success value, or `fallback` for a failure. */
export function unwrapOr(result: Result<unknown, unknown>, fallback: unknown): unknown {
  return todo('1.1', 'unwrapOr', result, fallback);
}

/**
 * Turns a promise into a promise of a Result that never rejects. `mapError` converts the
 * rejection reason (which is `unknown`) into your error type.
 */
export function fromPromise(
  promise: Promise<unknown>,
  mapError: (cause: unknown) => unknown,
): Promise<Result<unknown, unknown>> {
  return todo('1.1', 'fromPromise', promise, mapError);
}

/**
 * Combines many Results: all successes give `ok([...values])` in the same order;
 * otherwise the first failure is returned.
 */
export function combine(results: readonly Result<unknown, unknown>[]): Result<unknown[], unknown> {
  return todo('1.1', 'combine', results);
}
