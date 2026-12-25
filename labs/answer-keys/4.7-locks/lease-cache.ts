/** Reference solution for lab 4.7, exercise 3. */
import { randomUUID } from 'node:crypto';
import type { Redis } from 'ioredis';
import { cacheKey, leaseKey } from '../../exercises/4.7-locks/keys.ts';

export type CacheRead =
  | { readonly kind: 'hit'; readonly value: string }
  | { readonly kind: 'miss'; readonly lease: string }
  | { readonly kind: 'busy' };

export interface LeaseCacheOptions {
  readonly ttlSeconds: number;
  readonly leaseTtlMs: number;
  readonly busyRetries: number;
  readonly busyDelayMs: number;
  readonly sleep: (ms: number) => Promise<void>;
}

export interface LeaseCache {
  read(key: string): Promise<CacheRead>;
  fill(key: string, lease: string, value: string): Promise<boolean>;
  abandon(key: string, lease: string): Promise<void>;
  invalidate(key: string): Promise<void>;
  getOrLoad(key: string, load: () => Promise<string>): Promise<string>;
}

// A miss and taking the lease in one step: a value filled in between would otherwise be missed.
const READ = `
local value = redis.call('GET', KEYS[1])
if value then
  return {'hit', value}
end
if redis.call('SET', KEYS[2], ARGV[1], 'NX', 'PX', ARGV[2]) then
  return {'miss', ARGV[1]}
end
return {'busy'}
`;

// Only the current lease may fill. An invalidation deleted the lease, so a reader that loaded
// before it can no longer store what it loaded.
const FILL = `
if redis.call('GET', KEYS[2]) == ARGV[1] then
  redis.call('SET', KEYS[1], ARGV[2], 'EX', ARGV[3])
  redis.call('DEL', KEYS[2])
  return 1
end
return 0
`;

const ABANDON = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  redis.call('DEL', KEYS[1])
end
return 0
`;

const isList = (value: unknown): value is readonly unknown[] => Array.isArray(value);

function parseRead(reply: unknown): CacheRead {
  if (isList(reply)) {
    const [kind, value] = reply;
    if (kind === 'hit' && typeof value === 'string') return { kind: 'hit', value };
    if (kind === 'miss' && typeof value === 'string') return { kind: 'miss', lease: value };
    if (kind === 'busy') return { kind: 'busy' };
  }
  throw new Error(`Unexpected reply from the read script: ${JSON.stringify(reply)}`);
}

export function createLeaseCache(redis: Redis, options: LeaseCacheOptions): LeaseCache {
  const cache: LeaseCache = {
    async read(key) {
      return parseRead(
        await redis.eval(READ, 2, cacheKey(key), leaseKey(key), randomUUID(), options.leaseTtlMs),
      );
    },
    async fill(key, lease, value) {
      return (
        (await redis.eval(FILL, 2, cacheKey(key), leaseKey(key), lease, value, options.ttlSeconds)) === 1
      );
    },
    async abandon(key, lease) {
      await redis.eval(ABANDON, 1, leaseKey(key), lease);
    },
    async invalidate(key) {
      // One DEL with both keys is atomic. Call it after the database commit, never before: a
      // reader could otherwise load the old row between the delete and the commit.
      await redis.del(cacheKey(key), leaseKey(key));
    },
    async getOrLoad(key, load) {
      let result = await cache.read(key);
      for (let retry = 0; result.kind === 'busy' && retry < options.busyRetries; retry += 1) {
        await options.sleep(options.busyDelayMs);
        result = await cache.read(key);
      }
      if (result.kind === 'hit') return result.value;
      if (result.kind === 'busy') return load(); // waited long enough; no lease, so no fill
      const { lease } = result;
      let value: string;
      try {
        value = await load();
      } catch (error) {
        await cache.abandon(key, lease).catch(() => undefined);
        throw error;
      }
      await cache.fill(key, lease, value); // refused after an invalidation: fine, the value isn't cached
      return value;
    },
  };
  return cache;
}
