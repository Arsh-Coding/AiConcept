/** Reference solution for lab 1.8, exercise 1. */
import type { Pool, PoolClient } from 'pg';

export type IsolationLevel = 'read committed' | 'repeatable read' | 'serializable';

const BEGIN: Record<IsolationLevel, string> = {
  'read committed': 'BEGIN ISOLATION LEVEL READ COMMITTED',
  'repeatable read': 'BEGIN ISOLATION LEVEL REPEATABLE READ',
  serializable: 'BEGIN ISOLATION LEVEL SERIALIZABLE',
};

export async function withTransaction<T>(
  pool: Pool,
  isolation: IsolationLevel,
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query(BEGIN[isolation]);
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    // If ROLLBACK itself fails, the connection is broken: report the original error anyway.
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
