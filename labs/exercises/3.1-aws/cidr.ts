/**
 * Exercise 2 (checkpoint 3.1): IPv4 CIDR arithmetic and a subnet planner.
 *
 * A VPC's address plan is hard to change later: you can't resize a subnet, peered VPCs and VPNs
 * must not overlap, and a /28 that looked big enough runs out of addresses when an ECS service
 * scales out (every Fargate task takes one). Doing the arithmetic yourself, with AWS's rules,
 * is how you size subnets with confidence.
 *
 * TODO: implement the functions below. Work with addresses as unsigned 32-bit numbers. Careful:
 * JavaScript's bitwise operators return signed 32-bit results (`(255 << 24)` is negative; use
 * `>>> 0` to get the unsigned value) and shift counts are taken modulo 32 (`x << 32` is `x`).
 *
 * - `parseIpv4('10.0.1.20')` → 167772436. Exactly four decimal parts from 0 to 255, no leading
 *   zeros (`010` is ambiguous: some parsers read it as octal), no spaces or signs. Throws on
 *   anything else.
 * - `formatIpv4(167772436)` → '10.0.1.20'.
 * - `parseCidr('100.68.0.18/18')` → the canonical block 100.68.0.0/18: host bits are cleared,
 *   as the EC2 API does. The prefix is a decimal number from 0 to 32 without leading zeros.
 * - `formatCidr(cidr)` → '100.68.0.0/18'.
 * - `contains(outer, inner)`: `inner` is an address or a CIDR; true when it lies entirely
 *   inside `outer`.
 * - `overlaps(a, b)`: true when the two blocks share at least one address.
 * - `planSubnets(vpcCidr, requests)`: give every request the smallest block whose usable
 *   addresses (block size minus the 5 AWS reserves: network, router, DNS, future use,
 *   broadcast) cover `hosts`. AWS allows subnet sizes from /28 (16 addresses, 11 usable) to /16.
 *   Allocate the largest blocks first, each aligned to its own size, from the lowest free
 *   address; equal sizes keep request order. Return the results in request order.
 *   Throw an Error when the VPC CIDR is outside /16–/28, a name is empty or repeated, `hosts`
 *   isn't a positive integer, a request needs more than a /16 or a block bigger than the VPC,
 *   or the blocks don't fit; the message names the request that failed.
 *
 * Docs: https://docs.aws.amazon.com/vpc/latest/userguide/subnet-sizing.html
 *       https://docs.aws.amazon.com/vpc/latest/userguide/vpc-cidr-blocks.html
 */
import { todo } from '../../todo.ts';

export interface Cidr {
  /** First address of the block, as an unsigned 32-bit number (host bits cleared). */
  readonly network: number;
  readonly prefix: number;
}

export interface SubnetRequest {
  readonly name: string;
  /** Addresses you need to assign (instances, task ENIs, load balancer nodes, ...). */
  readonly hosts: number;
}

export interface PlannedSubnet {
  readonly name: string;
  readonly cidr: string;
  /** Block size minus the 5 addresses AWS reserves. */
  readonly usable: number;
  /** Network address + 4 (the first three after the network address are reserved). */
  readonly firstUsable: string;
  /** The address before the broadcast address. */
  readonly lastUsable: string;
}

export function parseIpv4(text: string): number {
  return todo('3.1', 'parseIpv4', text);
}

export function formatIpv4(value: number): string {
  return todo('3.1', 'formatIpv4', value);
}

export function parseCidr(text: string): Cidr {
  return todo('3.1', 'parseCidr', text);
}

export function formatCidr(cidr: Cidr): string {
  return todo('3.1', 'formatCidr', cidr);
}

export function contains(outer: string, inner: string): boolean {
  return todo('3.1', 'contains', outer, inner);
}

export function overlaps(a: string, b: string): boolean {
  return todo('3.1', 'overlaps', a, b);
}

export function planSubnets(vpcCidr: string, requests: readonly SubnetRequest[]): readonly PlannedSubnet[] {
  return todo('3.1', 'planSubnets', vpcCidr, requests);
}
