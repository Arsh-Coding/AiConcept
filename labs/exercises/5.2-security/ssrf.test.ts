import { describe, expect, it, vi } from 'vitest';
import { checkOutboundUrl, isPublicAddress, type Resolver } from '#impl/5.2-security/ssrf.ts';

/** A fake DNS: names map to address lists; unknown names fail like ENOTFOUND. */
function fakeDns(records: Record<string, readonly string[]>): Resolver & { readonly calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    resolve(hostname) {
      calls.push(hostname);
      const addresses = records[hostname];
      if (addresses === undefined) return Promise.reject(new Error(`getaddrinfo ENOTFOUND ${hostname}`));
      return Promise.resolve(addresses);
    },
  };
}

const PUBLIC_V4 = '93.184.215.14';
const PUBLIC_V6 = '2606:4700::6810:84e5';

const dns = () =>
  fakeDns({
    'images.example.com': [PUBLIC_V4],
    'cdn.example.net': [PUBLIC_V6, PUBLIC_V4],
    'example.com': [PUBLIC_V4],
    localhost: ['127.0.0.1', '::1'],
    'localhost.': ['127.0.0.1'],
    'internal.example.com': ['10.0.12.7'],
    'mixed.example.com': [PUBLIC_V4, '10.0.12.7'],
    'mapped.example.com': ['::ffff:169.254.169.254'],
    'metadata.example.com': ['fd00:ec2::254'],
    'garbage.example.com': ['not-an-address'],
    'empty.example.com': [],
  });

describe('1. isPublicAddress', () => {
  it.each(['8.8.8.8', '1.1.1.1', PUBLIC_V4, '100.63.255.255', '100.128.0.0', '172.15.255.255', '172.32.0.0'])(
    'allows the public IPv4 address %s',
    (address) => {
      expect(isPublicAddress(address)).toBe(true);
    },
  );

  it.each([
    '0.0.0.0',
    '0.1.2.3',
    '10.0.0.1',
    '10.255.255.255',
    '100.64.0.0',
    '100.127.255.255',
    '127.0.0.1',
    '127.255.255.254',
    '169.254.169.254',
    '169.254.170.2',
    '172.16.0.0',
    '172.31.255.255',
    '192.0.0.8',
    '192.0.2.10',
    '192.88.99.1',
    '192.168.1.1',
    '198.18.0.1',
    '198.19.255.255',
    '198.51.100.7',
    '203.0.113.9',
    '224.0.0.1',
    '239.255.255.250',
    '240.0.0.1',
    '255.255.255.255',
  ])('blocks the special IPv4 address %s', (address) => {
    expect(isPublicAddress(address)).toBe(false);
  });

  it.each([PUBLIC_V6, '2a00:1450:4001:82a::200e', '2600::1'])(
    'allows the public IPv6 address %s',
    (address) => {
      expect(isPublicAddress(address)).toBe(true);
    },
  );

  it.each([
    '::',
    '::1',
    '::ffff:127.0.0.1',
    '::ffff:7f00:1',
    '::ffff:a9fe:a9fe',
    '::ffff:8.8.8.8',
    '64:ff9b::7f00:1',
    '100::1',
    'fc00::1',
    'fd00:ec2::254',
    'FD00:EC2::254',
    'fe80::1',
    'ff02::1',
    '2001:db8::1',
    '2001::1',
    '2002:7f00:1::1',
    '3fff::1',
  ])('blocks the special IPv6 address %s', (address) => {
    expect(isPublicAddress(address)).toBe(false);
  });

  it.each(['', 'localhost', '1.2.3', '256.1.1.1', '01.2.3.4', '::g', '[::1]', ' 8.8.8.8'])(
    'treats %j, which is not an IP address, as not public',
    (address) => {
      expect(isPublicAddress(address)).toBe(false);
    },
  );
});

