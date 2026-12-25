import { describe, expect, it } from 'vitest';
import {
  corsDecision,
  parseAllowedOrigins,
  type CorsPolicy,
  type CorsRequest,
} from '#impl/2.5-browser/cors.ts';

describe('1a. parseAllowedOrigins', () => {
  it('splits on commas, trims entries and skips empty ones', () => {
    expect(parseAllowedOrigins(' https://app.example.com , ,http://localhost:3001 ')).toEqual([
      'https://app.example.com',
      'http://localhost:3001',
    ]);
  });

  it('returns an empty list for an empty value', () => {
    expect(parseAllowedOrigins('')).toEqual([]);
    expect(parseAllowedOrigins(' , ')).toEqual([]);
  });

  it('normalizes to the serialized form browsers send', () => {
    expect(parseAllowedOrigins('HTTPS://App.Example.COM:443/')).toEqual(['https://app.example.com']);
    expect(parseAllowedOrigins('http://localhost:80')).toEqual(['http://localhost']);
    expect(parseAllowedOrigins('https://app.example.com:8443')).toEqual(['https://app.example.com:8443']);
  });

  it('lists each origin once, in first-seen order', () => {
    expect(parseAllowedOrigins('https://b.example.com,https://a.example.com,https://B.example.com/')).toEqual(
      ['https://b.example.com', 'https://a.example.com'],
    );
  });

  it.each([
    '*',
    'null',
    'app.example.com',
    'not a url',
    'ftp://files.example.com',
    'file:///etc/passwd',
    'https://app.example.com/dashboard',
    'https://app.example.com/?debug=1',
    'https://app.example.com/#top',
    'https://user:secret@app.example.com',
  ])('rejects %j and names it in the error', (entry) => {
    expect(() => parseAllowedOrigins(`https://ok.example.com, ${entry}`)).toThrow(entry);
  });
});

const policy: CorsPolicy = {
  allowedOrigins: ['https://app.example.com', 'http://localhost:3001'],
  allowedMethods: ['GET', 'POST', 'PATCH', 'DELETE'],
  allowedHeaders: ['Authorization', 'Content-Type', 'Idempotency-Key'],
  exposedHeaders: ['X-Request-Id', 'Retry-After'],
  allowCredentials: true,
  maxAgeSeconds: 600,
};

const preflight = (origin: string, method: string, headers?: string): CorsRequest => ({
  method: 'OPTIONS',
  headers: {
    origin,
    'access-control-request-method': method,
    ...(headers === undefined ? {} : { 'access-control-request-headers': headers }),
  },
});

const actual = (origin: string, method = 'GET'): CorsRequest => ({ method, headers: { origin } });

const onlyVary = { Vary: 'Origin' };

