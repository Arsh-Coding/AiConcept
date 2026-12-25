import type { Redis } from 'ioredis';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { acquireLock, extendLock, releaseLock, type Lease } from '#impl/4.7-locks/lock.ts';
import { fenceKey, lockKey } from './keys.ts';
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

/** What the TTL does when a lease runs out, without waiting for it. */
const expire = (resource: string) => redis.del(lockKey(resource));

describe('1. lock', () => {
  it('takes a free lock: the key holds the token, with the TTL as its lease, and the fence is 1', async () => {
    const lease = await acquireLock(redis, 'sweeper', 30_000);
    expect(lease).toEqual({ resource: 'sweeper', token: expect.any(String) as unknown, fence: 1 });
    expect(await redis.get(lockKey('sweeper'))).toBe(lease?.token);
    const ttl = await redis.pttl(lockKey('sweeper'));
    expect(ttl).toBeGreaterThan(29_000);
    expect(ttl).toBeLessThanOrEqual(30_000);
  });

  it('refuses a lock that is held, without using up a fencing number', async () => {
    const first = await acquireLock(redis, 'sweeper', 30_000);
    expect(await acquireLock(redis, 'sweeper', 30_000)).toBeNull();
    expect(await redis.get(lockKey('sweeper'))).toBe(first?.token);
    expect(await redis.get(fenceKey('sweeper'))).toBe('1');
  });

  it('hands out a higher fence and a new token with every acquisition', async () => {
    const leases: Lease[] = [];
    for (let i = 0; i < 3; i += 1) {
      const lease = await acquireLock(redis, 'relay-leader', 30_000);
      if (lease === null) throw new Error('the lock should be free');
      leases.push(lease);
      await releaseLock(redis, lease);
    }
    expect(leases.map((lease) => lease.fence)).toEqual([1, 2, 3]);
    expect(new Set(leases.map((lease) => lease.token)).size).toBe(3);
    expect(typeof leases[0]?.fence).toBe('number');
  });

  it('keeps the fencing counter forever, even after the lock expired', async () => {
    const lease = await acquireLock(redis, 'sweeper', 30_000);
    await expire('sweeper');
    expect(await redis.pttl(fenceKey('sweeper')), 'no TTL on the counter').toBe(-1);
    expect((await acquireLock(redis, 'sweeper', 30_000))?.fence).toBe((lease?.fence ?? 0) + 1);
  });

  it('keeps separate locks and counters per resource', async () => {
    expect((await acquireLock(redis, 'a', 30_000))?.fence).toBe(1);
    expect((await acquireLock(redis, 'b', 30_000))?.fence).toBe(1);
  });

  it('lets exactly one of 20 simultaneous callers on 5 connections win', async () => {
    const connections = Array.from({ length: 5 }, () => server.connect());
    const results = await Promise.all(
      Array.from({ length: 20 }, (_, i) => acquireLock(connections[i % 5] ?? redis, 'hot', 30_000)),
    );
    const winners = results.filter((lease) => lease !== null);
    expect(winners).toHaveLength(1);
    expect(winners[0]?.fence).toBe(1);
  });

  it("releases only its own lock, never the next holder's", async () => {
    const first = await acquireLock(redis, 'sweeper', 30_000);
    if (first === null) throw new Error('the lock should be free');
    await expire('sweeper'); // the first holder paused past its lease
    const second = await acquireLock(redis, 'sweeper', 30_000);
    expect(await releaseLock(redis, first), 'the paused holder releases').toBe(false);
    expect(await redis.get(lockKey('sweeper')), "the second holder's lock is intact").toBe(second?.token);
    if (second === null) throw new Error('the second acquire should succeed');
    expect(await releaseLock(redis, second)).toBe(true);
    expect(await redis.exists(lockKey('sweeper'))).toBe(0);
    expect(await releaseLock(redis, second), 'releasing twice').toBe(false);
  });

  it('extends only its own lock', async () => {
    const first = await acquireLock(redis, 'sweeper', 1_000);
    if (first === null) throw new Error('the lock should be free');
    expect(await extendLock(redis, first, 60_000)).toBe(true);
    expect(await redis.pttl(lockKey('sweeper'))).toBeGreaterThan(59_000);

    await expire('sweeper');
    expect(await extendLock(redis, first, 60_000), 'after it expired').toBe(false);
    expect(await redis.exists(lockKey('sweeper')), 'extend must not recreate it').toBe(0);

    const second = await acquireLock(redis, 'sweeper', 5_000);
    expect(await extendLock(redis, first, 60_000), "on the next holder's lock").toBe(false);
    expect(await redis.pttl(lockKey('sweeper'))).toBeLessThanOrEqual(5_000);
    expect(second?.fence).toBe(2);
  });

  it('rejects a TTL that is not a whole number of milliseconds above 0', async () => {
    expect(await acquireLock(redis, 'valid', 1_000)).not.toBeNull();
    for (const ttlMs of [0, -1, 1.5, Number.NaN]) {
      // Accepts a synchronous throw or a rejected promise.
      const attempt = Promise.resolve().then(() => acquireLock(redis, 'sweeper', ttlMs));
      await expect(attempt, String(ttlMs)).rejects.toThrow(RangeError);
    }
    expect(await redis.exists(lockKey('sweeper'), fenceKey('sweeper'))).toBe(0);
  });
});
