/** Reference solution for lab 2.2, exercise 1. */
import net from 'node:net';

export interface RawResponse {
  readonly httpVersion: string;
  readonly status: number;
  readonly reason: string;
  readonly headers: Readonly<Record<string, readonly string[]>>;
  readonly trailers: Readonly<Record<string, readonly string[]>>;
  readonly body: Buffer;
  readonly framing: 'none' | 'chunked' | 'content-length' | 'close';
}

export interface GetOptions {
  readonly headers?: Readonly<Record<string, string>>;
  readonly timeoutMs?: number;
}

const CRLF = Buffer.from('\r\n');
const TOKEN = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;
const STATUS_LINE = /^HTTP\/1\.([01]) (\d{3})(?: (.*))?$/;

class Malformed extends Error {
  constructor(detail: string) {
    super(`malformed response: ${detail}`);
  }
}

type Fields = Map<string, string[]>;

function addField(fields: Fields, line: string): void {
  const colon = line.indexOf(':');
  const name = colon === -1 ? '' : line.slice(0, colon);
  // A space before the colon is a classic request-smuggling trick, so it's an error, not a typo.
  if (!TOKEN.test(name)) throw new Malformed(`invalid header line ${JSON.stringify(line)}`);
  const value = line.slice(colon + 1).replace(/^[ \t]+|[ \t]+$/g, '');
  const key = name.toLowerCase();
  const values = fields.get(key);
  if (values === undefined) fields.set(key, [value]);
  else values.push(value);
}

function contentLength(values: readonly string[]): number {
  // "Content-Length: 5, 5" and two identical headers both mean 5; anything else is ambiguous.
  const all = values.flatMap((value) => value.split(',').map((part) => part.trim()));
  if (all.some((value) => !/^\d+$/.test(value)) || new Set(all).size !== 1) {
    throw new Malformed(`invalid Content-Length ${JSON.stringify(values.join(', '))}`);
  }
  return Number(all[0]);
}

interface Head {
  readonly httpVersion: string;
  readonly status: number;
  readonly reason: string;
  readonly headers: Fields;
}

function parseHead(text: string): Head {
  const [statusLine = '', ...lines] = text.split('\r\n');
  const match = STATUS_LINE.exec(statusLine);
  if (match === null) throw new Malformed(`invalid status line ${JSON.stringify(statusLine)}`);
  const headers: Fields = new Map();
  for (const line of lines) addField(headers, line);
  return { httpVersion: `1.${match[1] ?? ''}`, status: Number(match[2]), reason: match[3] ?? '', headers };
}

/**
 * An incremental parser: `push` gets bytes in whatever pieces TCP delivers, `end` is called when
 * the server closes. Both return the response once it's complete.
 */
