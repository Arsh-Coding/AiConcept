/** Reference solution for lab 5.2-security, exercise 3. */

export interface RedirectPolicy {
  readonly allowedOrigins: readonly string[];
  readonly fallback: string;
}

// eslint-disable-next-line no-control-regex -- matching control characters is the point
const FORBIDDEN = /[\u0000-\u001f\u007f\\]|\s/u;
/** Encoded `/`, `\`, `%` and control characters: one more decoding step makes them dangerous. */
const ENCODED_IN_PATH = /%(?:2f|5c|25|[01][0-9a-f]|7f)/i;
const PLACEHOLDER = 'https://redirect.invalid';

export function safeRedirect(returnTo: string | undefined, policy: RedirectPolicy): string {
  if (returnTo === undefined || returnTo === '' || returnTo.length > 2048) return policy.fallback;
  if (FORBIDDEN.test(returnTo)) return policy.fallback;

  if (returnTo.startsWith('/')) {
    if (returnTo.startsWith('//')) return policy.fallback;
    const pathPart = returnTo.split(/[?#]/, 1)[0] ?? '';
    if (ENCODED_IN_PATH.test(pathPart)) return policy.fallback;
    // Resolving against a placeholder normalizes the path; a changed origin means it wasn't one.
    const url = new URL(returnTo, PLACEHOLDER);
    if (url.origin !== PLACEHOLDER) return policy.fallback;
    return `${url.pathname}${url.search}${url.hash}`;
  }

  if (!URL.canParse(returnTo)) return policy.fallback;
  const url = new URL(returnTo);
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return policy.fallback;
  if (url.username !== '' || url.password !== '') return policy.fallback;
  const allowed = policy.allowedOrigins.map((origin) => new URL(origin).origin);
  // Origins are compared whole: a prefix check would accept https://app.example.com.evil.example.
  return allowed.includes(url.origin) ? url.href : policy.fallback;
}
