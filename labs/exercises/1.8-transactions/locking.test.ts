import { readFile } from 'node:fs/promises';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  addCreditsLocked,
  addCreditsOptimistic,
  addCreditsUnsafe,
  claimJobs,
  demoteOwner,
  transferSeats,
} from '#impl/1.8-transactions/locking.ts';
import { withTransaction } from '#impl/1.8-transactions/transaction.ts';
import { createBarrier } from './race.ts';

let container: StartedPostgreSqlContainer | undefined;
let pool: pg.Pool;

beforeAll(async () => {
  container = await new PostgreSqlContainer('postgres:18-alpine').start();
  pool = new pg.Pool({ connectionString: container.getConnectionUri(), max: 30 });
  await pool.query(await readFile(new URL('./dataset/locking.sql', import.meta.url), 'utf8'));
});

afterAll(async () => {
  await pool.end();
  await container?.stop();
});

beforeEach(async () => {
  await pool.query('TRUNCATE org_credits, memberships, seat_pools, jobs, notes RESTART IDENTITY');
});

const times = <T>(n: number, fn: (i: number) => Promise<T>): Promise<T[]> =>
  Promise.all(Array.from({ length: n }, (_, i) => fn(i)));

describe('1. withTransaction', () => {
  it('commits when the callback succeeds and returns its result', async () => {
    const result = await withTransaction(pool, 'read committed', async (client) => {
      await client.query(`INSERT INTO notes (body) VALUES ('kept')`);
      return 'done';
    });
    expect(result).toBe('done');
    const { rows } = await pool.query('SELECT body FROM notes');
    expect(rows).toEqual([{ body: 'kept' }]);
  });

  it('rolls back and rethrows when the callback throws', async () => {
    const failure = new Error('business rule violated');
    await expect(
      withTransaction(pool, 'read committed', async (client) => {
        await client.query(`INSERT INTO notes (body) VALUES ('discarded')`);
        throw failure;
      }),
    ).rejects.toBe(failure);
    const { rows } = await pool.query('SELECT body FROM notes');
    expect(rows).toEqual([]);
  });

  it('always returns the client to the pool', async () => {
    for (let i = 0; i < 40; i += 1) {
      await withTransaction(pool, 'read committed', () => Promise.reject(new Error('fail'))).catch(
        () => undefined,
      );
    }
    // With a 30-client pool, leaked clients would make this hang or exceed the pool.
    const rows = await withTransaction(
      pool,
      'read committed',
      async (client) => (await client.query<{ one: number }>('SELECT 1 AS one')).rows,
    );
    expect(rows).toEqual([{ one: 1 }]);
    expect(pool.waitingCount).toBe(0);
  });

  it.each(['read committed', 'repeatable read', 'serializable'] as const)(
    'runs at %s isolation',
    async (level) => {
      const level_ = await withTransaction(pool, level, async (client) => {
        const { rows } = await client.query<{ transaction_isolation: string }>('SHOW transaction_isolation');
        return rows[0]?.transaction_isolation;
      });
      expect(level_).toBe(level);
    },
  );
});

describe('2. lost updates', () => {
  beforeEach(async () => {
    await pool.query('INSERT INTO org_credits (org_id, balance) VALUES (1, 0)');
  });
  const balance = async () =>
    (await pool.query<{ balance: number }>('SELECT balance FROM org_credits WHERE org_id = 1')).rows[0]
      ?.balance;

  it('demonstration: the unsafe version loses updates under concurrency', async () => {
    await times(20, () => addCreditsUnsafe(pool, 1, 1));
    expect(await balance()).toBeLessThan(20);
  });

  it('2a. a row lock keeps every update', async () => {
    await times(20, () => addCreditsLocked(pool, 1, 1));
    expect(await balance()).toBe(20);
  });

  it('2b. optimistic concurrency keeps every update and bumps the version each time', async () => {
    await times(20, () => addCreditsOptimistic(pool, 1, 1));
    const { rows } = await pool.query<{ balance: number; version: number }>(
      'SELECT balance, version FROM org_credits WHERE org_id = 1',
    );
    expect(rows[0]).toEqual({ balance: 20, version: 20 });
  });
});

