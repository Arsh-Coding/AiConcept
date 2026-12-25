// Acceptance tests for checkpoint 1.6 (SPEC.md, "Tokens"). Don't change the assertions.
import { describe, expect, it } from 'vitest';
import {
  login,
  problem,
  refreshCookieFrom,
  refreshHeader,
  registerUser,
  signUp,
  type Session,
} from '#tests/helpers/api.ts';
import { columnsContaining } from '#tests/helpers/inspect.ts';
import { DAY, MINUTE } from '#tests/helpers/fakes.ts';
import { useTestApp, type TestApp } from '#tests/helpers/test-app.ts';

async function refresh(app: TestApp, refreshToken: string) {
  const response = await app.http.post('/auth/refresh').set(refreshHeader(refreshToken));
  return { response, next: refreshCookieFrom(response)?.value };
}

describe('1.6 refresh tokens', () => {
  const app = useTestApp();

  it('issues a new access token and rotates the refresh token', async () => {
    const session = await signUp(app);
    app.clock.advance(MINUTE);

    const { response, next } = await refresh(app, session.refreshToken);
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ accessToken: expect.any(String), tokenType: 'Bearer', expiresIn: 900 });
    expect(next, 'a new refresh_token cookie').toBeDefined();
    expect(next).not.toBe(session.refreshToken);

    const me = await app.http.get('/me').set('Authorization', `Bearer ${response.body.accessToken}`);
    expect(me.status).toBe(200);
  });

  it('rejects a request without a refresh cookie, and a token it never issued', async () => {
    const missing = await app.http.post('/auth/refresh');
    expect(missing.status).toBe(401);
    expect(problem(missing).type).toMatch(/invalid-refresh-token$/);

    const { response: unknown } = await refresh(
      app,
      'aW52ZW50ZWQtdG9rZW4tdGhhdC10aGUtc2VydmVyLW5ldmVyLWlzc3VlZA',
    );
    expect(unknown.status).toBe(401);
  });

  it('treats reuse of a rotated token as theft and revokes the whole family', async () => {
    const session = await signUp(app);
    const { next: second } = await refresh(app, session.refreshToken);
    expect(second).toBeDefined();

    const { response: reuse } = await refresh(app, session.refreshToken);
    expect(reuse.status, 'the rotated token must not work again').toBe(401);

    const { response: afterTheft } = await refresh(app, second ?? '');
    expect(afterTheft.status, 'reuse revokes the newest token in the family too').toBe(401);
  });

  it('keeps other logins working when one family is revoked', async () => {
    const user = await registerUser(app);
    const laptop = await login(app, user);
    const phone = await login(app, user);

    await refresh(app, laptop.refreshToken);
    await refresh(app, laptop.refreshToken); // reuse: revokes the laptop family only

    const { response } = await refresh(app, phone.refreshToken);
    expect(response.status).toBe(200);
  });

  it('expires a family after 30 days without a refresh', async () => {
    const active = await signUp(app);
    const idle = await signUp(app);

    app.clock.advance(29 * DAY);
    const { response: stillActive } = await refresh(app, active.refreshToken);
    expect(stillActive.status).toBe(200);

    app.clock.advance(1 * DAY + MINUTE); // idle family: 30 days and a minute without use
    const { response: expired } = await refresh(app, idle.refreshToken);
    expect(expired.status).toBe(401);
  });

  it('expires a family 90 days after login even when it is used regularly', async () => {
    let token = (await signUp(app)).refreshToken;
    for (const day of [20, 40, 60, 80]) {
      app.clock.advance(20 * DAY);
      const { response, next } = await refresh(app, token);
      expect(response.status, `refresh on day ${day}`).toBe(200);
      token = next ?? '';
    }
    app.clock.advance(20 * DAY); // day 100: used 20 days ago, but 100 days since login
    const { response } = await refresh(app, token);
    expect(response.status).toBe(401);
  });

  it('stores refresh tokens only as hashes', async () => {
    const session = await signUp(app);
    const { next } = await refresh(app, session.refreshToken);
    expect(await columnsContaining(app.sql, session.refreshToken)).toEqual([]);
    expect(await columnsContaining(app.sql, next ?? 'missing')).toEqual([]);
  });
});

describe('1.6 logout', () => {
  const app = useTestApp();

  async function logout(session?: Session) {
    const request = app.http.post('/auth/logout');
    if (session !== undefined) void request.set(refreshHeader(session.refreshToken));
    return request;
  }

  it('revokes the refresh token and clears the cookie', async () => {
    const session = await signUp(app);
    const response = await logout(session);

    expect(response.status).toBe(204);
    const cleared = refreshCookieFrom(response);
    expect(cleared?.value).toBe('');
    expect(cleared?.attributes['path']).toBe('/auth');
    const maxAge = cleared?.attributes['max-age'];
    const expires = cleared?.attributes['expires'];
    expect(
      maxAge === '0' || (typeof expires === 'string' && new Date(expires).getTime() <= Date.now()),
      'the cookie is expired',
    ).toBe(true);

    const { response: afterLogout } = await refresh(app, session.refreshToken);
    expect(afterLogout.status).toBe(401);
  });

  it('answers 204 even without a cookie', async () => {
    expect((await logout()).status).toBe(204);
  });
});
