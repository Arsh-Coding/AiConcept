/**
 * Exercise 3 (checkpoint 4.5): an idempotent consumer.
 *
 * The relay publishes at least once and RabbitMQ delivers at least once, so every consumer sees
 * duplicates: after a relay crash before its commit, after a consumer crash before its ack, after a
 * retry. Two instances of a consumer can even get the same message at the same moment. Deduplicate
 * in the same transaction as the side effect: then "recorded as processed" and "applied" can never
 * disagree, whatever crashes in between.
 *
 * TODO: implement `handleOnce(pool, consumer, message, apply)`, in ONE transaction:
 * - Record (consumer, message.id) in `processed_messages`. If the pair is already there, the
 *   message was applied before: don't call `apply`, leave nothing behind, resolve 'duplicate'.
 * - Otherwise call `apply(client, message)` with the transaction's client, commit, resolve 'applied'.
 * - When two deliveries of one message run at the same moment, exactly one applies and the other
 *   resolves 'duplicate'. Let the primary key of `processed_messages` decide: a second insert of the
 *   same pair waits until the first transaction ends. A SELECT before the insert can't decide,
 *   because both transactions see no row.
 * - If `apply` throws, roll back (the record and everything `apply` wrote) and reject with its
 *   error, so a redelivery applies the message.
 * - Always release the client.
 *
 * Docs: https://www.postgresql.org/docs/current/sql-insert.html#SQL-ON-CONFLICT,
 * https://microservices.io/patterns/communication-style/idempotent-consumer.html
 */
import type { Pool, PoolClient } from 'pg';
import { todo } from '../../todo.ts';
import type { EventEnvelope } from './messages.ts';

export type HandleResult = 'applied' | 'duplicate';

/** The consumer's side effect. It must write through `client`, inside the deduplication transaction. */
export type Apply = (client: PoolClient, message: EventEnvelope) => Promise<void>;

export function handleOnce(
  pool: Pool,
  consumer: string,
  message: EventEnvelope,
  apply: Apply,
): Promise<HandleResult> {
  return todo('4.5', 'handleOnce', pool, consumer, message, apply);
}
