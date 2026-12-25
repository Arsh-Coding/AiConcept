import { describe, expect, it } from 'vitest';
import { createRetryBudget, parseRetryAfter, retry } from '#impl/5.5-resilience/retry.ts';
import { createFakeTime, type FakeTime } from './fake-time.ts';

/** Returns what `fn` throws. A stub's "Not implemented yet" error fails the test instead of passing it. */
function thrown(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('Not implemented yet')) throw error;
    return error;
  }
  throw new Error('Expected an error, but nothing was thrown');
}

/** Watches a promise without awaiting it, so a test can check whether it settled yet. */
function track<T>(promise: Promise<T>) {
  const state: { settled: boolean; error?: unknown } = { settled: false };
  void promise.then(
    () => {
      state.settled = true;
    },
    (error: unknown) => {
      state.settled = true;
      state.error = error;
    },
  );
  return state;
}

class HttpError extends Error {
  readonly status: number;
  readonly retryAfterMs: number | undefined;

  constructor(status: number, retryAfterMs?: number) {
    super(`FakePay answered ${status}`);
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }
}

const RETRYABLE = new Set([429, 502, 503, 504]);
const isRetryable = (error: unknown) => error instanceof HttpError && RETRYABLE.has(error.status);
const retryAfterMs = (error: unknown) => (error instanceof HttpError ? error.retryAfterMs : undefined);
const OPTIONS = { maxAttempts: 3, baseDelayMs: 100, maxDelayMs: 1_000, isRetryable, retryAfterMs };

const always = (value: number) => () => value;
function sequence(...values: number[]) {
  let next = 0;
  return () => values[next++ % values.length] ?? 0;
}

/** A dependency that fails with `failures`, in order, then answers 'ok'. Records each attempt and its time. */
function dependency(time: FakeTime, failures: readonly Error[]) {
  const attempts: { attempt: number; at: number }[] = [];
  const call = (attempt: number): Promise<string> => {
    attempts.push({ attempt, at: time.now() });
    const failure = failures[attempts.length - 1];
    return failure === undefined ? Promise.resolve('ok') : Promise.reject(failure);
  };
  return { call, attempts };
}

