/** Reference solution for lab 5.2-security, exercise 1. */
import { BlockList, isIP } from 'node:net';

export interface Resolver {
  resolve(hostname: string): Promise<readonly string[]>;
}

export interface OutboundPolicy {
  readonly schemes?: readonly ('http:' | 'https:')[];
  readonly ports?: readonly number[];
}

export type OutboundRejection =
  | 'invalid-url'
  | 'scheme-not-allowed'
  | 'credentials-not-allowed'
  | 'port-not-allowed'
  | 'unresolvable'
  | 'blocked-address';

export type OutboundCheck =
  | { readonly ok: true; readonly url: URL; readonly address: string; readonly family: 4 | 6 }
  | { readonly ok: false; readonly reason: OutboundRejection };

// IANA's special-purpose IPv4 ranges plus multicast and the reserved block.
const blockedV4 = new BlockList();
for (const [network, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const) {
  blockedV4.addSubnet(network, prefix, 'ipv4');
}

// IPv6 is an allowlist: global unicast only. Everything special (loopback, mapped and NAT64
// forms of IPv4, unique local, link-local, multicast) lives outside 2000::/3.
const globalUnicastV6 = new BlockList();
globalUnicastV6.addSubnet('2000::', 3, 'ipv6');
const specialV6 = new BlockList();
for (const [network, prefix] of [
  ['2001::', 23],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['3fff::', 20],
] as const) {
  specialV6.addSubnet(network, prefix, 'ipv6');
}

export function isPublicAddress(address: string): boolean {
  switch (isIP(address)) {
    case 4:
      return !blockedV4.check(address, 'ipv4');
    case 6:
      return globalUnicastV6.check(address, 'ipv6') && !specialV6.check(address, 'ipv6');
    default:
      return false;
  }
}

const DEFAULT_PORT: Readonly<Record<string, number>> = { 'http:': 80, 'https:': 443 };

function reject(reason: OutboundRejection): OutboundCheck {
  return { ok: false, reason };
}

export async function checkOutboundUrl(
  input: string,
  resolver: Resolver,
  policy: OutboundPolicy = {},
): Promise<OutboundCheck> {
  const schemes: readonly string[] = policy.schemes ?? ['https:'];
  const ports = policy.ports ?? [443];

  // Every later check reads the parsed URL: that's the form the HTTP client will use too.
  if (input.length > 2048 || !URL.canParse(input)) return reject('invalid-url');
  const url = new URL(input);
  if (!schemes.includes(url.protocol)) return reject('scheme-not-allowed');
  if (url.username !== '' || url.password !== '') return reject('credentials-not-allowed');
  const port = url.port === '' ? DEFAULT_PORT[url.protocol] : Number(url.port);
  if (port === undefined || !ports.includes(port)) return reject('port-not-allowed');

  // IPv6 literals keep their brackets in `hostname`.
  const host = url.hostname.startsWith('[') ? url.hostname.slice(1, -1) : url.hostname;
  const literal = isIP(host);
  if (literal !== 0) {
    return isPublicAddress(host)
      ? { ok: true, url, address: host, family: literal === 4 ? 4 : 6 }
      : reject('blocked-address');
  }

  let addresses: readonly string[];
  try {
    // Exactly one lookup: the address checked here is the address the caller connects to.
    addresses = await resolver.resolve(host);
  } catch {
    return reject('unresolvable');
  }
  const [first] = addresses;
  if (first === undefined) return reject('unresolvable');
  if (!addresses.every((address) => isPublicAddress(address))) return reject('blocked-address');
  return { ok: true, url, address: first, family: isIP(first) === 4 ? 4 : 6 };
}
