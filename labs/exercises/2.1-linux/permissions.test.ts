import { describe, expect, it } from 'vitest';
import {
  applyUmask,
  canAccess,
  canDelete,
  checkPath,
  formatMode,
  parseMode,
  type FsNode,
  type FsTree,
  type User,
} from '#impl/2.1-linux/permissions.ts';

// Users as they'd exist on the Ubuntu server from the Build: `id <name>` shows these numbers.
const root: User = { name: 'root', uid: 0, gid: 0, groups: [] };
const ubuntu: User = { name: 'ubuntu', uid: 1000, gid: 1000, groups: [27] }; // 27 = sudo
const saas: User = { name: 'saas', uid: 999, gid: 999, groups: [] }; // system user, `useradd --system`
const deploy: User = { name: 'deploy', uid: 1001, gid: 1001, groups: [999] }; // member of group saas
const wwwData: User = { name: 'www-data', uid: 33, gid: 33, groups: [] }; // Nginx workers

const file = (uid: number, gid: number, mode: number): FsNode => ({ type: 'file', uid, gid, mode });
const dir = (uid: number, gid: number, mode: number): FsNode => ({ type: 'directory', uid, gid, mode });

const server: FsTree = new Map([
  ['/', dir(0, 0, 0o755)],
  ['/home', dir(0, 0, 0o755)],
  ['/home/ubuntu', dir(1000, 1000, 0o750)],
  ['/home/ubuntu/site', dir(1000, 1000, 0o755)],
  ['/home/ubuntu/site/index.html', file(1000, 1000, 0o644)],
  ['/etc', dir(0, 0, 0o755)],
  ['/etc/saas', dir(0, 999, 0o750)],
  ['/etc/saas/saas.env', file(0, 999, 0o640)],
  ['/srv', dir(0, 0, 0o755)],
  ['/srv/saas', dir(999, 999, 0o750)],
  ['/srv/saas/package.json', file(999, 999, 0o644)],
]);

const withNode = (tree: FsTree, path: string, node: FsNode): FsTree => new Map([...tree, [path, node]]);

describe('1. parseMode, formatMode and applyUmask', () => {
  it.each([
    ['rwxr-xr-x', 0o755],
    ['rw-r-----', 0o640],
    ['rwx------', 0o700],
    ['---------', 0o000],
    ['rwxrwxrwx', 0o777],
    ['r--r--r--', 0o444],
  ])('parses %s', (symbolic, mode) => {
    expect(parseMode(symbolic)).toBe(mode);
  });

  it.each([
    ['rwsr-xr-x', 0o4755],
    ['rwSr--r--', 0o4644],
    ['rwxr-sr-x', 0o2755],
    ['rwxr-Sr-x', 0o2745],
    ['rwxrwxrwt', 0o1777],
    ['rw-r--r-T', 0o1644],
    ['rwsr-x--T', 0o5750],
    ['rwSrwSrwT', 0o7666],
  ])('parses special bits in %s', (symbolic, mode) => {
    expect(parseMode(symbolic)).toBe(mode);
  });

  it.each([
    ['drwxr-x---', 0o750],
    ['-rw-r--r--', 0o644],
    ['lrwxrwxrwx', 0o777],
    ['drwxrwxrwt', 0o1777],
  ])('accepts the 10-character `ls -l` form %s', (symbolic, mode) => {
    expect(parseMode(symbolic)).toBe(mode);
  });

  it.each([
    '',
    'rwxr-xr-',
    'rwxr-xr-xx',
    'xrwxr-xr-x',
    'rwxr-xr-s',
    'rwtr-xr-x',
    'xwrr-xr-x',
    'rwxr-xr-?',
    'RWXR-XR-X',
  ])('rejects %j', (symbolic) => {
    expect(parseMode('rwxr-xr-x'), 'valid input still parses').toBe(0o755);
    expect(() => parseMode(symbolic)).toThrow();
  });

  it.each([
    [0o755, 'rwxr-xr-x'],
    [0o640, 'rw-r-----'],
    [0o4755, 'rwsr-xr-x'],
    [0o4644, 'rwSr--r--'],
    [0o2770, 'rwxrws---'],
    [0o1777, 'rwxrwxrwt'],
    [0o1640, 'rw-r----T'],
    [0, '---------'],
  ])('formats %o as %s', (mode, symbolic) => {
    expect(formatMode(mode)).toBe(symbolic);
  });

  it('round-trips every one of the 4,096 modes', () => {
    for (let mode = 0; mode <= 0o7777; mode += 1) expect(parseMode(formatMode(mode))).toBe(mode);
  });

  it('ignores the file-type bits that fs.stat() includes', () => {
    expect(formatMode(0o100644)).toBe('rw-r--r--'); // regular file
    expect(formatMode(0o40755)).toBe('rwxr-xr-x'); // directory
  });

  it('rejects negative and fractional modes', () => {
    expect(formatMode(0o755), 'valid input still formats').toBe('rwxr-xr-x');
    expect(() => formatMode(-1)).toThrow(RangeError);
    expect(() => formatMode(1.5)).toThrow(RangeError);
  });

  it.each([
    [0o666, 0o022, 0o644], // new file, Ubuntu's default umask
    [0o777, 0o022, 0o755], // new directory
    [0o666, 0o027, 0o640], // a stricter umask for a service account
    [0o777, 0o077, 0o700],
    [0o2775, 0o002, 0o2775], // setgid directory with a group-friendly umask
    [0o4755, 0o7022, 0o4755], // only the umask's rwx bits count
  ])('applyUmask(%o, %o) is %o', (requested, umask, expected) => {
    expect(applyUmask(requested, umask)).toBe(expected);
  });
});

