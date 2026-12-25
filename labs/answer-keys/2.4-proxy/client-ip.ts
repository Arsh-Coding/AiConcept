/** Reference solution for lab 2.4, exercise 1. */
import { isIP } from 'node:net';

export type ProxyTrust = readonly string[] | number;

interface ParsedIp {
  readonly family: 4 | 6;
  readonly value: bigint;
  /** The address as returned to callers: dotted IPv4, or lower-case IPv6. */
  readonly text: string;
}

function ipv4ToBigInt(text: string): bigint {
  return text.split('.').reduce((value, part) => (value << 8n) | BigInt(Number(part)), 0n);
}

function bigIntToIpv4(value: bigint): string {
  return [24n, 16n, 8n, 0n].map((shift) => String((value >> shift) & 0xffn)).join('.');
}

function ipv6ToBigInt(text: string): bigint {
  let source = text.toLowerCase();
  let embedded: bigint | undefined;
  if (source.includes('.')) {
    // `::ffff:10.1.2.3` writes the last 32 bits as IPv4; swap in two placeholder groups.
    const colon = source.lastIndexOf(':');
    embedded = ipv4ToBigInt(source.slice(colon + 1));
    source = `${source.slice(0, colon + 1)}0:0`;
  }
  const [left = '', right] = source.split('::');
  const head = left === '' ? [] : left.split(':');
  const tail = right === undefined || right === '' ? [] : right.split(':');
  const groups =
    right === undefined
      ? head
      : [...head, ...Array<string>(8 - head.length - tail.length).fill('0'), ...tail];
  const value = groups.reduce((sum, group) => (sum << 16n) | BigInt(Number.parseInt(group, 16)), 0n);
  return embedded === undefined ? value : (value & ~0xffffffffn) | embedded;
}

/** Parses an address, mapping `::ffff:a.b.c.d` to IPv4. Undefined if it isn't an IP address. */
function parseIp(raw: string): ParsedIp | undefined {
  const address = raw.split('%')[0] ?? ''; // drop an IPv6 zone such as %eth0
  const family = isIP(address);
  if (family === 4) return { family: 4, value: ipv4ToBigInt(address), text: address };
  if (family !== 6) return undefined;
  const value = ipv6ToBigInt(address);
  if (value >> 32n === 0xffffn) {
    const ipv4 = value & 0xffffffffn;
    return { family: 4, value: ipv4, text: bigIntToIpv4(ipv4) };
  }
  return { family: 6, value, text: address.toLowerCase() };
}

export function cidrContains(cidr: string, address: string): boolean {
  const [base = '', prefixText, extra] = cidr.split('/');
  const network = parseIp(base);
  if (network === undefined || extra !== undefined) throw new Error(`Invalid CIDR ${JSON.stringify(cidr)}`);
  const bits = network.family === 4 ? 32 : 128;
  const prefix = prefixText === undefined ? bits : /^\d+$/.test(prefixText) ? Number(prefixText) : Number.NaN;
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > bits)
    throw new Error(`Invalid CIDR ${JSON.stringify(cidr)}`);

  const ip = parseIp(address);
  if (ip?.family !== network.family) return false;
  // Same network if the first `prefix` bits match: shift the host bits away and compare.
  const hostBits = BigInt(bits - prefix);
  return ip.value >> hostBits === network.value >> hostBits;
}

export function clientIp(
  remoteAddress: string,
  xForwardedFor: string | readonly string[] | undefined,
  trust: ProxyTrust,
): string {
  const header =
    xForwardedFor === undefined ? [] : typeof xForwardedFor === 'string' ? [xForwardedFor] : xForwardedFor;
  const entries = header
    .join(',')
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry !== '');
  // Nearest hop first: the TCP peer, then the header from right to left. Each proxy appends the
  // address it received the request from, so only the right end was written by your proxies.
  const hops = [remoteAddress, ...entries.reverse()];
  const isTrusted = (address: string, index: number): boolean =>
    typeof trust === 'number' ? index < trust : trust.some((cidr) => cidrContains(cidr, address));

  let accepted = parseIp(remoteAddress)?.text ?? remoteAddress;
  for (const [index, hop] of hops.entries()) {
    const parsed = parseIp(hop);
    // Garbage means some hop we don't control wrote this part; believe nothing to its left.
    if (parsed === undefined) return accepted;
    accepted = parsed.text;
    if (!isTrusted(parsed.text, index)) return accepted;
  }
  return accepted;
}
