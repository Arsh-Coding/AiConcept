import { describe, expect, it } from 'vitest';
import { withTimeout } from '#impl/5.5-resilience/timeout.ts';
import { createFakeTime } from './fake-time.ts';

/** A call that never answers and ignores its signal, like a server that accepted the connection and hung. */
const hang = <T>(): Promise<T> => new Promise<T>(() => undefined);

/** Watches a promise without awaiting it, so a test can check whether it settled yet. */
function track<T>(promise: Promise<T>) {
  const state: { settled: boolean; value?: T; error?: unknown } = { settled: false };
  void promise.then(
    (value) => {
      state.settled = true;
      state.value = value;
    },
    (error: unknown) => {
      state.settled = true;
      state.error = error;
    },
  );
  return state;
}

const isTimeoutError = (error: unknown) => error instanceof DOMException && error.name === 'TimeoutError';

describe('1. timeout', () => {
  it('resolves with the value when fn finishes in time', async () => {
    const time = createFakeTime();
    const fn = async () => {
      await time.sleep(500);
      return 'authorized';
    };
    await expect(time.run(withTimeout(time, fn, { timeoutMs: 1_000 }))).resolves.toBe('authorized');
    expect(time.now()).toBe(500);
  });

  it('rejects with the same error when fn fails in time', async () => {
    const time = createFakeTime();
    const declined = new Error('card_declined');
    await expect(withTimeout(time, () => Promise.reject(declined), { timeoutMs: 1_000 })).rejects.toBe(
      declined,
    );
  });

  it('turns a synchronous throw from fn into a rejection', async () => {
    const time = createFakeTime();
    const bug = new Error('bad request body');
    const call = withTimeout(
      time,
      () => {
        throw bug;
      },
      { timeoutMs: 1_000 },
    );
    await expect(call).rejects.toBe(bug);
  });

  it('rejects with a TimeoutError at exactly timeoutMs, even when fn ignores the signal', async () => {
    const time = createFakeTime();
    const call = track(withTimeout(time, () => hang<string>(), { timeoutMs: 1_000 }));
    await time.advance(999);
    expect(call.settled, 'still waiting 1 ms before the deadline').toBe(false);
    await time.advance(1);
    expect(call.settled).toBe(true);
    expect(isTimeoutError(call.error), 'a DOMException named TimeoutError').toBe(true);
  });

  it('aborts the signal fn received at the deadline, so the work itself can stop', async () => {
    const time = createFakeTime();
    let received: AbortSignal | undefined;
    let stoppedAt: number | undefined;
    const call = track(
      withTimeout(
        time,
        (signal) => {
          received = signal;
          signal.addEventListener('abort', () => {
            stoppedAt = time.now();
          });
          return hang<string>();
        },
        { timeoutMs: 3_000 },
      ),
    );
    await time.advance(3_000);
    expect(received?.aborted).toBe(true);
    expect(isTimeoutError(received?.reason)).toBe(true);
    expect(stoppedAt).toBe(3_000);
    expect(call.error).toBe(received?.reason);
  });

  it("stops when the caller's signal aborts first, with the caller's reason", async () => {
    const time = createFakeTime();
    const request = new AbortController();
    let received: AbortSignal | undefined;
    const call = track(
      withTimeout(
        time,
        (signal) => {
          received = signal;
          return hang<string>();
        },
        { timeoutMs: 3_000, signal: request.signal },
      ),
    );
    await time.advance(200);
    const goneAway = new Error('The customer closed the connection');
    request.abort(goneAway);
    await time.advance(0);
    expect(call.settled).toBe(true);
    expect(call.error).toBe(goneAway);
    expect(received?.aborted, 'the work is told to stop too').toBe(true);
    expect(received?.reason).toBe(goneAway);
  });

  it("doesn't call fn when the caller's signal has already aborted", async () => {
    const time = createFakeTime();
    const request = new AbortController();
    const reason = new Error('Request deadline passed');
    request.abort(reason);
    let called = false;
    const fn = () => {
      called = true;
      return Promise.resolve('authorized');
    };
    await expect(withTimeout(time, fn, { timeoutMs: 1_000, signal: request.signal })).rejects.toBe(reason);
    expect(called).toBe(false);
  });

  it('lets no nested call outlive its caller: the shorter deadline wins', async () => {
    const time = createFakeTime();
    let inner: ReturnType<typeof track> | undefined;
    const outer = track(
      withTimeout(
        time,
        (signal) => {
          // The inner call asks for 5 s, but its caller only has 1 s left.
          const call = withTimeout(time, () => hang<string>(), { timeoutMs: 5_000, signal });
          inner = track(call);
          return call;
        },
        { timeoutMs: 1_000 },
      ),
    );
    await time.advance(1_000);
    expect(outer.settled).toBe(true);
    expect(inner?.settled).toBe(true);
    expect(isTimeoutError(inner?.error)).toBe(true);
    expect(inner?.error, "the inner call reports its caller's deadline").toBe(outer.error);
  });

  it('rejects with RangeError when timeoutMs is not a positive finite number', async () => {
    const time = createFakeTime();
    const fn = () => Promise.resolve('ok');
    for (const timeoutMs of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      await expect(withTimeout(time, fn, { timeoutMs }), `timeoutMs ${timeoutMs}`).rejects.toBeInstanceOf(
        RangeError,
      );
    }
  });
});