describe('2. retry', () => {
  it('returns the first success without waiting', async () => {
    const time = createFakeTime();
    const fakePay = dependency(time, []);
    const deps = { timers: time, random: always(0.5) };
    await expect(time.run(retry(deps, fakePay.call, OPTIONS))).resolves.toBe('ok');
    expect(fakePay.attempts).toEqual([{ attempt: 1, at: 0 }]);
  });

  it('retries retryable errors after full-jitter delays until one succeeds', async () => {
    const time = createFakeTime();
    const fakePay = dependency(time, [new HttpError(503), new HttpError(503)]);
    const deps = { timers: time, random: always(0.5) };
    await expect(time.run(retry(deps, fakePay.call, OPTIONS))).resolves.toBe('ok');
    // Half of 100 ms before the first retry, half of 200 ms before the second.
    expect(fakePay.attempts).toEqual([
      { attempt: 1, at: 0 },
      { attempt: 2, at: 50 },
      { attempt: 3, at: 150 },
    ]);
  });

  it('caps the delay at maxDelayMs', async () => {
    const time = createFakeTime();
    const fakePay = dependency(
      time,
      Array.from({ length: 5 }, () => new HttpError(503)),
    );
    const deps = { timers: time, random: always(0.5) };
    const options = { ...OPTIONS, maxAttempts: 6, maxDelayMs: 300 };
    await expect(time.run(retry(deps, fakePay.call, options))).resolves.toBe('ok');
    // Windows of 100, 200, then 300 ms (capped) three times: waits of 50, 100, 150, 150, 150.
    expect(fakePay.attempts.map(({ at }) => at)).toEqual([0, 50, 150, 300, 450, 600]);
  });

  it('uses the random source for the whole window, from 0 up', async () => {
    const time = createFakeTime();
    const fakePay = dependency(time, [new HttpError(502), new HttpError(504)]);
    const deps = { timers: time, random: sequence(0, 0.75) };
    await expect(time.run(retry(deps, fakePay.call, OPTIONS))).resolves.toBe('ok');
    expect(fakePay.attempts.map(({ at }) => at)).toEqual([0, 0, 150]);
  });

  it('rethrows an error that is not retryable at once', async () => {
    const time = createFakeTime();
    const declined = new HttpError(402);
    const fakePay = dependency(time, [declined]);
    const deps = { timers: time, random: always(0.5) };
    await expect(time.run(retry(deps, fakePay.call, OPTIONS))).rejects.toBe(declined);
    expect(fakePay.attempts).toEqual([{ attempt: 1, at: 0 }]);
  });

  it('rethrows the last error after maxAttempts', async () => {
    const time = createFakeTime();
    const errors = [new HttpError(503), new HttpError(502), new HttpError(504)];
    const fakePay = dependency(time, errors);
    const deps = { timers: time, random: always(0.5) };
    await expect(time.run(retry(deps, fakePay.call, OPTIONS))).rejects.toBe(errors[2]);
    expect(fakePay.attempts).toHaveLength(3);
  });

  it('waits at least as long as Retry-After asks', async () => {
    const time = createFakeTime();
    const fakePay = dependency(time, [new HttpError(503, 2_000), new HttpError(429, 10)]);
    const deps = { timers: time, random: always(0.5) };
    const options = { ...OPTIONS, maxDelayMs: 5_000 };
    await expect(time.run(retry(deps, fakePay.call, options))).resolves.toBe('ok');
    // 2,000 ms as asked (more than the 50 ms jitter), then the 100 ms jitter (more than the 10 ms asked).
    expect(fakePay.attempts.map(({ at }) => at)).toEqual([0, 2_000, 2_100]);
  });

  it('gives up at once when Retry-After asks for longer than maxDelayMs', async () => {
    const time = createFakeTime();
    const busy = new HttpError(503, 60_000);
    const fakePay = dependency(time, [busy]);
    const deps = { timers: time, random: always(0.5) };
    await expect(time.run(retry(deps, fakePay.call, OPTIONS))).rejects.toBe(busy);
    expect(fakePay.attempts).toHaveLength(1);
    expect(time.now()).toBe(0);
  });

  it('stops waiting as soon as the caller aborts', async () => {
    const time = createFakeTime();
    const fakePay = dependency(time, [new HttpError(503), new HttpError(503), new HttpError(503)]);
    const deps = { timers: time, random: always(0.5) };
    const request = new AbortController();
    const options = { ...OPTIONS, baseDelayMs: 1_000, signal: request.signal };
    const call = track(retry(deps, fakePay.call, options)); // waits 500 ms after the first failure
    await time.advance(200);
    const reason = new Error('Request deadline passed');
    request.abort(reason);
    await time.advance(0);
    expect(call.settled).toBe(true);
    expect(call.error).toBe(reason);
    await time.advance(10_000);
    expect(fakePay.attempts, 'no attempt after the abort').toHaveLength(1);
  });

  it('does not call fn when the signal has already aborted', async () => {
    const time = createFakeTime();
    const fakePay = dependency(time, []);
    const deps = { timers: time, random: always(0.5) };
    const request = new AbortController();
    const reason = new Error('Request deadline passed');
    request.abort(reason);
    await expect(retry(deps, fakePay.call, { ...OPTIONS, signal: request.signal })).rejects.toBe(reason);
    expect(fakePay.attempts).toHaveLength(0);
  });

  it('rejects with RangeError for invalid options', async () => {
    const time = createFakeTime();
    const fakePay = dependency(time, []);
    const deps = { timers: time, random: always(0.5) };
    const invalid = [
      { ...OPTIONS, maxAttempts: 0 },
      { ...OPTIONS, maxAttempts: 2.5 },
      { ...OPTIONS, baseDelayMs: -1 },
      { ...OPTIONS, baseDelayMs: 500, maxDelayMs: 100 },
      { ...OPTIONS, maxDelayMs: Number.NaN },
    ];
    for (const options of invalid) {
      await expect(retry(deps, fakePay.call, options), JSON.stringify(options)).rejects.toBeInstanceOf(
        RangeError,
      );
    }
    expect(fakePay.attempts).toHaveLength(0);
  });
});

