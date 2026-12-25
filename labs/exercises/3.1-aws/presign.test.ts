import { describe, expect, it } from 'vitest';
import { presignGetObject, uriEncode, type PresignGetParams } from '#impl/3.1-aws/presign.ts';

// AWS's published example credentials from the SigV4 documentation, not a real key.
const EXAMPLE_CREDENTIALS = {
  accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
  secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
};

/** The worked example on "Authenticating Requests: Using Query Parameters (AWS Signature Version 4)". */
const AWS_EXAMPLE: PresignGetParams = {
  credentials: EXAMPLE_CREDENTIALS,
  region: 'us-east-1',
  bucket: 'examplebucket',
  key: 'test.txt',
  host: 'examplebucket.s3.amazonaws.com',
  now: new Date('2013-05-24T00:00:00Z'),
  expiresInSeconds: 86_400,
};

const queryOf = (url: string) => new URL(url).searchParams;

/** The error `fn` throws. Rethrows the stub's "Not implemented yet" so it isn't mistaken for a rejection. */
function thrownBy(fn: () => unknown): Error {
  try {
    fn();
  } catch (error) {
    if (!(error instanceof Error)) throw new Error(`threw a non-Error: ${String(error)}`, { cause: error });
    if (error.message.startsWith('Not implemented yet')) throw error;
    return error;
  }
  throw new Error('expected an error, but nothing was thrown');
}

describe('3. presigned S3 URLs (SigV4 query parameters)', () => {
  it('encodes like S3 expects, not like encodeURIComponent', () => {
    expect(uriEncode('AZaz09-._~', true)).toBe('AZaz09-._~');
    expect(uriEncode('logo final.png', true)).toBe('logo%20final.png');
    expect(uriEncode('orgs/42/logo.png', false)).toBe('orgs/42/logo.png');
    expect(uriEncode('orgs/42/logo.png', true)).toBe('orgs%2F42%2Flogo.png');
    expect(uriEncode("!'()*", true)).toBe('%21%27%28%29%2A');
    expect(uriEncode('a+b=c&d', true)).toBe('a%2Bb%3Dc%26d');
    expect(uriEncode('café', true)).toBe('caf%C3%A9');
    expect(uriEncode('🚀', true)).toBe('%F0%9F%9A%80');
  });

  it("reproduces AWS's documented example byte for byte", () => {
    const presigned = presignGetObject(AWS_EXAMPLE);
    expect(presigned.canonicalRequest).toBe(
      [
        'GET',
        '/test.txt',
        'X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=AKIAIOSFODNN7EXAMPLE%2F20130524%2Fus-east-1%2Fs3%2Faws4_request&X-Amz-Date=20130524T000000Z&X-Amz-Expires=86400&X-Amz-SignedHeaders=host',
        'host:examplebucket.s3.amazonaws.com',
        '',
        'host',
        'UNSIGNED-PAYLOAD',
      ].join('\n'),
    );
    expect(presigned.stringToSign).toBe(
      [
        'AWS4-HMAC-SHA256',
        '20130524T000000Z',
        '20130524/us-east-1/s3/aws4_request',
        '3bfa292879f6447bbcda7001decf97f4a54dc650c8942174ae0a9121cf58ad04',
      ].join('\n'),
    );
    expect(presigned.signature).toBe('aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404');
    expect(presigned.url).toBe(
      'https://examplebucket.s3.amazonaws.com/test.txt?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=AKIAIOSFODNN7EXAMPLE%2F20130524%2Fus-east-1%2Fs3%2Faws4_request&X-Amz-Date=20130524T000000Z&X-Amz-Expires=86400&X-Amz-SignedHeaders=host&X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404',
    );
  });

  it('uses UTC without milliseconds, the regional host and an encoded key', () => {
    const presigned = presignGetObject({
      credentials: EXAMPLE_CREDENTIALS,
      region: 'eu-west-1',
      bucket: 'saas-logos',
      key: 'orgs/42/logo final.png',
      now: new Date('2030-01-15T23:30:00.987+01:00'),
      expiresInSeconds: 300,
    });
    const url = new URL(presigned.url);
    expect(url.host).toBe('saas-logos.s3.eu-west-1.amazonaws.com');
    expect(url.pathname).toBe('/orgs/42/logo%20final.png');
    expect(queryOf(presigned.url).get('X-Amz-Date')).toBe('20300115T223000Z');
    expect(queryOf(presigned.url).get('X-Amz-Credential')).toBe(
      'AKIAIOSFODNN7EXAMPLE/20300115/eu-west-1/s3/aws4_request',
    );
    expect(queryOf(presigned.url).get('X-Amz-Expires')).toBe('300');
    expect(presigned.canonicalRequest.split('\n').slice(0, 2)).toEqual(['GET', '/orgs/42/logo%20final.png']);
    expect(presigned.stringToSign.split('\n')[2]).toBe('20300115/eu-west-1/s3/aws4_request');
    expect(presigned.signature).toMatch(/^[0-9a-f]{64}$/);
  });

  it('signs the session token of temporary credentials, sorted among the other parameters', () => {
    const sessionToken = 'IQoJb3JpZ2luX2VjEXAMPLE/session+token==';
    const withToken = presignGetObject({
      ...AWS_EXAMPLE,
      credentials: { ...EXAMPLE_CREDENTIALS, sessionToken },
    });
    const canonicalQuery = withToken.canonicalRequest.split('\n')[2] ?? '';
    expect(canonicalQuery.split('&').map((pair) => pair.split('=')[0])).toEqual([
      'X-Amz-Algorithm',
      'X-Amz-Credential',
      'X-Amz-Date',
      'X-Amz-Expires',
      'X-Amz-Security-Token',
      'X-Amz-SignedHeaders',
    ]);
    expect(canonicalQuery).toContain('X-Amz-Security-Token=IQoJb3JpZ2luX2VjEXAMPLE%2Fsession%2Btoken%3D%3D');
    expect(queryOf(withToken.url).get('X-Amz-Security-Token')).toBe(sessionToken);
    expect(withToken.signature).not.toBe(presignGetObject(AWS_EXAMPLE).signature);
  });

  it('changes the signature when anything signed changes', () => {
    const base = presignGetObject(AWS_EXAMPLE).signature;
    const variants: Partial<PresignGetParams>[] = [
      { key: 'test2.txt' },
      { expiresInSeconds: 86_401 },
      { region: 'eu-west-1' },
      { host: 'examplebucket.s3.us-east-1.amazonaws.com' },
      { now: new Date('2013-05-24T00:00:01Z') },
      { credentials: { ...EXAMPLE_CREDENTIALS, secretAccessKey: `${EXAMPLE_CREDENTIALS.secretAccessKey}x` } },
    ];
    for (const variant of variants) {
      expect(presignGetObject({ ...AWS_EXAMPLE, ...variant }).signature, JSON.stringify(variant)).not.toBe(
        base,
      );
    }
  });

  it.each([0, -1, 604_801, 1.5, Number.NaN])('rejects an expiry of %s seconds', (expiresInSeconds) => {
    expect(thrownBy(() => presignGetObject({ ...AWS_EXAMPLE, expiresInSeconds }))).toBeInstanceOf(RangeError);
  });

  it('accepts the 7-day maximum', () => {
    expect(
      queryOf(presignGetObject({ ...AWS_EXAMPLE, expiresInSeconds: 604_800 }).url).get('X-Amz-Expires'),
    ).toBe('604800');
  });
});
