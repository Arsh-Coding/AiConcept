/** Reference solution for lab 2.7, exercises 2a-2b. */

export interface Release {
  readonly id: string;
  readonly createdAtMs: number;
}

export interface PruneOptions {
  readonly current: string;
  readonly previous: string | null;
  readonly keep: number;
}

export interface ReleaseFs {
  readlink(path: string): Promise<string>;
  symlink(target: string, path: string): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  unlink(path: string): Promise<void>;
}

export interface SwitchOptions {
  readonly root: string;
  readonly release: string;
}

export function planPrune(releases: readonly Release[], options: PruneOptions): readonly string[] {
  if (!Number.isInteger(options.keep) || options.keep < 0) {
    throw new RangeError(`keep must be a whole number >= 0, got ${options.keep}`);
  }
  if (!releases.some((release) => release.id === options.current)) {
    // `current` points outside the list: the layout is broken, so deleting anything is a guess.
    throw new Error(`current release ${options.current} is not in releases/; refusing to prune`);
  }

  const newestFirst = [...releases].sort((a, b) => b.createdAtMs - a.createdAtMs);
  const kept = new Set(newestFirst.slice(0, options.keep).map((release) => release.id));
  kept.add(options.current);
  if (options.previous !== null) kept.add(options.previous);

  return newestFirst
    .filter((release) => !kept.has(release.id))
    .reverse()
    .map((release) => release.id);
}

const RELEASE_NAME = /^[A-Za-z0-9._-]+$/;

function hasCode(error: unknown, code: string): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === code;
}

export async function switchCurrent(fs: ReleaseFs, options: SwitchOptions): Promise<string | null> {
  const { root, release } = options;
  // The name becomes part of a path, so it must stay one directory under releases/.
  if (!RELEASE_NAME.test(release) || release === '.' || release === '..') {
    throw new Error(`invalid release name: ${JSON.stringify(release)}`);
  }

  const current = `${root}/current`;
  const next = `${root}/current.next`;

  let previous: string | null = null;
  try {
    previous = await fs.readlink(current);
  } catch (error) {
    if (!hasCode(error, 'ENOENT')) throw error; // first deploy: no link yet
  }

  // A crashed deploy may have left the temporary link behind; symlink() would fail on it.
  try {
    await fs.unlink(next);
  } catch (error) {
    if (!hasCode(error, 'ENOENT')) throw error;
  }

  // Relative target: resolved from the link's own directory, so the tree can move as a whole.
  await fs.symlink(`releases/${release}`, next);
  try {
    // rename(2) replaces `current` in one step: every reader sees the old link or the new one.
    await fs.rename(next, current);
  } catch (error) {
    await fs.unlink(next).catch(() => undefined);
    throw error;
  }
  return previous;
}
