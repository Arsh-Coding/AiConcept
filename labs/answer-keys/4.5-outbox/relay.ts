/** Reference solution for lab 4.5, exercise 2. */
import type { Pool } from 'pg';
import { eventEnvelopeSchema, type Publisher } from '../../exercises/4.5-outbox/messages.ts';

export interface RelayOptions {
  readonly batchSize: number;
  readonly now: () => Date;
  readonly backoffMs: (attempts: number) => number;
}

export interface RelayResult {
  readonly published: readonly string[];
  readonly failed: readonly string[];
}

interface ClaimedRow {
  readonly id: string;
  readonly payload: unknown;
  readonly attempts: number;
}

const MAX_ERROR_LENGTH = 1_000;

function errorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.slice(0, MAX_ERROR_LENGTH);
}

export async function relayBatch(
  pool: Pool,
  publisher: Publisher,
  options: RelayOptions,
): Promise<RelayResult> {
  const now = options.now();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // SKIP LOCKED: rows another relay is publishing right now are left to it. The locks last until
    // COMMIT, so no other relay can claim these rows while this pass publishes them.
    const { rows } = await client.query<ClaimedRow>(
      `SELECT id, payload, attempts FROM outbox
        WHERE published_at IS NULL AND next_attempt_at <= $1
        ORDER BY created_at, id
        LIMIT $2
        FOR UPDATE SKIP LOCKED`,
      [now, options.batchSize],
    );

    const published: string[] = [];
    const failed: string[] = [];
    for (const row of rows) {
      try {
        // The payload is database JSON: validate it like any other input crossing a boundary.
        await publisher.publish(eventEnvelopeSchema.parse(row.payload));
      } catch (error) {
        const nextAttemptAt = new Date(now.getTime() + options.backoffMs(row.attempts));
        await client.query(
          `UPDATE outbox SET attempts = attempts + 1, last_error = $2, next_attempt_at = $3 WHERE id = $1`,
          [row.id, errorMessage(error), nextAttemptAt],
        );
        failed.push(row.id);
        continue;
      }
      // Published (the broker confirmed), not yet recorded: a crash from here to COMMIT means the
      // row is published again by a later pass. That's the duplicate consumers must tolerate.
      await client.query('UPDATE outbox SET published_at = $2 WHERE id = $1', [row.id, now]);
      published.push(row.id);
    }

    await client.query('COMMIT');
    return { published, failed };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
