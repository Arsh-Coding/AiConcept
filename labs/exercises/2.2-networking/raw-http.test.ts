import { afterEach, describe, expect, it } from 'vitest';
import { httpGet, type GetOptions } from '#impl/2.2-networking/raw-http.ts';
import { pieces, startScriptedServer, type Script, type ScriptedServer } from './raw-server.ts';

let server: ScriptedServer | undefined;

afterEach(async () => {
  await server?.close();
  server = undefined;
});

async function serve(script: Script): Promise<ScriptedServer> {
  server = await startScriptedServer(script);
  return server;
}

/** A short overall timeout, so a client that waits for the wrong thing fails fast. */
const get = (target: ScriptedServer, path = '/', options: GetOptions = {}) =>
  httpGet(`${target.url}${path}`, { timeoutMs: 2_000, ...options });

/** Parses a request head the test server received into its request line and lowercased headers. */
function parseRequest(head: string) {
  const [requestLine = '', ...lines] = head.split('\r\n').filter((line) => line !== '');
  const headers = new Map(
    lines.map((line) => {
      const colon = line.indexOf(':');
      return [line.slice(0, colon).toLowerCase(), line.slice(colon + 1).trim()] as const;
    }),
  );
  return { requestLine, headers };
}

const NOT_FOUND =
  'HTTP/1.1 404 Not Found\r\nContent-Type: text/plain\r\nContent-Length: 9\r\nX-Request-Id: r-1\r\n\r\nnot found';

describe('1. httpGet: the request', () => {
  it('sends a minimal HTTP/1.1 GET with Host and Connection: close', async () => {
    const target = await serve(async (reply) => {
      await reply.send('HTTP/1.1 204 No Content\r\n\r\n');
    });
    await get(target, '/items?id=7#top');

    const head = target.requests[0] ?? '';
    expect(head.endsWith('\r\n\r\n'), 'the head ends with a blank line').toBe(true);
    const { requestLine, headers } = parseRequest(head);
    expect(requestLine).toBe('GET /items?id=7 HTTP/1.1');
    expect(headers.get('host')).toBe(`127.0.0.1:${target.port}`);
    expect(headers.get('connection')).toBe('close');
  });

  it('sends extra headers', async () => {
    const target = await serve(async (reply) => {
      await reply.send('HTTP/1.1 204 No Content\r\n\r\n');
    });
    await get(target, '/', { headers: { 'X-Request-Id': 'abc-123', Accept: 'application/json' } });
    const { headers } = parseRequest(target.requests[0] ?? '');
    expect(headers.get('x-request-id')).toBe('abc-123');
    expect(headers.get('accept')).toBe('application/json');
  });

  it('refuses header values containing CR or LF, before connecting', async () => {
    const target = await serve(async (reply) => {
      await reply.send('HTTP/1.1 204 No Content\r\n\r\n');
    });
    await expect(get(target), 'a normal request works').resolves.toMatchObject({ status: 204 });
    await expect(get(target, '/', { headers: { 'X-Note': 'a\r\nX-Injected: yes' } })).rejects.toThrow();
    expect(target.requests, 'nothing was sent for the bad request').toHaveLength(1);
  });

  it('accepts only http: URLs', async () => {
    const target = await serve(async (reply) => {
      await reply.send('HTTP/1.1 204 No Content\r\n\r\n');
    });
    await expect(get(target), 'http: works').resolves.toMatchObject({ status: 204 });
    await expect(httpGet('https://example.com/', { timeoutMs: 2_000 })).rejects.toThrow(/http:/);
  });
});

