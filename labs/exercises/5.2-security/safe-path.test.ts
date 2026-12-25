import { describe, expect, it } from 'vitest';
import { resolveInside } from '#impl/5.2-security/safe-path.ts';

const ROOT = '/srv/shop/images';

/** Calls resolveInside, rethrowing a stub's "Not implemented yet" so it can't pass a throws-test. */
function thrownBy(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('Not implemented yet')) throw error;
    return error;
  }
  return undefined;
}

describe('2. resolveInside', () => {
  it.each([
    ['tee.png', '/srv/shop/images/tee.png'],
    ['2030/01/tee.png', '/srv/shop/images/2030/01/tee.png'],
    ['./tee.png', '/srv/shop/images/tee.png'],
    ['a/../tee.png', '/srv/shop/images/tee.png'],
    ['a//b.png', '/srv/shop/images/a/b.png'],
    ['....//tee.png', '/srv/shop/images/..../tee.png'],
    ['..tee.png', '/srv/shop/images/..tee.png'],
    ['．．／tee.png', '/srv/shop/images/．．／tee.png'],
  ])('resolves %j inside the root', (requested, expected) => {
    expect(resolveInside(ROOT, requested)).toEqual({ ok: true, path: expected });
  });

  it('accepts a root with a trailing slash', () => {
    expect(resolveInside(`${ROOT}/`, 'tee.png')).toEqual({ ok: true, path: '/srv/shop/images/tee.png' });
  });

  it.each([
    '../../../etc/passwd',
    '..',
    '../images-old/secret.png',
    '../images/../.env',
    'a/../../b.png',
    '2030/../../../.env',
  ])('reports %j as traversal', (requested) => {
    expect(resolveInside(ROOT, requested)).toEqual({ ok: false, reason: 'traversal' });
  });

  it.each([
    '/etc/passwd',
    '/srv/shop/images/tee.png',
    '//server/share/file',
    'C:/Windows/win.ini',
    'c:secret.txt',
  ])('reports %j as absolute', (requested) => {
    expect(resolveInside(ROOT, requested)).toEqual({ ok: false, reason: 'absolute' });
  });

  it.each([
    ['empty', ''],
    ['too long', `${'a'.repeat(1021)}.png`],
    ['a NUL byte', 'tee.png\u0000.txt'],
    ['a newline', 'tee.png\n'],
    ['a tab', '\ttee.png'],
    ['DEL', 'tee\u007f.png'],
    ['encoded traversal', '%2e%2e%2f%2e%2e%2fetc%2fpasswd'],
    ['a half-encoded traversal', '..%2f..%2fetc%2fpasswd'],
    ['double encoding', '%252e%252e%252fetc%252fpasswd'],
    ['an encoded NUL', 'tee.png%00.txt'],
    ['backslashes', '..\\..\\windows\\win.ini'],
    ['a backslash in a name', 'images\\tee.png'],
    ['the root itself', '.'],
    ['a path back to the root', 'a/..'],
  ])('reports %s as invalid', (_label, requested) => {
    expect(resolveInside(ROOT, requested)).toEqual({ ok: false, reason: 'invalid' });
  });

  it('allows a name of exactly 1,024 characters', () => {
    const name = `${'a'.repeat(1020)}.png`;
    expect(resolveInside(ROOT, name)).toEqual({ ok: true, path: `${ROOT}/${name}` });
  });

  it('refuses a root that is not an absolute POSIX path', () => {
    expect(thrownBy(() => resolveInside('srv/shop/images', 'tee.png'))).toBeInstanceOf(TypeError);
    expect(thrownBy(() => resolveInside('', 'tee.png'))).toBeInstanceOf(TypeError);
  });
});
