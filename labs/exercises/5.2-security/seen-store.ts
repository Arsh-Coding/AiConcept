/**
 * Provided code (not an exercise): a store of keys already seen, with expiry. Don't change it.
 *
 * In the shop this is one Valkey command, `SET <key> 1 NX PXAT <expiresAtMs>`: it sets the key
 * only if it's absent, atomically, so two copies of a request arriving at the same moment can't
 * both get `true`. The in-memory version below is atomic too, because nothing awaits between the
 * check and the write.
 */

export interface SeenStore {
  /** Records `key` until `expiresAtMs`. Resolves false if the key was already recorded and hasn't expired. */
  markSeen(key: string, expiresAtMs: number): Promise<boolean>;
}

export interface MemorySeenStore extends SeenStore {
  /** Keys that haven't expired. */
  size(): number;
}

export function createMemorySeenStore(now: () => number): MemorySeenStore {
  const expiries = new Map<string, number>();
  const purge = () => {
    for (const [key, expiresAt] of expiries) if (expiresAt <= now()) expiries.delete(key);
  };
  return {
    markSeen(key, expiresAtMs) {
      purge();
      if (expiries.has(key)) return Promise.resolve(false);
      expiries.set(key, expiresAtMs);
      return Promise.resolve(true);
    },
    size() {
      purge();
      return expiries.size;
    },
  };
}
