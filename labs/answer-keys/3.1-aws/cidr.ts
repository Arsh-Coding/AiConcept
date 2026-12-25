/** Reference solution for lab 3.1, exercise 2. */

export interface Cidr {
  readonly network: number;
  readonly prefix: number;
}

export interface SubnetRequest {
  readonly name: string;
  readonly hosts: number;
}

export interface PlannedSubnet {
  readonly name: string;
  readonly cidr: string;
  readonly usable: number;
  readonly firstUsable: string;
  readonly lastUsable: string;
}

/** AWS reserves the network address, .1 (router), .2 (DNS), .3 (future use) and the broadcast address. */
const RESERVED_PER_SUBNET = 5;
const SMALLEST_SUBNET_PREFIX = 28;
const LARGEST_SUBNET_PREFIX = 16;
const OCTET = /^(0|[1-9]\d{0,2})$/;
const PREFIX = /^(0|[1-9]\d?)$/;

export function parseIpv4(text: string): number {
  const parts = text.split('.');
  if (parts.length !== 4) throw new Error(`Invalid IPv4 address: "${text}"`);
  let value = 0;
  for (const part of parts) {
    // The regex rejects signs, spaces, hex, exponents and leading zeros before Number() sees them.
    if (!OCTET.test(part) || Number(part) > 255) throw new Error(`Invalid IPv4 address: "${text}"`);
    // Multiply instead of shifting: `value << 8` would go negative once the top bit is set.
    value = value * 256 + Number(part);
  }
  return value;
}

export function formatIpv4(value: number): string {
  if (!Number.isInteger(value) || value < 0 || value > 0xffff_ffff) {
    throw new RangeError(`Not an IPv4 address: ${value}`);
  }
  return [value >>> 24, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff].join('.');
}

/** Netmask for a prefix. A shift by 32 is a shift by 0 in JavaScript, so /0 needs its own case. */
function mask(prefix: number): number {
  return prefix === 0 ? 0 : (0xffff_ffff << (32 - prefix)) >>> 0;
}

const blockSize = (prefix: number): number => 2 ** (32 - prefix);

export function parseCidr(text: string): Cidr {
  const parts = text.split('/');
  const [address, prefixText] = parts;
  if (parts.length !== 2 || address === undefined || prefixText === undefined || !PREFIX.test(prefixText)) {
    throw new Error(`Invalid CIDR: "${text}"`);
  }
  const prefix = Number(prefixText);
  if (prefix > 32) throw new Error(`Invalid CIDR prefix: "${text}"`);
  // Canonical form, like the EC2 API: 100.68.0.18/18 becomes 100.68.0.0/18.
  return { network: (parseIpv4(address) & mask(prefix)) >>> 0, prefix };
}

export function formatCidr(cidr: Cidr): string {
  return `${formatIpv4(cidr.network)}/${cidr.prefix}`;
}

/** An address is a /32 block, so `contains` and `overlaps` share one representation. */
function toBlock(text: string): Cidr {
  return text.includes('/') ? parseCidr(text) : { network: parseIpv4(text), prefix: 32 };
}

export function contains(outer: string, inner: string): boolean {
  const a = parseCidr(outer);
  const b = toBlock(inner);
  return b.prefix >= a.prefix && (b.network & mask(a.prefix)) >>> 0 === a.network;
}

export function overlaps(a: string, b: string): boolean {
  const x = parseCidr(a);
  const y = parseCidr(b);
  // Two aligned blocks overlap exactly when one contains the other: compare under the shorter mask.
  return ((x.network ^ y.network) & mask(Math.min(x.prefix, y.prefix))) >>> 0 === 0;
}

/** Smallest subnet (largest prefix) whose usable addresses cover `hosts`. */
function prefixFor(request: SubnetRequest): number {
  let prefix = SMALLEST_SUBNET_PREFIX;
  while (blockSize(prefix) - RESERVED_PER_SUBNET < request.hosts) {
    prefix -= 1;
    if (prefix < LARGEST_SUBNET_PREFIX) {
      throw new Error(`Subnet "${request.name}" needs ${request.hosts} hosts, more than a /16 holds`);
    }
  }
  return prefix;
}

export function planSubnets(vpcCidr: string, requests: readonly SubnetRequest[]): readonly PlannedSubnet[] {
  const vpc = parseCidr(vpcCidr);
  if (vpc.prefix < LARGEST_SUBNET_PREFIX || vpc.prefix > SMALLEST_SUBNET_PREFIX) {
    throw new Error(`VPC CIDR ${vpcCidr} must be between /16 and /28`);
  }
  const names = new Set<string>();
  for (const request of requests) {
    if (request.name === '' || names.has(request.name)) {
      throw new Error(`Subnet name "${request.name}" is empty or repeated`);
    }
    names.add(request.name);
    if (!Number.isInteger(request.hosts) || request.hosts < 1) {
      throw new Error(`Subnet "${request.name}" needs a positive whole number of hosts`);
    }
  }

  const sized = requests.map((request, order) => ({ request, order, prefix: prefixFor(request) }));
  // Largest first (smallest prefix). Array.prototype.sort is stable, so equal sizes keep request order.
  const bySize = [...sized].sort((a, b) => a.prefix - b.prefix);

  const vpcEnd = vpc.network + blockSize(vpc.prefix);
  const networks = new Map<number, number>();
  let next = vpc.network;
  for (const { request, order, prefix } of bySize) {
    const size = blockSize(prefix);
    if (prefix < vpc.prefix) {
      throw new Error(`Subnet "${request.name}" needs a /${prefix}, larger than the VPC ${vpcCidr}`);
    }
    // Align up to the block size. Placing blocks largest first means this never skips addresses,
    // because every later block is smaller and divides the current position evenly.
    const start = Math.ceil(next / size) * size;
    if (start + size > vpcEnd) {
      throw new Error(`Subnet "${request.name}" (${request.hosts} hosts) does not fit in ${vpcCidr}`);
    }
    networks.set(order, start);
    next = start + size;
  }

  return sized.map(({ request, order, prefix }) => {
    const network = networks.get(order) ?? vpc.network;
    const size = blockSize(prefix);
    return {
      name: request.name,
      cidr: formatCidr({ network, prefix }),
      usable: size - RESERVED_PER_SUBNET,
      firstUsable: formatIpv4(network + 4),
      lastUsable: formatIpv4(network + size - 2),
    };
  });
}
