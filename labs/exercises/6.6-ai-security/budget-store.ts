/**
 * Provided code (not an exercise): the store behind your token budgets. Don't change it.
 *
 * In the project this is a PostgreSQL row with a version column
 * (`UPDATE budgets SET state = $1, version = version + 1 WHERE key = $2 AND version = $3`) or a
 * Valkey key updated with WATCH/MULTI. Here it lives in memory. Every method awaits before
 * touching the data, like a network call, so concurrent calls interleave the way they do in
 * production; each method is still atomic on its own.
 */
export interface VersionedValue {
  readonly value: string;
  readonly version: number;
}

export interface VersionedStore {
  get(key: string): Promise<VersionedValue | undefined>;
  /**
   * Writes `value` only if the key's version is still `expectedVersion` (`undefined`: the key
   * must not exist yet), and bumps the version. False when another writer got there first.
   */
  compareAndSet(key: string, expectedVersion: number | undefined, value: string): Promise<boolean>;
}

export interface MemoryVersionedStore extends VersionedStore {
  /** For tests: successful writes so far. */
  readonly writes: number;
  /** For tests: compareAndSet calls that lost to another writer. */
  readonly conflicts: number;
  keys(): string[];
}

export function createMemoryVersionedStore(): MemoryVersionedStore {
  const entries = new Map<string, VersionedValue>();
  let writes = 0;
  let conflicts = 0;
  const io = () => Promise.resolve();

  return {
    async get(key) {
      await io();
      return entries.get(key);
    },
    async compareAndSet(key, expectedVersion, value) {
      await io();
      const current = entries.get(key);
      if (current?.version !== expectedVersion) {
        conflicts += 1;
        return false;
      }
      entries.set(key, { value, version: (current?.version ?? 0) + 1 });
      writes += 1;
      return true;
    },
    get writes() {
      return writes;
    },
    get conflicts() {
      return conflicts;
    },
    keys() {
      return [...entries.keys()].sort();
    },
  };
}