describe('1. httpGet: status line and headers', () => {
  it('parses the status line, reason phrase, headers and body', async () => {
    const target = await serve(async (reply) => {
      await reply.send(NOT_FOUND);
      reply.end();
    });
    const response = await get(target);
    expect(response).toMatchObject({
      httpVersion: '1.1',
      status: 404,
      reason: 'Not Found',
      framing: 'content-length',
    });
    expect(response.headers).toEqual({
      'content-type': ['text/plain'],
      'content-length': ['9'],
      'x-request-id': ['r-1'],
    });
    expect(response.body.toString()).toBe('not found');
  });

  it('lowercases names, trims values and keeps repeated headers in order', async () => {
    const target = await serve(async (reply) => {
      await reply.send(
        'HTTP/1.1 200 OK\r\nSet-Cookie: a=1\r\nX-Padded: \t spaced value \t\r\nset-cookie: b=2\r\nContent-Length: 0\r\n\r\n',
      );
    });
    const response = await get(target);
    expect(response.headers['set-cookie']).toEqual(['a=1', 'b=2']);
    expect(response.headers['x-padded']).toEqual(['spaced value']);
    expect(response.body).toHaveLength(0);
  });

  it('handles a response that arrives one byte at a time', async () => {
    const target = await serve(async (reply) => {
      await reply.sendAll(pieces(NOT_FOUND, 1));
    });
    const response = await get(target);
    expect(response).toMatchObject({ status: 404, reason: 'Not Found' });
    expect(response.body.toString()).toBe('not found');
  });

  it('accepts an empty reason phrase', async () => {
    const target = await serve(async (reply) => {
      await reply.send('HTTP/1.1 200 \r\nContent-Length: 2\r\n\r\nok');
    });
    await expect(get(target)).resolves.toMatchObject({ status: 200, reason: '' });
  });

  it('skips 1xx interim responses such as 103 Early Hints', async () => {
    const target = await serve(async (reply) => {
      await reply.sendAll([
        'HTTP/1.1 103 Early Hints\r\nLink: </app.css>; rel=preload\r\n\r\n',
        'HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nok',
      ]);
    });
    const response = await get(target);
    expect(response.status).toBe(200);
    expect(response.headers).toEqual({ 'content-length': ['2'] });
    expect(response.body.toString()).toBe('ok');
  });
});

describe('1. httpGet: finding the end of the body', () => {
  it('stops at Content-Length without waiting for the server to close', async () => {
    const target = await serve(async (reply) => {
      await reply.send('HTTP/1.1 200 OK\r\nContent-Length: 5\r\n\r\nhello');
      // ...and the connection stays open.
    });
    const response = await get(target);
    expect(response.framing).toBe('content-length');
    expect(response.body.toString()).toBe('hello');
  });

  it('keeps binary bodies byte-exact, including CRLF CRLF inside them', async () => {
    const body = Buffer.from([0, 255, 13, 10, 13, 10, 0xe2, 0x82, 0xac, 128]);
    const target = await serve(async (reply) => {
      await reply.sendAll(
        pieces(Buffer.concat([Buffer.from('HTTP/1.1 200 OK\r\nContent-Length: 10\r\n\r\n'), body]), 3),
      );
    });
    expect((await get(target)).body.equals(body)).toBe(true);
  });

  it('accepts repeated identical Content-Length values', async () => {
    const target = await serve(async (reply) => {
      await reply.send('HTTP/1.1 200 OK\r\nContent-Length: 2\r\nContent-Length: 2\r\n\r\nok');
    });
    expect((await get(target)).body.toString()).toBe('ok');
  });

  it('decodes a chunked body split at awkward places, with extensions and trailers', async () => {
    const response =
      'HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n' +
      '4;name=value\r\nWiki\r\n5\r\npedia\r\nE\r\n in\r\n\r\nchunks.\r\n0\r\nX-Checksum: abc\r\n\r\n';
    const target = await serve(async (reply) => {
      await reply.sendAll(pieces(response, 3)); // the connection stays open after the last chunk
    });
    const result = await get(target);
    expect(result.framing).toBe('chunked');
    expect(result.body.toString()).toBe('Wikipedia in\r\n\r\nchunks.');
    expect(result.trailers).toEqual({ 'x-checksum': ['abc'] });
  });

  it('accepts upper-case hex and leading zeros in chunk sizes', async () => {
    const target = await serve(async (reply) => {
      await reply.send(
        'HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n00A\r\n0123456789\r\n0000\r\n\r\n',
      );
    });
    expect((await get(target)).body.toString()).toBe('0123456789');
  });

  it('prefers chunked over Content-Length when both are present', async () => {
    const target = await serve(async (reply) => {
      await reply.send(
        'HTTP/1.1 200 OK\r\nContent-Length: 3\r\nTransfer-Encoding: chunked\r\n\r\n5\r\nhello\r\n0\r\n\r\n',
      );
    });
    const response = await get(target);
    expect(response.framing).toBe('chunked');
    expect(response.body.toString()).toBe('hello');
  });

  it('reads until the connection closes when there is no length', async () => {
    const target = await serve(async (reply) => {
      await reply.sendAll([
        'HTTP/1.0 200 OK\r\nContent-Type: text/plain\r\n\r\n',
        'first part, ',
        'second part',
      ]);
      reply.end();
    });
    const response = await get(target);
    expect(response).toMatchObject({ httpVersion: '1.0', framing: 'close' });
    expect(response.body.toString()).toBe('first part, second part');
  });

  it.each([
    ['204 No Content', 'HTTP/1.1 204 No Content\r\n\r\n'],
    ['304 Not Modified', 'HTTP/1.1 304 Not Modified\r\nContent-Length: 1234\r\nETag: "v2"\r\n\r\n'],
  ])('returns an empty body for %s without waiting', async (_name, head) => {
    const target = await serve(async (reply) => {
      await reply.send(head); // the connection stays open
    });
    const response = await get(target);
    expect(response.framing).toBe('none');
    expect(response.body).toHaveLength(0);
  });
});

