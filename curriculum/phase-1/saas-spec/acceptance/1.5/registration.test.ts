// Acceptance tests for checkpoint 1.5 (SPEC.md, "1.5 Registration"). Don't change the assertions.
import { describe, expect, it } from 'vitest';
import { PASSWORD, problem, registerUser, uniqueEmail } from '#tests/helpers/api.ts';
import { columnsContaining, valuesStartingWith } from '#tests/helpers/inspect.ts';
import { useTestApp } from '#tests/helpers/test-app.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

describe('1.5 registration', () => {
  const app = useTestApp();

  it('creates a user with a normalized email and returns it without password fields', async () => {
    const response = await app.http
      .post('/auth/register')
      .send({ email: '  Ada.Lovelace@Example.COM ', password: PASSWORD, name: '  Ada Lovelace ' });
    expect(response.status).toBe(201);
    expect(response.body).toEqual({
      user: {
        id: expect.stringMatching(UUID),
        email: 'ada.lovelace@example.com',
        name: 'Ada Lovelace',
        createdAt: app.clock.now().toISOString(),
      },
    });
  });

  it('ignores fields it does not know, so clients cannot set them (mass assignment)', async () => {
    const forgedId = '00000000-0000-4000-8000-000000000000';
    const response = await app.http.post('/auth/register').send({
      email: uniqueEmail(),
      password: PASSWORD,
      name: 'Mallory',
      id: forgedId,
      role: 'admin',
      isAdmin: true,
      createdAt: '1999-01-01T00:00:00.000Z',
    });
    expect(response.status).toBe(201);
    expect(response.body.user.id).not.toBe(forgedId);
    expect(response.body.user.createdAt).toBe(app.clock.now().toISOString());
    expect(Object.keys(response.body.user).sort()).toEqual(['createdAt', 'email', 'id', 'name']);
  });

  it('rejects a duplicate email regardless of letter case and spaces', async () => {
    await registerUser(app, { email: 'grace@example.com' });
    const response = await app.http
      .post('/auth/register')
      .send({ email: ' GRACE@example.com', password: PASSWORD, name: 'Grace' });
    expect(response.status).toBe(409);
    expect(response.headers['content-type']).toMatch(/^application\/problem\+json/);
    expect(problem(response).type).toMatch(/email-taken$/);
  });

  it('lets exactly one of several simultaneous registrations with the same email succeed', async () => {
    const email = uniqueEmail('race');
    const responses = await Promise.all(
      Array.from({ length: 5 }, () =>
        app.http.post('/auth/register').send({ email, password: PASSWORD, name: 'Racer' }),
      ),
    );
    expect(responses.map((response) => response.status).sort()).toEqual([201, 409, 409, 409, 409]);
  });

  it.each([
    ['an invalid email', { email: 'not-an-email' }, 'email'],
    ['a missing email', { email: undefined }, 'email'],
    ['an email over 254 characters', { email: `${'a'.repeat(250)}@example.com` }, 'email'],
    ['a 14-character password', { password: 'fourteen chars' }, 'password'],
    ['a 129-character password', { password: 'p'.repeat(129) }, 'password'],
    [
      'a password of 14 emoji (28 UTF-16 code units, but 14 characters)',
      { password: '😀'.repeat(14) },
      'password',
    ],
    ['a password that is short after NFC normalization', { password: 'e\u0301'.repeat(8) }, 'password'],
    ['a common password', { password: 'passwordpassword' }, 'password'],
    ['a common password in different letter case', { password: 'PasswordPassword' }, 'password'],
    ['a password that is not a string', { password: 123456789012345 }, 'password'],
    ['a blank name', { name: '   ' }, 'name'],
    ['a name over 100 characters', { name: 'n'.repeat(101) }, 'name'],
  ])('rejects %s', async (_label, override, field) => {
    const response = await app.http
      .post('/auth/register')
      .send({ email: uniqueEmail(), password: PASSWORD, name: 'Valid Name', ...override });
    expect(response.status).toBe(400);
    expect(problem(response).type).toMatch(/validation-error$/);
    expect(problem(response).errors?.map((error) => error.field)).toContain(field);
  });

  it('counts password length in characters, so 15 emoji are long enough', async () => {
    const response = await app.http
      .post('/auth/register')
      .send({ email: uniqueEmail(), password: '😀'.repeat(15), name: 'Emoji' });
    expect(response.status).toBe(201);
  });

  it('reports every invalid field at once', async () => {
    const response = await app.http.post('/auth/register').send({});
    expect(response.status).toBe(400);
    expect(
      problem(response)
        .errors?.map((error) => error.field)
        .sort(),
    ).toEqual(expect.arrayContaining(['email', 'name', 'password']));
  });

  it('stores an Argon2id hash with at least OWASP minimum parameters, never the password', async () => {
    const password = 'unique password for the storage scan 42';
    await registerUser(app, { password });

    expect(await columnsContaining(app.sql, password)).toEqual([]);

    const hashes = await valuesStartingWith(app.sql, '$argon2id$');
    expect(hashes).toHaveLength(1);
    const [, memory = 0, iterations = 0] = /m=(\d+),t=(\d+)/.exec(hashes[0] ?? '')?.map(Number) ?? [];
    // OWASP Password Storage Cheat Sheet: equivalent minimum (memory KiB, iterations) pairs.
    const meetsMinimum = [
      [47_104, 1],
      [19_456, 2],
      [12_288, 3],
      [9_216, 4],
      [7_168, 5],
    ].some(([minMemory = 0, minIterations = 0]) => memory >= minMemory && iterations >= minIterations);
    expect(meetsMinimum, `m=${memory}, t=${iterations} is below OWASP's minimum`).toBe(true);
  });

  it('never logs the password', async () => {
    const password = 'a password that must never be logged 77';
    await registerUser(app, { password });
    expect(app.logs.text()).not.toContain(password);
  });
});

describe('1.5 registration when the database is down', () => {
  const app = useTestApp({ env: { DATABASE_URL: 'postgres://app_user:app_user@127.0.0.1:1/app' } });

  it('answers with a problem response that leaks no internals', async () => {
    const response = await app.http
      .post('/auth/register')
      .send({ email: uniqueEmail(), password: PASSWORD, name: 'Down' });
    expect([500, 503]).toContain(response.status);
    expect(response.headers['content-type']).toMatch(/^application\/problem\+json/);
    expect(problem(response).requestId).toBe(response.headers['x-request-id']);
    const text = JSON.stringify(response.body);
    for (const internal of [
      'ECONNREFUSED',
      '127.0.0.1',
      'node_modules',
      '    at ',
      'Error:',
      'pg-pool',
      'postgres://',
    ]) {
      expect(text, `response leaks "${internal}"`).not.toContain(internal);
    }
  });
});
