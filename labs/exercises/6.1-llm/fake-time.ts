/**
 * Provided code (not an exercise): the clock and timers your client receives instead of calling
 * Date.now(), setTimeout or AbortSignal.timeout directly. Don't change it.
 *
 * Production code passes `realTimers`. Tests pass a `FakeTime`, whose clock only moves when the
 * test advances it, so "the provider hangs for 30 seconds" runs in microseconds and the same way
 * every time.
 */
import { setTimeout as delay } from 'node:timers/promises';

export interface Timers {
  /** Milliseconds since the Unix epoch, like Date.now(). */
  now(): number;
  /** Like AbortSignal.timeout(ms): aborts after `ms` with a DOMException named 'TimeoutError'. */
  timeoutSignal(ms: number): AbortSignal;
  /** Resolves after `ms`. Rejects with `signal.reason` as soon as `signal` aborts. */
  sleep(ms: number, signal?: AbortSignal): Promise<void>;
}

/** The abort reason as an Error (it always is one unless someone aborts with a plain value). */
export function abortReason(signal: AbortSignal): Error {
  const reason: unknown = signal.reason;
  return reason instanceof Error ? reason : new Error(String(reason));
}

export const realTimers: Timers = {
  now: () => Date.now(),
  timeoutSignal: (ms) => AbortSignal.timeout(ms),
  async sleep(ms, signal) {
    try {
      await delay(ms, undefined, signal === undefined ? undefined : { signal });
    } catch (error) {
      if (signal?.aborted === true) throw abortReason(signal);
      throw error;
    }
  },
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

/** The fake clock starts at the program's usual test time. */
export const START = Date.parse('2030-01-15T09:00:00.000Z');

interface Timer {
  readonly id: number;
  readonly at: number;
  readonly fire: () => void;
}

/** Lets every queued promise callback run (they all run before the next setImmediate). */
const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

export function createFakeTime(start = START): FakeTime {
  let now = start;
  let nextId = 0;
  let timers: Timer[] = [];

  const schedule = (ms: number, fire: () => void): number => {
    const id = nextId++;
    timers.push({ id, at: now + Math.max(0, ms), fire });
    timers.sort((a, b) => a.at - b.at || a.id - b.id);
    return id;
  };

  const cancel = (id: number) => {
    timers = timers.filter((timer) => timer.id !== id);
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
    sleep(ms, signal) {
      return new Promise<void>((resolve, reject) => {
        if (signal?.aborted === true) {
          reject(abortReason(signal));
          return;
        }
        const onAbort = () => {
          cancel(id);
          if (signal !== undefined) reject(abortReason(signal));
        };
        const id = schedule(ms, () => {
          signal?.removeEventListener('abort', onAbort);
          resolve();
        });
        signal?.addEventListener('abort', onAbort, { once: true });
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