describe('1. httpGet: failures', () => {
  it.each([
    ['Content-Length', 'HTTP/1.1 200 OK\r\nContent-Length: 10\r\n\r\nhalf'],
    ['chunked', 'HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n5\r\nhel'],
    ['a cut-off header section', 'HTTP/1.1 200 OK\r\nContent-Le'],
  ])('rejects a response cut short (%s)', async (_name, response) => {
    const target = await serve(async (reply) => {
      await reply.send(response);
      reply.end();
    });
    await expect(get(target)).rejects.toThrow(/incomplete/);
  });

  it.each([
    ['a non-numeric status', 'HTTP/1.1 2OO OK\r\nContent-Length: 0\r\n\r\n'],
    ['an unknown protocol', 'HTTX/1.1 200 OK\r\nContent-Length: 0\r\n\r\n'],
    ['a header without a colon', 'HTTP/1.1 200 OK\r\nNo-Colon-Here\r\nContent-Length: 0\r\n\r\n'],
    ['whitespace before the colon', 'HTTP/1.1 200 OK\r\nContent-Length : 2\r\n\r\nok'],
    [
      'conflicting Content-Length values',
      'HTTP/1.1 200 OK\r\nContent-Length: 2\r\nContent-Length: 3\r\n\r\nok!',
    ],
    ['a negative Content-Length', 'HTTP/1.1 200 OK\r\nContent-Length: -1\r\n\r\n'],
    [
      'an invalid chunk size',
      'HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\nZZ\r\nhello\r\n0\r\n\r\n',
    ],
    [
      'chunk data without its CRLF',
      'HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n3\r\nabcX\r\n0\r\n\r\n',
    ],
  ])('rejects %s as malformed', async (_name, response) => {
    const target = await serve(async (reply) => {
      await reply.send(response);
      reply.end();
    });
    await expect(get(target)).rejects.toThrow(/malformed/);
  });

  it('times out when the server never answers', async () => {
    const target = await serve(() => undefined);
    await expect(get(target, '/', { timeoutMs: 200 })).rejects.toThrow(/timed out/);
  });

  it('rejects when nothing listens on the port', async () => {
    const target = await serve(() => undefined);
    const closedUrl = target.url;
    await target.close();
    server = undefined;
    await expect(httpGet(`${closedUrl}/`, { timeoutMs: 5_000 })).rejects.toMatchObject({
      code: 'ECONNREFUSED',
    });
  });
});
