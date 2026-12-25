/**
 * Exercise 4 (checkpoint 4.5): exponential backoff with jitter.
 *
 * When the broker goes down, every outbox row fails at once. Retrying them all after a fixed delay,
 * or after the same exponential delay, sends them back in synchronized waves that hit the broker
 * the moment it recovers. Jitter spreads the retries out. AWS's simulation found that "full jitter"
 * does the least work and "decorrelated jitter" finishes slightly sooner; both beat plain
 * exponential backoff by a wide margin.
 *
 * TODO: implement both functions. Delays are whole milliseconds, rounded down with Math.floor.
 * Never call Math.random: use `random`, which returns a number in [0, 1).
 * - `fullJitter(attempt, options, random)`: uniformly random in [0, ceiling), where
 *   ceiling = min(maxMs, baseMs × 2^attempt): `floor(random() × ceiling)`. `attempt` counts the
 *   failures before this one, so the first retry (attempt 0) waits less than baseMs. A huge attempt
 *   must still give a delay below maxMs (2^1100 is Infinity in JavaScript).
 * - `decorrelatedJitter(previousMs, options, random)`: the next delay from the previous one,
 *   `min(maxMs, floor(baseMs + random() × (3 × previous − baseMs)))`, where a previousMs below
 *   baseMs counts as baseMs (start a sequence with baseMs). The result is never below baseMs.
 * - Throw a RangeError when `attempt` isn't a whole number ≥ 0, `baseMs` isn't a whole number > 0,
 *   `maxMs` is below `baseMs`, or `previousMs` is negative or not finite.
 *
 * Docs: https://aws.amazon.com/blogs/architecture/exponential-backoff-and-jitter/
 */
import { todo } from '../../todo.ts';

export interface BackoffOptions {
  readonly baseMs: number;
  readonly maxMs: number;
}

/** Returns a number in [0, 1), like Math.random. */
export type Random = () => number;

export function fullJitter(attempt: number, options: BackoffOptions, random: Random): number {
  return todo('4.5', 'fullJitter', attempt, options, random);
}

export function decorrelatedJitter(previousMs: number, options: BackoffOptions, random: Random): number {
  return todo('4.5', 'decorrelatedJitter', previousMs, options, random);
}
