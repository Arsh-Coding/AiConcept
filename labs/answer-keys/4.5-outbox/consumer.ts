/** Reference solution for lab 4.5, exercise 3. */
import type { Pool, PoolClient } from 'pg';
import type { EventEnvelope } from '../../exercises/4.5-outbox/messages.ts';

export type HandleResult = 'applied' | 'duplicate';

export type Apply = (client: PoolClient, message: EventEnvelope) => Promise<void>;

export async function handleOnce(
  pool: Pool,
  consumer: string,
  message: EventEnvelope,
  apply: Apply,
): Promise<HandleResult> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // If another transaction inserted this pair and is still open, this INSERT waits for it.
    // After its COMMIT, nothing is inserted (rowCount 0): a duplicate. After its ROLLBACK, our
    // insert goes ahead and we apply the message instead. No SELECT can make that decision safely.
    const recorded = await client.query(
      `INSERT INTO processed_messages (consumer, message_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
      [consumer, message.id],
    );
    if (recorded.rowCount === 0) {
      await client.query('ROLLBACK');
      return 'duplicate';
    }
    await apply(client, message);
    await client.query('COMMIT');
    return 'applied';
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
