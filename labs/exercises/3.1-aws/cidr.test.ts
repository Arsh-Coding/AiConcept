import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  contains,
  formatCidr,
  formatIpv4,
  overlaps,
  parseCidr,
  parseIpv4,
  planSubnets,
} from '#impl/3.1-aws/cidr.ts';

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

describe('2. CIDR arithmetic and subnet planning', () => {
  it('parses and formats IPv4 addresses as unsigned 32-bit numbers', () => {
    expect(parseIpv4('10.0.1.20')).toBe(167_772_436);
    expect(parseIpv4('0.0.0.0')).toBe(0);
    expect(parseIpv4('255.255.255.255')).toBe(4_294_967_295);
    expect(parseIpv4('192.168.0.1')).toBe(3_232_235_521);
    expect(formatIpv4(167_772_436)).toBe('10.0.1.20');
    expect(formatIpv4(4_294_967_295)).toBe('255.255.255.255');
    expect(formatIpv4(0)).toBe('0.0.0.0');
  });

  it.each([
    '256.1.1.1',
    '1.2.3',
    '1.2.3.4.5',
    '01.2.3.4',
    ' 1.2.3.4',
    '1.2.3.-4',
    '1.2.3.4e0',
    '',
    '1..2.3',
    '0x7f.0.0.1',
  ])('rejects the address %j', (text) => {
    expect(thrownBy(() => parseIpv4(text))).toBeInstanceOf(Error);
  });

  it('parses CIDRs into canonical form, clearing host bits like the EC2 API does', () => {
    expect(formatCidr(parseCidr('100.68.0.18/18'))).toBe('100.68.0.0/18');
    expect(parseCidr('10.0.0.0/16')).toEqual({ network: 167_772_160, prefix: 16 });
    expect(formatCidr(parseCidr('10.0.255.255/16'))).toBe('10.0.0.0/16');
    expect(parseCidr('0.0.0.0/0')).toEqual({ network: 0, prefix: 0 });
    expect(formatCidr(parseCidr('203.0.113.77/32'))).toBe('203.0.113.77/32');
    expect(formatCidr(parseCidr('255.255.255.255/1'))).toBe('128.0.0.0/1');
  });

  it.each([
    '10.0.0.0',
    '10.0.0.0/33',
    '10.0.0.0/-1',
    '10.0.0.0/08',
    '10.0.0.0/16/1',
    '10.0.0.0/ 16',
    '10.0.0/16',
  ])('rejects the CIDR %j', (text) => {
    expect(thrownBy(() => parseCidr(text))).toBeInstanceOf(Error);
  });

  it('checks whether an address or a block lies inside a block', () => {
    expect(contains('10.0.0.0/16', '10.0.255.255')).toBe(true);
    expect(contains('10.0.0.0/16', '10.1.0.0')).toBe(false);
    expect(contains('10.0.0.0/16', '10.0.4.0/22')).toBe(true);
    expect(contains('10.0.0.0/16', '10.0.0.0/15')).toBe(false);
    expect(contains('0.0.0.0/0', '255.255.255.255')).toBe(true);
    expect(contains('203.0.113.7/32', '203.0.113.7')).toBe(true);
    expect(contains('203.0.113.7/32', '203.0.113.8')).toBe(false);
    expect(contains('128.0.0.0/1', '200.1.2.3')).toBe(true);
    expect(contains('128.0.0.0/1', '127.255.255.255')).toBe(false);
  });

  it('detects overlapping blocks in both directions', () => {
    expect(overlaps('10.0.0.0/24', '10.0.1.0/24')).toBe(false);
    expect(overlaps('10.0.0.0/16', '10.0.200.0/24')).toBe(true);
    expect(overlaps('10.0.200.0/24', '10.0.0.0/16')).toBe(true);
    expect(overlaps('192.168.0.0/16', '10.0.0.0/8')).toBe(false);
    expect(overlaps('0.0.0.0/0', '198.51.100.0/24')).toBe(true);
    // Docker's default bridge network sits inside 172.16.0.0/12; AWS warns against it for VPCs.
    expect(overlaps('172.16.0.0/12', '172.17.0.0/16')).toBe(true);
  });

  it('sizes each subnet for the 5 addresses AWS reserves', () => {
    const plan = planSubnets('10.0.0.0/16', [
      { name: 'fits-a-24', hosts: 251 },
      { name: 'needs-a-23', hosts: 252 },
      { name: 'fits-a-28', hosts: 11 },
      { name: 'needs-a-27', hosts: 12 },
      { name: 'tiny', hosts: 1 },
    ]);
    expect(plan.map((subnet) => [subnet.name, subnet.cidr.split('/')[1], subnet.usable])).toEqual([
      ['fits-a-24', '24', 251],
      ['needs-a-23', '23', 507],
      ['fits-a-28', '28', 11],
      ['needs-a-27', '27', 27],
      ['tiny', '28', 11],
    ]);
  });

  it('allocates largest first, aligned, and returns subnets in request order', () => {
    const plan = planSubnets('10.0.0.0/16', [
      { name: 'public-a', hosts: 200 },
      { name: 'public-b', hosts: 200 },
      { name: 'private-a', hosts: 1_000 },
      { name: 'private-b', hosts: 1_000 },
      { name: 'db-a', hosts: 20 },
      { name: 'db-b', hosts: 20 },
    ]);
    expect(plan).toEqual([
      {
        name: 'public-a',
        cidr: '10.0.8.0/24',
        usable: 251,
        firstUsable: '10.0.8.4',
        lastUsable: '10.0.8.254',
      },
      {
        name: 'public-b',
        cidr: '10.0.9.0/24',
        usable: 251,
        firstUsable: '10.0.9.4',
        lastUsable: '10.0.9.254',
      },
      {
        name: 'private-a',
        cidr: '10.0.0.0/22',
        usable: 1_019,
        firstUsable: '10.0.0.4',
        lastUsable: '10.0.3.254',
      },
      {
        name: 'private-b',
        cidr: '10.0.4.0/22',
        usable: 1_019,
        firstUsable: '10.0.4.4',
        lastUsable: '10.0.7.254',
      },
      { name: 'db-a', cidr: '10.0.10.0/27', usable: 27, firstUsable: '10.0.10.4', lastUsable: '10.0.10.30' },
      {
        name: 'db-b',
        cidr: '10.0.10.32/27',
        usable: 27,
        firstUsable: '10.0.10.36',
        lastUsable: '10.0.10.62',
      },
    ]);
  });

  it('plans inside any VPC range, and can give one subnet the whole VPC', () => {
    expect(
      planSubnets('172.31.64.0/20', [
        { name: 'a', hosts: 20 },
        { name: 'b', hosts: 100 },
        { name: 'c', hosts: 20 },
      ]).map((subnet) => subnet.cidr),
    ).toEqual(['172.31.64.128/27', '172.31.64.0/25', '172.31.64.160/27']);
    expect(planSubnets('10.0.0.0/28', [{ name: 'only', hosts: 11 }])[0]?.cidr).toBe('10.0.0.0/28');
  });

  it('refuses plans that AWS would refuse, naming the failing request', () => {
    const tooMany = [
      { name: 'a', hosts: 20 },
      { name: 'b', hosts: 20 },
      { name: 'c', hosts: 5 },
    ];
    expect(thrownBy(() => planSubnets('10.0.0.0/26', tooMany)).message).toMatch(/"c"/);
    expect(thrownBy(() => planSubnets('10.0.0.0/16', [{ name: 'huge', hosts: 65_532 }])).message).toMatch(
      /huge/,
    );
    expect(
      thrownBy(() => planSubnets('10.0.0.0/24', [{ name: 'bigger-than-vpc', hosts: 300 }])).message,
    ).toMatch(/bigger-than-vpc/);
    expect(thrownBy(() => planSubnets('10.0.0.0/16', [{ name: 'zero', hosts: 0 }])).message).toMatch(/zero/);
    expect(thrownBy(() => planSubnets('10.0.0.0/16', [{ name: 'half', hosts: 2.5 }])).message).toMatch(
      /half/,
    );
    const duplicate = [
      { name: 'dup', hosts: 5 },
      { name: 'dup', hosts: 5 },
    ];
    expect(thrownBy(() => planSubnets('10.0.0.0/16', duplicate)).message).toMatch(/dup/);
    expect(thrownBy(() => planSubnets('10.0.0.0/8', [{ name: 'a', hosts: 5 }]))).toBeInstanceOf(Error);
    expect(thrownBy(() => planSubnets('10.0.0.0/29', [{ name: 'a', hosts: 1 }]))).toBeInstanceOf(Error);
  });

  it('never overlaps, misaligns or under-sizes a subnet (property test)', async () => {
    const requests = fc.uniqueArray(
      fc.record({
        name: fc.string({ minLength: 1, maxLength: 8 }),
        hosts: fc.integer({ min: 1, max: 20_000 }),
      }),
      { minLength: 1, maxLength: 12, selector: (request) => request.name },
    );
    // Block size AWS needs for a request: a power of two covering hosts + 5, at least a /28.
    const blockFor = (hosts: number) => Math.max(16, 2 ** Math.ceil(Math.log2(hosts + 5)));
    await fc.assert(
      fc.property(requests, (subnetRequests) => {
        const needed = subnetRequests.reduce((sum, request) => sum + blockFor(request.hosts), 0);
        if (needed > 65_536) {
          // Largest-first packing fails only when the blocks really add up to more than the VPC.
          expect(thrownBy(() => planSubnets('10.20.0.0/16', subnetRequests)).message).toMatch(/fit/);
          return;
        }
        const plan = planSubnets('10.20.0.0/16', subnetRequests);
        expect(plan.map((subnet) => subnet.name)).toEqual(subnetRequests.map((request) => request.name));
        for (const [i, subnet] of plan.entries()) {
          const { network, prefix } = parseCidr(subnet.cidr);
          expect(network % 2 ** (32 - prefix), `${subnet.cidr} is aligned`).toBe(0);
          expect(contains('10.20.0.0/16', subnet.cidr)).toBe(true);
          expect(subnet.usable).toBeGreaterThanOrEqual(subnetRequests[i]?.hosts ?? Infinity);
          for (const other of plan.slice(i + 1)) expect(overlaps(subnet.cidr, other.cidr)).toBe(false);
        }
      }),
      { seed: 3_101, numRuns: 200 },
    );
  });
});
