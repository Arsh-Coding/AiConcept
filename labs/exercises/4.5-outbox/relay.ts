/**
 * Exercise 2 (checkpoint 4.5): the relay that publishes the outbox.
 *
 * The relay turns outbox rows into broker messages. It has to survive three things: other relays
 * running at the same time (no row published twice in one pass), a broker that refuses messages
 * (retry later, with backoff, without blocking the rest), and its own crash at the worst moment
 * (after the broker confirmed and before the database recorded it). Publishing before committing
 * makes that crash cost a duplicate instead of a lost event; consumers handle duplicates (exercise 3).
 *
 * TODO: implement `relayBatch(pool, publisher, options)`: one pass of the relay, in ONE transaction.
 * Read `options.now()` once at the start and use that time for the whole pass.
 * - Claim at most `options.batchSize` rows that are unpublished (`published_at IS NULL`) and due
 *   (`next_attempt_at <= now`), oldest first (`ORDER BY created_at, id`), with
 *   `FOR UPDATE SKIP LOCKED`: rows another relay holds are skipped, never waited for.
 * - Publish each row's payload with `publisher.publish(...)`, which resolves once the broker has
 *   confirmed it, then set `published_at = now`.
 * - When a publish rejects, the row stays unpublished: `attempts + 1`, `last_error` = the error's
 *   message cut to at most 1,000 characters, `next_attempt_at = now + options.backoffMs(attempts)`,
 *   where `attempts` is the row's value before this failure (0 the first time). Then carry on
 *   with the other rows.
 * - Commit, release the client, and resolve with the IDs published and failed, each in claim order.
 * - If the pass itself fails (the connection drops), roll back if you can, release the client and
 *   reject: whatever the transaction didn't commit is published again by a later pass.
 *
 * Docs: https://www.postgresql.org/docs/current/sql-select.html#SQL-FOR-UPDATE-SHARE,
 * https://microservices.io/patterns/data/polling-publisher.html
 */
import type { Pool } from 'pg';
import { todo } from '../../todo.ts';
import type { Publisher } from './messages.ts';

export interface RelayOptions {
  readonly batchSize: number;
  readonly now: () => Date;
  /** Delay before the next try of a row whose publish failed; gets the row's attempts before this failure. */
  readonly backoffMs: (attempts: number) => number;
}

export interface RelayResult {
  readonly published: readonly string[];
  readonly failed: readonly string[];
}

export function relayBatch(pool: Pool, publisher: Publisher, options: RelayOptions): Promise<RelayResult> {
  return todo('4.5', 'relayBatch', pool, publisher, options);
}
