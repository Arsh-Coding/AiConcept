import { describe, expect, it } from 'vitest';
import { JwtError, verifyJwt, type Jwks, type VerifyOptions } from '#impl/3.3-oidc/jwt.ts';
import {
  base64url,
  createKey,
  GITHUB_ISSUER,
  githubClaims,
  NOW_MS,
  NOW_SECONDS,
  signHs256,
  signRaw,
  signToken,
  unsignedToken,
} from './token-factory.ts';

const current = createKey('a1b2c3d4e5');
const next = createKey('f6a7b8c9d0');
const encryption = createKey('enc-key', { use: 'enc' });
const rs512Only = createKey('rs512-key', { alg: 'RS512' });

// The public part of RFC 7515's ES256 example key: a real JWKS entry, but not an RSA key.
const ecKey = {
  kty: 'EC',
  kid: 'ec-key',
  crv: 'P-256',
  x: 'f83OJ3D2xF1Bg8vub9tLe1gHMzV76e8Tus9uPHvRVEU',
  y: 'x_FEzRu9m36HLN_tue659LNpXW6pCyStikYjKIWI5a0',
};
const JWKS: Jwks = { keys: [current.jwk, next.jwk, encryption.jwk, rs512Only.jwk, ecKey] };

const options = (overrides: Partial<VerifyOptions> = {}): VerifyOptions => ({
  jwks: JWKS,
  issuer: GITHUB_ISSUER,
  audience: 'sts.amazonaws.com',
  now: () => NOW_MS,
  ...overrides,
});

/** The JwtError code `fn` throws. Other errors (like the stub's "Not implemented yet") are rethrown. */
function codeOf(fn: () => unknown): string {
  try {
    fn();
  } catch (error) {
    if (error instanceof JwtError) return error.code;
    throw error;
  }
  return 'no error';
}

const verifyCode = (token: string, overrides: Partial<VerifyOptions> = {}) =>
  codeOf(() => verifyJwt(token, options(overrides)));

