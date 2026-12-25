/**
 * Exercise 1 (checkpoint 5.2): vet a URL before the server fetches it (SSRF).
 *
 * "Import a product image from a URL" lets an admin make the API send a request anywhere. Point it
 * at http://169.254.169.254/ and an EC2 instance hands out its role's credentials (Capital One,
 * 2019); on ECS the task role's credentials live at 169.254.170.2. The fix is an allowlist of
 * schemes and ports, a check of every address the host resolves to, and connecting to the address
 * you checked, so DNS can't answer differently a second time (DNS rebinding).
 *
 * `isPublicAddress(address)`: true only for a public unicast IP address (IPv4 dotted decimal or
 * IPv6, no brackets). False for anything else, including invalid strings. Blocked IPv4 ranges:
 * 0.0.0.0/8 ("this network", 0.0.0.0 included), 10.0.0.0/8, 100.64.0.0/10 (CGNAT),
 * 127.0.0.0/8, 169.254.0.0/16 (link-local: IMDS and the ECS credentials endpoint), 172.16.0.0/12,
 * 192.0.0.0/24, 192.0.2.0/24, 192.88.99.0/24, 192.168.0.0/16, 198.18.0.0/15, 198.51.100.0/24,
 * 203.0.113.0/24, 224.0.0.0/4 (multicast) and 240.0.0.0/4 (reserved, broadcast included).
 * IPv6 is public only inside 2000::/3 (global unicast) and outside 2001::/23, 2001:db8::/32,
 * 2002::/16 and 3fff::/20. That rule alone blocks ::, ::1, IPv4-mapped (::ffff:0:0/96), NAT64
 * (64:ff9b::/96), unique local fc00::/7 (fd00:ec2::254 is the IMDS IPv6 endpoint), link-local
 * fe80::/10 and multicast ff00::/8.
 *
 * `checkOutboundUrl(input, resolver, policy)`, in this order:
 * 1. `invalid-url`: longer than 2,048 characters, or `new URL(input)` throws. Validate the parsed
 *    URL, never the raw string: the WHATWG parser turns `http://2130706433/`, `http://0x7f.1/`
 *    and `http://①②⑦.0.0.1/` into `127.0.0.1`, and another parser may not agree with a regex.
 * 2. `scheme-not-allowed`: `url.protocol` isn't in `policy.schemes` (default `['https:']`).
 * 3. `credentials-not-allowed`: the URL has a username or password
 *    (`https://images.example.com@169.254.169.254/` goes to 169.254.169.254).
 * 4. `port-not-allowed`: the port (443 for https and 80 for http when the URL has none) isn't in
 *    `policy.ports` (default `[443]`).
 * 5. The host: an IP literal (`127.0.0.1`, `[::1]`) is checked as is and the resolver is never
 *    called. A name is resolved exactly once: `unresolvable` when the resolver throws or returns
 *    nothing, `blocked-address` when any returned address isn't public (an attacker controls their
 *    DNS and can mix one private address among public ones).
 * 6. Otherwise `{ ok: true, url, address, family }` with the parsed URL and the first resolved (or
 *    literal) address. Connect to that address, with `url.hostname` for the Host header and TLS
 *    name, and don't follow redirects automatically: check every redirect target again.
 *
 * Docs: https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html,
 * https://www.iana.org/assignments/iana-ipv4-special-registry/, https://www.iana.org/assignments/iana-ipv6-special-registry/,
 * https://nodejs.org/api/net.html#class-netblocklist, https://url.spec.whatwg.org/#host-parsing
 */
import { todo } from '../../todo.ts';

/** Resolves a host name to IP addresses, like `dns.promises.lookup(name, { all: true })`. */
export interface Resolver {
  resolve(hostname: string): Promise<readonly string[]>;
}

export interface OutboundPolicy {
  /** Allowed `url.protocol` values. Default `['https:']`. */
  readonly schemes?: readonly ('http:' | 'https:')[];
  /** Allowed ports. Default `[443]`. */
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

export function isPublicAddress(address: string): boolean {
  return todo('5.2', 'isPublicAddress', address);
}

export function checkOutboundUrl(
  input: string,
  resolver: Resolver,
  policy: OutboundPolicy = {},
): Promise<OutboundCheck> {
  return todo('5.2', 'checkOutboundUrl', input, resolver, policy);
}
