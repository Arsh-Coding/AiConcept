// Acceptance tests for checkpoint 1.6 (SPEC.md, "Password reset"). Don't change the assertions.
import { setTimeout as sleep } from 'node:timers/promises';
import { describe, expect, it } from 'vitest';
import {
  latestEmailTo,
  login,
  problem,
  refreshHeader,
  registerUser,
  tokenFromEmail,
  uniqueEmail,
  type User,
} from '#tests/helpers/api.ts';
import { TEST_APP_URL } from '#tests/helpers/env.ts';
import { columnsContaining } from '#tests/helpers/inspect.ts';
import { MINUTE, SECOND } from '#tests/helpers/fakes.ts';
import { useTestApp } from '#tests/helpers/test-app.ts';

const NEW_PASSWORD = 'a brand new password for 2030';

describe('1.6 password reset', () => {
  const app = useTestApp();

  async function requestReset(user: User): Promise<string> {
    const before = app.mailer.to(user.email).length;
    const response = await app.http.post('/auth/password-reset/request').send({ email: user.email });
    expect(response.status).toBe(202);
    for (let waited = 0; app.mailer.to(user.email).length === before; waited += 25) {
      if (waited > 5_000) throw new Error('no reset email');
      await sleep(25);
    }
    return tokenFromEmail(await latestEmailTo(app, user.email));
  }

  const confirm = (token: string, newPassword = NEW_PASSWORD) =>
    app.http.post('/auth/password-reset/confirm').send({ token, newPassword });

  it('answers 202 for an unknown email and sends nothing', async () => {
    const response = await app.http
      .post('/auth/password-reset/request')
      .send({ email: uniqueEmail('nobody') });
    expect(response.status).toBe(202);
    await sleep(300);
    expect(app.mailer.sent).toHaveLength(0);
  });

  it('emails a reset link, sets the new password and revokes existing sessions', async () => {
    const user = await registerUser(app);
    const session = await login(app, user);

    const token = await requestReset(user);
    const email = await latestEmailTo(app, user.email);
    expect(email.text).toContain(`${TEST_APP_URL}/reset-password?token=`);
    expect(token.length, '32 random bytes in base64url are 43 characters').toBeGreaterThanOrEqual(43);

    expect((await confirm(token)).status).toBe(204);

    const oldPassword = await app.http
      .post('/auth/login')
      .send({ email: user.email, password: user.password });
    expect(oldPassword.status).toBe(401);
    const newPassword = await app.http
      .post('/auth/login')
      .send({ email: user.email, password: NEW_PASSWORD });
    expect(newPassword.status).toBe(200);

    const oldSession = await app.http.post('/auth/refresh').set(refreshHeader(session.refreshToken));
    expect(oldSession.status, 'sessions from before the reset are revoked').toBe(401);
  });

  it('accepts each reset token only once', async () => {
    const user = await registerUser(app);
    const token = await requestReset(user);
    expect((await confirm(token)).status).toBe(204);

    const second = await confirm(token, 'yet another new password 2030');
    expect(second.status).toBe(400);
    expect(problem(second).type).toMatch(/invalid-reset-token$/);
  });

  it('expires reset tokens 30 minutes after they are issued', async () => {
    const early = await registerUser(app);
    const late = await registerUser(app);
    const earlyToken = await requestReset(early);
    const lateToken = await requestReset(late);

    app.clock.advance(30 * MINUTE - SECOND);
    expect((await confirm(earlyToken)).status).toBe(204);

    app.clock.advance(2 * SECOND);
    const expired = await confirm(lateToken);
    expect(expired.status).toBe(400);
    expect(problem(expired).type).toMatch(/invalid-reset-token$/);
  });

  it('invalidates earlier unused tokens when a new one is requested', async () => {
    const user = await registerUser(app);
    const first = await requestReset(user);
    const second = await requestReset(user);

    expect((await confirm(first)).status).toBe(400);
    expect((await confirm(second)).status).toBe(204);
  });

  it('validates the new password like registration does', async () => {
    const user = await registerUser(app);
    const token = await requestReset(user);
    const response = await confirm(token, 'too short');
    expect(response.status).toBe(400);
    expect(problem(response).type).toMatch(/validation-error$/);
  });

  it('rejects a token it never issued', async () => {
    const response = await confirm('aW52ZW50ZWQtcmVzZXQtdG9rZW4tdGhhdC1kb2VzLW5vdC1leGlzdA');
    expect(response.status).toBe(400);
    expect(problem(response).type).toMatch(/invalid-reset-token$/);
  });

  it('stores reset tokens only as hashes', async () => {
    const user = await registerUser(app);
    const token = await requestReset(user);
    expect(await columnsContaining(app.sql, token)).toEqual([]);
  });
});