describe('1. JWT verification', () => {
  it('verifies a GitHub Actions token and returns its header and claims', () => {
    const claims = githubClaims();
    const { header, payload } = verifyJwt(signToken(claims, current), options());
    expect(header).toEqual({ alg: 'RS256', typ: 'JWT', kid: 'a1b2c3d4e5' });
    expect(payload).toEqual(claims);
    expect(payload.sub).toBe('repo:dev-learner@90210001/saas-platform@1100200300:environment:production');
  });

  it('picks the key by kid, so GitHub can rotate keys', () => {
    expect(verifyJwt(signToken(githubClaims(), next), options()).header['kid']).toBe('f6a7b8c9d0');
    // Signed with one key but claiming to be the other.
    expect(verifyCode(signToken(githubClaims(), current, { kid: next.kid }))).toBe('invalid-signature');
  });

  it('refuses a kid it does not know and keys that are not RS256 signing keys', () => {
    expect(verifyCode(signToken(githubClaims(), current, { kid: 'not-in-jwks' }))).toBe('unknown-key');
    expect(verifyCode(signToken(githubClaims(), current, { kid: undefined }))).toBe('unknown-key');
    expect(verifyCode(signToken(githubClaims(), encryption))).toBe('unknown-key');
    expect(verifyCode(signToken(githubClaims(), rs512Only))).toBe('unknown-key');
    expect(verifyCode(signToken(githubClaims(), current, { kid: 'ec-key' }))).toBe('unknown-key');
  });

  it('allows RS256 only, whatever the token asks for', () => {
    expect(verifyCode(unsignedToken(githubClaims(), current.kid))).toBe('unsupported-algorithm');
    expect(verifyCode(signToken(githubClaims(), current, { alg: 'RS512' }))).toBe('unsupported-algorithm');
    expect(verifyCode(signToken(githubClaims(), current, { alg: 'rs256' }))).toBe('unsupported-algorithm');
    expect(verifyCode(signToken(githubClaims(), current, { alg: undefined }))).toBe('unsupported-algorithm');
  });

  it('rejects HS256 "signed" with the public key (algorithm confusion)', () => {
    const publicPem = current.publicKey.export({ type: 'spki', format: 'pem' }).toString();
    expect(verifyCode(signHs256(githubClaims(), publicPem, current.kid))).toBe('unsupported-algorithm');
  });

  it('rejects tampered tokens and broken signatures', () => {
    const token = signToken(githubClaims(), current);
    const [header = '', , signature = ''] = token.split('.');
    const forged = base64url(JSON.stringify(githubClaims({ sub: 'repo:attacker/repo:ref:refs/heads/main' })));
    expect(verifyCode(`${header}.${forged}.${signature}`)).toBe('invalid-signature');
    expect(verifyCode(`${token.slice(0, -10)}AAAAAAAAAA`)).toBe('invalid-signature');
    expect(verifyCode(`${token.split('.').slice(0, 2).join('.')}.`)).toBe('invalid-signature');
  });

  it('checks the signature before trusting any claim', () => {
    const expiredAndForged = signToken(githubClaims({ exp: NOW_SECONDS - 3_600 }), next, {
      kid: current.kid,
    });
    expect(verifyCode(expiredAndForged)).toBe('invalid-signature');
  });

  it('requires the exact issuer', () => {
    expect(verifyCode(signToken(githubClaims({ iss: `${GITHUB_ISSUER}/` }), current))).toBe('invalid-issuer');
    expect(verifyCode(signToken(githubClaims({ iss: `${GITHUB_ISSUER}.evil.example` }), current))).toBe(
      'invalid-issuer',
    );
    expect(verifyCode(signToken(githubClaims({ iss: undefined }), current))).toBe('missing-claim');
  });

  it('accepts the audience as a string or inside an array', () => {
    expect(verifyCode(signToken(githubClaims({ aud: ['api://other', 'sts.amazonaws.com'] }), current))).toBe(
      'no error',
    );
    // GitHub's default audience is the owner's URL; a token minted for someone else must fail.
    expect(verifyCode(signToken(githubClaims({ aud: 'https://github.com/dev-learner' }), current))).toBe(
      'invalid-audience',
    );
    expect(verifyCode(signToken(githubClaims({ aud: [] }), current))).toBe('invalid-audience');
    expect(verifyCode(signToken(githubClaims({ aud: undefined }), current))).toBe('missing-claim');
  });

  it('treats exp as the first invalid second and applies the clock tolerance', () => {
    expect(verifyCode(signToken(githubClaims({ exp: NOW_SECONDS }), current))).toBe('expired');
    expect(verifyCode(signToken(githubClaims({ exp: NOW_SECONDS + 1 }), current))).toBe('no error');
    const slightlyExpired = signToken(githubClaims({ exp: NOW_SECONDS - 30 }), current);
    expect(verifyCode(slightlyExpired)).toBe('expired');
    expect(verifyCode(slightlyExpired, { clockToleranceSeconds: 60 })).toBe('no error');
    expect(verifyCode(signToken(githubClaims({ exp: undefined }), current))).toBe('missing-claim');
    expect(verifyCode(signToken(githubClaims({ exp: String(NOW_SECONDS + 300) }), current))).toBe(
      'malformed',
    );
  });

  it('rejects tokens that are not valid yet', () => {
    expect(verifyCode(signToken(githubClaims({ nbf: NOW_SECONDS + 120 }), current))).toBe('not-yet-valid');
    expect(
      verifyCode(signToken(githubClaims({ nbf: NOW_SECONDS + 30 }), current), { clockToleranceSeconds: 60 }),
    ).toBe('no error');
    expect(verifyCode(signToken(githubClaims({ iat: NOW_SECONDS + 120 }), current))).toBe('not-yet-valid');
    expect(verifyCode(signToken(githubClaims({ nbf: 'soon' }), current))).toBe('malformed');
  });

  it('rejects malformed tokens', () => {
    const [header = '', payload = '', signature = ''] = signToken(githubClaims(), current).split('.');
    expect(verifyCode('')).toBe('malformed');
    expect(verifyCode(`${header}.${payload}`)).toBe('malformed');
    expect(verifyCode(`${header}.${payload}.${signature}.extra`)).toBe('malformed');
    expect(verifyCode(`${header}.${payload}=.${signature}`)).toBe('malformed');
    expect(verifyCode(`${header}.pay+load.${signature}`)).toBe('malformed');
    expect(verifyCode(`${base64url('{"alg":"RS256",')}.${payload}.${signature}`)).toBe('malformed');
    expect(verifyCode(`${base64url('["RS256"]')}.${payload}.${signature}`)).toBe('malformed');
    // Correctly signed, but the payload is a JSON array.
    expect(verifyCode(signRaw(JSON.stringify({ alg: 'RS256', kid: current.kid }), '[1,2,3]', current))).toBe(
      'malformed',
    );
  });
});
