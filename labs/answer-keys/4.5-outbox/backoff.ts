/** Reference solution for lab 4.5, exercise 4. */

export interface BackoffOptions {
  readonly baseMs: number;
  readonly maxMs: number;
}

export type Random = () => number;

function checkOptions({ baseMs, maxMs }: BackoffOptions): void {
  if (!Number.isInteger(baseMs) || baseMs <= 0)
    throw new RangeError(`baseMs must be a whole number > 0, got ${baseMs}`);
  if (!(maxMs >= baseMs)) throw new RangeError(`maxMs (${maxMs}) must be at least baseMs (${baseMs})`);
}

/** AWS's "Full Jitter": sleep = random_between(0, min(cap, base * 2 ** attempt)). */
export function fullJitter(attempt: number, options: BackoffOptions, random: Random): number {
  if (!Number.isInteger(attempt) || attempt < 0) {
    throw new RangeError(`attempt must be a whole number >= 0, got ${attempt}`);
  }
  checkOptions(options);
  // 2 ** attempt overflows to Infinity for attempt >= 1024; Math.min still returns the cap.
  const ceiling = Math.min(options.maxMs, options.baseMs * 2 ** attempt);
  return Math.floor(random() * ceiling);
}

/** AWS's "Decorrelated Jitter": sleep = min(cap, random_between(base, sleep * 3)). */
export function decorrelatedJitter(previousMs: number, options: BackoffOptions, random: Random): number {
  if (!Number.isFinite(previousMs) || previousMs < 0) {
    throw new RangeError(`previousMs must be a finite number >= 0, got ${previousMs}`);
  }
  checkOptions(options);
  const previous = Math.max(previousMs, options.baseMs);
  const next = Math.floor(options.baseMs + random() * (3 * previous - options.baseMs));
  return Math.min(options.maxMs, next);
}
