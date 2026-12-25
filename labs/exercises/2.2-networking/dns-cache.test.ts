import { beforeEach, describe, expect, it } from 'vitest';
import {
  createDnsCache,
  type DnsCacheOptions,
  type ResolverAnswer,
} from '#impl/2.2-networking/dns-cache.ts';

let now = 0;

/** A scripted resolver that records every call. */
function createResolver() {
  const calls: string[] = [];
  let next: () => Promise<ResolverAnswer> = () => Promise.reject(new Error('no answer scripted'));
  return {
    calls,
    resolve: (name: string): Promise<ResolverAnswer> => {
      calls.push(name);
      return next();
    },
    answer(answer: ResolverAnswer): void {
      next = () => Promise.resolve(answer);
    },
    fail(message = 'SERVFAIL'): void {
      next = () => Promise.reject(new Error(message));
    },
    /** Calls from now on wait until the test settles them. */
    hold() {
      const { promise, resolve, reject } = Promise.withResolvers<ResolverAnswer>();
      next = () => promise;
      return {
        release: resolve,
        fail: (message = 'SERVFAIL') => {
          reject(new Error(message));
        },
      };
    },
  };
}

const addresses = (ttlSeconds: number, ...ips: string[]): ResolverAnswer => ({
  kind: 'addresses',
  addresses: ips.length > 0 ? ips : ['10.0.0.1'],
  ttlSeconds,
});
const nxdomain = (negativeTtlSeconds: number): ResolverAnswer => ({ kind: 'nxdomain', negativeTtlSeconds });

function setup(overrides: Partial<DnsCacheOptions> = {}) {
  const resolver = createResolver();
  const cache = createDnsCache({
    resolve: resolver.resolve,
    now: () => now,
    minTtlMs: 1_000,
    maxTtlMs: 300_000,
    maxNegativeTtlMs: 60_000,
    staleWindowMs: 86_400_000,
    staleTtlMs: 30_000,
    ...overrides,
  });
  return { resolver, cache };
}

const fresh = (...ips: string[]) => ({ found: true, addresses: ips, stale: false });
const stale = (...ips: string[]) => ({ found: true, addresses: ips, stale: true });

beforeEach(() => {
  now = 1_000_000;
});

describe('2. createDnsCache: caching', () => {
  it('calls the resolver once, then serves the cache until the TTL ends', async () => {
    const { resolver, cache } = setup();
    resolver.answer(addresses(60));
    await expect(cache.lookup('api.example.com')).resolves.toEqual(fresh('10.0.0.1'));
    now += 59_999;
    await expect(cache.lookup('api.example.com')).resolves.toEqual(fresh('10.0.0.1'));
    expect(resolver.calls).toHaveLength(1);
    now += 1;
    await cache.lookup('api.example.com');
    expect(resolver.calls).toHaveLength(2);
  });

  it('clamps TTLs to the configured range', async () => {
    const { resolver, cache } = setup();
    resolver.answer(addresses(0));
    await cache.lookup('zero.example.com');
    now += 999;
    await cache.lookup('zero.example.com');
    expect(resolver.calls, 'TTL 0 is cached for minTtlMs').toHaveLength(1);
    now += 1;
    await cache.lookup('zero.example.com');
    expect(resolver.calls).toHaveLength(2);

    resolver.answer(addresses(86_400));
    await cache.lookup('day.example.com');
    now += 299_999;
    await cache.lookup('day.example.com');
    expect(resolver.calls, 'a one-day TTL is capped at maxTtlMs').toHaveLength(3);
    now += 1;
    await cache.lookup('day.example.com');
    expect(resolver.calls).toHaveLength(4);
  });

  it('treats names case-insensitively and ignores a trailing dot', async () => {
    const { resolver, cache } = setup();
    resolver.answer(addresses(60));
    await cache.lookup('API.Example.COM.');
    await cache.lookup('api.example.com');
    expect(resolver.calls).toEqual(['api.example.com']);
  });

  it('caches NXDOMAIN for its negative TTL, capped at maxNegativeTtlMs', async () => {
    const { resolver, cache } = setup();
    resolver.answer(nxdomain(3_600));
    await expect(cache.lookup('typo.example.com')).resolves.toEqual({ found: false });
    now += 59_999;
    await expect(cache.lookup('typo.example.com')).resolves.toEqual({ found: false });
    expect(resolver.calls).toHaveLength(1);
    now += 1;
    resolver.answer(nxdomain(5));
    await cache.lookup('typo.example.com');
    expect(resolver.calls).toHaveLength(2);
    now += 5_000;
    await cache.lookup('typo.example.com');
    expect(resolver.calls, 'a short negative TTL is used as is').toHaveLength(3);
  });

  it('counts the TTL from when the answer arrives', async () => {
    const { resolver, cache } = setup();
    const call = resolver.hold();
    const pending = cache.lookup('slow.example.com');
    now += 5_000; // the resolver takes 5 s to answer
    call.release(addresses(10));
    await pending;
    now += 9_999;
    await cache.lookup('slow.example.com');
    expect(resolver.calls).toHaveLength(1);
    now += 1;
    resolver.answer(addresses(10));
    await cache.lookup('slow.example.com');
    expect(resolver.calls).toHaveLength(2);
  });
});

