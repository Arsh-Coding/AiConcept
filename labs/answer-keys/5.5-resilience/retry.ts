/** Reference solution for lab 5.5, exercise 2. */
import type { Clock, Timers } from '../../exercises/5.5-resilience/fake-time.ts';

export interface RetryBudgetOptions {
  readonly percent: number;
  readonly minRetries: number;
  readonly windowMs: number;
}

export interface RetryBudget {
  recordRequest(): void;
  tryAcquireRetry(): boolean;
}

export interface RetryDeps {
  readonly timers: Timers;
  readonly random: () => number;
}

export interface RetryOptions {
  readonly maxAttempts: number;
  readonly baseDelayMs: number;
  readonly maxDelayMs: number;
  readonly isRetryable: (error: unknown) => boolean;
  readonly retryAfterMs?: (error: unknown) => number | undefined;
  readonly budget?: RetryBudget;
  readonly signal?: AbortSignal;
}

export function createRetryBudget(clock: Clock, options: RetryBudgetOptions): RetryBudget {
  const { percent, minRetries, windowMs } = options;
  if (!(percent >= 0 && percent <= 100))
    throw new RangeError(`percent must be from 0 to 100, got ${percent}`);
  if (!Number.isInteger(minRetries) || minRetries < 0) {
    throw new RangeError(`minRetries must be an integer >= 0, got ${minRetries}`);
  }
  if (!Number.isFinite(windowMs) || windowMs <= 0)
    throw new RangeError(`windowMs must be > 0, got ${windowMs}`);

  // Timestamps in the order they happened, so expired ones are always at the front.
  const requests: number[] = [];
  const retries: number[] = [];
  const expire = (times: number[], now: number) => {
    for (let first = times[0]; first !== undefined && now - first >= windowMs; first = times[0])
      times.shift();
  };

  return {
    recordRequest() {
      const now = clock.now();
      expire(requests, now);
      requests.push(now);
    },
    tryAcquireRetry() {
      const now = clock.now();
      expire(requests, now);
      expire(retries, now);
      // Multiply before dividing so 10% of 50 is exactly 5.
      const allowed = minRetries + Math.floor((requests.length * percent) / 100);
      if (retries.length >= allowed) return false;
      retries.push(now);
      return true;
    },
  };
}

function validate(options: RetryOptions): void {
  const { maxAttempts, baseDelayMs, maxDelayMs } = options;
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1) {
    throw new RangeError(`maxAttempts must be an integer >= 1, got ${maxAttempts}`);
  }
  if (
    !Number.isFinite(baseDelayMs) ||
    !Number.isFinite(maxDelayMs) ||
    baseDelayMs < 0 ||
    maxDelayMs < baseDelayMs
  ) {
    throw new RangeError(`Need 0 <= baseDelayMs <= maxDelayMs, got ${baseDelayMs} and ${maxDelayMs}`);
  }
}

export async function retry<T>(
  deps: RetryDeps,
  fn: (attempt: number) => Promise<T>,
  options: RetryOptions,
): Promise<T> {
  validate(options);
  const { signal, budget } = options;
  budget?.recordRequest();
  for (let attempt = 1; ; attempt += 1) {
    if (signal?.aborted === true) throw signal.reason;
    try {
      return await fn(attempt);
    } catch (error) {
      if (attempt >= options.maxAttempts || !options.isRetryable(error)) throw error;
      // Full jitter: anywhere from 0 to the capped exponential delay (lab 4.5's fullJitter).
      const ceiling = Math.min(options.maxDelayMs, options.baseDelayMs * 2 ** (attempt - 1));
      const jittered = deps.random() * ceiling;
      const asked = options.retryAfterMs?.(error);
      // The server said "not before then". If then is too far away, fail now and let the caller
      // decide, instead of holding the request until its own deadline fires.
      if (asked !== undefined && asked > options.maxDelayMs) throw error;
      // Ask the budget last: a retry we wouldn't make anyway shouldn't use it up.
      if (budget !== undefined && !budget.tryAcquireRetry()) throw error;
      await deps.timers.sleep(Math.max(jittered, asked ?? 0), signal);
    }
  }
}

const IMF_FIXDATE =
  /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{4} \d{2}:\d{2}:\d{2} GMT$/;

export function parseRetryAfter(header: string | undefined, nowMs: number): number | undefined {
  if (header === undefined) return undefined;
  const value = header.trim();
  if (/^\d+$/.test(value)) return Number(value) * 1000;
  if (!IMF_FIXDATE.test(value)) return undefined; // Date.parse alone accepts far too much ("1.5" is a date to V8)
  const at = Date.parse(value);
  return Number.isNaN(at) ? undefined : Math.max(0, at - nowMs);
}
