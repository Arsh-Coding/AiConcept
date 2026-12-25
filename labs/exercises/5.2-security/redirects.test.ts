import { describe, expect, it } from 'vitest';
import { safeRedirect, type RedirectPolicy } from '#impl/5.2-security/redirects.ts';

const POLICY: RedirectPolicy = { allowedOrigins: ['https://app.example.com'], fallback: '/' };

describe('3. safeRedirect', () => {
  it.each([
    ['/orders', '/orders'],
    ['/orders/7f9c2e1a?tab=items#top', '/orders/7f9c2e1a?tab=items#top'],
    ['/', '/'],
    ['/a/../b', '/b'],
    ['/über', '/%C3%BCber'],
    ['/search?q=a%2Fb', '/search?q=a%2Fb'],
    ['/docs#%2F%2Fanchor', '/docs#%2F%2Fanchor'],
  ])('keeps the same-site path %j as %j', (returnTo, expected) => {
    expect(safeRedirect(returnTo, POLICY)).toBe(expected);
  });

  it.each([
    ['https://app.example.com/orders', 'https://app.example.com/orders'],
    ['https://APP.example.com/orders', 'https://app.example.com/orders'],
    ['https://app.example.com:443/orders', 'https://app.example.com/orders'],
    ['https://app.example.com', 'https://app.example.com/'],
  ])('keeps the allowed absolute URL %j as %j', (returnTo, expected) => {
    expect(safeRedirect(returnTo, POLICY)).toBe(expected);
  });

  it('allows several origins, compared after normalizing the list', () => {
    const policy = {
      allowedOrigins: ['https://app.example.com/', 'HTTPS://admin.example.com'],
      fallback: '/home',
    };
    expect(safeRedirect('https://admin.example.com/products', policy)).toBe(
      'https://admin.example.com/products',
    );
    expect(safeRedirect('https://evil.example/', policy)).toBe('/home');
  });

  it.each([undefined, ''])('falls back when returnTo is %j', (returnTo) => {
    expect(safeRedirect(returnTo, POLICY)).toBe('/');
  });

  it.each([
    // Other sites, written in ways browsers accept
    '//evil.example',
    '///evil.example',
    '////evil.example/path',
    '/\\evil.example',
    '\\\\evil.example',
    '\\/evil.example',
    '/\t/evil.example',
    '/\n/evil.example',
    '/ /evil.example',
    ' //evil.example',
    '/\u00a0/evil.example',
    '/\u2028/evil.example',
    // Encoded variants that one more decoding step turns into the above
    '/%2F%2Fevil.example',
    '/%2f/evil.example',
    '/%5Cevil.example',
    '/%5c%5cevil.example',
    '/%252F%252Fevil.example',
    '/%09/evil.example',
    '/%0d%0aSet-Cookie:x=1',
    '/%00',
    '/%7F',
    '%2F%2Fevil.example',
    // Schemes that aren't web pages, or schemes without slashes
    'javascript:alert(document.cookie)',
    'JavaScript:alert(1)',
    'java\tscript:alert(1)',
    'javascript://%0Aalert(1)',
    'data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==',
    'vbscript:msgbox(1)',
    'https:evil.example',
    'http:evil.example',
    'https:/evil.example',
    // Origins that only look allowed
    'https://evil.example/https://app.example.com',
    'https://app.example.com.evil.example/',
    'https://app.example.com@evil.example/',
    'https://user:pass@app.example.com/',
    'http://app.example.com/',
    'https://app.example.com:8443/',
    'https://evil.example?https://app.example.com',
    // Not a path with a leading slash
    'orders',
    'evil.example',
    './orders',
    '../orders',
  ])('rejects %j', (returnTo) => {
    expect(safeRedirect(returnTo, POLICY)).toBe('/');
  });

  it('rejects control characters in the query and fragment too', () => {
    expect(safeRedirect('/orders?x=\r\nSet-Cookie:a=1', POLICY)).toBe('/');
    expect(safeRedirect('/orders#\u0000', POLICY)).toBe('/');
  });

  it('rejects values longer than 2,048 characters', () => {
    expect(safeRedirect(`/${'a'.repeat(2048)}`, POLICY)).toBe('/');
    expect(safeRedirect(`/${'a'.repeat(2047)}`, POLICY)).toBe(`/${'a'.repeat(2047)}`);
  });
});
