/**
 * Provided test setup: a throwaway PostgreSQL 18 per test file, loaded with ./schema.sql.
 * Don't change it.
 *
 * Each pool stands for one process. Its sessions carry the pool's `name` as application_name, so a
 * test can end them the way a crash does (PostgreSQL then rolls back their open transactions and
 * releases their row locks), or ask whether one of them is waiting for a lock.
 */
import { readFile } from 'node:fs/promises';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import pg from 'pg';

export const POSTGRES_IMAGE = 'postgres:18-alpine';

export interface PoolOptions {
  /** The process this pool stands for, used as application_name. Default 'lab'. */
  readonly name?: string;
  /** Default 5. */
  readonly max?: number;
  /** Every transaction of this pool that writes to this table fails at COMMIT (see schema.sql). */
  readonly failCommitOn?: 'orders' | 'outbox';
  /** A statement waiting longer than this for a row lock fails (PostgreSQL's lock_timeout). */
  readonly lockTimeoutMs?: number;
}

export interface TestDatabase {
  /** A new pool, like another process would open. stop() ends it. */
  pool(options?: PoolOptions): pg.Pool;
  /** Ends every session of the named pool at once, like a crash of that process, and waits until they're gone. */
  crash(name: string): Promise<void>;
  /** True while a session of the named pool waits for a lock held by another transaction. */
  waitingForLock(name: string): Promise<boolean>;
  /** Empties every table. */
  reset(): Promise<void>;
  stop(): Promise<void>;
}

export async function startDatabase(): Promise<TestDatabase> {
  const container = await new PostgreSqlContainer(POSTGRES_IMAGE).start();
  const url = container.getConnectionUri();
  const pools: pg.Pool[] = [];
  const admin = new pg.Pool({ connectionString: url, max: 2, application_name: 'lab-admin' });
  admin.on('error', () => undefined);
  await admin.query(await readFile(new URL('./schema.sql', import.meta.url), 'utf8'));

  return {
    pool(options = {}) {
      const pool = new pg.Pool({
        connectionString: url,
        max: options.max ?? 5,
        application_name: options.name ?? 'lab',
        // A client that's never released makes the next checkout fail after 5 s instead of hanging.
        connectionTimeoutMillis: 5_000,
        lock_timeout: options.lockTimeoutMs,
        options:
          options.failCommitOn === undefined ? undefined : `-c lab.fail_commit_on=${options.failCommitOn}`,
      });
      // A crashed session's client emits 'error' even while it's checked out; without a listener
      // that would end the test run. Its queries still fail, which is what the tests expect.
      pool.on('connect', (client) => {
        client.on('error', () => undefined);
      });
      pool.on('error', () => undefined);
      pools.push(pool);
      return pool;
    },
    async crash(name) {
      // The second argument makes PostgreSQL wait (up to 5 s) until each backend has exited.
      await admin.query(
        `SELECT pg_terminate_backend(pid, 5000) FROM pg_stat_activity
          WHERE application_name = $1 AND pid <> pg_backend_pid()`,
        [name],
      );
    },
    async waitingForLock(name) {
      const { rows } = await admin.query<{ waiting: boolean }>(
        `SELECT count(*) > 0 AS waiting FROM pg_stat_activity
          WHERE application_name = $1 AND wait_event_type = 'Lock'`,
        [name],
      );
      return rows[0]?.waiting === true;
    },
    async reset() {
      await admin.query('TRUNCATE orders, outbox, processed_messages, stock');
    },
    async stop() {
      await Promise.all(pools.map((pool) => pool.end().catch(() => undefined)));
      await admin.end();
      await container.stop();
    },
  };
}
