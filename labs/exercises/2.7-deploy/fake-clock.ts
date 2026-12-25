/**
 * Provided code (not an exercise): a fake clock for code that sleeps. Don't change it.
 *
 * `sleep(ms)` returns a promise that resolves only when the test moves time forward, so a test can
 * run a 30-second health check in milliseconds and know exactly when each probe started. Code under
 * test must take time from `now()` and wait with `sleep()`; a real `setTimeout` would never fire
 * on this clock's schedule.
 */
export interface FakeClock {
  readonly now: () => number;
  readonly sleep: (ms: number) => Promise<void>;
  /** Moves time forward by `ms`, waking each sleeper in order and letting its code run. */
  readonly advance: (ms: number) => Promise<void>;
  /** Wakes the next sleeper, again and again, until `promise` settles. Returns its result. */
  readonly run: <T>(promise: Promise<T>) => Promise<T>;
}

interface Sleeper {
  readonly at: number;
  readonly order: number;
  readonly wake: () => void;
}

/** One macrotask turn: every queued promise callback runs before it ends. */
const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

export function createFakeClock(start = 0): FakeClock {
  let now = start;
  let order = 0;
  const sleepers: Sleeper[] = [];

  const earliest = (): Sleeper | undefined =>
    sleepers.reduce<Sleeper | undefined>(
      (best, sleeper) =>
        best === undefined || sleeper.at < best.at || (sleeper.at === best.at && sleeper.order < best.order)
          ? sleeper
          : best,
      undefined,
    );

  async function moveTo(target: number): Promise<void> {
    await flush();
    for (let next = earliest(); next !== undefined && next.at <= target; next = earliest()) {
      sleepers.splice(sleepers.indexOf(next), 1);
      now = Math.max(now, next.at);
      next.wake();
      await flush();
    }
    now = Math.max(now, target);
  }

  async function run<T>(promise: Promise<T>): Promise<T> {
    const state = { settled: false };
    const watched = promise.finally(() => {
      state.settled = true;
    });
    watched.catch(() => undefined); // the caller handles the rejection; don't report it twice
    await flush();
    for (let steps = 0; !state.settled; steps += 1) {
      const next = earliest();
      if (next === undefined) {
        throw new Error('Still waiting, but nothing is sleeping: is a promise waiting without a timeout?');
      }
      if (steps > 100_000) throw new Error('Gave up after 100,000 sleeps: does the code ever stop?');
      await moveTo(next.at);
    }
    return watched;
  }

  return {
    now: () => now,
    sleep: (ms) =>
      new Promise<void>((resolve) => {
        sleepers.push({ at: now + Math.max(0, ms), order: order++, wake: resolve });
      }),
    advance: (ms) => moveTo(now + ms),
    run,
  };
}
