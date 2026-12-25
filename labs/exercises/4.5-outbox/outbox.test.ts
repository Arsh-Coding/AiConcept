import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { appendToOutbox, placeOrder, type PlaceOrderInput } from '#impl/4.5-outbox/outbox.ts';
import { T0, makeEvent, readOutbox, rejection } from './fixtures.ts';
import { eventEnvelopeSchema, orderPlacedDataSchema } from './messages.ts';
import { startDatabase, type TestDatabase } from './pg-container.ts';

let db: TestDatabase;
let pool: pg.Pool;

beforeAll(async () => {
  db = await startDatabase();
  pool = db.pool();
});
afterAll(async () => {
  await db.stop();
});
beforeEach(async () => {
  await db.reset();
});

const EVENT_ID = '00000000-0000-4000-8000-0000000000e1';
const deps = { clock: () => T0, newId: () => EVENT_ID };

function orderInput(overrides: Partial<PlaceOrderInput> = {}): PlaceOrderInput {
  return {
    orderId: randomUUID(),
    customerId: randomUUID(),
    correlationId: 'req-7Hq2mK9p',
    items: [
      { productId: randomUUID(), sku: 'TEE-M', quantity: 2, unitPriceMinor: 1999 },
      { productId: randomUUID(), sku: 'MUG', quantity: 1, unitPriceMinor: 850 },
    ],
    ...overrides,
  };
}

async function count(table: 'orders' | 'outbox'): Promise<number> {
  const { rows } = await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${table}`);
  return rows[0]?.n ?? 0;
}

describe('1. outbox', () => {
  it('writes the order and its order.placed event', async () => {
    const input = orderInput();
    const event = await placeOrder(pool, deps, input);

    expect(eventEnvelopeSchema.parse(event)).toEqual(event);
    expect(event).toMatchObject({
      id: EVENT_ID,
      type: 'order.placed',
      occurredAt: T0.toISOString(),
      version: 1,
      orderId: input.orderId,
      correlationId: input.correlationId,
      causationId: input.correlationId,
    });
    expect(orderPlacedDataSchema.parse(event.data)).toEqual({
      customerId: input.customerId,
      items: input.items,
      totalMinor: 2 * 1999 + 850,
      currency: 'USD',
    });

    const { rows: orders } = await pool.query<Record<string, unknown>>('SELECT * FROM orders');
    expect(orders).toEqual([
      {
        id: input.orderId,
        customer_id: input.customerId,
        status: 'pending',
        total_minor: 4848,
        currency: 'USD',
        version: 1,
        created_at: T0,
        updated_at: T0,
      },
    ]);
    expect(await readOutbox(pool)).toEqual([
      {
        id: EVENT_ID,
        orderId: input.orderId,
        type: 'order.placed',
        payload: event,
        createdAt: T0,
        publishedAt: null,
        attempts: 0,
        nextAttemptAt: T0,
        lastError: null,
      },
    ]);
  });

  it.each(['outbox', 'orders'] as const)(
    'keeps neither the order nor the event when the COMMIT fails (a deferred check on %s)',
    async (table) => {
      const failing = db.pool({ name: `fail-on-${table}`, failCommitOn: table });
      const error = await rejection(placeOrder(failing, deps, orderInput()));
      expect(String(error)).toContain('COMMIT failed on purpose');
      expect(await count('orders')).toBe(0);
      expect(await count('outbox')).toBe(0);
    },
  );

  it('adds no second event when the same order is placed again', async () => {
    const input = orderInput();
    await placeOrder(pool, deps, input);
    const retry = { clock: () => T0, newId: () => randomUUID() };
    const error = await rejection(placeOrder(pool, retry, input));
    expect(String(error)).toContain('duplicate key');
    expect(await count('orders')).toBe(1);
    expect(await count('outbox')).toBe(1);
  });

  it('rejects an order without items before writing anything', async () => {
    const error = await rejection(placeOrder(pool, deps, orderInput({ items: [] })));
    expect(error).toBeInstanceOf(RangeError);
    expect(await count('orders')).toBe(0);
    expect(await count('outbox')).toBe(0);
  });

  it('returns the client to the pool every time', async () => {
    const single = db.pool({ name: 'single', max: 1 });
    await placeOrder(single, { clock: () => T0, newId: randomUUID }, orderInput());
    const duplicate = orderInput();
    await placeOrder(single, { clock: () => T0, newId: randomUUID }, duplicate);
    await rejection(placeOrder(single, { clock: () => T0, newId: randomUUID }, duplicate));
    await placeOrder(single, { clock: () => T0, newId: randomUUID }, orderInput());
    const { rows } = await single.query<{ n: number }>('SELECT count(*)::int AS n FROM orders');
    expect(rows[0]?.n).toBe(3);
  });

  it("appendToOutbox writes through the caller's transaction", async () => {
    const occurredAt = new Date(T0.getTime() + 1_500);
    const events = [
      makeEvent({ occurredAt: occurredAt.toISOString() }),
      makeEvent({ type: 'order.confirmed' }),
    ];
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await appendToOutbox(client, events);
      const inside = await client.query<{ n: number }>('SELECT count(*)::int AS n FROM outbox');
      expect(inside.rows[0]?.n, 'rows visible inside the transaction').toBe(2);
      await client.query('ROLLBACK');
      expect(await count('outbox'), 'rows left after a rollback').toBe(0);

      await client.query('BEGIN');
      await appendToOutbox(client, events);
      await client.query('COMMIT');
    } finally {
      client.release();
    }
    const rows = await readOutbox(pool);
    expect(rows.find((row) => row.id === events[0]?.id)).toEqual({
      id: events[0]?.id,
      orderId: events[0]?.orderId,
      type: 'order.placed',
      payload: events[0],
      createdAt: occurredAt,
      publishedAt: null,
      attempts: 0,
      nextAttemptAt: occurredAt,
      lastError: null,
    });
    expect(rows.map((row) => row.type).sort()).toEqual(['order.confirmed', 'order.placed']);
  });
});