describe('2. canAccess', () => {
  const envFile = file(0, 999, 0o640); // /etc/saas/saas.env

  it('uses the owner bits for the owner', () => {
    const ownFile = file(999, 999, 0o640);
    expect(canAccess(saas, ownFile, 'read')).toBe(true);
    expect(canAccess(saas, ownFile, 'write')).toBe(true);
    expect(canAccess(saas, ownFile, 'execute')).toBe(false);
  });

  it('uses the group bits for members of the primary or a supplementary group', () => {
    expect(canAccess(saas, envFile, 'read'), 'saas: primary group').toBe(true);
    expect(canAccess(deploy, envFile, 'read'), 'deploy: supplementary group').toBe(true);
    expect(canAccess(deploy, envFile, 'write')).toBe(false);
  });

  it('uses the other bits for everyone else', () => {
    expect(canAccess(ubuntu, envFile, 'read')).toBe(false);
    expect(canAccess(wwwData, file(1000, 1000, 0o644), 'read')).toBe(true);
    expect(canAccess(wwwData, file(1000, 1000, 0o644), 'write')).toBe(false);
  });

  it('checks the owner class first, even when other users get more', () => {
    const strange = file(1000, 1000, 0o047); // ----r-rwx
    expect(canAccess(ubuntu, strange, 'read'), 'the owner has no bits').toBe(false);
    expect(canAccess(wwwData, strange, 'read'), 'other has read').toBe(true);
  });

  it('checks the group class before other', () => {
    const groupLocked = file(0, 999, 0o604); // rw----r--
    expect(canAccess(deploy, groupLocked, 'read'), 'deploy is in the group, which has no bits').toBe(false);
    expect(canAccess(wwwData, groupLocked, 'read'), 'other has read').toBe(true);
  });

  it('lets root read and write anything', () => {
    const locked = file(1000, 1000, 0o000);
    expect(canAccess(root, locked, 'read')).toBe(true);
    expect(canAccess(root, locked, 'write')).toBe(true);
  });

  it('lets root execute a file only if some execute bit is set', () => {
    expect(canAccess(root, file(1000, 1000, 0o644), 'execute')).toBe(false);
    expect(canAccess(root, file(1000, 1000, 0o001), 'execute')).toBe(true);
    expect(canAccess(root, file(1000, 1000, 0o100), 'execute')).toBe(true);
  });

  it('lets root traverse any directory', () => {
    expect(canAccess(root, dir(1000, 1000, 0o000), 'execute')).toBe(true);
    expect(canAccess(root, dir(1000, 1000, 0o000), 'read')).toBe(true);
  });

  it('treats execute on a directory as traverse, separate from listing it', () => {
    const dropBox = dir(1000, 1000, 0o711); // rwx--x--x
    expect(canAccess(wwwData, dropBox, 'execute')).toBe(true);
    expect(canAccess(wwwData, dropBox, 'read')).toBe(false);
  });

  it('never grants access through the special bits', () => {
    expect(canAccess(ubuntu, file(1000, 1000, 0o4644), 'execute'), 'rwSr--r--').toBe(false);
    expect(canAccess(wwwData, dir(0, 0, 0o1770), 'execute'), 'rwxrwx--T').toBe(false);
  });
});

