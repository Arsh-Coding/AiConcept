import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { createBulkhead } from '#impl/5.5-resilience/bulkhead.ts';
import { BulkheadFullError } from './errors.ts';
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

/** Lets every pending promise callback run. */
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

/** A call that runs until the test finishes it, recording when it started. */
function job(name: string, started: string[]) {
  const done = Promise.withResolvers<string>();
  return {
    run: () => {
      started.push(name);
      return done.promise;
    },
    finish: () => {
      done.resolve(name);
    },
    fail: (error: Error) => {
      done.reject(error);
    },
  };
}

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('Expected a rejection');
}

describe('4. bulkhead', () => {
  it('runs calls at once up to maxConcurrent', async () => {
    const bulkhead = createBulkhead({ maxConcurrent: 2, maxQueue: 2 });
    const started: string[] = [];
    const a = job('a', started);
    const b = job('b', started);
    const calls = [bulkhead.execute(a.run), bulkhead.execute(b.run)];
    await settle();
    expect(started).toEqual(['a', 'b']);
    expect([bulkhead.active, bulkhead.queued]).toEqual([2, 0]);
    a.finish();
    b.finish();
    await expect(Promise.all(calls)).resolves.toEqual(['a', 'b']);
    expect([bulkhead.active, bulkhead.queued]).toEqual([0, 0]);
  });

  it('queues the next calls and starts them oldest first as slots free up', async () => {
    const bulkhead = createBulkhead({ maxConcurrent: 1, maxQueue: 3 });
    const started: string[] = [];
    const jobs = ['a', 'b', 'c', 'd'].map((name) => job(name, started));
    const calls = jobs.map((j) => bulkhead.execute(j.run));
    await settle();
    expect(started).toEqual(['a']);
    expect([bulkhead.active, bulkhead.queued]).toEqual([1, 3]);
    for (const [index, j] of jobs.entries()) {
      j.finish();
      await settle();
      expect(started).toHaveLength(Math.min(index + 2, 4));
    }
    expect(started).toEqual(['a', 'b', 'c', 'd']);
    await expect(Promise.all(calls)).resolves.toEqual(['a', 'b', 'c', 'd']);
  });

  it('rejects at once with BulkheadFullError when the queue is full, without calling fn', async () => {
    const bulkhead = createBulkhead({ maxConcurrent: 1, maxQueue: 1 });
    const started: string[] = [];
    const a = job('a', started);
    const b = job('b', started);
    const c = job('c', started);
    const running = bulkhead.execute(a.run);
    const waiting = bulkhead.execute(b.run);
    await expect(bulkhead.execute(c.run)).rejects.toBeInstanceOf(BulkheadFullError);
    expect(started).toEqual(['a']);
    expect([bulkhead.active, bulkhead.queued]).toEqual([1, 1]);
    a.finish();
    await running;
    b.finish();
    await waiting;
    expect(started).toEqual(['a', 'b']);
  });

  it('with maxQueue 0, nothing waits', async () => {
    const bulkhead = createBulkhead({ maxConcurrent: 1, maxQueue: 0 });
    const started: string[] = [];
    const a = job('a', started);
    const running = bulkhead.execute(a.run);
    await expect(bulkhead.execute(job('b', started).run)).rejects.toBeInstanceOf(BulkheadFullError);
    a.finish();
    await running;
  });

  it('frees the slot when fn fails or throws, and passes the error on', async () => {
    const bulkhead = createBulkhead({ maxConcurrent: 1, maxQueue: 1 });
    const started: string[] = [];
    const a = job('a', started);
    const failing = bulkhead.execute(a.run);
    const next = bulkhead.execute(() => {
      throw new Error('thrown synchronously');
    });
    const failure = new Error('FakePay is down');
    a.fail(failure);
    expect(await rejection(failing)).toBe(failure);
    const syncError = await rejection(next);
    expect(syncError instanceof Error ? syncError.message : syncError).toBe('thrown synchronously');
    expect([bulkhead.active, bulkhead.queued]).toEqual([0, 0]);
    await expect(bulkhead.execute(() => Promise.resolve('ok'))).resolves.toBe('ok');
  });

  it('removes a waiting call whose signal aborts, and never runs it', async () => {
    const bulkhead = createBulkhead({ maxConcurrent: 1, maxQueue: 2 });
    const started: string[] = [];
    const a = job('a', started);
    const b = job('b', started);
    const c = job('c', started);
    const request = new AbortController();
    const running = bulkhead.execute(a.run);
    const abandoned = bulkhead.execute(b.run, request.signal);
    const waiting = bulkhead.execute(c.run);
    const reason = new Error('The customer gave up');
    request.abort(reason);
    expect(await rejection(abandoned)).toBe(reason);
    expect(bulkhead.queued).toBe(1);
    a.finish();
    await running;
    await settle();
    expect(started).toEqual(['a', 'c']);
    c.finish();
    await waiting;
  });

  it('rejects at once when the signal has already aborted, even with free slots', async () => {
    const bulkhead = createBulkhead({ maxConcurrent: 2, maxQueue: 2 });
    const started: string[] = [];
    const request = new AbortController();
    const reason = new Error('Request deadline passed');
    request.abort(reason);
    expect(await rejection(bulkhead.execute(job('a', started).run, request.signal))).toBe(reason);
    expect(started).toEqual([]);
    expect(bulkhead.active).toBe(0);
  });

  it('throws RangeError for invalid options', () => {
    for (const options of [
      { maxConcurrent: 0, maxQueue: 1 },
      { maxConcurrent: 1.5, maxQueue: 1 },
      { maxConcurrent: 2, maxQueue: -1 },
      { maxConcurrent: 2, maxQueue: 0.5 },
    ]) {
      expect(
        thrown(() => createBulkhead(options)),
        JSON.stringify(options),
      ).toBeInstanceOf(RangeError);
    }
  });

  it('never runs more than maxConcurrent calls, starts them in arrival order, and rejects only when full', async () => {
    createBulkhead({ maxConcurrent: 1, maxQueue: 0 }); // fails here, readably, until the factory exists
    const arrival = fc.record({
      at: fc.integer({ min: 0, max: 100 }),
      durationMs: fc.integer({ min: 1, max: 40 }),
    });
    await fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 4 }),
        fc.integer({ min: 0, max: 4 }),
        fc.array(arrival, { maxLength: 30 }),
        async (maxConcurrent, maxQueue, arrivals) => {
          const time = createFakeTime();
          const bulkhead = createBulkhead({ maxConcurrent, maxQueue });
          let running = 0;
          let peak = 0;
          const admitted: number[] = [];
          const started: number[] = [];
          const outcomes = arrivals.map(async ({ at, durationMs }, id) => {
            await time.sleep(at);
            const full = bulkhead.active === maxConcurrent && bulkhead.queued === maxQueue;
            if (!full) admitted.push(id);
            const outcome = await bulkhead
              .execute(async () => {
                started.push(id);
                running += 1;
                peak = Math.max(peak, running);
                await time.sleep(durationMs);
                running -= 1;
              })
              .then(
                () => 'ran',
                (error: unknown) => (error instanceof BulkheadFullError ? 'full' : String(error)),
              );
            return { full, outcome };
          });
          const results = await time.run(Promise.all(outcomes));
          expect(peak).toBeLessThanOrEqual(maxConcurrent);
          for (const { full, outcome } of results) expect(outcome).toBe(full ? 'full' : 'ran');
          expect(started, 'admitted calls start in the order they arrived').toEqual(admitted);
        },
      ),
      { numRuns: 60 },
    );
  });
});
