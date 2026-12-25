/** Reference solution for lab 2.5, exercise 2. */

export interface AccessToken {
  readonly accessToken: string;
  readonly expiresIn: number;
}

export interface AuthedFetchOptions {
  readonly fetch: (input: string, init?: RequestInit) => Promise<Response>;
  readonly refresh: () => Promise<AccessToken | null>;
  readonly onLogout: () => void;
  readonly now: () => number;
  readonly refreshMarginMs?: number;
}

export interface AuthedFetch {
  fetch(input: string, init?: RequestInit): Promise<Response>;
  setToken(token: AccessToken): void;
}

export class SessionExpiredError extends Error {
  override name = 'SessionExpiredError';

  constructor() {
    super('The session has ended. Sign in again.');
  }
}

export function createAuthedFetch(options: AuthedFetchOptions): AuthedFetch {
  const marginMs = options.refreshMarginMs ?? 60_000;
  let session: { readonly token: string; readonly expiresAt: number } | null = null;
  let loggedOut = false;
  // The one refresh in progress, shared by every caller that needs a token meanwhile.
  let inFlight: Promise<string> | null = null;

  async function runRefresh(): Promise<string> {
    const next = await options.refresh();
    if (next === null) {
      // The API ended the session: tell the UI once, however many requests were waiting.
      session = null;
      if (!loggedOut) {
        loggedOut = true;
        options.onLogout();
      }
      throw new SessionExpiredError();
    }
    session = { token: next.accessToken, expiresAt: options.now() + next.expiresIn * 1000 };
    return next.accessToken;
  }

  function refreshOnce(): Promise<string> {
    // `.finally` runs after the assignment, so a refresh that fails immediately still clears it.
    // A network error rejects the waiters but keeps `session`, so the next request tries again.
    inFlight ??= runRefresh().finally(() => {
      inFlight = null;
    });
    return inFlight;
  }

  async function tokenBeforeSending(): Promise<string> {
    if (loggedOut) throw new SessionExpiredError();
    if (inFlight !== null) return inFlight;
    if (session === null || session.expiresAt - options.now() <= marginMs) return refreshOnce();
    return session.token;
  }

  async function tokenAfter401(used: string): Promise<string> {
    if (loggedOut) throw new SessionExpiredError();
    if (inFlight !== null) return inFlight;
    // Another request already replaced the token this 401 was about: just use the new one.
    if (session !== null && session.token !== used) return session.token;
    return refreshOnce();
  }

  function send(input: string, init: RequestInit | undefined, token: string): Promise<Response> {
    const headers = new Headers(init?.headers);
    headers.set('Authorization', `Bearer ${token}`);
    return options.fetch(input, { ...init, headers });
  }

  return {
    async fetch(input, init) {
      const token = await tokenBeforeSending();
      const first = await send(input, init, token);
      if (first.status !== 401) return first;
      await first.body?.cancel(); // free the connection; nobody reads this body
      // Retry exactly once. A second 401 goes back to the caller, so this can never loop.
      return send(input, init, await tokenAfter401(token));
    },
    setToken(token) {
      session = { token: token.accessToken, expiresAt: options.now() + token.expiresIn * 1000 };
      loggedOut = false;
    },
  };
}
