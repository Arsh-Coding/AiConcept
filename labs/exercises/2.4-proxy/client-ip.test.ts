import { describe, expect, it } from 'vitest';
import { cidrContains, clientIp } from '#impl/2.4-proxy/client-ip.ts';

describe('1. cidrContains', () => {
  it.each([
    ['10.0.0.0/8', '10.20.30.40', true],
    ['10.0.0.0/8', '11.0.0.1', false],
    ['192.168.1.0/24', '192.168.1.255', true],
    ['192.168.1.0/24', '192.168.2.0', false],
    ['172.16.0.0/12', '172.31.255.255', true],
    ['172.16.0.0/12', '172.32.0.0', false],
    ['0.0.0.0/0', '8.8.8.8', true],
    ['203.0.113.7', '203.0.113.7', true],
    ['203.0.113.7/32', '203.0.113.8', false],
    ['10.1.2.3/8', '10.200.0.1', true],
  ])('IPv4: %s contains %s → %s', (cidr, address, expected) => {
    expect(cidrContains(cidr, address)).toBe(expected);
  });

  it.each([
    ['fd00::/8', 'fd12:3456::1', true],
    ['fd00::/8', 'fe80::1', false],
    ['::1/128', '::1', true],
    ['::1', '::2', false],
    ['2001:db8::/32', '2001:DB8:ffff::1', true],
    ['2001:db8::/32', '2001:db9::1', false],
    ['2001:db8:abcd::/48', '2001:db8:abcd:12::1', true],
    ['::/0', '2001:db8::1', true],
  ])('IPv6: %s contains %s → %s', (cidr, address, expected) => {
    expect(cidrContains(cidr, address)).toBe(expected);
  });

  it('treats IPv4-mapped IPv6 addresses as IPv4', () => {
    expect(cidrContains('10.0.0.0/8', '::ffff:10.1.2.3')).toBe(true);
    expect(cidrContains('127.0.0.1', '::ffff:127.0.0.1')).toBe(true);
    expect(cidrContains('10.0.0.0/8', '::ffff:11.1.2.3')).toBe(false);
  });

  it('never mixes the families otherwise', () => {
    expect(cidrContains('::/0', '10.0.0.1')).toBe(false);
    expect(cidrContains('0.0.0.0/0', '2001:db8::1')).toBe(false);
  });

  it.each(['10.0.0.256', 'not-an-ip', '', ' 10.0.0.1', '10.0.0.1:443', '010.0.0.1', '[::1]'])(
    'returns false for the invalid address %j',
    (address) => {
      expect(cidrContains('10.0.0.0/8', '10.0.0.1'), 'a valid address matches').toBe(true);
      expect(cidrContains('10.0.0.0/8', address)).toBe(false);
    },
  );

  it.each(['10.0.0.0/33', '10.0.0.0/-1', 'fd00::/129', 'banana/8', '10.0.0.0/8/8', '10.0.0.0/abc', ''])(
    'throws for the invalid CIDR %j',
    (cidr) => {
      expect(cidrContains('10.0.0.0/8', '10.0.0.1'), 'a valid CIDR works').toBe(true);
      expect(() => cidrContains(cidr, '10.0.0.1')).toThrow();
    },
  );
});

// Nginx runs in the same Compose network as the API, so the API sees it as 172.18.0.x.
const NGINX = '172.18.0.2';
const TRUSTED = ['172.18.0.0/16'];
const TRUSTED_WITH_LB = ['172.18.0.0/16', '10.0.0.0/8']; // plus a load balancer in front of Nginx
const CLIENT = '203.0.113.7';

describe('1. clientIp with trusted CIDRs', () => {
  it('returns the peer when it is not a trusted proxy, ignoring the header', () => {
    expect(clientIp('198.51.100.9', '1.2.3.4', TRUSTED)).toBe('198.51.100.9');
  });

  it('returns the address the trusted proxy saw', () => {
    expect(clientIp(NGINX, CLIENT, TRUSTED)).toBe(CLIENT);
  });

  it('ignores addresses the client put in the header itself', () => {
    expect(clientIp(NGINX, `1.1.1.1, ${CLIENT}`, TRUSTED)).toBe(CLIENT);
  });

  it('skips every trusted hop from the right', () => {
    expect(clientIp(NGINX, `1.1.1.1, ${CLIENT}, 10.1.0.4`, TRUSTED_WITH_LB)).toBe(CLIENT);
  });

  it('returns the leftmost entry when every hop is trusted', () => {
    expect(clientIp(NGINX, '10.1.0.4, 172.18.0.9', TRUSTED_WITH_LB)).toBe('10.1.0.4');
  });

  it('returns the peer when there is no header', () => {
    expect(clientIp(NGINX, undefined, TRUSTED)).toBe(NGINX);
    expect(clientIp(NGINX, '', TRUSTED)).toBe(NGINX);
  });

  it('reads a repeated header as one list, in order', () => {
    expect(clientIp(NGINX, ['1.1.1.1', CLIENT], TRUSTED)).toBe(CLIENT);
    expect(clientIp(NGINX, [`1.1.1.1, ${CLIENT}`, '10.1.0.4'], TRUSTED_WITH_LB)).toBe(CLIENT);
  });

  it('trims spaces and skips empty entries', () => {
    expect(clientIp(NGINX, ` 1.1.1.1 ,, ${CLIENT} , `, TRUSTED)).toBe(CLIENT);
  });

  it('stops at an entry that is not an address, returning the last address it accepted', () => {
    expect(clientIp(NGINX, `${CLIENT}, unknown`, TRUSTED)).toBe(NGINX);
    expect(clientIp(NGINX, `${CLIENT}:51234`, TRUSTED)).toBe(NGINX);
    expect(clientIp(NGINX, 'garbage, 10.1.0.4', TRUSTED_WITH_LB)).toBe('10.1.0.4');
  });

  it('normalizes IPv4-mapped IPv6 addresses', () => {
    expect(clientIp(`::ffff:${NGINX}`, CLIENT, TRUSTED)).toBe(CLIENT);
    expect(clientIp('::ffff:198.51.100.9', undefined, TRUSTED)).toBe('198.51.100.9');
    expect(clientIp(NGINX, `::ffff:${CLIENT}`, TRUSTED)).toBe(CLIENT);
  });

  it('returns IPv6 clients in lower case', () => {
    expect(clientIp(NGINX, '2001:DB8::1', TRUSTED)).toBe('2001:db8::1');
  });

  it('never trusts the header with an empty list', () => {
    expect(clientIp(NGINX, CLIENT, [])).toBe(NGINX);
  });
});

describe('1. clientIp with a hop count', () => {
  it('returns the address n hops away', () => {
    expect(clientIp(NGINX, `1.1.1.1, ${CLIENT}`, 1)).toBe(CLIENT);
    expect(clientIp(NGINX, `1.1.1.1, ${CLIENT}, 10.1.0.4`, 2)).toBe(CLIENT);
  });

  it('returns the peer with 0 hops', () => {
    expect(clientIp(NGINX, CLIENT, 0)).toBe(NGINX);
  });

  it('returns the farthest address when there are fewer hops than the count', () => {
    expect(clientIp(NGINX, CLIENT, 3)).toBe(CLIENT);
    expect(clientIp(NGINX, undefined, 1)).toBe(NGINX);
  });

  it("believes a direct client's made-up header: why a CIDR list is safer", () => {
    expect(clientIp('198.51.100.9', '1.2.3.4', 1)).toBe('1.2.3.4');
  });
});
