/**
 * Provided code (not an exercise): the clock and timers your agent loop receives instead of
 * calling Date.now, setTimeout or AbortSignal.timeout directly. Don't change it.
 *
 * Production code passes `realTimers`. Tests pass a `FakeTime`, whose clock only moves when the
 * test advances it, so "the tool hangs for 30 seconds" runs in microseconds and the same way
 * every time.
 */
import { setTimeout as delay } from 'node:timers/promises';

export interface Timers {
  /** Epoch milliseconds. */
  now(): number;
  /** Like AbortSignal.timeout(ms): aborts after `ms` with a DOMException named 'TimeoutError'. */
  timeoutSignal(ms: number): AbortSignal;
  /** Resolves after `ms`. */
  sleep(ms: number): Promise<void>;
}

export const realTimers: Timers = {
  now: () => Date.now(),
  timeoutSignal: (ms) => AbortSignal.timeout(ms),
  sleep: (ms) => delay(ms),
};

export interface FakeTime extends Timers {
  /** Timers waiting to fire. */
  readonly pending: number;
  /** Moves the clock forward by `ms`, firing due timers in order and letting promise callbacks run in between. */
  advance(ms: number): Promise<void>;
  /**
   * Advances the clock from timer to timer until `promise` settles, then returns its result.
   * Throws if the promise can't settle because no timer is pending (something waits forever).
   */
  run<T>(promise: Promise<T>): Promise<T>;
}

interface Timer {
  readonly at: number;
  readonly order: number;
  readonly fire: () => void;
}

/** Lets every queued promise callback run (they all run before the next setImmediate). */
const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

export function createFakeTime(start = 0): FakeTime {
  let now = start;
  let order = 0;
  const timers: Timer[] = [];

  const schedule = (ms: number, fire: () => void) => {
    timers.push({ at: now + Math.max(0, ms), order: order++, fire });
    timers.sort((a, b) => a.at - b.at || a.order - b.order);
  };

  const fireNext = (until: number): boolean => {
    const next = timers[0];
    if (next === undefined || next.at > until) return false;
    timers.shift();
    now = next.at;
    next.fire();
    return true;
  };

  return {
    now: () => now,
    get pending() {
      return timers.length;
    },
    timeoutSignal(ms) {
      const controller = new AbortController();
      schedule(ms, () => {
        controller.abort(new DOMException('The operation was aborted due to timeout', 'TimeoutError'));
      });
      return controller.signal;
    },
    sleep(ms) {
      return new Promise((resolve) => {
        schedule(ms, resolve);
      });
    },
    async advance(ms) {
      const target = now + ms;
      await flush();
      while (fireNext(target)) await flush();
      now = target;
      await flush();
    },
    async run(promise) {
      const state = { settled: false };
      const watched = promise.finally(() => {
        state.settled = true;
      });
      watched.catch(() => undefined); // the caller gets the rejection from the returned promise
      await flush();
      while (!state.settled) {
        if (!fireNext(Number.POSITIVE_INFINITY)) {
          throw new Error('The promise never settles: nothing is pending on the fake clock.');
        }
        await flush();
      }
      return watched;
    },
  };
}