describe('1. checkOutboundUrl', () => {
  it('accepts a public host and returns the address to connect to', async () => {
    const resolver = dns();
    const result = await checkOutboundUrl('https://images.example.com/tee.png', resolver);
    expect(result).toMatchObject({ ok: true, address: PUBLIC_V4, family: 4 });
    expect(result.ok && result.url.href).toBe('https://images.example.com/tee.png');
    expect(resolver.calls).toEqual(['images.example.com']);
  });

  it('returns the first address and its family when there are several', async () => {
    await expect(checkOutboundUrl('https://cdn.example.net/tee.png', dns())).resolves.toMatchObject({
      ok: true,
      address: PUBLIC_V6,
      family: 6,
    });
  });

  it('validates the parsed URL: case, default port and backslashes are normalized', async () => {
    const upper = await checkOutboundUrl('HTTPS://IMAGES.EXAMPLE.COM:443/a.png', dns());
    expect(upper.ok && upper.url.href).toBe('https://images.example.com/a.png');
    // For https URLs a backslash is a slash: this is a request to example.com.
    const slashed = await checkOutboundUrl('https://example.com\\@169.254.169.254/', dns());
    expect(slashed).toMatchObject({ ok: true, address: PUBLIC_V4 });
    expect(slashed.ok && slashed.url.hostname).toBe('example.com');
  });

  it('allows http and port 80 only when the policy says so', async () => {
    await expect(checkOutboundUrl('http://images.example.com/a.png', dns())).resolves.toEqual({
      ok: false,
      reason: 'scheme-not-allowed',
    });
    await expect(
      checkOutboundUrl('http://images.example.com/a.png', dns(), {
        schemes: ['http:', 'https:'],
        ports: [80, 443],
      }),
    ).resolves.toMatchObject({ ok: true, address: PUBLIC_V4 });
  });

  it.each([
    'not a url',
    '//evil.example/x',
    'images.example.com/a.png',
    'http://[fe80::1%25eth0]/',
    'https://999.1.1.1/',
    'https://1.2.3.4.5/',
  ])('rejects %j as invalid', async (input) => {
    await expect(checkOutboundUrl(input, dns())).resolves.toEqual({ ok: false, reason: 'invalid-url' });
  });

  it('rejects URLs longer than 2,048 characters', async () => {
    const long = `https://images.example.com/${'a'.repeat(2048)}`;
    await expect(checkOutboundUrl(long, dns())).resolves.toEqual({ ok: false, reason: 'invalid-url' });
  });

  it.each([
    'file:///etc/passwd',
    'ftp://images.example.com/a.png',
    'gopher://127.0.0.1:6379/_FLUSHALL',
    'dict://127.0.0.1:11211/stats',
    'data:image/png;base64,iVBORw0KGgo=',
    'javascript:alert(1)',
    'ws://images.example.com/',
  ])('rejects the scheme of %s', async (input) => {
    await expect(
      checkOutboundUrl(input, dns(), { schemes: ['http:', 'https:'], ports: [80, 443] }),
    ).resolves.toEqual({
      ok: false,
      reason: 'scheme-not-allowed',
    });
  });

  it.each([
    'https://images.example.com@169.254.169.254/latest/meta-data/',
    'https://user:secret@images.example.com/a.png',
    'https://:secret@images.example.com/',
  ])('rejects credentials in %s', async (input) => {
    await expect(checkOutboundUrl(input, dns())).resolves.toEqual({
      ok: false,
      reason: 'credentials-not-allowed',
    });
  });

  it.each([
    'https://images.example.com:8443/',
    'https://images.example.com:6379/',
    'https://images.example.com:80/',
  ])('rejects the port in %s', async (input) => {
    await expect(checkOutboundUrl(input, dns())).resolves.toEqual({ ok: false, reason: 'port-not-allowed' });
  });

  it.each([
    'https://127.0.0.1/',
    'https://2130706433/',
    'https://0x7f000001/',
    'https://0177.0.0.1/',
    'https://127.1/',
    'https://0/',
    'https://0.0.0.0/',
    'https://%31%32%37.0.0.1/',
    'https://127.0.0.1%2e/',
    'https://①②⑦.0.0.1/',
    'https://169.254.169.254/latest/meta-data/iam/security-credentials/',
    'https://169.254.170.2/v2/credentials/1234',
    'https://10.0.0.5/',
    'https://172.31.255.255/',
    'https://192.168.1.1/',
    'https://100.64.0.1/',
    'https://224.0.0.1/',
    'https://255.255.255.255/',
    'https://[::1]/',
    'https://[::]/',
    'https://[0:0:0:0:0:ffff:127.0.0.1]/',
    'https://[::ffff:a9fe:a9fe]/',
    'https://[fd00:ec2::254]/latest/meta-data/',
    'https://[fe80::1]/',
    'https://[ff02::1]/',
    'https://[64:ff9b::7f00:1]/',
    'https://[2001:db8::1]/',
  ])('blocks the IP literal in %s without asking DNS', async (input) => {
    const resolver = dns();
    await expect(checkOutboundUrl(input, resolver)).resolves.toEqual({
      ok: false,
      reason: 'blocked-address',
    });
    expect(resolver.calls).toEqual([]);
  });

  it('accepts a public IP literal without asking DNS', async () => {
    const resolver = dns();
    await expect(checkOutboundUrl(`https://${PUBLIC_V4}/a.png`, resolver)).resolves.toMatchObject({
      ok: true,
      address: PUBLIC_V4,
      family: 4,
    });
    await expect(checkOutboundUrl('https://[2606:4700::6810:84e5]/a.png', resolver)).resolves.toMatchObject({
      ok: true,
      address: PUBLIC_V6,
      family: 6,
    });
    expect(resolver.calls).toEqual([]);
  });

  it.each([
    ['localhost', 'https://localhost/'],
    ['a trailing-dot name', 'https://localhost./'],
    ['a private address', 'https://internal.example.com/'],
    ['one private address among public ones', 'https://mixed.example.com/'],
    ['an IPv4-mapped address', 'https://mapped.example.com/'],
    ['the IMDS IPv6 address', 'https://metadata.example.com/'],
    ['a value that is not an address', 'https://garbage.example.com/'],
  ])('blocks a name that resolves to %s', async (_label, input) => {
    await expect(checkOutboundUrl(input, dns())).resolves.toEqual({ ok: false, reason: 'blocked-address' });
  });

  it('reports names that do not resolve', async () => {
    await expect(checkOutboundUrl('https://nowhere.example.org/', dns())).resolves.toEqual({
      ok: false,
      reason: 'unresolvable',
    });
    await expect(checkOutboundUrl('https://empty.example.com/', dns())).resolves.toEqual({
      ok: false,
      reason: 'unresolvable',
    });
  });

  it('resolves exactly once, so a rebinding DNS server cannot answer differently later', async () => {
    const answers = [[PUBLIC_V4], ['169.254.169.254']];
    const resolve = vi.fn((_hostname: string) => Promise.resolve(answers.shift() ?? []));
    const result = await checkOutboundUrl('https://rebind.example.com/a.png', { resolve });
    expect(result).toMatchObject({ ok: true, address: PUBLIC_V4 });
    expect(resolve).toHaveBeenCalledTimes(1);
    expect(resolve).toHaveBeenCalledWith('rebind.example.com');
  });

  it('checks the scheme, credentials and port before asking DNS', async () => {
    const resolver = dns();
    await checkOutboundUrl('http://internal.example.com/', resolver);
    await checkOutboundUrl('https://a:b@internal.example.com/', resolver);
    await checkOutboundUrl('https://internal.example.com:22/', resolver);
    expect(resolver.calls).toEqual([]);
  });
});
