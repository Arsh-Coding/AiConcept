/**
 * Exercise 3 (checkpoint 5.2): validate a `returnTo` before redirecting to it (open redirect).
 *
 * A login page sends the user back to `?returnTo=` after signing in. Unchecked, a phishing link
 * like `https://app.example.com/login?returnTo=//evil.example/login` lands a freshly signed-in
 * user on the attacker's copy of the site, and OAuth flows leak codes the same way. Browsers are
 * generous parsers: they treat `\` as `/`, drop tabs and newlines inside URLs, and read `//host`
 * as another site. Allow two shapes and nothing else.
 *
 * `safeRedirect(returnTo, policy)` returns the value for the `Location` header:
 * - `policy.fallback` when `returnTo` is undefined, empty, longer than 2,048 characters, or
 *   rejected below.
 * - Rejected anywhere in the value: control characters (U+0000 to U+001F, U+007F), any whitespace
 *   (`/\s/u`, which covers spaces, tabs, newlines and Unicode spaces), and backslashes.
 * - A same-site path: starts with exactly one `/` (not `//`). In its path part (before `?` or `#`)
 *   it may not contain encoded slashes or backslashes (`%2f`, `%5c`), an encoded percent (`%25`)
 *   or encoded control characters (`%00` to `%1f`, `%7f`), in any letter case: one more decoding
 *   step anywhere would turn them into `//`. Accepted paths come back normalized: resolve them
 *   with `new URL(value, base)` against a placeholder base, check the origin didn't change, and
 *   return `pathname + search + hash` (`/a/../b` → `/b`, `/über` → `/%C3%BCber`).
 * - An absolute URL whose `origin` is one of `policy.allowedOrigins` (compare origins, never
 *   prefixes: `https://app.example.com.evil.example` starts with the allowed origin), with an
 *   `http:` or `https:` scheme and no username or password. It comes back as `url.href`.
 * - Anything else is rejected: `javascript:`, `data:`, schemes without slashes such as
 *   `https:evil.example` (which `new URL` reads as `https://evil.example/`), relative paths
 *   without a leading slash, `//evil.example` and `///evil.example`.
 *
 * Docs: https://cheatsheetseries.owasp.org/cheatsheets/Unvalidated_Redirects_and_Forwards_Cheat_Sheet.html,
 * https://url.spec.whatwg.org/#concept-basic-url-parser, https://developer.mozilla.org/en-US/docs/Web/API/URL/origin
 */
import { todo } from '../../todo.ts';

export interface RedirectPolicy {
  /** Origins a redirect may leave for, like `https://app.example.com`. */
  readonly allowedOrigins: readonly string[];
  /** Where to go instead, like `/`. */
  readonly fallback: string;
}

export function safeRedirect(returnTo: string | undefined, policy: RedirectPolicy): string {
  return todo('5.2', 'safeRedirect', returnTo, policy);
}
