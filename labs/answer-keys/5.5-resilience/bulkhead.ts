/** Reference solution for lab 5.5, exercise 4. */
import { BulkheadFullError } from '../../exercises/5.5-resilience/errors.ts';

export interface BulkheadOptions {
  readonly maxConcurrent: number;
  readonly maxQueue: number;
}

export interface Bulkhead {
  execute<T>(fn: () => Promise<T>, signal?: AbortSignal): Promise<T>;
  readonly active: number;
  readonly queued: number;
}

interface Waiter {
  /** Hands this waiter a slot that's already counted in `active`. */
  readonly admit: () => void;
}

export function createBulkhead(options: BulkheadOptions): Bulkhead {
  const { maxConcurrent, maxQueue } = options;
  if (!Number.isInteger(maxConcurrent) || maxConcurrent < 1) {
    throw new RangeError(`maxConcurrent must be an integer >= 1, got ${maxConcurrent}`);
  }
  if (!Number.isInteger(maxQueue) || maxQueue < 0)
    throw new RangeError(`maxQueue must be an integer >= 0, got ${maxQueue}`);

  let active = 0;
  const queue: Waiter[] = [];

  /** Waits in the queue. Resolves true with a slot, or false if the signal aborted first. */
  function waitForSlot(signal: AbortSignal | undefined): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      const onAbort = () => {
        const index = queue.indexOf(waiter);
        if (index >= 0) queue.splice(index, 1);
        resolve(false);
      };
      const waiter: Waiter = {
        admit: () => {
          signal?.removeEventListener('abort', onAbort);
          resolve(true);
        },
      };
      queue.push(waiter);
      signal?.addEventListener('abort', onAbort, { once: true });
    });
  }

  function release(): void {
    const next = queue.shift();
    // Pass the slot straight to the oldest waiter, so a newcomer can't take it in between.
    if (next === undefined) active -= 1;
    else next.admit();
  }

  return {
    get active() {
      return active;
    },
    get queued() {
      return queue.length;
    },
    async execute<T>(fn: () => Promise<T>, signal?: AbortSignal): Promise<T> {
      if (signal?.aborted === true) throw signal.reason;
      if (active < maxConcurrent) {
        active += 1;
      } else {
        // Reject fast: a caller that waits behind a full queue only adds latency.
        if (queue.length >= maxQueue) throw new BulkheadFullError(maxConcurrent, maxQueue);
        if (!(await waitForSlot(signal))) throw signal?.reason;
      }
      try {
        return await fn();
      } finally {
        release();
      }
    },
  };
}
