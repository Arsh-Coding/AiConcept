/**
 * Provided code (not an exercise): the key-value store behind your idempotency handler. Don't change it.
 *
 * In the project this is Redis (`SET key value NX PX ttl`) or a PostgreSQL table
 * (`INSERT ... ON CONFLICT DO NOTHING`). Here it lives in memory with an injected clock, so the
 * tests decide when keys expire. Every method awaits once before touching the data, like a network
 * call would, so concurrent calls interleave; each method is still atomic on its own.
 */
export interface IdempotencyStore {
  /** Stores `value` under `key` for `ttlMs` only if the key is absent or expired. True if it stored. */
  setIfAbsent(key: string, value: string, ttlMs: number): Promise<boolean>;
  /** The value, or undefined if the key is absent or expired. */
  get(key: string): Promise<string | undefined>;
  /** Stores `value` under `key` for `ttlMs`, replacing any current value. */
  set(key: string, value: string, ttlMs: number): Promise<void>;
  delete(key: string): Promise<void>;
}

export interface MemoryStore extends IdempotencyStore {
  /** For tests: the keys that exist and haven't expired. */
  keys(): string[];
}

export function createMemoryStore(now: () => number): MemoryStore {
  const entries = new Map<string, { value: string; expiresAt: number }>();
  const live = (key: string) => {
    const entry = entries.get(key);
    if (entry === undefined) return undefined;
    if (entry.expiresAt <= now()) {
      entries.delete(key);
      return undefined;
    }
    return entry;
  };
  const io = () => Promise.resolve();

  return {
    async setIfAbsent(key, value, ttlMs) {
      await io();
      if (live(key) !== undefined) return false;
      entries.set(key, { value, expiresAt: now() + ttlMs });
      return true;
    },
    async get(key) {
      await io();
      return live(key)?.value;
    },
    async set(key, value, ttlMs) {
      await io();
      entries.set(key, { value, expiresAt: now() + ttlMs });
    },
    async delete(key) {
      await io();
      entries.delete(key);
    },
    keys() {
      return [...entries.keys()].filter((key) => live(key) !== undefined);
    },
  };
}