describe('3. write skew', () => {
  beforeEach(async () => {
    await pool.query(
      `INSERT INTO memberships (org_id, user_id, role) VALUES (1, 101, 'owner'), (1, 102, 'owner'), (1, 103, 'member')`,
    );
  });

  it('demotes an owner when another owner remains', async () => {
    await expect(demoteOwner(pool, 1, 101)).resolves.toBe('demoted');
    await expect(demoteOwner(pool, 1, 102)).resolves.toBe('last_owner');
  });

  it('never demotes both owners when two demotions race', async () => {
    const barrier = createBarrier(2, 1_500); // both read "2 owners" before either writes
    const results = await Promise.all([
      demoteOwner(pool, 1, 101, { afterRead: () => barrier.wait() }),
      demoteOwner(pool, 1, 102, { afterRead: () => barrier.wait() }),
    ]);
    expect([...results].sort()).toEqual(['demoted', 'last_owner']);
    const { rows } = await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM memberships WHERE org_id = 1 AND role = 'owner'`,
    );
    expect(rows[0]?.n).toBe(1);
  });
});

describe('4. job queue with SKIP LOCKED', () => {
  beforeEach(async () => {
    await pool.query(`INSERT INTO jobs (id) SELECT generate_series(1, 200)`);
  });

  it('claims queued jobs in id order and marks them running', async () => {
    await expect(claimJobs(pool, 'worker-a', 3)).resolves.toEqual([1, 2, 3]);
    await expect(claimJobs(pool, 'worker-b', 2)).resolves.toEqual([4, 5]);
    const { rows } = await pool.query(`SELECT id, status, locked_by FROM jobs WHERE id <= 5 ORDER BY id`);
    expect(rows).toEqual([
      { id: 1, status: 'running', locked_by: 'worker-a' },
      { id: 2, status: 'running', locked_by: 'worker-a' },
      { id: 3, status: 'running', locked_by: 'worker-a' },
      { id: 4, status: 'running', locked_by: 'worker-b' },
      { id: 5, status: 'running', locked_by: 'worker-b' },
    ]);
  });

  it('lets five concurrent workers drain the queue without ever claiming a job twice', async () => {
    const claimed: number[] = [];
    await times(5, async (worker) => {
      for (;;) {
        const ids = await claimJobs(pool, `worker-${worker}`, 7);
        if (ids.length === 0) return;
        claimed.push(...ids);
      }
    });
    expect(claimed).toHaveLength(200);
    expect(new Set(claimed).size).toBe(200);
  });
});

describe('5. deadlocks', () => {
  beforeEach(async () => {
    await pool.query('INSERT INTO seat_pools (org_id, seats) VALUES (1, 10), (2, 10)');
  });

  it('moves seats between orgs', async () => {
    await transferSeats(pool, 1, 2, 3);
    const { rows } = await pool.query('SELECT org_id, seats FROM seat_pools ORDER BY org_id');
    expect(rows).toEqual([
      { org_id: 1, seats: 7 },
      { org_id: 2, seats: 13 },
    ]);
  });

  it('completes two opposite transfers at the same time without a deadlock', async () => {
    const barrier = createBarrier(2, 1_500); // both hold their first lock before taking the second
    await Promise.all([
      transferSeats(pool, 1, 2, 4, { afterFirstLock: () => barrier.wait() }),
      transferSeats(pool, 2, 1, 1, { afterFirstLock: () => barrier.wait() }),
    ]);
    const { rows } = await pool.query('SELECT org_id, seats FROM seat_pools ORDER BY org_id');
    expect(rows).toEqual([
      { org_id: 1, seats: 7 },
      { org_id: 2, seats: 13 },
    ]);
  });
});