function createParser() {
  let buffer = Buffer.alloc(0);
  let head: Head | undefined;
  let framing: RawResponse['framing'] = 'none';
  let remaining = 0; // body bytes still expected (content-length), or of the current chunk
  let chunkState: 'size' | 'data' | 'trailers' = 'size';
  const bodyParts: Buffer[] = [];
  const trailers: Fields = new Map();

  const done = (): RawResponse => {
    if (head === undefined) throw new Error('unreachable: no head');
    return {
      httpVersion: head.httpVersion,
      status: head.status,
      reason: head.reason,
      headers: Object.fromEntries(head.headers),
      trailers: Object.fromEntries(trailers),
      body: Buffer.concat(bodyParts),
      framing,
    };
  };

  /** Takes one CRLF-terminated line off the buffer, or returns undefined if it isn't complete. */
  const takeLine = (): string | undefined => {
    const end = buffer.indexOf(CRLF);
    if (end === -1) return undefined;
    const line = buffer.subarray(0, end).toString('latin1');
    buffer = buffer.subarray(end + 2);
    return line;
  };

  function startBody(parsed: Head): RawResponse | undefined {
    head = parsed;
    if (parsed.status === 204 || parsed.status === 304) return done();
    const transferEncoding = parsed.headers.get('transfer-encoding');
    const lengths = parsed.headers.get('content-length');
    if (transferEncoding !== undefined) {
      const codings = transferEncoding
        .join(',')
        .split(',')
        .map((coding) => coding.trim().toLowerCase());
      framing = codings[codings.length - 1] === 'chunked' ? 'chunked' : 'close';
      return undefined;
    }
    if (lengths !== undefined) {
      framing = 'content-length';
      remaining = contentLength(lengths);
      return remaining === 0 ? done() : undefined;
    }
    framing = 'close';
    return undefined;
  }

  function step(): RawResponse | undefined {
    for (;;) {
      if (head === undefined) {
        const end = buffer.indexOf('\r\n\r\n');
        if (end === -1) return undefined;
        const parsed = parseHead(buffer.subarray(0, end).toString('latin1'));
        buffer = buffer.subarray(end + 4);
        if (parsed.status >= 100 && parsed.status < 200) continue; // interim response, no body
        const complete = startBody(parsed);
        if (complete !== undefined) return complete;
        continue;
      }

      if (framing === 'content-length') {
        const take = Math.min(remaining, buffer.length);
        bodyParts.push(buffer.subarray(0, take));
        buffer = buffer.subarray(take);
        remaining -= take;
        return remaining === 0 ? done() : undefined;
      }

      if (framing === 'close') {
        bodyParts.push(buffer);
        buffer = Buffer.alloc(0);
        return undefined;
      }

      // Chunked transfer coding.
      if (chunkState === 'size') {
        const line = takeLine();
        if (line === undefined) return undefined;
        const size = (line.split(';')[0] ?? '').trim(); // drop chunk extensions
        if (!/^[0-9A-Fa-f]+$/.test(size)) throw new Malformed(`invalid chunk size ${JSON.stringify(line)}`);
        remaining = Number.parseInt(size, 16);
        chunkState = remaining === 0 ? 'trailers' : 'data';
      } else if (chunkState === 'data') {
        if (buffer.length < remaining + 2) return undefined; // wait for the data and its CRLF
        if (!buffer.subarray(remaining, remaining + 2).equals(CRLF))
          throw new Malformed('chunk data without CRLF');
        bodyParts.push(buffer.subarray(0, remaining));
        buffer = buffer.subarray(remaining + 2);
        chunkState = 'size';
      } else {
        const line = takeLine();
        if (line === undefined) return undefined;
        if (line === '') return done();
        addField(trailers, line);
      }
    }
  }

  return {
    push(chunk: Buffer): RawResponse | undefined {
      buffer = Buffer.concat([buffer, chunk]);
      return step();
    },
    end(): RawResponse {
      if (head !== undefined && framing === 'close') return done();
      throw new Error('incomplete response: the connection closed early');
    },
  };
}

export function httpGet(url: string, options: GetOptions = {}): Promise<RawResponse> {
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    if (target.protocol !== 'http:') throw new Error(`Only http: URLs are supported, got ${target.protocol}`);
    const extra = Object.entries(options.headers ?? {});
    for (const [name, value] of extra) {
      // A CR or LF in a value would let the caller inject headers or a whole second request.
      if (!TOKEN.test(name) || /[\r\n]/.test(value))
        throw new TypeError(`Invalid header ${JSON.stringify(name)}`);
    }

    const request = [
      `GET ${target.pathname}${target.search} HTTP/1.1`,
      `Host: ${target.host}`,
      'Connection: close',
      ...extra.map(([name, value]) => `${name}: ${value}`),
      '',
      '',
    ].join('\r\n');

    const parser = createParser();
    const socket = net.connect({
      host: target.hostname.replace(/^\[|\]$/g, ''), // IPv6 literals come bracketed in URLs
      port: target.port === '' ? 80 : Number(target.port),
    });
    let settled = false;
    const finish = (error: unknown, response?: RawResponse): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      if (response !== undefined) resolve(response);
      else reject(error instanceof Error ? error : new Error(String(error)));
    };
    const timer = setTimeout(() => {
      finish(new Error(`timed out after ${options.timeoutMs ?? 10_000} ms`));
    }, options.timeoutMs ?? 10_000);

    socket.on('connect', () => socket.write(request, 'latin1'));
    socket.on('data', (chunk: Buffer) => {
      try {
        const response = parser.push(chunk);
        if (response !== undefined) finish(undefined, response);
      } catch (error) {
        finish(error);
      }
    });
    socket.on('end', () => {
      try {
        finish(undefined, parser.end());
      } catch (error) {
        finish(error);
      }
    });
    socket.on('error', (error) => {
      finish(error);
    });
  });
}