describe('2. createDnsCache: concurrency and failures', () => {
  it('shares one resolver call between concurrent lookups of a name', async () => {
    const { resolver, cache } = setup();
    const call = resolver.hold();
    const lookups = Array.from({ length: 10 }, () => cache.lookup('api.example.com'));
    expect(resolver.calls).toHaveLength(1);
    call.release(addresses(60, '10.0.0.7'));
    const results = await Promise.all(lookups);
    expect(results).toEqual(Array.from({ length: 10 }, () => fresh('10.0.0.7')));
  });

  it('resolves different names independently', async () => {
    const { resolver, cache } = setup();
    const call = resolver.hold();
    const lookups = [cache.lookup('a.example.com'), cache.lookup('b.example.com')];
    expect(resolver.calls).toEqual(['a.example.com', 'b.example.com']);
    call.release(addresses(60));
    await Promise.all(lookups);
  });

  it('gives every waiter the same failure, and does not cache it', async () => {
    const { resolver, cache } = setup();
    const call = resolver.hold();
    const lookups = Array.from({ length: 3 }, () => cache.lookup('api.example.com'));
    expect(resolver.calls).toHaveLength(1);
    call.fail('SERVFAIL');
    for (const lookup of lookups) await expect(lookup).rejects.toThrow('SERVFAIL');

    resolver.answer(addresses(60));
    await expect(cache.lookup('api.example.com')).resolves.toEqual(fresh('10.0.0.1'));
    expect(resolver.calls).toHaveLength(2);
  });

  it('rejects with the resolver error when nothing usable is cached', async () => {
    const { resolver, cache } = setup();
    resolver.answer(addresses(60));
    await cache.lookup('api.example.com');
    resolver.fail('connection timed out');
    await expect(cache.lookup('new.example.com')).rejects.toThrow('connection timed out');
  });
});

describe('2. createDnsCache: serving stale data', () => {
  async function expiredEntry(overrides: Partial<DnsCacheOptions> = {}) {
    const setupResult = setup(overrides);
    setupResult.resolver.answer(addresses(60));
    await setupResult.cache.lookup('api.example.com');
    now += 61_000; // expired one second ago
    return setupResult;
  }

  it('serves the expired answer when the resolver fails', async () => {
    const { resolver, cache } = await expiredEntry();
    resolver.fail();
    await expect(cache.lookup('api.example.com')).resolves.toEqual(stale('10.0.0.1'));
    expect(resolver.calls, 'it did try to refresh').toHaveLength(2);
  });

  it('keeps serving stale data for staleTtlMs without calling the resolver', async () => {
    const { resolver, cache } = await expiredEntry();
    resolver.fail();
    await cache.lookup('api.example.com');
    now += 29_999;
    await expect(cache.lookup('api.example.com')).resolves.toEqual(stale('10.0.0.1'));
    expect(resolver.calls).toHaveLength(2);
    now += 1;
    await expect(cache.lookup('api.example.com')).resolves.toEqual(stale('10.0.0.1'));
    expect(resolver.calls, 'after staleTtlMs it tries again').toHaveLength(3);
  });

  it('returns fresh data once the resolver recovers', async () => {
    const { resolver, cache } = await expiredEntry();
    resolver.fail();
    await cache.lookup('api.example.com');
    now += 30_000;
    resolver.answer(addresses(60, '10.0.0.2'));
    await expect(cache.lookup('api.example.com')).resolves.toEqual(fresh('10.0.0.2'));
  });

  it('stops serving stale data at the end of the stale window', async () => {
    const { resolver, cache } = setup({ staleWindowMs: 120_000 });
    resolver.answer(addresses(60));
    const start = now;
    await cache.lookup('api.example.com'); // expires at start + 60 s, stale window ends at start + 180 s
    now = start + 170_000;
    resolver.fail();
    await expect(cache.lookup('api.example.com')).resolves.toEqual(stale('10.0.0.1'));
    now = start + 179_999;
    await expect(cache.lookup('api.example.com')).resolves.toEqual(stale('10.0.0.1'));
    expect(resolver.calls).toHaveLength(2);
    now = start + 180_000;
    await expect(cache.lookup('api.example.com')).rejects.toThrow('SERVFAIL');
  });

  it('treats NXDOMAIN as an answer, not as a failure', async () => {
    const { resolver, cache } = await expiredEntry();
    resolver.answer(nxdomain(30));
    await expect(cache.lookup('api.example.com')).resolves.toEqual({ found: false });
    now += 29_999;
    await expect(cache.lookup('api.example.com')).resolves.toEqual({ found: false });
    expect(resolver.calls).toHaveLength(2);
  });
});
