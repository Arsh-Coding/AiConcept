// Acceptance tests for checkpoint 1.6 (SPEC.md, "1.6 Authentication"). Don't change the assertions.
import { describe, expect, it } from 'vitest';
import { login, problem, refreshCookieFrom, registerUser, signUp, uniqueEmail } from '#tests/helpers/api.ts';
import { decodeJwt, encodeJwtPart } from '#tests/helpers/inspect.ts';
import { MINUTE, SECOND } from '#tests/helpers/fakes.ts';
import { useTestApp } from '#tests/helpers/test-app.ts';

describe('1.6 login', () => {
  const app = useTestApp();

  it('returns a 15-minute access token for the user and sets a hardened refresh cookie', async () => {
    const user = await registerUser(app);
    const response = await app.http.post('/auth/login').send({ email: user.email, password: user.password });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ accessToken: expect.any(String), tokenType: 'Bearer', expiresIn: 900 });

    const { payload } = decodeJwt(response.body.accessToken);
    expect(payload['sub']).toBe(user.id);
    expect(payload['iat']).toBe(Math.floor(app.clock.now().getTime() / 1_000));
    expect(Number(payload['exp']) - Number(payload['iat'])).toBe(900);

    const cookie = refreshCookieFrom(response);
    expect(cookie, 'refresh_token cookie').toBeDefined();
    expect(cookie?.value.length, '32 random bytes in base64url are 43 characters').toBeGreaterThanOrEqual(43);
    expect(cookie?.attributes).toMatchObject({
      httponly: true,
      secure: true,
      path: '/auth',
      'max-age': '2592000',
    });
    expect(String(cookie?.attributes['samesite']).toLowerCase()).toBe('strict');
  });

  it('accepts the email in any letter case', async () => {
    const user = await registerUser(app);
    const response = await app.http
      .post('/auth/login')
      .send({ email: ` ${user.email.toUpperCase()} `, password: user.password });
    expect(response.status).toBe(200);
  });

  it('gives the same 401 for a wrong password and an unknown email', async () => {
    const user = await registerUser(app);
    const wrongPassword = await app.http
      .post('/auth/login')
      .send({ email: user.email, password: 'not the right password at all' });
    const unknownEmail = await app.http
      .post('/auth/login')
      .send({ email: uniqueEmail(), password: 'not the right password at all' });

    expect(wrongPassword.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    expect(problem(wrongPassword).type).toMatch(/invalid-credentials$/);
    const withoutRequestId = (body: Record<string, unknown>) => ({ ...body, requestId: undefined });
    expect(withoutRequestId(wrongPassword.body)).toEqual(withoutRequestId(unknownEmail.body));
    expect(refreshCookieFrom(wrongPassword)).toBeUndefined();
  });

  it('accepts a password typed in a different Unicode normalization form', async () => {
    const composed = 'caf\u00e9 society meetings 2030'; // é as one code point (NFC)
    const decomposed = composed.normalize('NFD'); // é as e + combining accent
    const user = await registerUser(app, { password: composed });
    const response = await app.http.post('/auth/login').send({ email: user.email, password: decomposed });
    expect(response.status).toBe(200);
  });

  it('rejects a malformed login body with 400', async () => {
    const response = await app.http.post('/auth/login').send({ email: 'not-an-email' });
    expect(response.status).toBe(400);
    expect(problem(response).type).toMatch(/validation-error$/);
  });
});

describe('1.6 access tokens', () => {
  const app = useTestApp();

  it('GET /me returns the logged-in user', async () => {
    const session = await signUp(app, { name: 'Margaret' });
    const response = await app.http.get('/me').set(session.auth);
    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      user: {
        id: session.user.id,
        email: session.user.email,
        name: 'Margaret',
        createdAt: session.user.createdAt,
      },
    });
  });

  it.each([
    ['no Authorization header', undefined],
    ['a non-Bearer scheme', 'Basic dXNlcjpwYXNz'],
    ['a token that is not a JWT', 'Bearer not-a-jwt'],
    ['an empty Bearer token', 'Bearer '],
  ])('GET /me rejects %s with 401', async (_label, header) => {
    const request = app.http.get('/me');
    if (header !== undefined) void request.set('Authorization', header);
    const response = await request;
    expect(response.status).toBe(401);
    expect(problem(response).type).toMatch(/unauthorized$/);
  });

  it('rejects a token whose payload was changed', async () => {
    const victim = await signUp(app);
    const attacker = await signUp(app);
    const [header = '', , signature = ''] = attacker.accessToken.split('.');
    const { payload } = decodeJwt(attacker.accessToken);
    const forged = `${header}.${encodeJwtPart({ ...payload, sub: victim.user.id })}.${signature}`;

    const response = await app.http.get('/me').set('Authorization', `Bearer ${forged}`);
    expect(response.status).toBe(401);
  });

  it('rejects an unsigned token (alg: none)', async () => {
    const session = await signUp(app);
    const { payload } = decodeJwt(session.accessToken);
    const unsigned = `${encodeJwtPart({ alg: 'none', typ: 'JWT' })}.${encodeJwtPart(payload)}.`;

    const response = await app.http.get('/me').set('Authorization', `Bearer ${unsigned}`);
    expect(response.status).toBe(401);
  });

  it('accepts a token until it expires 15 minutes after login', async () => {
    const session = await signUp(app);

    app.clock.advance(15 * MINUTE - SECOND);
    expect((await app.http.get('/me').set(session.auth)).status).toBe(200);

    app.clock.advance(2 * SECOND);
    const expired = await app.http.get('/me').set(session.auth);
    expect(expired.status).toBe(401);
    expect(problem(expired).type).toMatch(/unauthorized$/);
  });

  it('keeps working for a second login while the first token is still valid', async () => {
    const user = await registerUser(app);
    const first = await login(app, user);
    const second = await login(app, user);
    expect((await app.http.get('/me').set(first.auth)).status).toBe(200);
    expect((await app.http.get('/me').set(second.auth)).status).toBe(200);
  });
});
