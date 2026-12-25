/**
 * Exercise 1 (checkpoint 3.3): verify an RS256 JWT against a JWKS.
 *
 * When a GitHub Actions job assumes an AWS role, AWS STS does exactly this with the job's OIDC
 * token: fetch GitHub's public keys, check the signature, then the issuer, audience and expiry.
 * The same checks protect any API that accepts tokens (your SaaS access tokens from 1.6 too),
 * and the classic JWT vulnerabilities are skipped steps: trusting `alg` from the token,
 * accepting `none`, checking claims of an unverified token.
 *
 * TODO: implement `verifyJwt(token, options)`. Work in this order and throw a `JwtError` with
 * the first code that applies:
 * 1. 'malformed': not three '.'-separated segments; the header or payload segment is empty or
 *    not base64url (only A-Z, a-z, 0-9, '-', '_'; no '=' padding); the header isn't a JSON object.
 * 2. 'unsupported-algorithm': the header's `alg` isn't exactly 'RS256'. Never let the token pick
 *    the algorithm: `none` and HS256 (signed with the public key as an HMAC secret) are attacks.
 * 3. 'unknown-key': no JWKS key has the header's `kid` with kty 'RSA', `use` absent or 'sig',
 *    `alg` absent or 'RS256', and `n` and `e`. A missing `kid` is unknown too.
 * 4. 'invalid-signature': the RSASSA-PKCS1-v1_5 SHA-256 signature over `<header>.<payload>`
 *    (the original text, not re-encoded JSON) doesn't verify with that key. Import the key with
 *    `createPublicKey({ key: jwk, format: 'jwk' })` and check with `verify('sha256', ...)`.
 * 5. 'malformed': the payload isn't a JSON object, or exp/nbf/iat is present but not a number.
 * 6. 'missing-claim': `iss`, `aud` or `exp` is absent.
 * 7. 'invalid-issuer': `iss` isn't exactly `options.issuer`.
 * 8. 'invalid-audience': `aud` (a string, or an array of strings) doesn't contain `options.audience`.
 * 9. 'expired': now >= exp + tolerance (exp is the first second the token is no longer valid).
 * 10. 'not-yet-valid': now < nbf - tolerance, or iat > now + tolerance.
 *
 * `now()` returns milliseconds; JWT times are seconds. `clockToleranceSeconds` defaults to 0.
 * Return the decoded header and payload.
 *
 * Docs: https://www.rfc-editor.org/rfc/rfc7519 (JWT), https://www.rfc-editor.org/rfc/rfc7515 (JWS),
 *       https://www.rfc-editor.org/rfc/rfc8725 (JWT best current practices),
 *       https://nodejs.org/api/crypto.html#cryptocreatepublickeykey
 */
import { todo } from '../../todo.ts';

/** One key of a JWKS. Real entries carry more members (x5c, x5t, crv, ...), which this lab ignores. */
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
  /** Current time in milliseconds. */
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

/** Provided (not part of the exercise): the error type the tests expect. */
export class JwtError extends Error {
  readonly code: JwtErrorCode;

  constructor(code: JwtErrorCode, message: string) {
    super(message);
    this.name = 'JwtError';
    this.code = code;
  }
}

export function verifyJwt(token: string, options: VerifyOptions): VerifiedJwt {
  return todo('3.3', 'verifyJwt', token, options);
}
