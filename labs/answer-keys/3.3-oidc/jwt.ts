/** Reference solution for lab 3.3, exercise 1. */
import { createPublicKey, verify } from 'node:crypto';

export interface Jwk {
  readonly kty: string;
  readonly kid?: string;
  readonly alg?: string;
  readonly use?: string;
  readonly n?: string;
  readonly e?: string;
}

export interface Jwks {
  readonly keys: readonly Jwk[];
}

export interface VerifyOptions {
  readonly jwks: Jwks;
  readonly issuer: string;
  readonly audience: string;
  readonly now: () => number;
  readonly clockToleranceSeconds?: number;
}

export interface JwtPayload {
  readonly iss: string;
  readonly aud: string | readonly string[];
  readonly exp: number;
  readonly sub?: string;
  readonly nbf?: number;
  readonly iat?: number;
  readonly [claim: string]: unknown;
}

export interface VerifiedJwt {
  readonly header: Readonly<Record<string, unknown>>;
  readonly payload: JwtPayload;
}

export type JwtErrorCode =
  | 'malformed'
  | 'unsupported-algorithm'
  | 'unknown-key'
  | 'invalid-signature'
  | 'missing-claim'
  | 'invalid-issuer'
  | 'invalid-audience'
  | 'expired'
  | 'not-yet-valid';

export class JwtError extends Error {
  readonly code: JwtErrorCode;

  constructor(code: JwtErrorCode, message: string) {
    super(message);
    this.name = 'JwtError';
    this.code = code;
  }
}

// Node's base64url decoder skips characters it doesn't know, so check the alphabet first.
const BASE64URL = /^[A-Za-z0-9_-]+$/;

/** JSON.parse that returns undefined for invalid JSON (valid JSON never parses to undefined). */
function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

function decodeObject(segment: string, part: string): Record<string, unknown> {
  const parsed = parseJson(Buffer.from(segment, 'base64url').toString('utf8'));
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new JwtError('malformed', `The ${part} is not a JSON object`);
  }
  return parsed as Record<string, unknown>;
}

interface RsaPublicKey {
  readonly n: string;
  readonly e: string;
}

function findKey(jwks: Jwks, kid: unknown): RsaPublicKey {
  for (const candidate of jwks.keys) {
    const usable =
      typeof kid === 'string' &&
      candidate.kid === kid &&
      candidate.kty === 'RSA' &&
      (candidate.use === undefined || candidate.use === 'sig') &&
      (candidate.alg === undefined || candidate.alg === 'RS256');
    if (usable && typeof candidate.n === 'string' && typeof candidate.e === 'string') {
      return { n: candidate.n, e: candidate.e };
    }
  }
  throw new JwtError('unknown-key', `No RS256 signing key with kid ${JSON.stringify(kid)}`);
}

function signatureValid(signingInput: string, signature: string, key: RsaPublicKey): boolean {
  if (!BASE64URL.test(signature)) return false;
  // Import only the RSA members; kid, use, alg and x5c don't belong in the key itself.
  const publicKey = createPublicKey({ key: { kty: 'RSA', n: key.n, e: key.e }, format: 'jwk' });
  return verify('sha256', Buffer.from(signingInput), publicKey, Buffer.from(signature, 'base64url'));
}

export function verifyJwt(token: string, options: VerifyOptions): VerifiedJwt {
  const segments = token.split('.');
  const [headerSegment = '', payloadSegment = '', signatureSegment = ''] = segments;
  if (segments.length !== 3 || !BASE64URL.test(headerSegment) || !BASE64URL.test(payloadSegment)) {
    throw new JwtError('malformed', 'A JWS needs three base64url segments');
  }
  const header = decodeObject(headerSegment, 'header');

  // The allowlist is fixed by the verifier, never taken from the token: that blocks `none`
  // and HS256 tokens "signed" with the public key.
  if (header['alg'] !== 'RS256') {
    throw new JwtError('unsupported-algorithm', `Algorithm ${JSON.stringify(header['alg'])} is not allowed`);
  }
  const jwk = findKey(options.jwks, header['kid']);
  if (!signatureValid(`${headerSegment}.${payloadSegment}`, signatureSegment, jwk)) {
    throw new JwtError('invalid-signature', 'The signature does not match');
  }

  // Only now is the payload trustworthy enough to read.
  const payload = decodeObject(payloadSegment, 'payload');
  for (const claim of ['exp', 'nbf', 'iat']) {
    if (payload[claim] !== undefined && typeof payload[claim] !== 'number') {
      throw new JwtError('malformed', `${claim} must be a number of seconds`);
    }
  }
  for (const claim of ['iss', 'aud', 'exp']) {
    if (payload[claim] === undefined) throw new JwtError('missing-claim', `The token has no ${claim}`);
  }
  if (payload['iss'] !== options.issuer) throw new JwtError('invalid-issuer', 'Unexpected issuer');
  const audiences: unknown[] = Array.isArray(payload['aud']) ? payload['aud'] : [payload['aud']];
  if (!audiences.includes(options.audience)) throw new JwtError('invalid-audience', 'Unexpected audience');

  const now = options.now() / 1000;
  const tolerance = options.clockToleranceSeconds ?? 0;
  const { exp, nbf, iat } = payload as { exp: number; nbf?: number; iat?: number };
  if (now >= exp + tolerance) throw new JwtError('expired', 'The token has expired');
  if (nbf !== undefined && now < nbf - tolerance)
    throw new JwtError('not-yet-valid', 'The token is not valid yet');
  if (iat !== undefined && iat > now + tolerance)
    throw new JwtError('not-yet-valid', 'The token was issued in the future');

  return { header, payload: payload as JwtPayload };
}
