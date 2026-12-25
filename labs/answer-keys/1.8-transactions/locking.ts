/** Reference solution for lab 1.8, exercises 2-5. */
import type { Pool } from 'pg';
import { sleep } from '../../exercises/1.8-transactions/race.ts';
import { withTransaction } from './transaction.ts';

export async function addCreditsUnsafe(pool: Pool, orgId: number, amount: number): Promise<void> {
  const { rows } = await pool.query<{ balance: number }>(
    'SELECT balance FROM org_credits WHERE org_id = $1',
    [orgId],
  );
  await sleep(20);
  await pool.query('UPDATE org_credits SET balance = $1 WHERE org_id = $2', [
    (rows[0]?.balance ?? 0) + amount,
    orgId,
  ]);
}

export async function addCreditsLocked(pool: Pool, orgId: number, amount: number): Promise<void> {
  await withTransaction(pool, 'read committed', async (client) => {
    // FOR UPDATE makes concurrent callers wait here until this transaction commits,
    // so each one reads the balance the previous one wrote.
    const { rows } = await client.query<{ balance: number }>(
      'SELECT balance FROM org_credits WHERE org_id = $1 FOR UPDATE',
      [orgId],
    );
    await sleep(20);
    await client.query('UPDATE org_credits SET balance = $1 WHERE org_id = $2', [
      (rows[0]?.balance ?? 0) + amount,
      orgId,
    ]);
  });
}

export async function addCreditsOptimistic(pool: Pool, orgId: number, amount: number): Promise<void> {
  for (let attempt = 1; attempt <= 50; attempt += 1) {
    const { rows } = await pool.query<{ balance: number; version: number }>(
      'SELECT balance, version FROM org_credits WHERE org_id = $1',
      [orgId],
    );
    const current = rows[0];
    if (current === undefined) throw new Error(`No credits row for org ${orgId}`);
    await sleep(20);
    // The version check turns "someone changed it since I read it" into "0 rows updated".
    const result = await pool.query(
      'UPDATE org_credits SET balance = $1, version = version + 1 WHERE org_id = $2 AND version = $3',
      [current.balance + amount, orgId, current.version],
    );
    if (result.rowCount === 1) return;
    await sleep(Math.random() * 10 * attempt); // back off a little so retries don't collide again
  }
  throw new Error(`Gave up adding credits to org ${orgId} after 50 conflicting attempts`);
}

export interface DemoteHooks {
  readonly afterRead?: () => Promise<void>;
}

const SERIALIZATION_FAILURE = '40001';

export async function demoteOwner(
  pool: Pool,
  orgId: number,
  userId: number,
  hooks: DemoteHooks = {},
): Promise<'demoted' | 'last_owner'> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await withTransaction(pool, 'serializable', async (client) => {
        const { rows } = await client.query<{ owners: number }>(
          `SELECT count(*)::int AS owners FROM memberships WHERE org_id = $1 AND role = 'owner'`,
          [orgId],
        );
        await hooks.afterRead?.();
        if ((rows[0]?.owners ?? 0) <= 1) return 'last_owner' as const;
        await client.query(`UPDATE memberships SET role = 'member' WHERE org_id = $1 AND user_id = $2`, [
          orgId,
          userId,
        ]);
        return 'demoted' as const;
      });
    } catch (error) {
      // SERIALIZABLE detected that running both transactions together could break the rule.
      // Retrying re-reads the current state, which now shows only one owner.
      const code = (error as { code?: string }).code;
      if (code !== SERIALIZATION_FAILURE || attempt >= 10) throw error;
    }
  }
}

export async function claimJobs(pool: Pool, workerId: string, limit: number): Promise<number[]> {
  // SKIP LOCKED makes each worker skip rows another worker is claiming right now,
  // instead of waiting for them or claiming them too.
  const { rows } = await pool.query<{ id: number }>(
    `UPDATE jobs SET status = 'running', locked_by = $1
     WHERE id IN (
       SELECT id FROM jobs WHERE status = 'queued' ORDER BY id LIMIT $2 FOR UPDATE SKIP LOCKED
     )
     RETURNING id`,
    [workerId, limit],
  );
  return rows.map((row) => row.id).sort((a, b) => a - b);
}

export interface TransferHooks {
  readonly afterFirstLock?: () => Promise<void>;
}

export async function transferSeats(
  pool: Pool,
  fromOrg: number,
  toOrg: number,
  seats: number,
  hooks: TransferHooks = {},
): Promise<void> {
  // Every transfer locks the two rows in the same global order (lowest org_id first), so two
  // transfers can wait for each other but never hold one lock each while waiting for the other.
  const [first, second] = fromOrg < toOrg ? [fromOrg, toOrg] : [toOrg, fromOrg];
  await withTransaction(pool, 'read committed', async (client) => {
    await client.query('SELECT seats FROM seat_pools WHERE org_id = $1 FOR UPDATE', [first]);
    await hooks.afterFirstLock?.();
    await client.query('SELECT seats FROM seat_pools WHERE org_id = $1 FOR UPDATE', [second]);
    await client.query('UPDATE seat_pools SET seats = seats - $1 WHERE org_id = $2', [seats, fromOrg]);
    await client.query('UPDATE seat_pools SET seats = seats + $1 WHERE org_id = $2', [seats, toOrg]);
  });
}
