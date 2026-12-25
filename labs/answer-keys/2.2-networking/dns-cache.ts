/** Reference solution for lab 2.2, exercise 2. */

export type ResolverAnswer =
  | { readonly kind: 'addresses'; readonly addresses: readonly string[]; readonly ttlSeconds: number }
  | { readonly kind: 'nxdomain'; readonly negativeTtlSeconds: number };

export type Resolver = (name: string) => Promise<ResolverAnswer>;

export interface DnsCacheOptions {
  readonly resolve: Resolver;
  readonly now: () => number;
  readonly minTtlMs: number;
  readonly maxTtlMs: number;
  readonly maxNegativeTtlMs: number;
  readonly staleWindowMs: number;
  readonly staleTtlMs: number;
}

export type LookupResult =
  | { readonly found: true; readonly addresses: readonly string[]; readonly stale: boolean }
  | { readonly found: false };

export interface DnsCache {
  lookup(name: string): Promise<LookupResult>;
}

interface Entry {
  readonly addresses: readonly string[] | undefined; // undefined: NXDOMAIN
  readonly expiresAt: number;
  /** Set after serving stale data: until then, answer from the cache without asking again. */
  staleUntil: number | undefined;
}

const normalize = (name: string): string => name.toLowerCase().replace(/\.$/, '');

export function createDnsCache(options: DnsCacheOptions): DnsCache {
  const entries = new Map<string, Entry>();
  const inFlight = new Map<string, Promise<LookupResult>>();

  function store(name: string, addresses: readonly string[] | undefined, ttlMs: number): LookupResult {
    entries.set(name, { addresses, expiresAt: options.now() + ttlMs, staleUntil: undefined });
    return addresses === undefined ? { found: false } : { found: true, addresses, stale: false };
  }

  async function refresh(name: string, previous: Entry | undefined): Promise<LookupResult> {
    let answer: ResolverAnswer;
    try {
      answer = await options.resolve(name);
    } catch (error) {
      // RFC 8767: a resolver that can't refresh may keep answering with expired data for a
      // while. Better a slightly old address than an outage when the DNS servers are down.
      const now = options.now();
      const windowEnd = previous === undefined ? 0 : previous.expiresAt + options.staleWindowMs;
      if (previous?.addresses !== undefined && now < windowEnd) {
        previous.staleUntil = Math.min(now + options.staleTtlMs, windowEnd);
        return { found: true, addresses: previous.addresses, stale: true };
      }
      throw error;
    }
    if (answer.kind === 'nxdomain') {
      return store(name, undefined, Math.min(answer.negativeTtlSeconds * 1000, options.maxNegativeTtlMs));
    }
    const ttlMs = Math.min(Math.max(answer.ttlSeconds * 1000, options.minTtlMs), options.maxTtlMs);
    return store(name, answer.addresses, ttlMs);
  }

  return {
    lookup(rawName) {
      const name = normalize(rawName);
      const entry = entries.get(name);
      const now = options.now();
      if (entry !== undefined) {
        if (now < entry.expiresAt) {
          return Promise.resolve(
            entry.addresses === undefined
              ? { found: false }
              : { found: true, addresses: entry.addresses, stale: false },
          );
        }
        if (entry.addresses !== undefined && entry.staleUntil !== undefined && now < entry.staleUntil) {
          return Promise.resolve({ found: true, addresses: entry.addresses, stale: true });
        }
      }

      // Single-flight: everyone asking for this name while a lookup runs shares its promise.
      const running = inFlight.get(name);
      if (running !== undefined) return running;
      const promise = refresh(name, entry).finally(() => inFlight.delete(name));
      inFlight.set(name, promise);
      return promise;
    },
  };
}
