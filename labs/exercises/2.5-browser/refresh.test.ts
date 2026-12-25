import { describe, expect, it } from 'vitest';
import {
  createAuthedFetch,
  SessionExpiredError,
  type AccessToken,
  type AuthedFetchOptions,
} from '#impl/2.5-browser/refresh.ts';

interface Deferred<T> {
  readonly promise: Promise<T>;
  resolve(value: T): void;
}

function deferred<T>(): Deferred<T> {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

/** Lets every queued promise callback run before the test continues. */
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

const token = (accessToken: string, expiresIn = 900): AccessToken => ({ accessToken, expiresIn });

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

interface SentRequest {
  readonly url: string;
  readonly method: string;
  readonly auth: string | null;
  readonly body: unknown;
  readonly headers: Headers;
}

/** A fake API: 200 for tokens in `valid`, 401 for anything else. */
function fakeApi() {
  const valid = new Set<string>();
  const sent: SentRequest[] = [];
  const fixedStatus = new Map<string, number>();
  const holds: Deferred<undefined>[] = [];
  const failures: Error[] = [];
  let revoked = false;

  const respond = (url: string, auth: string | null): Response => {
    const fixed = fixedStatus.get(url);
    if (fixed !== undefined) return json(fixed, {});
    const accepted = !revoked && auth !== null && valid.has(auth.replace(/^Bearer /, ''));
    return accepted ? json(200, { ok: true }) : json(401, { type: '/problems/unauthorized' });
  };

  return {
    valid,
    sent,
    fixedStatus,
    /** Every token is rejected from now on (the user was deactivated). */
    revokeAll: () => {
      revoked = true;
    },
    /** The next request's response waits until the returned function is called. */
    holdNext: () => {
      const hold = deferred<undefined>();
      holds.push(hold);
      return () => {
        hold.resolve(undefined);
      };
    },
    /** The next request fails like a dropped connection. */
    failNext: (error: Error) => {
      failures.push(error);
    },
    fetch: (url: string, init?: RequestInit): Promise<Response> => {
      const headers = new Headers(init?.headers);
      const auth = headers.get('authorization');
      sent.push({ url, method: init?.method ?? 'GET', auth, body: init?.body ?? null, headers });
      const failure = failures.shift();
      if (failure !== undefined) return Promise.reject(failure);
      const hold = holds.shift();
      return hold === undefined
        ? Promise.resolve(respond(url, auth))
        : hold.promise.then(() => respond(url, auth));
    },
  };
}

type RefreshResult = AccessToken | null | Error;

/** A fake POST /auth/refresh that returns `results` in order (the last one repeats). */
function fakeRefresh(api: ReturnType<typeof fakeApi>, results: readonly RefreshResult[]) {
  let calls = 0;
  let running = 0;
  let maxRunning = 0;
  let gate: Promise<undefined> = Promise.resolve(undefined);
  return {
    calls: () => calls,
    maxConcurrent: () => maxRunning,
    /** Refreshes wait until the returned function is called. */
    hold: () => {
      const open = deferred<undefined>();
      gate = open.promise;
      return () => {
        open.resolve(undefined);
      };
    },
    refresh: async (): Promise<AccessToken | null> => {
      calls += 1;
      running += 1;
      maxRunning = Math.max(maxRunning, running);
      try {
        await gate;
        const result = results[Math.min(calls, results.length) - 1] ?? null;
        if (result instanceof Error) throw result;
        if (result !== null) api.valid.add(result.accessToken);
        return result;
      } finally {
        running -= 1;
      }
    },
  };
}

function setup(results: readonly RefreshResult[] = [token('T2')], extra: Partial<AuthedFetchOptions> = {}) {
  let now = 0;
  let logouts = 0;
  const api = fakeApi();
  const refresher = fakeRefresh(api, results);
  const client = createAuthedFetch({
    fetch: api.fetch,
    refresh: refresher.refresh,
    onLogout: () => {
      logouts += 1;
    },
    now: () => now,
    ...extra,
  });
  return {
    api,
    refresher,
    client,
    logouts: () => logouts,
    setNow: (ms: number) => {
      now = ms;
    },
  };
}

const statuses = (responses: readonly Response[]) => responses.map((response) => response.status);

describe('2. authed fetch with single-flight refresh', () => {
  it("sends the bearer token and keeps the caller's method, headers and body", async () => {
    const { api, client } = setup();
    api.valid.add('T1');
    client.setToken(token('T1'));
    const response = await client.fetch('/orgs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'k-1' },
      body: '{"name":"Acme"}',
    });
    expect(response.status).toBe(200);
    expect(api.sent).toHaveLength(1);
    const [sent] = api.sent;
    expect(sent).toMatchObject({ url: '/orgs', method: 'POST', auth: 'Bearer T1', body: '{"name":"Acme"}' });
    expect(sent?.headers.get('content-type')).toBe('application/json');
    expect(sent?.headers.get('idempotency-key')).toBe('k-1');
  });

  it('refreshes once and retries a request that got 401', async () => {
    const { api, client, refresher } = setup([token('T2')]);
    client.setToken(token('T1')); // the API no longer accepts T1
    const response = await client.fetch('/me', { method: 'PATCH', body: '{"name":"Ada"}' });
    expect(response.status).toBe(200);
    expect(refresher.calls()).toBe(1);
    expect(api.sent.map((request) => request.auth)).toEqual(['Bearer T1', 'Bearer T2']);
    expect(api.sent.map((request) => request.body)).toEqual(['{"name":"Ada"}', '{"name":"Ada"}']);
  });

  it('uses one refresh for ten requests that fail at the same time', async () => {
    const { api, client, refresher } = setup([token('T2')]);
    client.setToken(token('T1'));
    const release = refresher.hold();
    const all = Promise.all(Array.from({ length: 10 }, (_, i) => client.fetch(`/orgs/${i}`)));
    await settle();
    await settle();
    expect(refresher.calls(), 'concurrent 401s must share one refresh').toBe(1);
    release();
    expect(statuses(await all)).toEqual(Array.from({ length: 10 }, () => 200));
    expect(refresher.calls()).toBe(1);
    expect(refresher.maxConcurrent()).toBe(1);
    expect(api.sent.filter((request) => request.auth === 'Bearer T1')).toHaveLength(10);
    expect(api.sent.filter((request) => request.auth === 'Bearer T2')).toHaveLength(10);
  });

  it('returns a second 401 to the caller instead of refreshing again', async () => {
    const { api, client, refresher } = setup([token('T2'), token('T3')]);
    api.revokeAll();
    client.setToken(token('T1'));
    const response = await client.fetch('/me');
    expect(response.status).toBe(401);
    expect(refresher.calls()).toBe(1);
    expect(api.sent).toHaveLength(2);
  });

  it('retries a late 401 with the current token when another request already refreshed', async () => {
    const { api, client, refresher } = setup([token('T2')]);
    client.setToken(token('T1'));
    const releaseSlow = api.holdNext();
    const slow = client.fetch('/slow'); // sent with T1, its 401 arrives late
    await settle();
    expect((await client.fetch('/fast')).status).toBe(200); // 401, refresh to T2, retry
    releaseSlow();
    expect((await slow).status).toBe(200);
    expect(refresher.calls(), 'the late 401 belongs to a token that was already replaced').toBe(1);
    expect(api.sent.filter((request) => request.url === '/slow').map((request) => request.auth)).toEqual([
      'Bearer T1',
      'Bearer T2',
    ]);
  });

  it('refreshes before sending when the token is about to expire', async () => {
    const { api, client, refresher, setNow } = setup([token('T2')]);
    api.valid.add('T1');
    client.setToken(token('T1', 900)); // expires at 900_000 ms
    setNow(900_000 - 60_001);
    await client.fetch('/a');
    expect(refresher.calls()).toBe(0);
    setNow(900_000 - 59_999);
    await client.fetch('/b');
    expect(refresher.calls()).toBe(1);
    expect(
      api.sent.map((request) => request.auth),
      'no 401 round trip',
    ).toEqual(['Bearer T1', 'Bearer T2']);
  });

  it('uses refreshMarginMs when given', async () => {
    const { api, client, refresher, setNow } = setup([token('T2')], { refreshMarginMs: 5_000 });
    api.valid.add('T1');
    client.setToken(token('T1', 900));
    setNow(900_000 - 30_000);
    await client.fetch('/a');
    expect(refresher.calls()).toBe(0);
    setNow(900_000 - 4_000);
    await client.fetch('/b');
    expect(refresher.calls()).toBe(1);
  });

  it('shares one early refresh between concurrent requests', async () => {
    const { api, client, refresher, setNow } = setup([token('T2')]);
    client.setToken(token('T1', 900));
    setNow(899_000);
    const release = refresher.hold();
    const all = Promise.all([client.fetch('/a'), client.fetch('/b'), client.fetch('/c')]);
    await settle();
    expect(refresher.calls()).toBe(1);
    release();
    expect(statuses(await all)).toEqual([200, 200, 200]);
    expect(refresher.calls()).toBe(1);
    expect(api.sent.map((request) => request.auth)).toEqual(['Bearer T2', 'Bearer T2', 'Bearer T2']);
  });

  it('refreshes first when there is no token yet (a page reload)', async () => {
    const { api, client, refresher } = setup([token('T1')]);
    expect((await client.fetch('/me')).status).toBe(200);
    expect(refresher.calls()).toBe(1);
    expect(api.sent.map((request) => request.auth)).toEqual(['Bearer T1']);
  });

  it('logs out once and rejects every waiting request when the session is over', async () => {
    const { client, refresher, logouts } = setup([null]);
    client.setToken(token('T1'));
    const release = refresher.hold();
    const outcomes = Promise.allSettled(Array.from({ length: 5 }, (_, i) => client.fetch(`/orgs/${i}`)));
    await settle();
    release();
    const results = await outcomes;
    for (const result of results) {
      expect(result.status).toBe('rejected');
      if (result.status === 'rejected') expect(result.reason).toBeInstanceOf(SessionExpiredError);
    }
    expect(logouts()).toBe(1);
    expect(refresher.calls()).toBe(1);
  });

  it('rejects later requests without network calls after logout, until setToken', async () => {
    const { api, client, refresher, logouts } = setup([null]);
    await expect(client.fetch('/me')).rejects.toBeInstanceOf(SessionExpiredError);
    expect(logouts()).toBe(1);
    expect(api.sent).toHaveLength(0);

    await expect(client.fetch('/orgs')).rejects.toBeInstanceOf(SessionExpiredError);
    expect(api.sent).toHaveLength(0);
    expect(refresher.calls()).toBe(1);
    expect(logouts()).toBe(1);

    api.valid.add('T9');
    client.setToken(token('T9'));
    expect((await client.fetch('/orgs')).status).toBe(200);
  });

  it('keeps the session when the refresh fails with a network error', async () => {
    const { client, refresher, logouts } = setup([new Error('network down'), token('T2')]);
    client.setToken(token('T1'));
    await expect(client.fetch('/me')).rejects.toThrow('network down');
    expect(logouts()).toBe(0);
    expect((await client.fetch('/me')).status).toBe(200);
    expect(refresher.calls()).toBe(2);
  });

  it.each([403, 404, 429, 500, 503])('returns a %i response without refreshing', async (status) => {
    const { api, client, refresher } = setup();
    api.valid.add('T1');
    client.setToken(token('T1'));
    api.fixedStatus.set('/x', status);
    expect((await client.fetch('/x')).status).toBe(status);
    expect(refresher.calls()).toBe(0);
    expect(api.sent).toHaveLength(1);
  });

  it('passes network errors from fetch through without refreshing', async () => {
    const { api, client, refresher } = setup();
    client.setToken(token('T1'));
    api.failNext(new TypeError('fetch failed'));
    await expect(client.fetch('/x')).rejects.toThrow('fetch failed');
    expect(refresher.calls()).toBe(0);
  });
});
