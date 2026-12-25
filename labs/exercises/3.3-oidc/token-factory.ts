/**
 * Provided test helper: RSA keys, a JWKS and tokens built with node:crypto, so the tests can make
 * valid, expired, tampered and malicious tokens without a network. Don't change it.
 *
 * The claims mirror the example token in GitHub's OpenID Connect docs, with an immutable subject.
 */
import { createHmac, generateKeyPairSync, sign, type KeyObject } from 'node:crypto';

/** 2030-01-15T09:00:00Z, the program's fixed test time. */
export const NOW_MS = Date.UTC(2030, 0, 15, 9, 0, 0);
export const NOW_SECONDS = NOW_MS / 1000;
export const GITHUB_ISSUER = 'https://token.actions.githubusercontent.com';

export interface TestJwk {
  readonly kty: string;
  readonly kid: string;
  readonly alg?: string;
  readonly use?: string;
  readonly n: string;
  readonly e: string;
}

export interface TestKey {
  readonly kid: string;
  readonly privateKey: KeyObject;
  readonly publicKey: KeyObject;
  readonly jwk: TestJwk;
}

/** A 2048-bit RSA key pair with its public JWK, like one entry of GitHub's JWKS. */
export function createKey(kid: string, jwkOverrides: Partial<TestJwk> = {}): TestKey {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const exported = publicKey.export({ format: 'jwk' });
  const jwk: TestJwk = {
    kty: 'RSA',
    kid,
    alg: 'RS256',
    use: 'sig',
    n: exported.n ?? '',
    e: exported.e ?? '',
    ...jwkOverrides,
  };
  return { kid, privateKey, publicKey, jwk };
}

export const base64url = (data: string | Buffer): string => Buffer.from(data).toString('base64url');

/** Signs `<header>.<payload>` given as raw JSON text, so tests can sign odd payloads too. */
export function signRaw(
  headerJson: string,
  payloadJson: string,
  key: TestKey,
  hash: 'sha256' | 'sha512' = 'sha256',
) {
  const signingInput = `${base64url(headerJson)}.${base64url(payloadJson)}`;
  return `${signingInput}.${base64url(sign(hash, Buffer.from(signingInput), key.privateKey))}`;
}

/** An RS256 token signed by `key`, with `kid` set to the key's ID unless the header overrides it. */
export function signToken(
  payload: Readonly<Record<string, unknown>>,
  key: TestKey,
  header: Record<string, unknown> = {},
) {
  const fullHeader = { alg: 'RS256', typ: 'JWT', kid: key.kid, ...header };
  const hash = fullHeader.alg === 'RS512' ? 'sha512' : 'sha256';
  return signRaw(JSON.stringify(fullHeader), JSON.stringify(payload), key, hash);
}

/** An HS256 token: HMAC-SHA256 with `secret`. Used for the algorithm-confusion attack. */
export function signHs256(payload: Readonly<Record<string, unknown>>, secret: string, kid: string) {
  const signingInput = `${base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT', kid }))}.${base64url(JSON.stringify(payload))}`;
  return `${signingInput}.${base64url(createHmac('sha256', secret).update(signingInput).digest())}`;
}

/** An unsecured token (`alg: none`) with an empty signature. */
export function unsignedToken(payload: Readonly<Record<string, unknown>>, kid: string) {
  return `${base64url(JSON.stringify({ alg: 'none', typ: 'JWT', kid }))}.${base64url(JSON.stringify(payload))}.`;
}

/** Claims of a deploy job in `dev-learner/saas-platform` using the `production` environment. */
export function githubClaims(overrides: Readonly<Record<string, unknown>> = {}): Record<string, unknown> {
  return {
    jti: '0b7f3a9e-5c2d-4e8f-9a1b-6c3d2e1f0a9b',
    sub: 'repo:dev-learner@90210001/saas-platform@1100200300:environment:production',
    environment: 'production',
    aud: 'sts.amazonaws.com',
    ref: 'refs/heads/main',
    sha: '9f8e7d6c5b4a39281706f5e4d3c2b1a098765432',
    repository: 'dev-learner/saas-platform',
    repository_owner: 'dev-learner',
    actor_id: '90210001',
    repository_visibility: 'public',
    repository_id: '1100200300',
    repository_owner_id: '90210001',
    run_id: '18273645501',
    run_number: '42',
    run_attempt: '1',
    runner_environment: 'github-hosted',
    actor: 'dev-learner',
    workflow: 'deploy',
    head_ref: '',
    base_ref: '',
    event_name: 'push',
    ref_type: 'branch',
    job_workflow_ref: 'dev-learner/deploy-platform/.github/workflows/deploy-ecs.yml@refs/heads/main',
    iss: GITHUB_ISSUER,
    nbf: NOW_SECONDS - 600,
    iat: NOW_SECONDS,
    exp: NOW_SECONDS + 300,
    ...overrides,
  };
}
