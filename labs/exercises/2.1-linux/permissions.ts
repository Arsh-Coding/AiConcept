/**
 * Exercises 1-4 (checkpoint 2.1): Linux file permissions, the way the kernel checks them.
 *
 * "Nginx returns 403 for a file that's world-readable" and "the service can't read its env file"
 * are permission puzzles you will hit on every server. They're also interview favorites. These
 * functions model what the kernel does on open(), path lookup and unlink(), on a small in-memory
 * file tree, so you can reason about a failure before you run `chmod 777` at it.
 *
 * Mode bits: owner rwx (0o700), group rwx (0o070), other rwx (0o007), plus setuid (0o4000),
 * setgid (0o2000) and sticky (0o1000).
 *
 * Exercise 1: `parseMode`, `formatMode`, `applyUmask`.
 * - `parseMode` takes the symbolic form `ls -l` prints: 9 characters (`rwxr-x---`), or 10 with a
 *   leading file-type character that you ignore (`drwxr-x---`, `-rw-r--r--`, `lrwxrwxrwx`; the
 *   type is one of `-dlcbps`). Positions are r, w, then x/s/S for owner; r, w, x/s/S for group;
 *   r, w, x/t/T for other. Lowercase `s`/`t` mean the special bit AND execute; uppercase `S`/`T`
 *   mean the special bit without execute. Anything else (wrong length, a letter in the wrong slot,
 *   uppercase R/W/X) throws an Error.
 * - `formatMode` is the inverse and always returns 9 characters. It ignores bits above 0o7777
 *   (the file type in `fs.statSync(path).mode`), and throws a RangeError for negative or
 *   non-integer input.
 * - `applyUmask(requested, umask)` returns the mode a new file or directory gets: the requested
 *   bits minus the umask. Only the umask's rwx bits (0o777) count, so it never clears
 *   setuid, setgid or sticky.
 *
 * Exercise 2: `canAccess(user, node, access)`, the check for one file or directory:
 * - Root (uid 0) may read and write anything and traverse any directory, but may execute a FILE
 *   only if at least one of its three x bits is set.
 * - Otherwise exactly one class applies, checked in this order: owner (user.uid === node.uid),
 *   then group (node.gid is the user's primary gid or one of their supplementary groups), then
 *   other. Only that class's bits count, even if another class grants more.
 * - On directories, read lists names, write creates/renames/deletes entries, execute traverses
 *   (lets you use the directory in a path). Special bits never grant access.
 *
 * Exercise 3: `checkPath(user, tree, path, access)`, what open() checks along a path:
 * - `path` is absolute and normalized (`/srv/saas/current/src/main.ts`; `/` is the root
 *   directory). Throw an Error for a relative path.
 * - Walk from `/` towards the target. Every directory you pass through needs execute: the first
 *   one that doesn't allow it gives `{ ok: false, error: 'EACCES', path: <that directory>,
 *   missing: 'execute' }`. Check execute on a directory before looking up its child, so a missing
 *   file behind a directory you can't traverse is EACCES, not ENOENT.
 * - A component that isn't in the tree gives `ENOENT` with that component's path; a component
 *   that is a file but has more path after it gives `ENOTDIR` with the file's path.
 * - Finally check `access` on the target itself (EACCES with the target's path and the missing
 *   access), or return `{ ok: true }`.
 *
 * Exercise 4: `canDelete(user, dir, entry)`, whether `user` may remove or rename `entry` from
 * `dir`:
 * - It needs write AND execute on the directory. The entry's own mode doesn't matter.
 * - If the directory has the sticky bit (like /tmp, mode 1777), the user must also own the entry
 *   or own the directory.
 * - Root may always delete.
 *
 * Docs: https://man7.org/linux/man-pages/man7/inode.7.html (file type and mode),
 *       https://man7.org/linux/man-pages/man7/path_resolution.7.html,
 *       https://man7.org/linux/man-pages/man2/umask.2.html
 */
import { todo } from '../../todo.ts';

export type Access = 'read' | 'write' | 'execute';

export interface User {
  readonly name: string;
  readonly uid: number;
  /** Primary group, from /etc/passwd. */
  readonly gid: number;
  /** Supplementary groups, from /etc/group (`id -G` shows both). */
  readonly groups: readonly number[];
}

export interface FsNode {
  readonly type: 'file' | 'directory';
  readonly uid: number;
  readonly gid: number;
  /** Permission and special bits, 0o0000 to 0o7777. */
  readonly mode: number;
}

/** An in-memory file system: absolute normalized path → node. `/` is the root directory. */
export type FsTree = ReadonlyMap<string, FsNode>;

export type PathCheck =
  | { readonly ok: true }
  | { readonly ok: false; readonly error: 'EACCES'; readonly path: string; readonly missing: Access }
  | { readonly ok: false; readonly error: 'ENOENT' | 'ENOTDIR'; readonly path: string };

/** Exercise 1. */
export function parseMode(symbolic: string): number {
  return todo('2.1', 'parseMode', symbolic);
}

/** Exercise 1. */
export function formatMode(mode: number): string {
  return todo('2.1', 'formatMode', mode);
}

/** Exercise 1. */
export function applyUmask(requested: number, umask: number): number {
  return todo('2.1', 'applyUmask', requested, umask);
}

/** Exercise 2. */
export function canAccess(user: User, node: FsNode, access: Access): boolean {
  return todo('2.1', 'canAccess', user, node, access);
}

/** Exercise 3. */
export function checkPath(user: User, tree: FsTree, path: string, access: Access): PathCheck {
  return todo('2.1', 'checkPath', user, tree, path, access);
}

/** Exercise 4. */
export function canDelete(user: User, dir: FsNode, entry: FsNode): boolean {
  return todo('2.1', 'canDelete', user, dir, entry);
}
