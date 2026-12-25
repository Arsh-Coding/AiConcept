/**
 * Exercise 1 (checkpoint 4.5): the order and its event in one transaction.
 *
 * Saving an order and then publishing `order.placed` writes to two systems. A crash between the two
 * writes, or a broker that's down, loses the event: the order exists and nobody hears about it.
 * Publishing first is worse, because consumers act on an order that may never be saved. The
 * transactional outbox turns the two writes into one: the event goes into the `outbox` table in the
 * same transaction as the order, and a relay (exercise 2) publishes it afterwards.
 *
 * TODO: implement both functions. The tables are in ./schema.sql.
 * - `appendToOutbox(client, events)` inserts one `outbox` row per event through the caller's
 *   client, so the rows belong to the caller's transaction: `id` = event.id, `order_id` =
 *   event.orderId, `type` = event.type, `payload` = the whole envelope, `created_at` and
 *   `next_attempt_at` = event.occurredAt (due at once); `attempts` 0, `published_at` and
 *   `last_error` null.
 * - `placeOrder(pool, deps, input)` runs ONE transaction on one client from the pool:
 *   - insert the order: status 'pending', version 1, `total_minor` = the sum of quantity ×
 *     unitPriceMinor, currency 'USD', `created_at` = `updated_at` = deps.clock();
 *   - append its `order.placed` event: id = deps.newId(), occurredAt = the same clock reading as
 *     an ISO string, version 1, orderId, correlationId = input.correlationId, causationId = the
 *     same value (the request caused the event), data = { customerId, items, totalMinor,
 *     currency: 'USD' } with the items as given;
 *   - commit, and resolve with the event.
 * - When anything fails (a constraint, a lost connection, the COMMIT itself), roll back and reject
 *   with the original error: neither the order nor the event may exist afterwards. The tests make
 *   the COMMIT fail on purpose. Always release the client.
 * - An empty `items` list rejects with a RangeError before touching the database.
 *
 * Docs: https://microservices.io/patterns/data/transactional-outbox.html,
 * https://node-postgres.com/features/transactions
 */
import type { Pool, PoolClient } from 'pg';
import { todo } from '../../todo.ts';
import type { EventEnvelope } from './messages.ts';

export interface OrderLine {
  readonly productId: string;
  readonly sku: string;
  readonly quantity: number;
  readonly unitPriceMinor: number;
}

export interface PlaceOrderInput {
  readonly orderId: string;
  readonly customerId: string;
  readonly items: readonly OrderLine[];
  /** The request ID of the HTTP request placing the order. */
  readonly correlationId: string;
}

export interface OutboxDeps {
  readonly clock: () => Date;
  /** A new UUID for the event. */
  readonly newId: () => string;
}

export function appendToOutbox(client: PoolClient, events: readonly EventEnvelope[]): Promise<void> {
  return todo('4.5', 'appendToOutbox', client, events);
}

export function placeOrder(pool: Pool, deps: OutboxDeps, input: PlaceOrderInput): Promise<EventEnvelope> {
  return todo('4.5', 'placeOrder', pool, deps, input);
}
