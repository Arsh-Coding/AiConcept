import type { Redis } from 'ioredis';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { fencedWrite } from '#impl/4.7-locks/fenced-store.ts';
import { acquireLock, releaseLock } from '#impl/4.7-locks/lock.ts';
import { fencedKey, lockKey } from './keys.ts';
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

const stored = (name: string) => redis.hgetall(fencedKey(name));

describe('2. fenced store', () => {
  it('accepts the first write and stores the value with its fence', async () => {
    expect(await fencedWrite(redis, 'sweep-cursor', 'order-41', 7)).toBe(true);
    expect(await stored('sweep-cursor')).toEqual({ value: 'order-41', fence: '7' });
  });

  it('accepts an equal or higher fence and rejects a lower one', async () => {
    expect(await fencedWrite(redis, 'cursor', 'a', 5)).toBe(true);
    expect(await fencedWrite(redis, 'cursor', 'b', 5), 'the same lease writes again').toBe(true);
    expect(await fencedWrite(redis, 'cursor', 'c', 6)).toBe(true);
    expect(await fencedWrite(redis, 'cursor', 'stale', 4)).toBe(false);
    expect(await stored('cursor')).toEqual({ value: 'c', fence: '6' });
  });

  it('compares fences as numbers', async () => {
    expect(await fencedWrite(redis, 'cursor', 'ten', 10)).toBe(true);
    expect(await fencedWrite(redis, 'cursor', 'nine', 9), '9 is lower than 10').toBe(false);
    expect(await fencedWrite(redis, 'cursor', 'hundred', 100), '100 is higher than 10').toBe(true);
    expect(await stored('cursor')).toEqual({ value: 'hundred', fence: '100' });
  });

  it('rejects the paused client: its write after its lease expired loses to the new holder', async () => {
    const clientA = server.connect();
    const clientB = server.connect();

    // A takes the lock and reads what it's about to change...
    const leaseA = await acquireLock(clientA, 'sweeper', 30_000);
    if (leaseA === null) throw new Error('A should get the lock');
    // ...then stops (a 40-second GC pause). Its lease runs out; the test deletes the key, which is
    // what the TTL does.
    await redis.del(lockKey('sweeper'));

    // B takes the lock with a higher fence and does its work.
    const leaseB = await acquireLock(clientB, 'sweeper', 30_000);
    if (leaseB === null) throw new Error('B should get the lock after A lost it');
    expect(leaseB.fence).toBeGreaterThan(leaseA.fence);
    expect(await fencedWrite(clientB, 'orders-swept-until', 'B', leaseB.fence)).toBe(true);

    // A wakes up, still believing it holds the lock, and writes.
    expect(await fencedWrite(clientA, 'orders-swept-until', 'A', leaseA.fence)).toBe(false);
    expect(await releaseLock(clientA, leaseA)).toBe(false);

    expect(await stored('orders-swept-until')).toEqual({ value: 'B', fence: String(leaseB.fence) });
    expect(await redis.get(lockKey('sweeper')), "B's lock is untouched").toBe(leaseB.token);
  });

  it('keeps the highest fence when writers arrive in any order at once', async () => {
    const connections = Array.from({ length: 4 }, () => server.connect());
    const fences = [7, 3, 12, 1, 9, 12, 4, 11, 2, 8, 6, 10, 5];
    const results = await Promise.all(
      fences.map((fence, i) => fencedWrite(connections[i % 4] ?? redis, 'cursor', `v${fence}`, fence)),
    );
    expect(results[fences.indexOf(12)], 'the highest fence always wins').toBe(true);
    expect(await stored('cursor')).toEqual({ value: 'v12', fence: '12' });
  });

  it('rejects a fence that is not a whole number above 0, before writing', async () => {
    expect(await fencedWrite(redis, 'valid', 'v', 1)).toBe(true);
    for (const fence of [0, -3, 2.5, Number.NaN]) {
      const attempt = Promise.resolve().then(() => fencedWrite(redis, 'cursor', 'x', fence));
      await expect(attempt, String(fence)).rejects.toThrow(RangeError);
    }
    expect(await redis.exists(fencedKey('cursor'))).toBe(0);
  });
});
