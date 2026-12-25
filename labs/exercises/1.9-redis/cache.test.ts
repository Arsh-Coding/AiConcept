import type { Redis } from 'ioredis';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createCache } from '#impl/1.9-redis/cache.ts';
import { startRedis, type TestRedis } from './redis-container.ts';

let server: TestRedis;
let redis: Redis;

beforeAll(async () => {
  server = await startRedis();
  redis = server.connect();
});
afterAll(async () => {
  await server.stop();
});
beforeEach(async () => {
  await redis.flushdb();
});

const options = { ttlSeconds: 60, lockTtlMs: 5_000, waitTimeoutMs: 3_000 };
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** A slow "database" that counts how often it's queried. */
function slowSource<T>(value: T, delayMs = 200) {
  let calls = 0;
  return {
    load: async (): Promise<T> => {
      calls += 1;
      await sleep(delayMs);
      return value;
    },
    calls: () => calls,
  };
}

describe('3. cache-aside', () => {
  it('loads once, then serves the cached value', async () => {
    const cache = createCache(redis, options);
    const source = slowSource({ plan: 'pro', seats: 20, features: ['sso'] }, 10);
    for (let i = 0; i < 3; i += 1) {
      await expect(cache.getOrLoad('org:1:plan', source.load)).resolves.toEqual({
        plan: 'pro',
        seats: 20,
        features: ['sso'],
      });
    }
    expect(source.calls()).toBe(1);
  });

  it.each([0, '', false, null])('treats a cached %j as a hit', async (value) => {
    const cache = createCache(redis, options);
    const source = slowSource(value, 1);
    await cache.getOrLoad('falsy', source.load);
    await expect(cache.getOrLoad('falsy', source.load)).resolves.toBe(value);
    expect(source.calls()).toBe(1);
  });

  it('stores values with the configured TTL', async () => {
    const cache = createCache(redis, options);
    await cache.getOrLoad('with-ttl', slowSource('v', 1).load);
    const keys = (await redis.keys('*')).filter((key) => key.includes('with-ttl'));
    expect(keys.length).toBeGreaterThan(0);
    for (const key of keys) {
      const ttl = await redis.ttl(key);
      expect(ttl, `TTL of ${key}`).toBeGreaterThan(0);
      expect(ttl).toBeLessThanOrEqual(60);
    }
  });

  it('runs the loader once when 50 requests miss at the same time on 5 servers', async () => {
    const servers = Array.from({ length: 5 }, () => createCache(server.connect(), options));
    const source = slowSource({ hot: true });
    const results = await Promise.all(
      servers.flatMap((cache) => Array.from({ length: 10 }, () => cache.getOrLoad('hot-key', source.load))),
    );
    expect(source.calls()).toBe(1);
    expect(results.every((result) => result.hot)).toBe(true);
  });

  it('does not cache a failure, and does not leave the lock behind', async () => {
    const cache = createCache(redis, options);
    const failing = () => Promise.reject(new Error('database unavailable'));
    await expect(cache.getOrLoad('flaky', failing)).rejects.toThrow('database unavailable');

    const started = Date.now();
    const source = slowSource('recovered', 1);
    await expect(cache.getOrLoad('flaky', source.load)).resolves.toBe('recovered');
    expect(Date.now() - started, 'a leftover lock made this wait').toBeLessThan(1_500);
  });

  it('loads again after invalidate()', async () => {
    const cache = createCache(redis, options);
    const source = slowSource('v1', 1);
    await cache.getOrLoad('org:2:plan', source.load);
    await cache.invalidate('org:2:plan');
    await cache.getOrLoad('org:2:plan', source.load);
    expect(source.calls()).toBe(2);
  });

  it('falls back to loading itself if the lock holder never delivers', async () => {
    const cache = createCache(redis, { ...options, waitTimeoutMs: 300 });
    // Simulate a stuck lock holder: it takes the lock and its loader never finishes.
    void cache.getOrLoad('stuck', () => new Promise<never>(() => undefined)).catch(() => undefined);
    await sleep(50);
    const other = createCache(server.connect(), { ...options, waitTimeoutMs: 300 });
    await expect(other.getOrLoad('stuck', slowSource('fresh', 1).load)).resolves.toBe('fresh');
  });
});
