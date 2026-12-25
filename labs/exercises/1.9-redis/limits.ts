/**
 * Exercises 1-2 (checkpoint 1.9): rate limiters that stay correct under concurrency.
 *
 * A check-then-increment in application code races: 100 requests arriving at once all read
 * "0 used" and all get through. Redis runs a Lua script atomically (no other command runs in the
 * middle), so put the whole check-and-update in one script with `redis.eval(...)`.
 *
 * Time comes from `options.now()` (milliseconds), passed into the script as an argument, so the
 * tests can control it. Every key you create must expire on its own (PEXPIRE) so idle users don't
 * use memory forever.
 *
 * Docs: https://redis.io/docs/latest/develop/interact/programmability/eval-intro/
 */
import type { Redis } from 'ioredis';
import { todo } from '../../todo.ts';

export interface RateLimitResult {
  readonly allowed: boolean;
  /** Requests (or tokens) still available right after this call. */
  readonly remaining: number;
  /** 0 when allowed; otherwise how long until a request would be allowed. */
  readonly retryAfterMs: number;
}

export interface SlidingWindowOptions {
  readonly limit: number;
  readonly windowMs: number;
  readonly now: () => number;
}

/**
 * Exercise 1: sliding-window log. A hit at time `now` is allowed when fewer than `limit` allowed
 * hits happened in the window (now - windowMs, now]. Use a sorted set per key: score = time of
 * the hit, member = something unique per hit (several hits can share a millisecond).
 * - Remove entries at or before now - windowMs, count the rest, and add this hit only if allowed.
 *   Denied hits are not recorded.
 * - retryAfterMs for a denied hit: when the oldest hit in the window leaves it
 *   (oldest + windowMs - now).
 */
export function createSlidingWindowLimiter(
  redis: Redis,
  options: SlidingWindowOptions,
): { hit(key: string): Promise<RateLimitResult> } {
  return todo('1.9', 'createSlidingWindowLimiter', redis, options);
}

export interface TokenBucketOptions {
  readonly capacity: number;
  readonly refillPerSecond: number;
  readonly now: () => number;
}

/**
 * Exercise 2: token bucket. Each key has a bucket holding up to `capacity` tokens, starting full,
 * refilled continuously at `refillPerSecond` (fractions allowed). `take(key, n)` removes n tokens
 * if there are at least n; otherwise nothing is removed. Store tokens and the last refill time in
 * a hash.
 * - `remaining`: whole tokens left after the call (rounded down).
 * - retryAfterMs for a denied take: time until enough tokens have refilled, rounded up.
 */
export function createTokenBucketLimiter(
  redis: Redis,
  options: TokenBucketOptions,
): { take(key: string, tokens?: number): Promise<RateLimitResult> } {
  return todo('1.9', 'createTokenBucketLimiter', redis, options);
}
