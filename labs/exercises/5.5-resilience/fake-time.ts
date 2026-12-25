/**
 * Provided code (not an exercise): the clock and timers your code receives instead of calling
 * Date.now, setTimeout or AbortSignal.timeout directly. Don't change it.
 *
 * Production code passes `realTimers`. Tests pass a `FakeTime`, whose clock only moves when the
 * test advances it, so "FakePay hangs for 30 seconds" runs in microseconds and the same way every
 * time.
 */
export interface Clock {
  /** Milliseconds, like Date.now(). */
  now(): number;
}

export interface Timers {
  /** Like AbortSignal.timeout(ms): aborts after `ms` with a DOMException named 'TimeoutError'. */
  timeoutSignal(ms: number): AbortSignal;
  /**
   * Resolves after `ms`. If `signal` aborts first, the timer is cancelled and the promise rejects
   * at once with the signal's reason (wrapped in an Error if the reason isn't one).
   */
  sleep(ms: number, signal?: AbortSignal): Promise<void>;
}

/** The abort reason as an Error, so it can be thrown and used to reject promises. */
export function abortReason(signal: AbortSignal): Error {
  const reason: unknown = signal.reason;
  return reason instanceof Error ? reason : new Error(String(reason), { cause: reason });
}

export const realTimers: Clock & Timers = {
  now: () => Date.now(),
  timeoutSignal: (ms) => AbortSignal.timeout(ms),
  sleep: (ms, signal) =>
    new Promise<void>((resolve, reject) => {
      if (signal?.aborted === true) {
        reject(abortReason(signal));
        return;
      }
      const onAbort = () => {
        clearTimeout(timer);
        if (signal !== undefined) reject(abortReason(signal));
      };
      const timer = setTimeout(() => {
        signal?.removeEventListener('abort', onAbort);
        resolve();
      }, ms);
      signal?.addEventListener('abort', onAbort, { once: true });
    }),
};

export interface FakeTime extends Clock, Timers {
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

  /** Schedules `fire` after `ms` and returns a function that cancels it. */
  const schedule = (ms: number, fire: () => void): (() => void) => {
    const timer: Timer = { at: now + Math.max(0, ms), order: order++, fire };
    timers.push(timer);
    timers.sort((a, b) => a.at - b.at || a.order - b.order);
    return () => {
      const index = timers.indexOf(timer);
      if (index >= 0) timers.splice(index, 1);
    };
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
          cancel();
          if (signal !== undefined) reject(abortReason(signal));
        };
        const cancel = schedule(ms, () => {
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
