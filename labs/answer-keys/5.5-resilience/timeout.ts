/** Reference solution for lab 5.5, exercise 1. */
import type { Timers } from '../../exercises/5.5-resilience/fake-time.ts';

export interface TimeoutOptions {
  readonly timeoutMs: number;
  readonly signal?: AbortSignal;
}

const ABORTED = Symbol('aborted');

export async function withTimeout<T>(
  timers: Timers,
  fn: (signal: AbortSignal) => Promise<T>,
  options: TimeoutOptions,
): Promise<T> {
  const { timeoutMs, signal: caller } = options;
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new RangeError(`timeoutMs must be a positive number, got ${timeoutMs}`);
  }
  // Already cancelled: don't start work nobody is waiting for.
  if (caller?.aborted === true) throw caller.reason;

  // One signal for both reasons to stop. AbortSignal.any keeps the reason of whichever source
  // aborted first, so the error says why: TimeoutError at our deadline, or the caller's reason.
  const deadline = timers.timeoutSignal(timeoutMs);
  const signal = caller === undefined ? deadline : AbortSignal.any([caller, deadline]);

  let onAbort = (): void => undefined;
  const aborted = new Promise<typeof ABORTED>((resolve) => {
    onAbort = () => {
      resolve(ABORTED);
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
  try {
    // Race the work against the signal: fn may ignore the signal, and we must not wait for it.
    // Calling fn inside the try turns a synchronous throw into a rejection of this async function.
    const outcome = await Promise.race([fn(signal), aborted]);
    if (outcome === ABORTED) throw signal.reason;
    return outcome;
  } finally {
    signal.removeEventListener('abort', onAbort);
  }
}
