/** Reference solution for lab 4.5, exercise 1. */
import type { Pool, PoolClient } from 'pg';
import type { EventEnvelope } from '../../exercises/4.5-outbox/messages.ts';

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
  readonly correlationId: string;
}

export interface OutboxDeps {
  readonly clock: () => Date;
  readonly newId: () => string;
}

export async function appendToOutbox(client: PoolClient, events: readonly EventEnvelope[]): Promise<void> {
  for (const event of events) {
    // The client, never the pool: the rows must commit or roll back with the caller's transaction.
    await client.query(
      `INSERT INTO outbox (id, order_id, type, payload, created_at, next_attempt_at)
       VALUES ($1, $2, $3, $4, $5, $5)`,
      [event.id, event.orderId, event.type, JSON.stringify(event), event.occurredAt],
    );
  }
}

export async function placeOrder(
  pool: Pool,
  deps: OutboxDeps,
  input: PlaceOrderInput,
): Promise<EventEnvelope> {
  if (input.items.length === 0) throw new RangeError('An order needs at least one item');
  const now = deps.clock();
  const totalMinor = input.items.reduce((sum, item) => sum + item.quantity * item.unitPriceMinor, 0);
  const event: EventEnvelope = {
    id: deps.newId(),
    type: 'order.placed',
    occurredAt: now.toISOString(),
    version: 1,
    orderId: input.orderId,
    correlationId: input.correlationId,
    causationId: input.correlationId,
    data: { customerId: input.customerId, items: input.items, totalMinor, currency: 'USD' },
  };

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `INSERT INTO orders (id, customer_id, status, total_minor, currency, version, created_at, updated_at)
       VALUES ($1, $2, 'pending', $3, 'USD', 1, $4, $4)`,
      [input.orderId, input.customerId, totalMinor, now],
    );
    await appendToOutbox(client, [event]);
    // Deferred constraints run here, so even a COMMIT that fails leaves neither row behind.
    await client.query('COMMIT');
    return event;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
