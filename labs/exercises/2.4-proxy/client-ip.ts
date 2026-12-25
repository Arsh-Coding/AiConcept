/**
 * Exercise 1 (checkpoint 2.4): find the real client address behind proxies, without believing
 * what the client says about itself.
 *
 * Behind Nginx, every request reaches Node from Nginx's address, so per-IP login throttling
 * (1.9) would lump every user together. The proxy reports the client in `X-Forwarded-For`, but
 * anyone can send that header too: trust it blindly and an attacker picks a fresh "IP" per
 * request and walks past your rate limits. Proxies append to the header, so the entries a
 * trusted proxy added are on the right, and you read it from right to left.
 *
 * TODO 1: `cidrContains(cidr, address)`:
 * - `cidr` is an IPv4 range (`10.0.0.0/8`, prefix 0-32), an IPv6 range (`fd00::/8`, prefix
 *   0-128), or a bare address (a /32 or /128). Bits after the prefix are ignored
 *   (`10.1.2.3/8` is `10.0.0.0/8`). Throw an Error for an invalid CIDR.
 * - `address` is IPv4 or IPv6, hex in any case. An IPv4-mapped IPv6 address (`::ffff:10.1.2.3`,
 *   what Node reports for IPv4 clients on a dual-stack socket) counts as the IPv4 address.
 *   IPv4 and IPv6 never match each other otherwise.
 * - Return false for an address that isn't a valid IP (`not-an-ip`, `10.0.0.1:443`, `010.0.0.1`,
 *   one with spaces): addresses come from untrusted headers, so never throw for them.
 *   `net.isIP` from `node:net` tells you whether text is an address.
 *
 * TODO 2: `clientIp(remoteAddress, xForwardedFor, trust)`:
 * - `remoteAddress` is the TCP peer (`req.socket.remoteAddress`), always a valid address.
 * - `xForwardedFor` is the header as Node gives it: a string, an array when it was sent several
 *   times (treat the parts as one list, in order), or undefined. Entries are separated by commas;
 *   trim spaces and skip empty entries.
 * - Think of the hops as a list from nearest to farthest: the peer, then the header's entries from
 *   right to left. Walk it and return the first address that isn't trusted. If every address is
 *   trusted, return the farthest one (the leftmost entry).
 * - `trust` as a list of CIDRs: an address is trusted if a CIDR contains it. If the peer isn't
 *   trusted, that's the answer and the header is ignored.
 * - `trust` as a number n (like Express's `trust proxy` hop count): the first n hops are trusted
 *   whatever their addresses, so the answer is hop n, or the farthest one if the list is shorter.
 * - An entry that isn't a valid IP address (`unknown`, garbage, an address with a port) ends the
 *   walk: return the last address you already accepted, because nothing to its left is
 *   believable.
 * - Return IPv4-mapped addresses as plain IPv4, and IPv6 addresses in lower case.
 *
 * Docs: https://expressjs.com/en/guide/behind-proxies.html,
 *       https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/X-Forwarded-For,
 *       https://nodejs.org/api/net.html#netisipinput
 */
import { todo } from '../../todo.ts';

/** Trusted proxy CIDRs, or a number of trusted hops. */
export type ProxyTrust = readonly string[] | number;

export function cidrContains(cidr: string, address: string): boolean {
  return todo('2.4', 'cidrContains', cidr, address);
}

export function clientIp(
  remoteAddress: string,
  xForwardedFor: string | readonly string[] | undefined,
  trust: ProxyTrust,
): string {
  return todo('2.4', 'clientIp', remoteAddress, xForwardedFor, trust);
}
