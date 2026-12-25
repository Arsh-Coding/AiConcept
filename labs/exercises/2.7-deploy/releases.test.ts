import { describe, expect, it } from 'vitest';
import { planPrune, switchCurrent, type Release, type ReleaseFs } from '#impl/2.7-deploy/releases.ts';

const releases: readonly Release[] = Object.freeze(
  ['a1', 'b2', 'c3', 'd4', 'e5', 'f6'].map((id, index) =>
    Object.freeze({ id, createdAtMs: 1_000 * (index + 1) }),
  ),
);

describe('2a. planPrune', () => {
  it('deletes everything beyond the newest `keep`, oldest first', () => {
    expect(planPrune(releases, { current: 'f6', previous: 'e5', keep: 3 })).toEqual(['a1', 'b2', 'c3']);
  });

  it('keeps current and previous even when they are older than the newest `keep`', () => {
    // Rolled back to b2 after d4, e5 and f6 were deployed.
    expect(planPrune(releases, { current: 'b2', previous: 'a1', keep: 2 })).toEqual(['c3', 'd4']);
  });

  it('keeps only current and previous with keep 0', () => {
    expect(planPrune(releases, { current: 'f6', previous: 'e5', keep: 0 })).toEqual(['a1', 'b2', 'c3', 'd4']);
  });

  it('deletes nothing when there are fewer releases than `keep`', () => {
    expect(planPrune(releases.slice(0, 2), { current: 'b2', previous: 'a1', keep: 5 })).toEqual([]);
  });

  it('works on the first deploy and when previous is already gone', () => {
    expect(planPrune(releases.slice(0, 1), { current: 'a1', previous: null, keep: 3 })).toEqual([]);
    expect(planPrune(releases, { current: 'f6', previous: 'zz', keep: 2 })).toEqual(['a1', 'b2', 'c3', 'd4']);
  });

  it('sorts by creation time, not by the order it was given', () => {
    const shuffled = [releases[3], releases[0], releases[5], releases[1], releases[4], releases[2]].filter(
      (release): release is Release => release !== undefined,
    );
    expect(planPrune(shuffled, { current: 'f6', previous: 'e5', keep: 3 })).toEqual(['a1', 'b2', 'c3']);
  });

  it('refuses to prune when current is not among the releases, naming it', () => {
    expect(() => planPrune(releases, { current: 'gone-sha', previous: 'f6', keep: 3 })).toThrow('gone-sha');
  });

  it.each([-1, 1.5, Number.NaN])('rejects keep = %s', (keep) => {
    expect(() => planPrune(releases, { current: 'f6', previous: 'e5', keep })).toThrow(RangeError);
  });
});

const ROOT = '/srv/saas';
const CURRENT = `${ROOT}/current`;
const NEXT = `${ROOT}/current.next`;

const fsError = (code: string, path: string) => Object.assign(new Error(`${code}: ${path}`), { code });

/** An in-memory tree of symlinks that records every call and notices if `current` ever vanishes. */
function fakeFs(links: Record<string, string>, options: { failRename?: boolean } = {}) {
  const state = new Map(Object.entries(links));
  const ops: string[] = [];
  const hadCurrent = state.has(CURRENT);
  let currentVanished = false;
  const afterChange = () => {
    if (hadCurrent && !state.has(CURRENT)) currentVanished = true;
  };
  const fs: ReleaseFs = {
    readlink(path) {
      ops.push(`readlink ${path}`);
      const target = state.get(path);
      return target === undefined ? Promise.reject(fsError('ENOENT', path)) : Promise.resolve(target);
    },
    symlink(target, path) {
      ops.push(`symlink ${target} ${path}`);
      if (state.has(path)) return Promise.reject(fsError('EEXIST', path));
      state.set(path, target);
      afterChange();
      return Promise.resolve();
    },
    rename(from, to) {
      ops.push(`rename ${from} ${to}`);
      const target = state.get(from);
      if (target === undefined) return Promise.reject(fsError('ENOENT', from));
      if (options.failRename === true) return Promise.reject(fsError('EIO', to));
      state.delete(from);
      state.set(to, target); // rename(2) replaces `to` in one step
      afterChange();
      return Promise.resolve();
    },
    unlink(path) {
      ops.push(`unlink ${path}`);
      if (!state.delete(path)) return Promise.reject(fsError('ENOENT', path));
      afterChange();
      return Promise.resolve();
    },
  };
  return { fs, ops, state, currentVanished: () => currentVanished };
}

describe('2b. switchCurrent', () => {
  it('points current at the release and returns the previous target', async () => {
    const tree = fakeFs({ [CURRENT]: 'releases/old' });
    await expect(switchCurrent(tree.fs, { root: ROOT, release: 'new' })).resolves.toBe('releases/old');
    expect(tree.state.get(CURRENT)).toBe('releases/new');
    expect(tree.state.has(NEXT)).toBe(false);
  });

  it('creates the link under current.next and renames it over current', async () => {
    const tree = fakeFs({ [CURRENT]: 'releases/old' });
    await switchCurrent(tree.fs, { root: ROOT, release: 'new' });
    expect(tree.ops).toContain(`symlink releases/new ${NEXT}`);
    expect(tree.ops.at(-1)).toBe(`rename ${NEXT} ${CURRENT}`);
    const touchingCurrent = tree.ops.filter((op) => op.endsWith(` ${CURRENT}`) && !op.startsWith('readlink'));
    expect(touchingCurrent, 'only the rename may change current').toEqual([`rename ${NEXT} ${CURRENT}`]);
    expect(tree.currentVanished(), 'current must exist at every moment').toBe(false);
  });

  it('creates current on the first deploy and returns null', async () => {
    const tree = fakeFs({});
    await expect(switchCurrent(tree.fs, { root: ROOT, release: 'first' })).resolves.toBeNull();
    expect(tree.state.get(CURRENT)).toBe('releases/first');
  });

  it('replaces a current.next left behind by a crashed deploy', async () => {
    const tree = fakeFs({ [CURRENT]: 'releases/old', [NEXT]: 'releases/crashed' });
    await switchCurrent(tree.fs, { root: ROOT, release: 'new' });
    expect(tree.state.get(CURRENT)).toBe('releases/new');
    expect(tree.state.has(NEXT)).toBe(false);
    expect(tree.currentVanished()).toBe(false);
  });

  it('leaves current alone and cleans up when the rename fails', async () => {
    const tree = fakeFs({ [CURRENT]: 'releases/old' }, { failRename: true });
    await expect(switchCurrent(tree.fs, { root: ROOT, release: 'new' })).rejects.toThrow('EIO');
    expect(tree.state.get(CURRENT)).toBe('releases/old');
    expect(tree.state.has(NEXT)).toBe(false);
  });

  it.each(['../../etc', 'a/b', '..', '.', '', 'sha;rm -rf'])(
    'rejects the release name %j before touching the file system',
    async (release) => {
      const tree = fakeFs({ [CURRENT]: 'releases/old' });
      await expect(switchCurrent(tree.fs, { root: ROOT, release })).rejects.toThrow();
      expect(tree.ops).toEqual([]);
    },
  );
});
