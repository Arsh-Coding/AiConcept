import type pg from 'pg';
import type { PoolClient } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { handleOnce, type HandleResult } from '#impl/4.5-outbox/consumer.ts';
import { deferred, makeEvent, rejection, settled, waitUntil } from './fixtures.ts';
import { startDatabase, type TestDatabase } from './pg-container.ts';

let db: TestDatabase;
let pool: pg.Pool;

beforeAll(async () => {
  db = await startDatabase();
  pool = db.pool({ max: 10 });
});
afterAll(async () => {
  await db.stop();
});
beforeEach(async () => {
  await db.reset();
  await pool.query(`INSERT INTO stock (sku, on_hand, reserved) VALUES ('TEE-M', 100, 0)`);
});

/** The side effect: reserve `quantity` of TEE-M, through the transaction's client. */
function reserve(quantity: number, calls: { count: number } = { count: 0 }) {
  return async (client: PoolClient) => {
    calls.count += 1;
    await client.query(`UPDATE stock SET reserved = reserved + $1 WHERE sku = 'TEE-M'`, [quantity]);
  };
}

async function reserved(): Promise<number> {
  const { rows } = await pool.query<{ reserved: number }>(`SELECT reserved FROM stock WHERE sku = 'TEE-M'`);
  return rows[0]?.reserved ?? -1;
}

async function processed(): Promise<{ consumer: string; message_id: string }[]> {
  const { rows } = await pool.query<{ consumer: string; message_id: string }>(
    'SELECT consumer, message_id FROM processed_messages ORDER BY consumer',
  );
  return rows;
}

describe('3. idempotent consumer', () => {
  it('applies a new message and records it', async () => {
    const message = makeEvent({ type: 'inventory.reserve' });
    expect(await handleOnce(pool, 'inventory', message, reserve(2))).toBe('applied');
    expect(await reserved()).toBe(2);
    expect(await processed()).toEqual([{ consumer: 'inventory', message_id: message.id }]);
  });

  it('does not call apply for a redelivery', async () => {
    const message = makeEvent({ type: 'inventory.reserve' });
    const calls = { count: 0 };
    expect(await handleOnce(pool, 'inventory', message, reserve(2, calls))).toBe('applied');
    expect(await handleOnce(pool, 'inventory', message, reserve(2, calls))).toBe('duplicate');
    expect(await handleOnce(pool, 'inventory', message, reserve(2, calls))).toBe('duplicate');
    expect(calls.count).toBe(1);
    expect(await reserved()).toBe(2);
    expect(await processed()).toHaveLength(1);
  });

  it('deduplicates per consumer: another consumer applies the same message', async () => {
    const message = makeEvent({ type: 'order.cancelled' });
    expect(await handleOnce(pool, 'inventory', message, reserve(1))).toBe('applied');
    expect(await handleOnce(pool, 'payments', message, reserve(1))).toBe('applied');
    expect(await reserved()).toBe(2);
    expect(await processed()).toEqual([
      { consumer: 'inventory', message_id: message.id },
      { consumer: 'payments', message_id: message.id },
    ]);
  });

  it("rolls back the record and apply's writes when apply throws, so a redelivery applies it", async () => {
    const message = makeEvent({ type: 'inventory.reserve' });
    const failure = new Error('payments service unavailable');
    const error = await rejection(
      handleOnce(pool, 'inventory', message, async (client) => {
        await client.query(`UPDATE stock SET reserved = reserved + 5 WHERE sku = 'TEE-M'`);
        throw failure;
      }),
    );
    expect(error).toBe(failure);
    expect(await reserved(), "apply's write was rolled back").toBe(0);
    expect(await processed(), 'nothing was recorded').toEqual([]);

    expect(await handleOnce(pool, 'inventory', message, reserve(5))).toBe('applied');
    expect(await reserved()).toBe(5);
  });

  it('applies once when two instances get the same message at the same moment', async () => {
    const message = makeEvent({ type: 'inventory.reserve' });
    const instanceA = db.pool({ name: 'consumer-a' });
    const instanceB = db.pool({ name: 'consumer-b' });
    const calls = { count: 0 };
    const aInside = deferred();
    const releaseA = deferred();

    // A applies and then holds its transaction open until the test lets go.
    const first = handleOnce(instanceA, 'inventory', message, async (client) => {
      await reserve(3, calls)(client);
      aInside.resolve();
      await releaseA.promise;
    });
    await Promise.race([aInside.promise, first]);

    // B starts while A's transaction is open. Wait until B is blocked behind A's transaction,
    // has finished, or has called apply itself, then let A commit.
    const second = handleOnce(instanceB, 'inventory', message, reserve(3, calls));
    const secondDone = settled(second);
    await waitUntil(
      async () => calls.count > 1 || secondDone() || (await db.waitingForLock('consumer-b')),
      'the second delivery waits for the first one',
    ).finally(() => {
      releaseA.resolve();
    });

    const results: HandleResult[] = await Promise.all([first, second]);
    expect(results).toEqual(['applied', 'duplicate']);
    expect(calls.count, 'apply calls').toBe(1);
    expect(await reserved()).toBe(3);
  });

  it('applies once out of 20 simultaneous deliveries on two instances', async () => {
    const message = makeEvent({ type: 'inventory.reserve' });
    const instances = [db.pool({ name: 'burst-a', max: 10 }), db.pool({ name: 'burst-b', max: 10 })];
    const calls = { count: 0 };
    const results = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        handleOnce(instances[i % 2] ?? pool, 'inventory', message, reserve(1, calls)),
      ),
    );
    expect(results.filter((result) => result === 'applied')).toHaveLength(1);
    expect(results.filter((result) => result === 'duplicate')).toHaveLength(19);
    expect(calls.count).toBe(1);
    expect(await reserved()).toBe(1);
  });

  it('returns the client to the pool after an apply, a duplicate and a failure', async () => {
    const single = db.pool({ name: 'consumer-single', max: 1 });
    const message = makeEvent();
    await handleOnce(single, 'inventory', message, reserve(1));
    await handleOnce(single, 'inventory', message, reserve(1));
    await rejection(
      handleOnce(single, 'inventory', makeEvent(), () => Promise.reject(new Error('handler failed'))),
    );
    expect(await handleOnce(single, 'inventory', makeEvent(), reserve(1))).toBe('applied');
    expect(await reserved()).toBe(2);
  });
});
