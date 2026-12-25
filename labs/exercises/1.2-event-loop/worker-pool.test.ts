import { afterEach, describe, expect, it } from 'vitest';
import { createWorkerPool, type WorkerPool } from '#impl/1.2-event-loop/worker-pool.ts';
import { fib } from './tasks.ts';

const pools: WorkerPool[] = [];
const track = (pool: WorkerPool): WorkerPool => {
  pools.push(pool);
  return pool;
};

afterEach(async () => {
  await Promise.all(pools.splice(0).map((pool) => pool.close()));
});

describe('createWorkerPool', () => {
  it('runs a CPU-bound task on a worker', async () => {
    const pool = track(createWorkerPool(2));
    await expect(pool.run({ kind: 'fib', n: 25 })).resolves.toBe(fib(25));
  });

  it('queues tasks while every worker is busy', async () => {
    const pool = track(createWorkerPool(2));
    const runs = [1, 2, 3, 4, 5].map(() => pool.run({ kind: 'sleep', ms: 100 }));

    expect(pool.active).toBe(2);
    expect(pool.queued).toBe(3);

    await expect(Promise.all(runs)).resolves.toEqual([100, 100, 100, 100, 100]);
    expect(pool.active).toBe(0);
    expect(pool.queued).toBe(0);
  });

  it('returns each result to the caller that submitted the task', async () => {
    const pool = track(createWorkerPool(3));
    const inputs = [24, 5, 18, 1, 12, 22];
    const results = await Promise.all(inputs.map((n) => pool.run({ kind: 'fib', n })));
    expect(results).toEqual(inputs.map((n) => fib(n)));
  });

  it('rejects a task that throws and keeps the worker usable', async () => {
    const pool = track(createWorkerPool(1));
    await expect(pool.run({ kind: 'fail', message: 'bad input' })).rejects.toThrow('bad input');
    await expect(pool.run({ kind: 'fib', n: 10 })).resolves.toBe(55);
  });

  it('replaces a worker that exits', async () => {
    const pool = track(createWorkerPool(2));
    await expect(pool.run({ kind: 'exit', code: 3 })).rejects.toThrow(/exited/);

    const runs = [pool.run({ kind: 'sleep', ms: 50 }), pool.run({ kind: 'sleep', ms: 50 })];
    expect(pool.active, 'both workers, including the replacement, take a task').toBe(2);
    await expect(Promise.all(runs)).resolves.toEqual([50, 50]);
  });

  it('rejects running, queued and later tasks after close()', async () => {
    const pool = createWorkerPool(1);
    // Attach the expectations before closing, so the rejections are handled when they happen.
    const running = expect(pool.run({ kind: 'sleep', ms: 2_000 })).rejects.toThrow(/closed/);
    const waiting = expect(pool.run({ kind: 'sleep', ms: 2_000 })).rejects.toThrow(/closed/);

    await pool.close();
    await running;
    await waiting;
    await expect(pool.run({ kind: 'fib', n: 1 })).rejects.toThrow(/closed/);
    expect(pool.active).toBe(0);
    expect(pool.queued).toBe(0);
  });
});