describe('1b. corsDecision', () => {
  it('adds only Vary: Origin to requests without an Origin header', () => {
    expect(corsDecision({ method: 'GET', headers: { host: 'api.example.com' } }, policy)).toEqual({
      kind: 'not-cors',
      headers: onlyVary,
    });
  });

  it('answers an allowed preflight with the full set of headers', () => {
    expect(
      corsDecision(preflight('https://app.example.com', 'POST', 'content-type,authorization'), policy),
    ).toEqual({
      kind: 'preflight',
      allowed: true,
      headers: {
        'Access-Control-Allow-Origin': 'https://app.example.com',
        'Access-Control-Allow-Credentials': 'true',
        'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type, Idempotency-Key',
        'Access-Control-Max-Age': '600',
        Vary: 'Origin',
      },
    });
  });

  it('compares requested header names case-insensitively and tolerates spaces', () => {
    const decision = corsDecision(
      preflight('http://localhost:3001', 'PATCH', 'Idempotency-Key, CONTENT-TYPE ,authorization'),
      policy,
    );
    expect(decision).toMatchObject({ kind: 'preflight', allowed: true });
  });

  it('allows a preflight that requests no extra headers', () => {
    expect(corsDecision(preflight('https://app.example.com', 'DELETE'), policy)).toMatchObject({
      kind: 'preflight',
      allowed: true,
    });
  });

  it('rejects a preflight for a method the policy does not allow', () => {
    expect(corsDecision(preflight('https://app.example.com', 'PUT'), policy)).toEqual({
      kind: 'preflight',
      allowed: false,
      reason: 'method-not-allowed',
      headers: onlyVary,
    });
  });

  it('rejects a preflight that asks for a header the policy does not allow', () => {
    expect(
      corsDecision(preflight('https://app.example.com', 'POST', 'content-type,x-debug-user'), policy),
    ).toEqual({ kind: 'preflight', allowed: false, reason: 'header-not-allowed', headers: onlyVary });
  });

  it.each([
    'https://app.example.com.evil.net',
    'https://evil.net',
    'https://example.com',
    'https://staging.app.example.com',
    'http://app.example.com',
    'https://app.example.com:8443',
  ])('rejects the lookalike origin %s, for preflights and actual requests', (origin) => {
    expect(corsDecision(preflight(origin, 'GET'), policy)).toEqual({
      kind: 'preflight',
      allowed: false,
      reason: 'origin-not-allowed',
      headers: onlyVary,
    });
    expect(corsDecision(actual(origin), policy)).toEqual({
      kind: 'actual',
      allowed: false,
      reason: 'origin-not-allowed',
      headers: onlyVary,
    });
  });

  it('rejects Origin: null even when a policy lists it', () => {
    const careless: CorsPolicy = { ...policy, allowedOrigins: [...policy.allowedOrigins, 'null'] };
    expect(corsDecision(actual('null'), careless)).toEqual({
      kind: 'actual',
      allowed: false,
      reason: 'null-origin',
      headers: onlyVary,
    });
    expect(corsDecision(preflight('null', 'POST'), careless)).toMatchObject({
      allowed: false,
      reason: 'null-origin',
    });
  });

  it('treats * in a policy as a plain string, never as a wildcard', () => {
    const wildcard: CorsPolicy = { ...policy, allowedOrigins: ['*'] };
    const decision = corsDecision(actual('https://evil.net'), wildcard);
    expect(decision).toMatchObject({ allowed: false, reason: 'origin-not-allowed' });
    expect(Object.values(decision.headers)).not.toContain('*');
  });

  it('answers an allowed actual request, including the headers the UI may read', () => {
    expect(corsDecision(actual('https://app.example.com', 'POST'), policy)).toEqual({
      kind: 'actual',
      allowed: true,
      headers: {
        'Access-Control-Allow-Origin': 'https://app.example.com',
        'Access-Control-Allow-Credentials': 'true',
        'Access-Control-Expose-Headers': 'X-Request-Id, Retry-After',
        Vary: 'Origin',
      },
    });
  });

  it('treats an OPTIONS request without Access-Control-Request-Method as an actual request', () => {
    expect(corsDecision(actual('https://app.example.com', 'OPTIONS'), policy)).toMatchObject({
      kind: 'actual',
      allowed: true,
    });
  });

  it('leaves out the credentials header when the policy does not allow credentials', () => {
    const noCredentials: CorsPolicy = { ...policy, allowCredentials: false };
    const pre = corsDecision(preflight('https://app.example.com', 'GET'), noCredentials);
    const act = corsDecision(actual('https://app.example.com'), noCredentials);
    expect(pre.headers).not.toHaveProperty('Access-Control-Allow-Credentials');
    expect(act.headers).not.toHaveProperty('Access-Control-Allow-Credentials');
    expect(act.headers).toHaveProperty('Access-Control-Allow-Origin', 'https://app.example.com');
  });

  it('leaves out headers whose list is empty', () => {
    const bare: CorsPolicy = { ...policy, allowedHeaders: [], exposedHeaders: [] };
    expect(corsDecision(preflight('https://app.example.com', 'GET'), bare).headers).toEqual({
      'Access-Control-Allow-Origin': 'https://app.example.com',
      'Access-Control-Allow-Credentials': 'true',
      'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE',
      'Access-Control-Max-Age': '600',
      Vary: 'Origin',
    });
    expect(corsDecision(actual('https://app.example.com'), bare).headers).not.toHaveProperty(
      'Access-Control-Expose-Headers',
    );
  });
});
