import { describe, expect, it } from 'vitest';
import { checkChain, type ChainCheckInput } from '#impl/2.2-networking/tls-check.ts';
import { pem, tamperSubject, type FixtureName } from './tls-fixtures.ts';

const LEAF = 'CN=api.example.test';
const INTERMEDIATE = 'CN=Lab Intermediate CA';
const ROOT = 'CN=Lab Root CA';
const VALID_PATH = [LEAF, INTERMEDIATE, ROOT];

/** Checks a chain of fixtures against the lab root, for api.example.test, on 2031-03-01. */
function check(chain: readonly (FixtureName | { pem: string })[], overrides: Partial<ChainCheckInput> = {}) {
  return checkChain({
    chain: chain.map((item) => (typeof item === 'string' ? pem(item) : item.pem)),
    trustedRoots: [pem('root')],
    hostname: 'api.example.test',
    now: new Date('2031-03-01T00:00:00.000Z'),
    ...overrides,
  });
}

describe('3. checkChain: building the path', () => {
  it('accepts a valid chain and returns the path from the leaf to the root', () => {
    expect(check(['leaf', 'intermediate'])).toEqual({ ok: true, path: VALID_PATH });
  });

  it('accepts a chain that includes the trusted root', () => {
    expect(check(['leaf', 'intermediate', 'root'])).toEqual({ ok: true, path: VALID_PATH });
  });

  it('reports a missing intermediate as a broken chain', () => {
    expect(check(['leaf'])).toEqual({ ok: false, problem: 'broken-chain', subject: LEAF });
  });

  it('reports certificates sent in the wrong order', () => {
    expect(check(['leaf', 'root', 'intermediate'])).toEqual({
      ok: false,
      problem: 'broken-chain',
      subject: LEAF,
    });
  });

  it('reports a certificate edited after it was signed', () => {
    expect(check([{ pem: tamperSubject(pem('leaf')) }, 'intermediate'])).toEqual({
      ok: false,
      problem: 'broken-chain',
      subject: 'CN=bpi.example.test',
    });
  });

  it('rejects a chain that ends at a root the client does not trust', () => {
    expect(check(['other-leaf', 'other-root'])).toEqual({
      ok: false,
      problem: 'untrusted-root',
      subject: 'CN=Other Root CA',
    });
  });

  it('rejects a self-signed certificate unless that exact certificate is trusted', () => {
    expect(check(['self-signed'])).toEqual({ ok: false, problem: 'untrusted-root', subject: LEAF });
    expect(check(['self-signed'], { trustedRoots: [pem('root'), pem('self-signed')] })).toEqual({
      ok: true,
      path: [LEAF],
    });
  });

  it('compares trusted roots by fingerprint, not by name', () => {
    expect(check(['fake-leaf', 'fake-intermediate', 'fake-root'])).toEqual({
      ok: false,
      problem: 'untrusted-root',
      subject: ROOT,
    });
  });

  it('rejects a forged intermediate that names the trusted root as its issuer', () => {
    expect(check(['fake-leaf', 'fake-intermediate'])).toEqual({
      ok: false,
      problem: 'broken-chain',
      subject: INTERMEDIATE,
    });
  });

  it('rejects a certificate signed by a leaf (an issuer that is not a CA)', () => {
    expect(check(['evil', 'plain', 'intermediate'], { hostname: 'bank.example.test' })).toEqual({
      ok: false,
      problem: 'issuer-not-ca',
      subject: 'CN=plain.example.test',
    });
  });
});

describe('3. checkChain: validity windows', () => {
  it.each([
    ['2030-12-31T23:59:59.000Z', { ok: false, problem: 'not-yet-valid', subject: LEAF }],
    ['2031-01-01T00:00:00.000Z', { ok: true, path: VALID_PATH }],
    ['2032-01-01T00:00:00.000Z', { ok: true, path: VALID_PATH }],
    ['2032-01-01T00:00:01.000Z', { ok: false, problem: 'expired', subject: LEAF }],
  ])('at %s', (now, expected) => {
    expect(check(['leaf', 'intermediate'], { now: new Date(now) })).toEqual(expected);
  });

  it('checks the intermediates too', () => {
    expect(check(['leaf', 'intermediate-expiring'])).toEqual({ ok: true, path: VALID_PATH });
    expect(check(['leaf', 'intermediate-expiring'], { now: new Date('2031-08-01T00:00:00.000Z') })).toEqual({
      ok: false,
      problem: 'expired',
      subject: INTERMEDIATE,
    });
  });

  it('reports the leaf first when several certificates are out of date', () => {
    expect(check(['leaf', 'intermediate-expiring'], { now: new Date('2032-06-01T00:00:00.000Z') })).toEqual({
      ok: false,
      problem: 'expired',
      subject: LEAF,
    });
  });
});

describe('3. checkChain: host names', () => {
  it('matches subjectAltName entries case-insensitively', () => {
    expect(check(['leaf', 'intermediate'], { hostname: 'API.Example.TEST' })).toEqual({
      ok: true,
      path: VALID_PATH,
    });
    expect(check(['leaf', 'intermediate'], { hostname: 'www.example.test' })).toEqual({
      ok: false,
      problem: 'hostname-mismatch',
      subject: LEAF,
    });
  });

  it('matches IP addresses against IP entries', () => {
    expect(check(['leaf', 'intermediate'], { hostname: '127.0.0.1' })).toEqual({
      ok: true,
      path: VALID_PATH,
    });
    expect(check(['leaf', 'intermediate'], { hostname: '127.0.0.2' })).toEqual({
      ok: false,
      problem: 'hostname-mismatch',
      subject: LEAF,
    });
  });

  it.each([
    ['www.example.test', true],
    ['example.test', false],
    ['a.b.example.test', false],
  ])('applies a wildcard to exactly one label: %s', (hostname, accepted) => {
    const result = check(['wildcard', 'intermediate'], { hostname });
    expect(result.ok).toBe(accepted);
    if (!result.ok)
      expect(result).toEqual({ ok: false, problem: 'hostname-mismatch', subject: 'CN=*.example.test' });
  });

  it('ignores the subject common name', () => {
    expect(check(['cn-only', 'intermediate'])).toEqual({
      ok: false,
      problem: 'hostname-mismatch',
      subject: LEAF,
    });
  });
});

describe('3. checkChain: order of the checks', () => {
  it('reports chain problems before dates and names', () => {
    const late = { now: new Date('2033-01-01T00:00:00.000Z'), hostname: 'wrong.example.test' };
    expect(check(['other-leaf', 'other-root'], late)).toMatchObject({ problem: 'untrusted-root' });
    expect(check(['evil', 'plain', 'intermediate'], late)).toMatchObject({ problem: 'issuer-not-ca' });
    expect(check(['leaf', 'intermediate'], late)).toMatchObject({ problem: 'expired' });
  });
});