describe('3. checkPath', () => {
  it('finds the classic Nginx 403: a home directory without execute for other', () => {
    expect(checkPath(wwwData, server, '/home/ubuntu/site/index.html', 'read')).toEqual({
      ok: false,
      error: 'EACCES',
      path: '/home/ubuntu',
      missing: 'execute',
    });
  });

  it('passes once the directory is traversable (chmod o+x)', () => {
    const fixed = withNode(server, '/home/ubuntu', dir(1000, 1000, 0o751));
    expect(checkPath(wwwData, fixed, '/home/ubuntu/site/index.html', 'read')).toEqual({ ok: true });
  });

  it('lets the service and its group read the env file, and nobody else', () => {
    expect(checkPath(saas, server, '/etc/saas/saas.env', 'read')).toEqual({ ok: true });
    expect(checkPath(deploy, server, '/etc/saas/saas.env', 'read')).toEqual({ ok: true });
    expect(checkPath(ubuntu, server, '/etc/saas/saas.env', 'read')).toEqual({
      ok: false,
      error: 'EACCES',
      path: '/etc/saas',
      missing: 'execute',
    });
  });

  it('reports the missing access on the target itself', () => {
    expect(checkPath(deploy, server, '/etc/saas/saas.env', 'write')).toEqual({
      ok: false,
      error: 'EACCES',
      path: '/etc/saas/saas.env',
      missing: 'write',
    });
  });

  it('can check a directory as the target', () => {
    expect(checkPath(wwwData, server, '/srv/saas', 'read')).toEqual({
      ok: false,
      error: 'EACCES',
      path: '/srv/saas',
      missing: 'read',
    });
    expect(checkPath(saas, server, '/srv/saas', 'read')).toEqual({ ok: true });
  });

  it('reports the first missing component as ENOENT', () => {
    expect(checkPath(saas, server, '/srv/saas/releases/abc123/src/main.ts', 'read')).toEqual({
      ok: false,
      error: 'ENOENT',
      path: '/srv/saas/releases',
    });
  });

  it('reports EACCES, not ENOENT, behind a directory you cannot traverse', () => {
    expect(checkPath(wwwData, server, '/home/ubuntu/no-such-file', 'read')).toEqual({
      ok: false,
      error: 'EACCES',
      path: '/home/ubuntu',
      missing: 'execute',
    });
  });

  it('reports ENOTDIR when a file is used as a directory', () => {
    expect(checkPath(saas, server, '/etc/saas/saas.env/extra', 'read')).toEqual({
      ok: false,
      error: 'ENOTDIR',
      path: '/etc/saas/saas.env',
    });
  });

  it('checks the root directory too', () => {
    const lockedRoot = withNode(server, '/', dir(0, 0, 0o700));
    expect(checkPath(wwwData, lockedRoot, '/srv/saas/package.json', 'read')).toEqual({
      ok: false,
      error: 'EACCES',
      path: '/',
      missing: 'execute',
    });
    expect(checkPath(wwwData, lockedRoot, '/', 'read')).toEqual({
      ok: false,
      error: 'EACCES',
      path: '/',
      missing: 'read',
    });
  });

  it('lets root through every directory but still needs an execute bit to run a file', () => {
    expect(checkPath(root, server, '/home/ubuntu/site/index.html', 'read')).toEqual({ ok: true });
    expect(checkPath(root, server, '/home/ubuntu/site/index.html', 'execute')).toEqual({
      ok: false,
      error: 'EACCES',
      path: '/home/ubuntu/site/index.html',
      missing: 'execute',
    });
  });

  it('rejects relative paths', () => {
    expect(checkPath(saas, server, '/etc/saas/saas.env', 'read'), 'absolute paths still work').toEqual({
      ok: true,
    });
    expect(() => checkPath(saas, server, 'etc/saas/saas.env', 'read')).toThrow();
  });
});

describe('4. canDelete', () => {
  it('needs write and execute on the directory', () => {
    const ownFile = file(1000, 1000, 0o644);
    expect(canDelete(ubuntu, dir(1000, 1000, 0o755), ownFile)).toBe(true);
    expect(canDelete(wwwData, dir(1000, 1000, 0o755), ownFile), 'no write').toBe(false);
    expect(canDelete(ubuntu, dir(1000, 1000, 0o600), ownFile), 'write without execute').toBe(false);
    expect(canDelete(ubuntu, dir(1000, 1000, 0o500), ownFile), 'execute without write').toBe(false);
  });

  it("ignores the entry's own mode", () => {
    const rootsReadOnlyFile = file(0, 0, 0o444);
    expect(canDelete(ubuntu, dir(1000, 1000, 0o755), rootsReadOnlyFile)).toBe(true);
  });

  it('in a sticky directory, lets only the entry owner, the directory owner or root delete', () => {
    const tmp = dir(0, 0, 0o1777);
    const ubuntusFile = file(1000, 1000, 0o666);
    expect(canDelete(ubuntu, tmp, ubuntusFile), 'the entry owner').toBe(true);
    expect(canDelete(deploy, tmp, ubuntusFile), 'another user').toBe(false);
    expect(canDelete(root, tmp, ubuntusFile), 'root').toBe(true);
    expect(canDelete(ubuntu, dir(1000, 1000, 0o1777), file(1001, 1001, 0o644)), 'the directory owner').toBe(
      true,
    );
  });

  it('still needs write and execute in a sticky directory', () => {
    expect(canDelete(ubuntu, dir(0, 0, 0o1755), file(1000, 1000, 0o644))).toBe(false);
  });

  it('lets root delete from any directory', () => {
    expect(canDelete(root, dir(1000, 1000, 0o000), file(1000, 1000, 0o600))).toBe(true);
  });
});
