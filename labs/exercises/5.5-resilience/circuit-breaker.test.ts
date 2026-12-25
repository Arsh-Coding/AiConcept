import { describe, expect, it } from 'vitest';
import {
  createCircuitBreaker,
  type BreakerOptions,
  type CircuitBreaker,
  type StateChange,
} from '#impl/5.5-resilience/circuit-breaker.ts';
import { CircuitOpenError } from './errors.ts';
import { createFakeTime } from './fake-time.ts';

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

class DeclinedError extends Error {}

const OPTIONS: BreakerOptions = {
  windowSize: 10,
  minimumCalls: 4,
  failureRateThreshold: 50,
  openMs: 10_000,
  halfOpenCalls: 2,
};

const ok = () => Promise.resolve('ok');
const down = () => Promise.reject(new Error('FakePay is down'));

/** Runs one call and describes how it ended: 'ok', 'failed' (fn's error) or 'rejected' (by the breaker). */
async function outcome(breaker: CircuitBreaker, fn: () => Promise<string>): Promise<string> {
  try {
    await breaker.execute(fn);
    return 'ok';
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('Not implemented yet')) throw error;
    return error instanceof CircuitOpenError ? 'rejected' : 'failed';
  }
}

/** Runs calls one after another: S succeeds, F fails. */
async function run(breaker: CircuitBreaker, pattern: string): Promise<string[]> {
  const results: string[] = [];
  for (const step of pattern) results.push(await outcome(breaker, step === 'S' ? ok : down));
  return results;
}

function setup(options: Partial<BreakerOptions> = {}) {
  const time = createFakeTime();
  const breaker = createCircuitBreaker(time, { ...OPTIONS, ...options });
  const changes: StateChange[] = [];
  breaker.onStateChange((change) => changes.push(change));
  return { time, breaker, changes };
}

describe('3. circuit breaker: closed', () => {
  it('passes values and errors through unchanged', async () => {
    const { breaker } = setup();
    await expect(breaker.execute(() => Promise.resolve(42))).resolves.toBe(42);
    const failure = new Error('timeout');
    await expect(breaker.execute(() => Promise.reject(failure))).rejects.toBe(failure);
    const bug = new Error('thrown synchronously');
    const call = breaker.execute(() => {
      throw bug;
    });
    await expect(call).rejects.toBe(bug);
    expect(breaker.state).toBe('closed');
  });

  it('stays closed until the window holds minimumCalls outcomes', async () => {
    const { breaker } = setup({ minimumCalls: 5 });
    expect(await run(breaker, 'FFFF')).toEqual(['failed', 'failed', 'failed', 'failed']);
    expect(breaker.state, '4 failures out of 4, but fewer than 5 calls').toBe('closed');
    await run(breaker, 'F');
    expect(breaker.state).toBe('open');
  });

  it('opens when the failure rate reaches the threshold', async () => {
    const { breaker, changes } = setup();
    await run(breaker, 'SFS');
    expect(breaker.state).toBe('closed');
    await run(breaker, 'F'); // 2 failures in 4 calls: 50%
    expect(breaker.state).toBe('open');
    expect(changes).toEqual([{ from: 'closed', to: 'open', at: 0 }]);
  });

  it('counts only the last windowSize outcomes', async () => {
    const { breaker } = setup({ windowSize: 4, minimumCalls: 4, failureRateThreshold: 75 });
    await run(breaker, 'FFSSSFF');
    // The window is now S S F F: 50%. (Counting all 7 calls would give 4 failures, 57%.)
    expect(breaker.state).toBe('closed');
    await run(breaker, 'F');
    expect(breaker.state, 'window S F F F: 75%').toBe('open');
  });

  it('counts errors that isFailure rejects as successes, but still rethrows them', async () => {
    const isFailure = (error: unknown) => !(error instanceof DeclinedError);
    const { breaker } = setup({ windowSize: 4, minimumCalls: 4, isFailure });
    const declined = new DeclinedError('card_declined');
    for (let i = 0; i < 4; i += 1) {
      await expect(breaker.execute(() => Promise.reject(declined))).rejects.toBe(declined);
    }
    expect(breaker.state, 'four declines prove FakePay works').toBe('closed');
    await run(breaker, 'FF');
    expect(breaker.state, 'window: declined, declined, failed, failed').toBe('open');
  });
});

