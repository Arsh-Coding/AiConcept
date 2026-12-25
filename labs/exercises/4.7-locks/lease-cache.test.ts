import type { Redis } from 'ioredis';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createLeaseCache, type LeaseCacheOptions } from '#impl/4.7-locks/lease-cache.ts';
import { cacheKey, leaseKey } from './keys.ts';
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

const options: LeaseCacheOptions = {
  ttlSeconds: 300,
  leaseTtlMs: 10_000,
  busyRetries: 3,
  busyDelayMs: 50,
  sleep: () => Promise.resolve(),
};

function gate() {
  let open: () => void = () => undefined;
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { opened, open };
}

/** A product row the tests can change, and a loader that counts its calls. */
function productTable(initial: string) {
  const table = { value: initial, loads: 0 };
  const load = () => {
    table.loads += 1;
    return Promise.resolve(table.value);
  };
  return { table, load };
}

describe('3. lease cache', () => {
  it('hands out one lease per missing key at a time', async () => {
    const cache = createLeaseCache(redis, options);
    const first = await cache.read('product:1');
    expect(first).toEqual({ kind: 'miss', lease: expect.any(String) as unknown });
    expect(await createLeaseCache(server.connect(), options).read('product:1')).toEqual({ kind: 'busy' });
    const ttl = await redis.pttl(leaseKey('product:1'));
    expect(ttl, 'the lease expires on its own').toBeGreaterThan(9_000);
    expect(ttl).toBeLessThanOrEqual(10_000);
  });

  it('lets the lease holder fill the cache, then serves hits', async () => {
    const cache = createLeaseCache(redis, options);
    const miss = await cache.read('product:1');
    if (miss.kind !== 'miss') throw new Error('expected a miss');
    expect(await cache.fill('product:1', miss.lease, '{"name":"Tee"}')).toBe(true);
    expect(await cache.read('product:1')).toEqual({ kind: 'hit', value: '{"name":"Tee"}' });
    expect(await redis.exists(leaseKey('product:1')), 'the lease is gone').toBe(0);
    const ttl = await redis.ttl(cacheKey('product:1'));
    expect(ttl).toBeGreaterThan(290);
    expect(ttl).toBeLessThanOrEqual(300);
  });

  it('serves an empty string as a hit', async () => {
    const cache = createLeaseCache(redis, options);
    const miss = await cache.read('blank');
    if (miss.kind !== 'miss') throw new Error('expected a miss');
    await cache.fill('blank', miss.lease, '');
    expect(await cache.read('blank')).toEqual({ kind: 'hit', value: '' });
  });

  it('refuses the stale set: a fill that started before an invalidation', async () => {
    const reader = createLeaseCache(server.connect(), options);
    const writer = createLeaseCache(server.connect(), options);
    const product = { price: 1999 };

    // The reader misses and loads the product: price 1999.
    const miss = await reader.read('product:1');
    if (miss.kind !== 'miss') throw new Error('expected a miss');
    const loaded = JSON.stringify(product);
    // Before it fills, an admin changes the price, commits, and invalidates the cache.
    product.price = 2499;
    await writer.invalidate('product:1');
    // The reader fills with what it loaded. Plain cache-aside would store the old price here.
    expect(await reader.fill('product:1', miss.lease, loaded)).toBe(false);
    expect(await redis.exists(cacheKey('product:1')), 'nothing cached').toBe(0);

    const next = await reader.read('product:1');
    if (next.kind !== 'miss') throw new Error('expected a miss after the refused fill');
    expect(await reader.fill('product:1', next.lease, JSON.stringify(product))).toBe(true);
    expect(await reader.read('product:1')).toEqual({ kind: 'hit', value: '{"price":2499}' });
  });

  it('refuses a fill with an old lease once a newer one was handed out', async () => {
    const cache = createLeaseCache(redis, options);
    const old = await cache.read('product:1');
    if (old.kind !== 'miss') throw new Error('expected a miss');
    await cache.invalidate('product:1');
    const current = await cache.read('product:1');
    if (current.kind !== 'miss') throw new Error('expected a miss');
    expect(current.lease).not.toBe(old.lease);
    expect(await cache.fill('product:1', old.lease, 'old')).toBe(false);
    expect(await cache.fill('product:1', current.lease, 'new')).toBe(true);
    expect(await cache.read('product:1')).toEqual({ kind: 'hit', value: 'new' });
  });

  it('invalidates the value and the lease together', async () => {
    const cache = createLeaseCache(redis, options);
    await redis.set(cacheKey('product:1'), 'cached');
    await redis.set(leaseKey('product:2'), 'someone');
    await cache.invalidate('product:1');
    await cache.invalidate('product:2');
    expect(await redis.exists(cacheKey('product:1'), leaseKey('product:2'))).toBe(0);
  });

  it('abandons only its own lease', async () => {
    const cache = createLeaseCache(redis, options);
    const miss = await cache.read('product:1');
    if (miss.kind !== 'miss') throw new Error('expected a miss');
    await cache.abandon('product:1', 'not-my-lease');
    expect(await redis.get(leaseKey('product:1'))).toBe(miss.lease);
    await cache.abandon('product:1', miss.lease);
    expect(await cache.read('product:1')).toMatchObject({ kind: 'miss' });
  });

  it('getOrLoad loads on a miss, fills, and then serves the cached value', async () => {
    const cache = createLeaseCache(redis, options);
    const { table, load } = productTable('{"name":"Tee"}');
    expect(await cache.getOrLoad('product:1', load)).toBe('{"name":"Tee"}');
    table.value = 'changed in the database, not invalidated';
    expect(await cache.getOrLoad('product:1', load)).toBe('{"name":"Tee"}');
    expect(table.loads).toBe(1);
  });

  it('getOrLoad never caches the old value when an update lands during its load', async () => {
    const reader = createLeaseCache(server.connect(), options);
    const writer = createLeaseCache(server.connect(), options);
    const row = { value: 'price 1999' };
    const loading = gate();
    const releaseLoad = gate();

    const slowRead = reader.getOrLoad('product:1', async () => {
      const snapshot = row.value; // the SELECT runs before the update commits
      loading.open();
      await releaseLoad.opened;
      return snapshot;
    });
    await Promise.race([loading.opened, slowRead]);
    row.value = 'price 2499'; // the admin's UPDATE commits...
    await writer.invalidate('product:1'); // ...and the cache entry is deleted
    releaseLoad.open();

    expect(await slowRead, 'this caller read before the update, so it may see the old value').toBe(
      'price 1999',
    );
    expect(await redis.exists(cacheKey('product:1')), 'but the cache must not keep it').toBe(0);
    expect(await reader.getOrLoad('product:1', () => Promise.resolve(row.value))).toBe('price 2499');
  });

  it('getOrLoad loads once while other callers wait for the lease holder', async () => {
    const { table, load } = productTable('{"name":"Mug"}');
    const holderLoading = gate();
    const holderMayFinish = gate();
    const holder = createLeaseCache(server.connect(), options).getOrLoad('product:2', async () => {
      holderLoading.open(); // it holds the lease once it loads
      await holderMayFinish.opened;
      return load();
    });
    await Promise.race([holderLoading.opened, holder]);

    // A waiter's first pause lets the holder finish; by its next read the value is cached.
    const waiting = createLeaseCache(server.connect(), {
      ...options,
      sleep: async () => {
        holderMayFinish.open();
        await holder;
      },
    });
    const results = await Promise.all(Array.from({ length: 5 }, () => waiting.getOrLoad('product:2', load)));
    expect(await holder).toBe('{"name":"Mug"}');
    expect(results).toEqual(Array.from({ length: 5 }, () => '{"name":"Mug"}'));
    expect(table.loads, 'one load for six callers').toBe(1);
  });

  it('getOrLoad gives up waiting after busyRetries and loads without filling', async () => {
    const stuckHolder = createLeaseCache(server.connect(), options);
    const lease = await stuckHolder.read('product:3'); // takes the lease and never fills
    expect(lease.kind).toBe('miss');

    const sleeps: number[] = [];
    const waiter = createLeaseCache(server.connect(), {
      ...options,
      sleep: (ms) => {
        sleeps.push(ms);
        return Promise.resolve();
      },
    });
    const { table, load } = productTable('{"name":"Cap"}');
    expect(await waiter.getOrLoad('product:3', load)).toBe('{"name":"Cap"}');
    expect(sleeps).toEqual([50, 50, 50]);
    expect(table.loads).toBe(1);
    expect(await redis.exists(cacheKey('product:3')), 'no lease, no fill').toBe(0);
  });

  it('getOrLoad gives the lease back when the load fails', async () => {
    const cache = createLeaseCache(redis, options);
    const failure = new Error('database unavailable');
    let caught: unknown;
    try {
      await cache.getOrLoad('product:4', () => Promise.reject(failure));
    } catch (error) {
      caught = error;
    }
    expect(caught).toBe(failure);
    expect(await cache.read('product:4'), 'the next reader gets the lease at once').toMatchObject({
      kind: 'miss',
    });
  });
});
