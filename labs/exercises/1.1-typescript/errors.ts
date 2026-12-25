/**
 * Exercise 6 (checkpoint 1.1): working with `unknown` errors.
 *
 * In TypeScript, a caught value is `unknown`: JavaScript can throw anything (strings, objects,
 * `undefined`). These helpers narrow it safely instead of casting.
 *
 * TODO:
 * - `errorMessage`: an Error gives its `message`; a string gives itself; an object with a string
 *   `message` property gives that property; anything else gives 'Unknown error'.
 * - `isErrnoException`: true only for Error instances that have a string `code` property
 *   (like Node's ENOENT or ECONNREFUSED errors). Make it a type guard so the caller can read
 *   `error.code` afterwards (type-tests/errors.test-d.ts).
 * - `causeChain`: the messages of an error and its `cause`, `cause.cause`, and so on, outermost
 *   first. Stop at the first value without a cause, after 10 entries, or when an error repeats
 *   (cycles happen).
 */
import { todo } from '../../todo.ts';

export function errorMessage(error: unknown): string {
  return todo('1.1', 'errorMessage', error);
}

export function isErrnoException(error: unknown): boolean {
  return todo('1.1', 'isErrnoException', error);
}

export function causeChain(error: unknown): string[] {
  return todo('1.1', 'causeChain', error);
}
