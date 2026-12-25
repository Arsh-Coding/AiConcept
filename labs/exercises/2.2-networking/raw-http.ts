/**
 * Exercise 1 (checkpoint 2.2): an HTTP/1.1 GET over a raw TCP socket.
 *
 * HTTP/1.1 is text over a byte stream. A client must work out where the response ends from the
 * bytes alone, and the rules it uses (Content-Length, chunked, connection close) are the same
 * ones behind request smuggling, keep-alive bugs and "the proxy cut my response short". Writing
 * the client once makes `curl -v` output and tcpdump captures readable.
 *
 * TODO: implement `httpGet(url, options)` with `node:net` (no `node:http`, no fetch):
 * - Accept only `http:` URLs; reject anything else with an Error mentioning "http:".
 * - Reject header values that contain CR or LF before connecting (header injection).
 * - Send exactly: `GET <pathname + search> HTTP/1.1`, `Host: <url.host>` (includes the port unless
 *   it's the default), `Connection: close`, then `options.headers`, then a blank line. Lines end
 *   with CRLF. Never send the `#fragment`.
 * - Parse the status line `HTTP/1.x <3 digits> <reason, may be empty or contain spaces>`, then
 *   header lines `name: value` until a blank line. Names are case-insensitive: store them
 *   lowercased, keep every value of a repeated header in order, and trim spaces and tabs around
 *   values. A header line without a colon, or with whitespace before the colon, is malformed.
 * - Skip 1xx interim responses (such as `103 Early Hints`): read the next status line instead.
 * - Find the body length, in this order (RFC 9112, section 6.3):
 *   1. 204 and 304 have no body, whatever their headers say: framing `none`.
 *   2. `Transfer-Encoding` whose last coding is `chunked` wins over Content-Length: framing
 *      `chunked`. Chunks are `<hex size>[;extensions]CRLF<data>CRLF`; ignore extensions; the last
 *      chunk has size 0 and is followed by optional trailer lines and a blank line. Store trailers
 *      like headers. Any other Transfer-Encoding: read until close.
 *   3. `Content-Length`: exactly that many bytes. Several identical values are fine; different
 *      values or anything but digits are malformed. Framing `content-length`.
 *   4. Otherwise the body runs until the server closes the connection: framing `close`.
 * - Resolve as soon as the response is complete, without waiting for the server to close, then
 *   close the socket yourself.
 * - Reject with an Error whose message contains "malformed" for protocol violations,
 *   "incomplete" if the connection closes before the response is complete, and "timed out" if
 *   the whole exchange takes longer than `timeoutMs` (default 10_000). Socket errors such as
 *   ECONNREFUSED reject as they are.
 * - Bytes can arrive split anywhere, even one at a time, and bodies can contain any bytes
 *   (including CRLF CRLF). Work with Buffers, not strings, until you know where things are.
 *
 * Docs: https://www.rfc-editor.org/rfc/rfc9112 (HTTP/1.1 message syntax),
 *       https://nodejs.org/api/net.html#netcreateconnection
 */
import { todo } from '../../todo.ts';

export interface RawResponse {
  /** `'1.1'` or `'1.0'`. */
  readonly httpVersion: string;
  readonly status: number;
  readonly reason: string;
  /** Lowercased names; every value of a repeated header, in order. */
  readonly headers: Readonly<Record<string, readonly string[]>>;
  /** Trailer fields after a chunked body, stored like headers. */
  readonly trailers: Readonly<Record<string, readonly string[]>>;
  readonly body: Buffer;
  /** How the end of the body was found. */
  readonly framing: 'none' | 'chunked' | 'content-length' | 'close';
}

export interface GetOptions {
  /** Extra request headers. */
  readonly headers?: Readonly<Record<string, string>>;
  /** Limit for the whole exchange in milliseconds. Default 10_000. */
  readonly timeoutMs?: number;
}

export function httpGet(url: string, options: GetOptions = {}): Promise<RawResponse> {
  return todo('2.2', 'httpGet', url, options);
}
