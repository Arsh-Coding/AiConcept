/**
 * Exercises 2a-2b (checkpoint 2.7): the release directories on the server.
 *
 * Each deploy unpacks into /srv/saas/releases/<git-sha>/ and `/srv/saas/current` is a symlink to
 * the live one. Switching releases means changing where `current` points, and it must be atomic:
 * `ln -sfn` removes the old link and then creates the new one, so for a moment `current` doesn't
 * exist and a process starting in that window fails. rename(2) replaces a path in one step, so the
 * safe switch creates the new link under a temporary name and renames it over `current` (what
 * `mv -T` does in a shell).
 *
 * TODO 2a: `planPrune(releases, options)` returns the ids to delete, oldest first.
 * - Keep the `keep` newest releases by `createdAtMs`.
 * - Always keep `current` and `previous` wherever they sit: after a rollback, `current` can be
 *   older than releases that failed. `previous` may be null or already gone.
 * - Throw an Error naming `current` if it isn't in the list (the layout is broken: delete nothing),
 *   and a RangeError if `keep` isn't a whole number >= 0. Don't modify the input array.
 *
 * TODO 2b: `switchCurrent(fs, options)` points `<root>/current` at `releases/<release>` (a relative
 * link, so the tree still works if /srv/saas is moved) and returns the previous target, or null on
 * the first deploy.
 * - First check the release name: letters, digits, `.`, `_` and `-` only, not `.` or `..` (it ends
 *   up in a path; the pipeline must not be able to point `current` at `../../etc`). Otherwise
 *   reject with an Error before touching the file system.
 * - Read the old target with `fs.readlink(<root>/current)` (it rejects with code 'ENOENT' if there
 *   is no link yet).
 * - Create the new link as `<root>/current.next`, then `fs.rename` it to `<root>/current`. A
 *   crashed deploy can leave `current.next` behind: remove it first (`fs.unlink`, ignoring ENOENT).
 * - Never unlink `<root>/current` and never create it with symlink: the rename is the only
 *   operation that touches it, so it always exists.
 * - If the rename fails, remove `current.next` and rethrow; `current` stays as it was.
 *
 * Docs: https://man7.org/linux/man-pages/man2/rename.2.html
 *       https://nodejs.org/api/fs.html#fspromisesrenameoldpath-newpath
 */
import { todo } from '../../todo.ts';

export interface Release {
  /** Directory name under releases/, the git SHA. */
  readonly id: string;
  readonly createdAtMs: number;
}

export interface PruneOptions {
  readonly current: string;
  readonly previous: string | null;
  readonly keep: number;
}

/** The few file system calls the switch needs, so tests can record and fake them. */
export interface ReleaseFs {
  /** Rejects with an error whose `code` is 'ENOENT' when `path` doesn't exist. */
  readlink(path: string): Promise<string>;
  /** Rejects with code 'EEXIST' when `path` exists. */
  symlink(target: string, path: string): Promise<void>;
  /** Replaces `to` atomically, like rename(2). */
  rename(from: string, to: string): Promise<void>;
  /** Rejects with code 'ENOENT' when `path` doesn't exist. */
  unlink(path: string): Promise<void>;
}

export interface SwitchOptions {
  /** e.g. '/srv/saas' */
  readonly root: string;
  /** Release id under releases/, e.g. a git SHA. */
  readonly release: string;
}

/** Exercise 2a. */
export function planPrune(releases: readonly Release[], options: PruneOptions): readonly string[] {
  return todo('2.7', 'planPrune', releases, options);
}

/** Exercise 2b. Resolves with the previous link target (e.g. 'releases/abc123') or null. */
export function switchCurrent(fs: ReleaseFs, options: SwitchOptions): Promise<string | null> {
  return todo('2.7', 'switchCurrent', fs, options);
}
