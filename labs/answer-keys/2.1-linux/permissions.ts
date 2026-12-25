/** Reference solution for lab 2.1, exercises 1-4. */

export type Access = 'read' | 'write' | 'execute';

export interface User {
  readonly name: string;
  readonly uid: number;
  readonly gid: number;
  readonly groups: readonly number[];
}

export interface FsNode {
  readonly type: 'file' | 'directory';
  readonly uid: number;
  readonly gid: number;
  readonly mode: number;
}

export type FsTree = ReadonlyMap<string, FsNode>;

export type PathCheck =
  | { readonly ok: true }
  | { readonly ok: false; readonly error: 'EACCES'; readonly path: string; readonly missing: Access }
  | { readonly ok: false; readonly error: 'ENOENT' | 'ENOTDIR'; readonly path: string };

const SETUID = 0o4000;
const SETGID = 0o2000;
const STICKY = 0o1000;
const ANY_EXECUTE = 0o111;

const BIT: Record<Access, number> = { read: 4, write: 2, execute: 1 };

// One triplet per class: the special bit that shares the class's x slot, and its two letters
// (lowercase when execute is also set, uppercase when it isn't).
const CLASSES = [
  { shift: 6, special: SETUID, letters: ['s', 'S'] },
  { shift: 3, special: SETGID, letters: ['s', 'S'] },
  { shift: 0, special: STICKY, letters: ['t', 'T'] },
] as const;

export function parseMode(symbolic: string): number {
  let text = symbolic;
  if (text.length === 10) {
    // `ls -l` prefixes the file type; it isn't part of the mode.
    if (!'-dlcbps'.includes(text.charAt(0)))
      throw new Error(`Invalid file type in ${JSON.stringify(symbolic)}`);
    text = text.slice(1);
  }
  if (text.length !== 9) throw new Error(`Expected 9 or 10 characters, got ${JSON.stringify(symbolic)}`);

  let mode = 0;
  CLASSES.forEach(({ shift, special, letters }, index) => {
    const at = index * 3;
    const [r, w, x] = [text.charAt(at), text.charAt(at + 1), text.charAt(at + 2)];
    if (r !== 'r' && r !== '-') throw new Error(`Invalid read flag in ${JSON.stringify(symbolic)}`);
    if (w !== 'w' && w !== '-') throw new Error(`Invalid write flag in ${JSON.stringify(symbolic)}`);
    let bits = (r === 'r' ? 4 : 0) | (w === 'w' ? 2 : 0);
    if (x === 'x') bits |= 1;
    else if (x === letters[0]) {
      bits |= 1;
      mode |= special;
    } else if (x === letters[1]) mode |= special;
    else if (x !== '-') throw new Error(`Invalid execute flag in ${JSON.stringify(symbolic)}`);
    mode |= bits << shift;
  });
  return mode;
}

export function formatMode(mode: number): string {
  if (!Number.isInteger(mode) || mode < 0) throw new RangeError(`Invalid mode: ${mode}`);
  const bits = mode & 0o7777; // drop the file-type bits that stat() reports above 0o7777
  return CLASSES.map(({ shift, special, letters }) => {
    const triplet = (bits >> shift) & 7;
    const execute = (triplet & 1) !== 0;
    const x = (bits & special) !== 0 ? letters[execute ? 0 : 1] : execute ? 'x' : '-';
    return `${(triplet & 4) !== 0 ? 'r' : '-'}${(triplet & 2) !== 0 ? 'w' : '-'}${x}`;
  }).join('');
}

export function applyUmask(requested: number, umask: number): number {
  // The kernel stores umask & 0o777, so special bits in the request always survive.
  return requested & ~(umask & 0o777) & 0o7777;
}

export function canAccess(user: User, node: FsNode, access: Access): boolean {
  if (user.uid === 0) {
    // CAP_DAC_OVERRIDE: read, write and directory traversal are always allowed. Executing a file
    // still needs at least one x bit, so root can't run a data file by accident.
    if (access !== 'execute' || node.type === 'directory') return true;
    return (node.mode & ANY_EXECUTE) !== 0;
  }
  // Exactly one class applies, and only its bits count.
  const shift = user.uid === node.uid ? 6 : user.gid === node.gid || user.groups.includes(node.gid) ? 3 : 0;
  return ((node.mode >> shift) & BIT[access]) !== 0;
}

export function checkPath(user: User, tree: FsTree, path: string, access: Access): PathCheck {
  if (!path.startsWith('/')) throw new Error(`Expected an absolute path, got ${JSON.stringify(path)}`);
  const components = path.split('/').filter((part) => part !== '');

  let current = '/';
  let node = tree.get(current);
  if (node === undefined) return { ok: false, error: 'ENOENT', path: current };

  for (const component of components) {
    // Looking up a name inside a directory needs search (execute) permission on it, which is
    // checked before the name is resolved: a missing file behind a locked directory is EACCES.
    if (node.type !== 'directory') return { ok: false, error: 'ENOTDIR', path: current };
    if (!canAccess(user, node, 'execute'))
      return { ok: false, error: 'EACCES', path: current, missing: 'execute' };
    current = current === '/' ? `/${component}` : `${current}/${component}`;
    node = tree.get(current);
    if (node === undefined) return { ok: false, error: 'ENOENT', path: current };
  }

  return canAccess(user, node, access)
    ? { ok: true }
    : { ok: false, error: 'EACCES', path: current, missing: access };
}

export function canDelete(user: User, dir: FsNode, entry: FsNode): boolean {
  if (user.uid === 0) return true;
  // Deleting changes the directory, not the file: only the directory's bits matter.
  if (!canAccess(user, dir, 'write') || !canAccess(user, dir, 'execute')) return false;
  // The sticky bit is what keeps users from deleting each other's files in /tmp.
  if ((dir.mode & STICKY) !== 0) return user.uid === entry.uid || user.uid === dir.uid;
  return true;
}
