/** Reference solution for lab 3.1, exercise 3. */
import { createHash, createHmac } from 'node:crypto';

export interface Credentials {
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
  readonly sessionToken?: string;
}

export interface PresignGetParams {
  readonly credentials: Credentials;
  readonly region: string;
  readonly bucket: string;
  readonly key: string;
  readonly host?: string;
  readonly now: Date;
  readonly expiresInSeconds: number;
}

export interface PresignedRequest {
  readonly url: string;
  readonly canonicalRequest: string;
  readonly stringToSign: string;
  readonly signature: string;
}

const ALGORITHM = 'AWS4-HMAC-SHA256';
const MAX_EXPIRES_SECONDS = 604_800; // 7 days: the signing key is only valid that long.
const UNRESERVED = /^[A-Za-z0-9\-._~]$/;

export function uriEncode(value: string, encodeSlash: boolean): string {
  let encoded = '';
  // `for...of` walks code points, so a character outside the BMP (an emoji) stays one unit.
  for (const char of value) {
    if (UNRESERVED.test(char) || (char === '/' && !encodeSlash)) {
      encoded += char;
      continue;
    }
    for (const byte of Buffer.from(char, 'utf8')) {
      encoded += `%${byte.toString(16).toUpperCase().padStart(2, '0')}`;
    }
  }
  return encoded;
}

const sha256Hex = (data: string): string => createHash('sha256').update(data, 'utf8').digest('hex');
const hmac = (key: string | Buffer, data: string): Buffer =>
  createHmac('sha256', key).update(data, 'utf8').digest();

export function presignGetObject(params: PresignGetParams): PresignedRequest {
  const { credentials, region, bucket, key, now, expiresInSeconds } = params;
  if (!Number.isInteger(expiresInSeconds) || expiresInSeconds < 1 || expiresInSeconds > MAX_EXPIRES_SECONDS) {
    throw new RangeError(`expiresInSeconds must be an integer from 1 to ${MAX_EXPIRES_SECONDS}`);
  }

  // 2013-05-24T00:00:00.000Z → 20130524T000000Z
  const amzDate = now
    .toISOString()
    .replace(/\.\d{3}Z$/, 'Z')
    .replaceAll('-', '')
    .replaceAll(':', '');
  const date = amzDate.slice(0, 8);
  const scope = `${date}/${region}/s3/aws4_request`;
  const host = params.host ?? `${bucket}.s3.${region}.amazonaws.com`;
  const path = `/${uriEncode(key, false)}`;

  const query: [string, string][] = [
    ['X-Amz-Algorithm', ALGORITHM],
    ['X-Amz-Credential', `${credentials.accessKeyId}/${scope}`],
    ['X-Amz-Date', amzDate],
    ['X-Amz-Expires', String(expiresInSeconds)],
    ['X-Amz-SignedHeaders', 'host'],
  ];
  // Temporary credentials only work together with their session token, so it's signed too.
  if (credentials.sessionToken !== undefined) query.push(['X-Amz-Security-Token', credentials.sessionToken]);
  const canonicalQuery = query
    .map(([name, value]) => [uriEncode(name, true), uriEncode(value, true)] as const)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)) // byte order, not locale order
    .map(([name, value]) => `${name}=${value}`)
    .join('&');

  // The payload isn't known when the URL is created, so presigned URLs sign UNSIGNED-PAYLOAD.
  const canonicalRequest = ['GET', path, canonicalQuery, `host:${host}`, '', 'host', 'UNSIGNED-PAYLOAD'].join(
    '\n',
  );
  const stringToSign = [ALGORITHM, amzDate, scope, sha256Hex(canonicalRequest)].join('\n');

  // The derived key is scoped to one day, region and service: leaking it doesn't leak the secret.
  const signingKey = hmac(
    hmac(hmac(hmac(`AWS4${credentials.secretAccessKey}`, date), region), 's3'),
    'aws4_request',
  );
  const signature = createHmac('sha256', signingKey).update(stringToSign, 'utf8').digest('hex');

  return {
    url: `https://${host}${path}?${canonicalQuery}&X-Amz-Signature=${signature}`,
    canonicalRequest,
    stringToSign,
    signature,
  };
}
