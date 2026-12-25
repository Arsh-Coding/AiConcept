/**
 * Exercise 3 (checkpoint 3.1): a presigned S3 GET URL with Signature Version 4.
 *
 * A presigned URL lets a browser download one private object without AWS credentials. It's safe
 * because the URL carries a signature over the method, the path, the host, the expiry and the
 * credential scope: change any of them and S3's own calculation no longer matches. You'll use
 * the SDK in production; computing one by hand once shows exactly what is (and isn't) signed.
 *
 * TODO: implement `uriEncode` and `presignGetObject`, following AWS's "query parameters" page:
 * - `uriEncode(value, encodeSlash)`: keep A-Z, a-z, 0-9, '-', '.', '_', '~'; keep '/' only when
 *   `encodeSlash` is false (object keys); encode every other byte of the UTF-8 encoding as %XY
 *   with uppercase hex, so a space is %20 (never '+'). `encodeURIComponent` is close but leaves
 *   `!'()*` alone, so don't use it.
 * - `presignGetObject(params)`:
 *   - `X-Amz-Date` is `now` in UTC as yyyyMMdd'T'HHmmss'Z' (no milliseconds); the credential
 *     scope is `<yyyyMMdd>/<region>/s3/aws4_request`.
 *   - Host: `params.host` or `<bucket>.s3.<region>.amazonaws.com`. Path: '/' + the key encoded
 *     with slashes kept.
 *   - Query parameters: X-Amz-Algorithm=AWS4-HMAC-SHA256, X-Amz-Credential=<access key>/<scope>,
 *     X-Amz-Date, X-Amz-Expires, X-Amz-Security-Token (only for temporary credentials) and
 *     X-Amz-SignedHeaders=host. Encode names and values (slashes too), then sort by name.
 *   - Canonical request: method, path, canonical query string, `host:<host>`, an empty line,
 *     the signed headers (`host`) and `UNSIGNED-PAYLOAD`, joined with '\n'.
 *   - String to sign: `AWS4-HMAC-SHA256`, X-Amz-Date, the scope and the hex SHA-256 of the
 *     canonical request, joined with '\n'.
 *   - Signing key: HMAC-SHA256 chained over 'AWS4' + secret, then the date, region, 's3' and
 *     'aws4_request'. The signature is the hex HMAC-SHA256 of the string to sign.
 *   - URL: `https://<host><path>?<canonical query string>&X-Amz-Signature=<signature>`.
 *   - `expiresInSeconds` must be an integer from 1 to 604800 (7 days); otherwise throw a
 *     RangeError.
 *
 * Use `node:crypto` (createHash, createHmac). No AWS SDK.
 *
 * Docs: https://docs.aws.amazon.com/AmazonS3/latest/developerguide/sigv4-query-string-auth.html
 */
import { todo } from '../../todo.ts';

export interface Credentials {
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
  /** Present for temporary credentials: role sessions, instance profiles, ECS task roles. */
  readonly sessionToken?: string;
}

export interface PresignGetParams {
  readonly credentials: Credentials;
  readonly region: string;
  readonly bucket: string;
  readonly key: string;
  /** Defaults to the virtual-hosted endpoint `<bucket>.s3.<region>.amazonaws.com`. */
  readonly host?: string;
  readonly now: Date;
  readonly expiresInSeconds: number;
}

export interface PresignedRequest {
  readonly url: string;
  readonly canonicalRequest: string;
  readonly stringToSign: string;
  /** Lowercase hex. */
  readonly signature: string;
}

export function uriEncode(value: string, encodeSlash: boolean): string {
  return todo('3.1', 'uriEncode', value, encodeSlash);
}

export function presignGetObject(params: PresignGetParams): PresignedRequest {
  return todo('3.1', 'presignGetObject', params);
}
