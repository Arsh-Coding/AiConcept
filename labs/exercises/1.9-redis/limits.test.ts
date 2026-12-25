import type { Redis } from 'ioredis';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createSlidingWindowLimiter, createTokenBucketLimiter } from '#impl/1.9-redis/limits.ts';
import { startRedis, type TestRedis } from './redis-container.ts';

let server: TestRedis;
let redis: Redis;
let now = 0;
const clock = () => now;

beforeAll(async () => {
  server = await startRedis();
  redis = server.connect();
});
afterAll(async () => {
  await server.stop();
});
beforeEach(async () => {
  await redis.flushdb();
  now = 1_700_000_000_000;
});

const allowedCount = (results: { allowed: boolean }[]) => results.filter((result) => result.allowed).length;

describe('1. sliding-window limiter', () => {
  const limiter = () => createSlidingWindowLimiter(redis, { limit: 3, windowMs: 60_000, now: clock });

  it('allows `limit` hits in a window, then denies with a retry time', async () => {
    const limit = limiter();
    await expect(limit.hit('user:1')).resolves.toEqual({ allowed: true, remaining: 2, retryAfterMs: 0 });
    now += 1_000;
    await expect(limit.hit('user:1')).resolves.toEqual({ allowed: true, remaining: 1, retryAfterMs: 0 });
    await expect(limit.hit('user:1')).resolves.toEqual({ allowed: true, remaining: 0, retryAfterMs: 0 });
    now += 9_000;
    // The oldest hit was 10 s ago, so it leaves the 60 s window in 50 s.
    await expect(limit.hit('user:1')).resolves.toEqual({
      allowed: false,
      remaining: 0,
      retryAfterMs: 50_000,
    });
  });

  it('allows again once the oldest hits leave the window', async () => {
    const limit = limiter();
    for (let i = 0; i < 3; i += 1) await limit.hit('user:1');
    now += 59_999;
    expect((await limit.hit('user:1')).allowed).toBe(false);
    now += 1;
    expect((await limit.hit('user:1')).allowed).toBe(true);
  });

  it('does not count denied hits', async () => {
    const limit = limiter();
    for (let i = 0; i < 3; i += 1) await limit.hit('user:1');
    for (let i = 0; i < 20; i += 1) {
      now += 1_000;
      await limit.hit('user:1'); // denied, must not extend the window
    }
    now += 40_000; // 60 s after the three allowed hits
    expect((await limit.hit('user:1')).allowed).toBe(true);
  });

  it('keeps keys independent', async () => {
    const limit = limiter();
    for (let i = 0; i < 3; i += 1) await limit.hit('user:1');
    expect((await limit.hit('user:2')).allowed).toBe(true);
  });

  it('allows exactly `limit` of 100 simultaneous hits in the same millisecond', async () => {
    const limit = createSlidingWindowLimiter(redis, { limit: 10, windowMs: 60_000, now: clock });
    const results = await Promise.all(Array.from({ length: 100 }, () => limit.hit('burst')));
    expect(allowedCount(results)).toBe(10);
  });

  it('stays exact across separate connections (several API servers)', async () => {
    const servers = Array.from({ length: 5 }, () =>
      createSlidingWindowLimiter(server.connect(), { limit: 10, windowMs: 60_000, now: clock }),
    );
    const results = await Promise.all(
      servers.flatMap((limit) => Array.from({ length: 20 }, () => limit.hit('shared'))),
    );
    expect(allowedCount(results)).toBe(10);
  });

  it('sets an expiry on every key it creates', async () => {
    await limiter().hit('user:ttl');
    const keys = await redis.keys('*');
    expect(keys.length).toBeGreaterThan(0);
    for (const key of keys) {
      const ttl = await redis.pttl(key);
      expect(ttl, `PTTL of ${key}`).toBeGreaterThan(0);
      expect(ttl).toBeLessThanOrEqual(60_000);
    }
  });
});

describe('2. token-bucket limiter', () => {
  const bucket = () => createTokenBucketLimiter(redis, { capacity: 5, refillPerSecond: 2, now: clock });

  it('starts full and denies when empty, with the time until the next token', async () => {
    const limit = bucket();
    for (let i = 4; i >= 0; i -= 1) {
      await expect(limit.take('api')).resolves.toEqual({ allowed: true, remaining: i, retryAfterMs: 0 });
    }
    await expect(limit.take('api')).resolves.toEqual({ allowed: false, remaining: 0, retryAfterMs: 500 });
  });

  it('refills continuously, including fractions of a token', async () => {
    const limit = bucket();
    for (let i = 0; i < 5; i += 1) await limit.take('api');
    now += 250; // half a token
    await expect(limit.take('api')).resolves.toEqual({ allowed: false, remaining: 0, retryAfterMs: 250 });
    now += 250; // one whole token
    await expect(limit.take('api')).resolves.toEqual({ allowed: true, remaining: 0, retryAfterMs: 0 });
  });

  it('never holds more than its capacity', async () => {
    const limit = bucket();
    await limit.take('api');
    now += 3_600_000;
    const results = [];
    for (let i = 0; i < 7; i += 1) results.push(await limit.take('api'));
    expect(allowedCount(results)).toBe(5);
  });

  it('takes several tokens at once only when enough are available', async () => {
    const limit = bucket();
    await expect(limit.take('api', 3)).resolves.toEqual({ allowed: true, remaining: 2, retryAfterMs: 0 });
    await expect(limit.take('api', 3)).resolves.toEqual({ allowed: false, remaining: 2, retryAfterMs: 500 });
    await expect(limit.take('api', 2)).resolves.toEqual({ allowed: true, remaining: 0, retryAfterMs: 0 });
  });

  it('allows exactly `capacity` of 50 simultaneous takes', async () => {
    const limit = bucket();
    const results = await Promise.all(Array.from({ length: 50 }, () => limit.take('burst')));
    expect(allowedCount(results)).toBe(5);
  });

  it('sets an expiry on every key it creates', async () => {
    await bucket().take('api:ttl');
    for (const key of await redis.keys('*'))
      expect(await redis.pttl(key), `PTTL of ${key}`).toBeGreaterThan(0);
  });
});
