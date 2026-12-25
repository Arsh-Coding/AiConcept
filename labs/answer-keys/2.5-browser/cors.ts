/** Reference solution for lab 2.5, exercise 1. */

export interface CorsPolicy {
  readonly allowedOrigins: readonly string[];
  readonly allowedMethods: readonly string[];
  readonly allowedHeaders: readonly string[];
  readonly exposedHeaders: readonly string[];
  readonly allowCredentials: boolean;
  readonly maxAgeSeconds: number;
}

export interface CorsRequest {
  readonly method: string;
  readonly headers: Readonly<Record<string, string | undefined>>;
}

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

function parseOrigin(entry: string): string {
  const invalid = (why: string) => new Error(`CORS_ORIGINS entry "${entry}" is not allowed: ${why}`);
  if (entry === '*' || entry === 'null') throw invalid('list exact origins; credentials rule out * and null');
  let url: URL;
  try {
    url = new URL(entry);
  } catch {
    throw invalid('not a URL');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw invalid('only http and https origins');
  if (url.username !== '' || url.password !== '') throw invalid('no user name or password');
  // `new URL('https://a.example')` has the path "/" too, so "/" is the only path an origin can have.
  if (url.pathname !== '/' || url.search !== '' || url.hash !== '') throw invalid('an origin has no path');
  // URL.origin is the serialization browsers send: lowercase host, default port dropped.
  return url.origin;
}

export function parseAllowedOrigins(value: string): readonly string[] {
  const origins = value
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry !== '')
    .map(parseOrigin);
  return [...new Set(origins)];
}

const VARY = { Vary: 'Origin' } as const;

/** "a, B ,c" -> ["a", "b", "c"]: names as a lowercase set, so comparisons ignore case. */
function nameSet(names: readonly string[]): Set<string> {
  return new Set(names.map((name) => name.trim().toLowerCase()).filter((name) => name !== ''));
}

function joined(name: string, values: readonly string[]): Record<string, string> {
  return values.length === 0 ? {} : { [name]: values.join(', ') };
}

export function corsDecision(request: CorsRequest, policy: CorsPolicy): CorsDecision {
  const origin = request.headers['origin'];
  if (origin === undefined) return { kind: 'not-cors', headers: VARY };

  const kind =
    request.method.toUpperCase() === 'OPTIONS' &&
    request.headers['access-control-request-method'] !== undefined
      ? 'preflight'
      : 'actual';
  const reject = (reason: CorsRejection): CorsDecision => ({ kind, allowed: false, reason, headers: VARY });

  // Sandboxed iframes and file: pages send "null"; an attacker can produce it on purpose.
  if (origin === 'null') return reject('null-origin');
  // Exact string comparison: no wildcards, no suffix or prefix matching.
  if (!policy.allowedOrigins.includes(origin)) return reject('origin-not-allowed');

  const base = {
    'Access-Control-Allow-Origin': origin,
    ...(policy.allowCredentials ? { 'Access-Control-Allow-Credentials': 'true' } : {}),
  };

  if (kind === 'actual') {
    return {
      kind,
      allowed: true,
      headers: { ...base, ...joined('Access-Control-Expose-Headers', policy.exposedHeaders), ...VARY },
    };
  }

  const method = request.headers['access-control-request-method'] ?? '';
  if (!nameSet(policy.allowedMethods).has(method.trim().toLowerCase())) return reject('method-not-allowed');

  const allowedHeaders = nameSet(policy.allowedHeaders);
  const requested = nameSet((request.headers['access-control-request-headers'] ?? '').split(','));
  for (const name of requested) {
    if (!allowedHeaders.has(name)) return reject('header-not-allowed');
  }

  return {
    kind,
    allowed: true,
    headers: {
      ...base,
      ...joined('Access-Control-Allow-Methods', policy.allowedMethods),
      ...joined('Access-Control-Allow-Headers', policy.allowedHeaders),
      'Access-Control-Max-Age': String(policy.maxAgeSeconds),
      ...VARY,
    },
  };
}
