/**
 * Exercise 3 (checkpoint 1.9): cache-aside with stampede protection.
 *
 * Cache-aside: look in Redis; on a miss, load from the source of truth and store the result with
 * a TTL. The danger is a stampede: a popular key expires and 500 requests, across all your API
 * servers, miss at once and all hit the database.
 *
 * TODO: implement `getOrLoad` so that, for one key, only ONE caller across all cache instances
 * runs the loader while the others wait for its result:
 * - Values are stored as JSON with a TTL of `ttlSeconds`. Cached falsy values (0, '', false, null)
 *   are hits too.
 * - On a miss, try to take a lock: SET <lockKey> <random token> NX PX <lockTtlMs>.
 *   - Got it: run the loader, store the value, release the lock. Release it only if you still own
 *     it (compare the token in a Lua script), because it may have expired and been taken by someone
 *     else.
 *   - Didn't get it: poll for the value every ~25 ms. If it hasn't appeared after `waitTimeoutMs`,
 *     run the loader yourself (the lock holder may have crashed).
 * - If the loader throws: don't cache anything, release the lock, and reject with the loader's error.
 * - `invalidate(key)` deletes the cached value.
 */
import type { Redis } from 'ioredis';
import { todo } from '../../todo.ts';

export interface CacheOptions {
  readonly ttlSeconds: number;
  readonly lockTtlMs: number;
  readonly waitTimeoutMs: number;
}

export interface Cache {
  getOrLoad<T>(key: string, loader: () => Promise<T>): Promise<T>;
  invalidate(key: string): Promise<void>;
}

export function createCache(redis: Redis, options: CacheOptions): Cache {
  return todo('1.9', 'createCache', redis, options);
}
