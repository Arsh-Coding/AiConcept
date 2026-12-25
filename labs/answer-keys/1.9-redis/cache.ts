/** Reference solution for lab 1.9, exercise 3. */
import { randomUUID } from 'node:crypto';
import type { Redis } from 'ioredis';

export interface CacheOptions {
  readonly ttlSeconds: number;
  readonly lockTtlMs: number;
  readonly waitTimeoutMs: number;
}

export interface Cache {
  getOrLoad<T>(key: string, loader: () => Promise<T>): Promise<T>;
  invalidate(key: string): Promise<void>;
}

// Delete the lock only if it still holds our token: if our lock expired and another caller took
// it, a plain DEL would remove *their* lock.
const RELEASE_LOCK = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0
`;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function createCache(redis: Redis, options: CacheOptions): Cache {
  const valueKey = (key: string) => `cache:${key}`;
  const lockKey = (key: string) => `cache-lock:${key}`;

  // A wrapper distinguishes "cached null/0/false" from "not cached" (GET returns null for a miss).
  async function read(key: string): Promise<{ hit: true; value: unknown } | { hit: false }> {
    const raw = await redis.get(valueKey(key));
    return raw === null ? { hit: false } : { hit: true, value: JSON.parse(raw) as unknown };
  }

  async function loadAndStore<T>(key: string, loader: () => Promise<T>): Promise<T> {
    const value = await loader();
    await redis.set(valueKey(key), JSON.stringify(value), 'EX', options.ttlSeconds);
    return value;
  }

  return {
    async getOrLoad<T>(key: string, loader: () => Promise<T>): Promise<T> {
      // The cache only holds what this function stored for the key, so the cast is safe.
      const cached = await read(key);
      if (cached.hit) return cached.value as T;

      const token = randomUUID();
      const locked = await redis.set(lockKey(key), token, 'PX', options.lockTtlMs, 'NX');
      if (locked === 'OK') {
        try {
          return await loadAndStore(key, loader);
        } finally {
          await redis.eval(RELEASE_LOCK, 1, lockKey(key), token);
        }
      }

      // Someone else is loading: wait for their result instead of hitting the database too.
      const deadline = Date.now() + options.waitTimeoutMs;
      while (Date.now() < deadline) {
        await sleep(25);
        const result = await read(key);
        if (result.hit) return result.value as T;
      }
      // The lock holder seems stuck or crashed; serve this request anyway.
      return loadAndStore(key, loader);
    },

    async invalidate(key) {
      await redis.del(valueKey(key));
    },
  };
}
