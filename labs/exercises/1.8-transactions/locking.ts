/**
 * Exercises 2-5 (checkpoint 1.8): concurrency bugs and how databases prevent them.
 * Use your `withTransaction` from transaction.ts. The tests run every function many times at once.
 */
import type { Pool } from 'pg';
import { todo } from '../../todo.ts';
import { sleep } from './race.ts';
import { withTransaction } from './transaction.ts';

/**
 * Provided: the bug. Reads the balance, "does some work", then writes balance + amount.
 * Two concurrent calls both read the same old balance, and one update is lost.
 */
export async function addCreditsUnsafe(pool: Pool, orgId: number, amount: number): Promise<void> {
  const { rows } = await pool.query<{ balance: number }>(
    'SELECT balance FROM org_credits WHERE org_id = $1',
    [orgId],
  );
  await sleep(20); // e.g. calling a pricing service
  await pool.query('UPDATE org_credits SET balance = $1 WHERE org_id = $2', [
    (rows[0]?.balance ?? 0) + amount,
    orgId,
  ]);
}

/**
 * Exercise 2a. TODO: the same read-then-write, made safe with a row lock (SELECT ... FOR UPDATE)
 * inside a transaction. Keep the read-then-write shape (and the sleep) so you see the lock work.
 */
export function addCreditsLocked(pool: Pool, orgId: number, amount: number): Promise<void> {
  return todo('1.8', 'addCreditsLocked', pool, orgId, amount);
}

/**
 * Exercise 2b. TODO: the same, with optimistic concurrency control instead of a lock: read
 * balance and version, then `UPDATE ... SET balance = $new, version = version + 1
 * WHERE org_id = $id AND version = $readVersion`. If no row was updated, someone else won the race:
 * read again and retry (give up after 50 attempts). No FOR UPDATE.
 */
export function addCreditsOptimistic(pool: Pool, orgId: number, amount: number): Promise<void> {
  return todo('1.8', 'addCreditsOptimistic', pool, orgId, amount);
}

export interface DemoteHooks {
  /** Called after reading how many owners the org has, before writing. Tests use it to force a race. */
  readonly afterRead?: () => Promise<void>;
}

/**
 * Exercise 3: write skew. An org must always keep at least one owner. The rule needs a read
 * (count the owners) followed by a write to a DIFFERENT row (demote this owner), so two concurrent
 * demotions of two different owners can both pass the check under READ COMMITTED.
 *
 * TODO: count the owners; call `hooks.afterRead`; if there's only one, return 'last_owner';
 * otherwise demote the user to 'member' and return 'demoted'. Run it at SERIALIZABLE isolation and
 * retry the whole transaction when PostgreSQL aborts it with a serialization failure (SQLSTATE
 * 40001), up to 10 attempts.
 */
export function demoteOwner(
  pool: Pool,
  orgId: number,
  userId: number,
  hooks: DemoteHooks = {},
): Promise<'demoted' | 'last_owner'> {
  return todo('1.8', 'demoteOwner', pool, orgId, userId, hooks);
}

/**
 * Exercise 4: a job queue in PostgreSQL. TODO: atomically claim up to `limit` queued jobs for
 * `workerId` (set status 'running' and locked_by) and return their ids, ascending. Several workers
 * call this at the same time and must never claim the same job, and must not wait on each other
 * either. (FOR UPDATE SKIP LOCKED)
 */
export function claimJobs(pool: Pool, workerId: string, limit: number): Promise<number[]> {
  return todo('1.8', 'claimJobs', pool, workerId, limit);
}

export interface TransferHooks {
  /** Called after the first row lock is taken. Tests use it to force two transfers to overlap. */
  readonly afterFirstLock?: () => Promise<void>;
}

/**
 * Exercise 5: deadlock. This works on its own, but two opposite transfers at the same time
 * (org 1 -> 2 and org 2 -> 1) each lock their source row and then wait for the other's: a deadlock.
 * PostgreSQL detects it after about a second and aborts one of them.
 *
 * Run the tests to see the error. TODO: fix it so concurrent transfers in opposite directions
 * both succeed, without catching the error and retrying. (Hint: in what order are rows locked?)
 * Keep calling `hooks.afterFirstLock` right after the first lock you take.
 */
export async function transferSeats(
  pool: Pool,
  fromOrg: number,
  toOrg: number,
  seats: number,
  hooks: TransferHooks = {},
): Promise<void> {
  await withTransaction(pool, 'read committed', async (client) => {
    await client.query('SELECT seats FROM seat_pools WHERE org_id = $1 FOR UPDATE', [fromOrg]);
    await hooks.afterFirstLock?.();
    await client.query('SELECT seats FROM seat_pools WHERE org_id = $1 FOR UPDATE', [toOrg]);
    await client.query('UPDATE seat_pools SET seats = seats - $1 WHERE org_id = $2', [seats, fromOrg]);
    await client.query('UPDATE seat_pools SET seats = seats + $1 WHERE org_id = $2', [seats, toOrg]);
  });
}