describe('2. retry budget', () => {
  it('allows retries up to the percentage of recent requests', () => {
    const time = createFakeTime();
    const budget = createRetryBudget(time, { percent: 10, minRetries: 0, windowMs: 10_000 });
    for (let i = 0; i < 50; i += 1) budget.recordRequest();
    const granted = Array.from({ length: 6 }, () => budget.tryAcquireRetry());
    expect(granted).toEqual([true, true, true, true, true, false]);
  });

  it('always allows minRetries, even without traffic', () => {
    const time = createFakeTime();
    const budget = createRetryBudget(time, { percent: 10, minRetries: 2, windowMs: 10_000 });
    expect([budget.tryAcquireRetry(), budget.tryAcquireRetry(), budget.tryAcquireRetry()]).toEqual([
      true,
      true,
      false,
    ]);
  });

  it('forgets requests and retries once they are windowMs old', async () => {
    const time = createFakeTime();
    const budget = createRetryBudget(time, { percent: 10, minRetries: 0, windowMs: 1_000 });
    for (let i = 0; i < 10; i += 1) budget.recordRequest();
    expect(budget.tryAcquireRetry()).toBe(true);
    expect(budget.tryAcquireRetry()).toBe(false);
    await time.advance(999);
    expect(budget.tryAcquireRetry(), 'the retry at 0 still counts at 999').toBe(false);
    await time.advance(1);
    expect(budget.tryAcquireRetry(), 'the 10 requests at 0 no longer count at 1,000').toBe(false);
    for (let i = 0; i < 10; i += 1) budget.recordRequest();
    expect(budget.tryAcquireRetry(), 'the retry at 0 no longer counts either').toBe(true);
  });

  it('throws RangeError for invalid options', () => {
    const time = createFakeTime();
    const valid = { percent: 10, minRetries: 3, windowMs: 10_000 };
    for (const options of [
      { ...valid, percent: -1 },
      { ...valid, percent: 101 },
      { ...valid, percent: Number.NaN },
      { ...valid, minRetries: -1 },
      { ...valid, minRetries: 1.5 },
      { ...valid, windowMs: 0 },
    ]) {
      expect(
        thrown(() => createRetryBudget(time, options)),
        JSON.stringify(options),
      ).toBeInstanceOf(RangeError);
    }
  });

  it('caps the extra load when every call fails', async () => {
    const time = createFakeTime();
    const budget = createRetryBudget(time, { percent: 10, minRetries: 0, windowMs: 10_000 });
    let calls = 0;
    const down = () => {
      calls += 1;
      return Promise.reject(new HttpError(503));
    };
    const deps = { timers: time, random: always(0.5) };
    const results = await time.run(
      Promise.allSettled(Array.from({ length: 20 }, () => retry(deps, down, { ...OPTIONS, budget }))),
    );
    expect(results.every((result) => result.status === 'rejected')).toBe(true);
    expect(calls, '20 first attempts and 10% of 20 retries').toBe(22);
  });

  it('without a budget, the same outage triples the load', async () => {
    const time = createFakeTime();
    let calls = 0;
    const down = () => {
      calls += 1;
      return Promise.reject(new HttpError(503));
    };
    const deps = { timers: time, random: always(0.5) };
    await time.run(Promise.allSettled(Array.from({ length: 20 }, () => retry(deps, down, OPTIONS))));
    expect(calls).toBe(60);
  });

  it('still lets a quiet service retry, thanks to minRetries', async () => {
    const time = createFakeTime();
    const budget = createRetryBudget(time, { percent: 10, minRetries: 3, windowMs: 10_000 });
    let calls = 0;
    const down = () => {
      calls += 1;
      return Promise.reject(new HttpError(503));
    };
    const deps = { timers: time, random: always(0.5) };
    await expect(time.run(retry(deps, down, { ...OPTIONS, maxAttempts: 10, budget }))).rejects.toBeInstanceOf(
      HttpError,
    );
    expect(calls, 'the first attempt and minRetries retries').toBe(4);
  });
});

describe('2. parsing Retry-After', () => {
  const NOW = Date.parse('Fri, 31 Dec 1999 23:59:00 GMT');

  it('reads delay-seconds', () => {
    expect(parseRetryAfter('120', NOW)).toBe(120_000);
    expect(parseRetryAfter('0', NOW)).toBe(0);
    expect(parseRetryAfter(' 5 ', NOW)).toBe(5_000);
  });

  it('reads an HTTP date as the time left until then', () => {
    expect(parseRetryAfter('Fri, 31 Dec 1999 23:59:59 GMT', NOW)).toBe(59_000);
    expect(parseRetryAfter('Fri, 31 Dec 1999 23:58:00 GMT', NOW), 'a date in the past').toBe(0);
  });

  it('gives undefined for anything else', () => {
    for (const header of [undefined, '', '1.5', '-1', 'soon', '120 seconds', '1999-12-31T23:59:59Z']) {
      expect(parseRetryAfter(header, NOW), String(header)).toBeUndefined();
    }
  });
});
