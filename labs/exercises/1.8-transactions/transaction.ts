/**
 * Exercise 1 (checkpoint 1.8): a transaction helper.
 *
 * With node-postgres, a transaction must run on ONE client checked out from the pool: queries
 * sent through `pool.query` can each land on a different connection.
 *
 * TODO: implement `withTransaction`:
 * - Check out a client, BEGIN with the requested isolation level, run `fn(client)`.
 * - COMMIT and return fn's result if it succeeds; ROLLBACK and rethrow the original error if it throws.
 * - Always release the client back to the pool, whatever happens.
 *
 * Docs: https://node-postgres.com/features/transactions and
 *       https://www.postgresql.org/docs/current/transaction-iso.html
 */
import type { Pool, PoolClient } from 'pg';
import { todo } from '../../todo.ts';

export type IsolationLevel = 'read committed' | 'repeatable read' | 'serializable';

export function withTransaction<T>(
  pool: Pool,
  isolation: IsolationLevel,
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  return todo('1.8', 'withTransaction', pool, isolation, fn);
}
