/**
 * Exercise 1 (checkpoint 2.5): CORS for a browser client that sends credentials.
 *
 * The UI on https://app.example.com calls the API on https://api.example.com. Different origins,
 * so the browser lets the UI read an API response only if the response carries CORS headers. With
 * credentials involved (`credentials: 'include'` sends the refresh cookie), the rules are strict:
 * one exact origin in `Access-Control-Allow-Origin` (never `*`) plus
 * `Access-Control-Allow-Credentials: true`. CORS doesn't protect the API: the server still receives
 * and runs every request, and curl ignores CORS. It only decides which web pages may read responses.
 *
 * TODO 1a: `parseAllowedOrigins(value)` turns the CORS_ORIGINS variable
 * ("https://app.example.com, http://localhost:3001") into serialized origins, the exact form a
 * browser puts in the `Origin` header: lowercase scheme and host, no default port, no path.
 * - Entries are separated by commas. Spaces around them and empty entries are ignored, and an empty
 *   string gives an empty list.
 * - Normalize: `HTTPS://App.Example.com:443/` becomes `https://app.example.com`. A bare `/` path is
 *   fine; non-default ports stay (`http://localhost:3001`).
 * - Throw an Error whose message contains the bad entry for `*`, `null`, anything that doesn't parse
 *   as a URL, schemes other than http and https, a path other than `/`, a query, a fragment, or a
 *   user name or password.
 * - Each origin appears once, in first-seen order.
 *
 * TODO 1b: `corsDecision(request, policy)` decides which headers one response gets.
 * - Every decision's headers include `Vary: Origin`, even for requests without an `Origin` header,
 *   because the response depends on it and caches must keep the variants apart.
 * - No `Origin` header: `{ kind: 'not-cors' }` (curl, server-to-server calls, tests).
 * - A preflight is an OPTIONS request with `Access-Control-Request-Method`. Allowed when the origin
 *   is in the list (exact string match), the requested method is allowed, and every name in
 *   `Access-Control-Request-Headers` (comma-separated, any case) is allowed. Header and method
 *   names compare case-insensitively. An allowed preflight gets `Access-Control-Allow-Origin` (the
 *   request's origin), `Access-Control-Allow-Credentials: true` (only if the policy allows
 *   credentials), `Access-Control-Allow-Methods` and `Access-Control-Allow-Headers` (the policy's
 *   lists joined with ", ") and `Access-Control-Max-Age`.
 * - Any other request with an `Origin` is an actual CORS request. Allowed when the origin is in the
 *   list. It gets `Access-Control-Allow-Origin`, `Access-Control-Allow-Credentials: true` (if
 *   allowed) and `Access-Control-Expose-Headers` (the policy's list joined with ", ").
 * - A header whose list would be empty is left out.
 * - Rejected requests get no `Access-Control-*` headers at all, only `Vary: Origin`, and a reason,
 *   checked in this order: `null-origin`, `origin-not-allowed`, then for preflights
 *   `method-not-allowed` and `header-not-allowed`.
 *   `Origin: null` (sandboxed iframes, `file:` pages) is always rejected, even if a policy lists it.
 *   Origins compare as exact strings: `*` in a policy is not a wildcard and never appears in a header.
 * - A rejected actual request still reaches your route handler; the browser just won't let the page
 *   read the response. That's why CORS isn't access control.
 *
 * Docs: https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS
 *       https://fetch.spec.whatwg.org/#http-cors-protocol
 */
import { todo } from '../../todo.ts';

export interface CorsPolicy {
  /** Serialized origins, as parseAllowedOrigins returns them. */
  readonly allowedOrigins: readonly string[];
  /** Methods the UI may use, e.g. ['GET', 'POST', 'PATCH', 'DELETE']. */
  readonly allowedMethods: readonly string[];
  /** Request headers the UI may send, e.g. ['Authorization', 'Content-Type']. */
  readonly allowedHeaders: readonly string[];
  /** Response headers the UI may read besides the safelisted ones, e.g. ['X-Request-Id']. */
  readonly exposedHeaders: readonly string[];
  readonly allowCredentials: boolean;
  /** How long a browser may cache a preflight result. */
  readonly maxAgeSeconds: number;
}

export interface CorsRequest {
  readonly method: string;
  /** Header names in lowercase, like Node's `req.headers`. */
  readonly headers: Readonly<Record<string, string | undefined>>;
}

/** Response headers to add, with names as written in this file (e.g. `Access-Control-Allow-Origin`). */
export type CorsHeaders = Readonly<Record<string, string>>;

export type CorsRejection =
  'origin-not-allowed' | 'null-origin' | 'method-not-allowed' | 'header-not-allowed';

export type CorsDecision =
  | { readonly kind: 'not-cors'; readonly headers: CorsHeaders }
  | { readonly kind: 'preflight' | 'actual'; readonly allowed: true; readonly headers: CorsHeaders }
  | {
      readonly kind: 'preflight' | 'actual';
      readonly allowed: false;
      readonly reason: CorsRejection;
      readonly headers: CorsHeaders;
    };

/** Exercise 1a. */
export function parseAllowedOrigins(value: string): readonly string[] {
  return todo('2.5', 'parseAllowedOrigins', value);
}

/** Exercise 1b. */
export function corsDecision(request: CorsRequest, policy: CorsPolicy): CorsDecision {
  return todo('2.5', 'corsDecision', request, policy);
}
