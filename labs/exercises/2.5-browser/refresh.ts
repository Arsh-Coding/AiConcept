/**
 * Exercise 2 (checkpoint 2.5): a fetch wrapper that refreshes the access token safely.
 *
 * The UI keeps the access token (valid 15 minutes) in memory and the refresh token in an HttpOnly
 * cookie it can't read. When the access token expires, API calls fail with 401 and the UI calls
 * POST /auth/refresh. The trap: your API rotates refresh tokens and treats reuse as theft (1.6). If
 * ten requests fail at once and each one calls refresh, the second refresh presents a token the
 * first one just rotated, the API revokes the whole family, and the user is logged out for nothing.
 * So refresh must be single-flight: at most one refresh in progress, shared by every caller.
 * (With several tabs open, the same rule must hold across tabs, which takes the Web Locks API; this
 * lab covers one tab.)
 *
 * TODO: implement `createAuthedFetch(options)`. It returns `{ fetch, setToken }`:
 * - `setToken(token)` starts a session with the token from POST /auth/login. The token expires
 *   `expiresIn` seconds after `options.now()` (milliseconds).
 * - `fetch(input, init)` calls `options.fetch(input, init)` with `Authorization: Bearer <token>`
 *   added to the caller's headers (keep the others, the method and the body).
 * - Before sending, refresh first if there's no token yet (after a page reload the cookie may still
 *   hold a session) or if the token expires within `refreshMarginMs` (default 60_000).
 * - On a 401, get a new token and retry the request once. If the 401 answered a token that has
 *   been replaced in the meantime (another request already refreshed), retry with the current token
 *   without refreshing again. A 401 on the retry goes back to the caller: never loop.
 * - Single flight: while a refresh runs, everyone who needs a token waits for that same refresh.
 *   `options.refresh` is never running twice at the same time.
 * - `options.refresh()` resolves with a new token, resolves with `null` when the API says the
 *   session is over (401 invalid-refresh-token), or rejects on network errors.
 *   - `null`: call `options.onLogout()` once, reject every waiting request with
 *     SessionExpiredError, and reject later requests the same way without calling `options.fetch`
 *     or `options.refresh`, until `setToken` starts a new session.
 *   - Rejection: reject the waiting requests with that error but keep the session, so the next
 *     request tries again. A network blip must not log the user out.
 * - Every other response (2xx, 403, 404, 429, 5xx) and every error from `options.fetch` goes back
 *   to the caller unchanged, without a refresh.
 * Bodies here are strings or absent: a retried request sends its body a second time.
 *
 * Docs: https://developer.mozilla.org/en-US/docs/Web/API/Fetch_API/Using_Fetch
 *       https://developer.mozilla.org/en-US/docs/Web/API/Web_Locks_API
 */
import { todo } from '../../todo.ts';

export interface AccessToken {
  readonly accessToken: string;
  /** Seconds until the token expires, as POST /auth/login and /auth/refresh return it (900). */
  readonly expiresIn: number;
}

export interface AuthedFetchOptions {
  /** Sends one request: the browser's fetch in the UI, a fake API in the tests. */
  readonly fetch: (input: string, init?: RequestInit) => Promise<Response>;
  /** Calls POST /auth/refresh with the cookie. `null` means the session is over. */
  readonly refresh: () => Promise<AccessToken | null>;
  /** Clears the UI state and shows the login page. */
  readonly onLogout: () => void;
  /** Current time in milliseconds. */
  readonly now: () => number;
  /** Refresh early when the token expires within this many milliseconds. Default 60_000. */
  readonly refreshMarginMs?: number;
}

export interface AuthedFetch {
  fetch(input: string, init?: RequestInit): Promise<Response>;
  setToken(token: AccessToken): void;
}

/** Provided (not part of the exercise): reject with this when the user must sign in again. */
export class SessionExpiredError extends Error {
  override name = 'SessionExpiredError';

  constructor() {
    super('The session has ended. Sign in again.');
  }
}

export function createAuthedFetch(options: AuthedFetchOptions): AuthedFetch {
  return todo('2.5', 'createAuthedFetch', options);
}