describe('3. circuit breaker: open and half-open', () => {
  async function opened(options: Partial<BreakerOptions> = {}) {
    const context = setup(options);
    await run(context.breaker, 'FFFF');
    expect(context.breaker.state).toBe('open');
    return context;
  }

  it('rejects at once while open, without calling fn, and says when to come back', async () => {
    const { time, breaker } = await opened();
    await time.advance(4_000);
    let called = false;
    const error = await breaker
      .execute(() => {
        called = true;
        return ok();
      })
      .then(
        () => undefined,
        (rejection: unknown) => rejection,
      );
    expect(error).toBeInstanceOf(CircuitOpenError);
    expect(error instanceof CircuitOpenError ? error.retryAfterMs : undefined).toBe(6_000);
    expect(called).toBe(false);
  });

  it('lets trial calls through after openMs and closes when they all succeed', async () => {
    const { time, breaker, changes } = await opened();
    await time.advance(9_999);
    expect(await run(breaker, 'S')).toEqual(['rejected']);
    await time.advance(1);
    expect(breaker.state, 'nothing changes until a call arrives').toBe('open');
    expect(await run(breaker, 'S')).toEqual(['ok']);
    expect(breaker.state).toBe('half-open');
    expect(await run(breaker, 'S')).toEqual(['ok']);
    expect(breaker.state).toBe('closed');
    expect(changes).toEqual([
      { from: 'closed', to: 'open', at: 0 },
      { from: 'open', to: 'half-open', at: 10_000 },
      { from: 'half-open', to: 'closed', at: 10_000 },
    ]);
  });

  it('reopens on a failed trial, for a fresh openMs', async () => {
    const { time, breaker, changes } = await opened();
    await time.advance(10_000);
    expect(await run(breaker, 'F')).toEqual(['failed']);
    expect(breaker.state).toBe('open');
    const error = await breaker.execute(ok).then(
      () => undefined,
      (rejection: unknown) => rejection,
    );
    expect(error instanceof CircuitOpenError ? error.retryAfterMs : undefined).toBe(10_000);
    expect(changes.at(-1)).toEqual({ from: 'half-open', to: 'open', at: 10_000 });
  });

  it('runs at most halfOpenCalls trials at a time', async () => {
    const { time, breaker } = await opened({ halfOpenCalls: 1 });
    await time.advance(10_000);
    const trial = Promise.withResolvers<string>();
    const first = breaker.execute(() => trial.promise);
    const error = await breaker.execute(ok).then(
      () => undefined,
      (rejection: unknown) => rejection,
    );
    expect(error).toBeInstanceOf(CircuitOpenError);
    expect(error instanceof CircuitOpenError ? error.retryAfterMs : undefined).toBe(0);
    trial.resolve('ok');
    await expect(first).resolves.toBe('ok');
    expect(breaker.state).toBe('closed');
    expect(await run(breaker, 'SS')).toEqual(['ok', 'ok']);
  });

  it('ignores a late failure from a call that started while closed', async () => {
    const { time, breaker } = setup({ windowSize: 2, minimumCalls: 2, halfOpenCalls: 1 });
    const slow = Promise.withResolvers<string>();
    const slowCall = breaker.execute(() => slow.promise);
    await run(breaker, 'FF');
    expect(breaker.state).toBe('open');
    await time.advance(10_000);
    const trial = Promise.withResolvers<string>();
    const trialCall = breaker.execute(() => trial.promise);
    expect(breaker.state).toBe('half-open');
    const timeout = new Error('timeout');
    slow.reject(timeout);
    await expect(slowCall).rejects.toBe(timeout);
    expect(breaker.state, 'the old call does not count against the trial').toBe('half-open');
    trial.resolve('ok');
    await trialCall;
    expect(breaker.state).toBe('closed');
  });

  it('ignores a late success from a trial after another trial reopened the breaker', async () => {
    const { time, breaker } = await opened({ halfOpenCalls: 2 });
    await time.advance(10_000);
    const first = Promise.withResolvers<string>();
    const second = Promise.withResolvers<string>();
    const firstCall = breaker.execute(() => first.promise);
    const secondCall = breaker.execute(() => second.promise);
    const failure = new Error('still down');
    second.reject(failure);
    await expect(secondCall).rejects.toBe(failure);
    expect(breaker.state).toBe('open');
    first.resolve('ok');
    await firstCall;
    expect(breaker.state).toBe('open');
  });
});

describe('3. circuit breaker: events and options', () => {
  it('stops calling a listener once it unsubscribes', async () => {
    const time = createFakeTime();
    const breaker = createCircuitBreaker(time, OPTIONS);
    const seen: StateChange[] = [];
    const unsubscribe = breaker.onStateChange((change) => seen.push(change));
    await run(breaker, 'FFFF');
    unsubscribe();
    await time.advance(10_000);
    await run(breaker, 'S');
    expect(seen).toEqual([{ from: 'closed', to: 'open', at: 0 }]);
  });

  it('throws RangeError for invalid options', () => {
    const time = createFakeTime();
    for (const options of [
      { ...OPTIONS, windowSize: 0 },
      { ...OPTIONS, windowSize: 2.5 },
      { ...OPTIONS, minimumCalls: 0 },
      { ...OPTIONS, minimumCalls: 11 },
      { ...OPTIONS, failureRateThreshold: 0 },
      { ...OPTIONS, failureRateThreshold: 101 },
      { ...OPTIONS, openMs: 0 },
      { ...OPTIONS, halfOpenCalls: 0 },
    ]) {
      expect(
        thrown(() => createCircuitBreaker(time, options)),
        JSON.stringify(options),
      ).toBeInstanceOf(RangeError);
    }
  });
});
