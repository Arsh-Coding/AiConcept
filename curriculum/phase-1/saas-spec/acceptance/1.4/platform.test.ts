// Acceptance tests for checkpoint 1.4 (SPEC.md, "1.4 Platform"). Don't change the assertions.
import { describe, expect, it, vi } from 'vitest';
import { problem } from '#tests/helpers/api.ts';
import { useTestApp } from '#tests/helpers/test-app.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Nothing listens on port 1, so every connection attempt is refused. */
const UNREACHABLE_DATABASE = 'postgres://app_user:app_user@127.0.0.1:1/app';

describe('1.4 health and readiness', () => {
  const app = useTestApp();

  it('GET /healthz reports that the process is alive', async () => {
    const response = await app.http.get('/healthz');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'ok' });
  });

  it('GET /readyz reports ready when PostgreSQL answers', async () => {
    const response = await app.http.get('/readyz');
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ status: 'ready', checks: { database: 'ok' } });
  });
});

describe('1.4 readiness without a database', () => {
  const app = useTestApp({ env: { DATABASE_URL: UNREACHABLE_DATABASE } });

  it('GET /readyz answers 503 within 3 seconds', async () => {
    const started = Date.now();
    const response = await app.http.get('/readyz');
    expect(Date.now() - started).toBeLessThan(3_000);
    expect(response.status).toBe(503);
    expect(response.body).toMatchObject({ status: 'not_ready', checks: { database: 'failed' } });
  });

  it('GET /healthz still answers 200, because liveness must not depend on the database', async () => {
    const response = await app.http.get('/healthz');
    expect(response.status).toBe(200);
  });
});

describe('1.4 request IDs and logging', () => {
  const app = useTestApp();

  it('generates a UUID request ID when the client sends none', async () => {
    const response = await app.http.get('/healthz');
    expect(response.headers['x-request-id']).toMatch(UUID);
  });

  it('gives every request its own ID', async () => {
    const first = await app.http.get('/healthz');
    const second = await app.http.get('/healthz');
    expect(first.headers['x-request-id']).not.toBe(second.headers['x-request-id']);
  });

  it('reuses a valid request ID sent by the client', async () => {
    const response = await app.http.get('/healthz').set('X-Request-Id', 'checkout-1234_abc.v2');
    expect(response.headers['x-request-id']).toBe('checkout-1234_abc.v2');
  });

  it.each([
    ['longer than 128 characters', 'x'.repeat(129)],
    ['containing spaces', 'not valid'],
    ['containing a slash', 'a/b'],
    ['containing a semicolon', 'abc;def'],
  ])('replaces a client request ID %s', async (_label, value) => {
    const response = await app.http.get('/healthz').set('X-Request-Id', value);
    expect(response.headers['x-request-id']).toMatch(UUID);
  });

  it('logs each request as structured JSON that includes the request ID, method, path and status', async () => {
    await app.http.get('/healthz').set('X-Request-Id', 'log-check-42');
    await vi.waitFor(() => {
      expect(app.logs.text()).toContain('log-check-42');
    });
    const line =
      app.logs.lines.find((entry) => entry.includes('log-check-42') && entry.includes('/healthz')) ?? '';
    expect(() => JSON.parse(line) as unknown, 'log lines are JSON').not.toThrow();
    expect(line).toContain('GET');
    expect(line).toContain('200');
  });
});

describe('1.4 errors', () => {
  const app = useTestApp();

  it('answers an unknown route with a problem+json 404', async () => {
    const response = await app.http.get('/no-such-route');
    expect(response.status).toBe(404);
    expect(response.headers['content-type']).toMatch(/^application\/problem\+json/);
    expect(problem(response)).toMatchObject({ status: 404, type: expect.stringMatching(/not-found$/) });
    expect(problem(response).title).toEqual(expect.any(String));
  });

  it('includes the request ID in problem responses', async () => {
    const response = await app.http.get('/no-such-route').set('X-Request-Id', 'trace-me-7');
    expect(problem(response).requestId).toBe('trace-me-7');
  });

  it('answers an unsupported method on a known path with 404', async () => {
    const response = await app.http.delete('/healthz');
    expect(response.status).toBe(404);
    expect(response.headers['content-type']).toMatch(/^application\/problem\+json/);
  });

  it('answers malformed JSON with a problem+json 400 that hides parser internals', async () => {
    const response = await app.http
      .post('/anything')
      .set('Content-Type', 'application/json')
      .send('{"broken": ');
    expect(response.status).toBe(400);
    expect(response.headers['content-type']).toMatch(/^application\/problem\+json/);
    expect(problem(response)).toMatchObject({ status: 400, type: expect.stringMatching(/malformed-json$/) });
    const text = JSON.stringify(response.body);
    for (const internal of ['SyntaxError', '    at ', 'node_modules', 'body-parser']) {
      expect(text, `response leaks "${internal}"`).not.toContain(internal);
    }
  });

  it('answers a JSON body over 100 KB with a problem+json 413', async () => {
    const response = await app.http
      .post('/anything')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ data: 'x'.repeat(150 * 1024) }));
    expect(response.status).toBe(413);
    expect(problem(response)).toMatchObject({
      status: 413,
      type: expect.stringMatching(/payload-too-large$/),
    });
  });

  it('never sends X-Powered-By', async () => {
    const response = await app.http.get('/healthz');
    expect(response.headers['x-powered-by']).toBeUndefined();
  });
});
