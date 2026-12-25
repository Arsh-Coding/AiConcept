/**
 * Provided code (not an exercise): makes race conditions happen on purpose in tests.
 *
 * Two transactions call `barrier.wait()` at the same point (for example, right after reading).
 * Neither continues until both have arrived, so they always interleave the dangerous way.
 * If only one arrives within `timeoutMs` (because the other is blocked on a lock, which is often
 * what a correct implementation does), it continues alone instead of hanging forever.
 */
export interface Barrier {
  wait(): Promise<void>;
}

export function createBarrier(parties: number, timeoutMs: number): Barrier {
  let arrived = 0;
  let release: () => void = () => undefined;
  const opened = new Promise<void>((resolve) => {
    release = resolve;
  });
  return {
    async wait() {
      arrived += 1;
      if (arrived >= parties) release();
      let timer: NodeJS.Timeout | undefined;
      await Promise.race([
        opened,
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, timeoutMs);
        }),
      ]);
      clearTimeout(timer);
    },
  };
}

export const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
