/**
 * Exercise 2 (checkpoint 2.2): a caching DNS lookup in front of a resolver.
 *
 * Node keeps no DNS cache of its own: every `dns.lookup()` (which `http.request`, `fetch` and
 * database clients call for you) runs `getaddrinfo` on the libuv threadpool, 4 threads by
 * default. Under load, lookups queue behind each other and behind file system and crypto work.
 * Services that call other hosts a lot put a small cache in front, and this is that cache, built
 * the way resolvers do it.
 *
 * TODO: implement `createDnsCache(options)` so that `lookup(name)`:
 * - Normalizes names: DNS names are case-insensitive and a trailing dot means the same name, so
 *   `API.Example.COM.` and `api.example.com` share one entry. Call the resolver with the
 *   normalized name.
 * - Caches an `addresses` answer for its TTL, clamped to [minTtlMs, maxTtlMs]. The TTL counts from
 *   when the answer arrives (`now()` after the resolver resolves). An entry stored at time T with
 *   TTL L is fresh while now < T + L; at T + L it's expired.
 * - Caches an `nxdomain` answer (the name doesn't exist) for its negative TTL, capped at
 *   maxNegativeTtlMs (RFC 2308), and returns `{ found: false }` during that time.
 * - Single-flight: concurrent lookups of the same name share one resolver call and get the same
 *   result or the same error. Different names resolve independently.
 * - Doesn't cache failures (the resolver rejecting: SERVFAIL, timeouts). The next lookup tries
 *   again.
 * - Serves stale data (RFC 8767): when an expired positive entry can't be refreshed because the
 *   resolver rejects, and the entry expired less than staleWindowMs ago, return it with
 *   `stale: true` instead of failing. Then keep returning it without calling the resolver for
 *   staleTtlMs (RFC 8767 recommends 30 s), so a broken resolver isn't hammered, but never past the
 *   end of the stale window. Outside the window, reject with the resolver's error.
 * - An `nxdomain` answer is a real answer, not a failure: it replaces a stale entry instead of
 *   triggering serve-stale.
 *
 * Docs: https://nodejs.org/api/dns.html#implementation-considerations,
 *       https://www.rfc-editor.org/rfc/rfc8767 (serve-stale), https://www.rfc-editor.org/rfc/rfc2308
 */
import { todo } from '../../todo.ts';

export type ResolverAnswer =
  | { readonly kind: 'addresses'; readonly addresses: readonly string[]; readonly ttlSeconds: number }
  | { readonly kind: 'nxdomain'; readonly negativeTtlSeconds: number };

/** Resolves a name, or rejects when the resolver fails (SERVFAIL, timeout, network error). */
export type Resolver = (name: string) => Promise<ResolverAnswer>;

export interface DnsCacheOptions {
  readonly resolve: Resolver;
  /** Current time in milliseconds. */
  readonly now: () => number;
  readonly minTtlMs: number;
  readonly maxTtlMs: number;
  readonly maxNegativeTtlMs: number;
  /** How long after expiry an entry may still be served when the resolver fails. */
  readonly staleWindowMs: number;
  /** After serving stale data, how long to keep serving it before asking the resolver again. */
  readonly staleTtlMs: number;
}

export type LookupResult =
  | { readonly found: true; readonly addresses: readonly string[]; readonly stale: boolean }
  | { readonly found: false };

export interface DnsCache {
  lookup(name: string): Promise<LookupResult>;
}

export function createDnsCache(options: DnsCacheOptions): DnsCache {
  return todo('2.2', 'createDnsCache', options);
}
