/**
 * Exercise 3 (checkpoint 4.7): cache-aside with leases.
 *
 * Plain cache-aside has a race that TTLs only hide: a reader misses, loads the product from
 * PostgreSQL, and is slow to write it to the cache. Meanwhile an admin updates the product and
 * deletes the cache entry. Then the slow reader stores the old product, and every reader gets it
 * until the TTL runs out. Leases (from Facebook's memcache paper) close the race: a miss hands out a
 * token, a delete revokes it, and the cache only accepts a fill that still holds a valid token.
 *
 * TODO: implement `createLeaseCache(redis, options)`. Key names are in ./keys.ts. Each of read,
 * fill, abandon and invalidate is one command or one Lua script, so nothing runs between its steps.
 * - `read(key)`: the value at `cacheKey(key)` → { kind: 'hit', value }. On a miss, try to take the
 *   lease: `SET leaseKey(key) token NX PX options.leaseTtlMs` with a new random token →
 *   { kind: 'miss', lease: token }. If another caller holds the lease → { kind: 'busy' }.
 * - `fill(key, lease, value)`: only if `leaseKey(key)` still holds this lease: store the value with
 *   a TTL of options.ttlSeconds, delete the lease, resolve true. Otherwise store nothing, resolve false.
 * - `abandon(key, lease)`: delete the lease if it's still this one (after a failed load), so the
 *   next reader doesn't wait for it to expire.
 * - `invalidate(key)`: delete the value and the lease together. A fill holding the old lease then
 *   fails, which is what stops the stale write.
 * - `getOrLoad(key, load)`: a hit returns the value. A miss calls `load()`, fills with the lease,
 *   and returns what it loaded (whether or not the fill was accepted); when `load()` rejects,
 *   abandon the lease and reject with the same error. While the result is 'busy', wait with
 *   `options.sleep(options.busyDelayMs)` and read again, at most `options.busyRetries` times; then
 *   call `load()` and return its result without filling (there's no lease to fill with).
 *
 * Docs: https://www.usenix.org/conference/nsdi13/technical-sessions/presentation/nishtala,
 * https://redis.io/docs/latest/commands/set/
 */
import type { Redis } from 'ioredis';
import { todo } from '../../todo.ts';

export type CacheRead =
  | { readonly kind: 'hit'; readonly value: string }
  /** You hold the lease: load the value and fill the cache with it. */
  | { readonly kind: 'miss'; readonly lease: string }
  /** Another caller holds the lease and is loading the value. */
  | { readonly kind: 'busy' };

export interface LeaseCacheOptions {
  readonly ttlSeconds: number;
  readonly leaseTtlMs: number;
  /** How many times getOrLoad reads again while another caller holds the lease. */
  readonly busyRetries: number;
  readonly busyDelayMs: number;
  /** Waits between those reads; the tests pass a fake. */
  readonly sleep: (ms: number) => Promise<void>;
}

export interface LeaseCache {
  read(key: string): Promise<CacheRead>;
  fill(key: string, lease: string, value: string): Promise<boolean>;
  abandon(key: string, lease: string): Promise<void>;
  invalidate(key: string): Promise<void>;
  getOrLoad(key: string, load: () => Promise<string>): Promise<string>;
}

export function createLeaseCache(redis: Redis, options: LeaseCacheOptions): LeaseCache {
  return todo('4.7', 'createLeaseCache', redis, options);
}
