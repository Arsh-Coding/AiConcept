import type pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { relayBatch, type RelayOptions } from '#impl/4.5-outbox/relay.ts';
import {
  at,
  createFakePublisher,
  deferred,
  insertOutbox,
  outboxRow,
  readOutbox,
  rethrowTodo,
} from './fixtures.ts';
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

const options: RelayOptions = { batchSize: 100, now: () => at(10_000), backoffMs: () => 1_000 };
const ids = (events: readonly { id: string }[]) => events.map((event) => event.id);

describe('2. relay', () => {
  it('publishes due rows oldest first, at most batchSize per pass, and marks them published', async () => {
    const events = await insertOutbox(pool, [
      { createdAt: at(2) },
      { createdAt: at(0) },
      { createdAt: at(1) },
      { createdAt: at(3) },
    ]);
    const oldestFirst = [events[1], events[2], events[0], events[3]].map((event) => event?.id);
    const publisher = createFakePublisher();

    const first = await relayBatch(pool, publisher, { ...options, batchSize: 3 });
    expect(first).toEqual({ published: oldestFirst.slice(0, 3), failed: [] });
    const second = await relayBatch(pool, publisher, { ...options, batchSize: 3 });
    expect(second).toEqual({ published: oldestFirst.slice(3), failed: [] });

    expect(ids(publisher.published)).toEqual(oldestFirst);
    expect(publisher.published).toEqual([events[1], events[2], events[0], events[3]]);
    for (const row of await readOutbox(pool)) {
      expect(row.publishedAt, row.id).toEqual(at(10_000));
      expect(row.attempts).toBe(0);
    }
  });

  it('breaks created_at ties by id', async () => {
    const events = await insertOutbox(pool, [
      { createdAt: at(0) },
      { createdAt: at(0) },
      { createdAt: at(0) },
    ]);
    const publisher = createFakePublisher();
    await relayBatch(pool, publisher, options);
    expect(ids(publisher.published)).toEqual(ids(events).sort());
  });

  it('skips rows already published and rows not due yet', async () => {
    const [due, published, later] = await insertOutbox(pool, [
      { createdAt: at(0) },
      { createdAt: at(1), publishedAt: at(5) },
      { createdAt: at(2), nextAttemptAt: at(10_001) },
    ]);
    const publisher = createFakePublisher();
    expect(await relayBatch(pool, publisher, options)).toEqual({ published: [due?.id], failed: [] });
    expect((await outboxRow(pool, published?.id ?? '')).publishedAt).toEqual(at(5));
    expect((await outboxRow(pool, later?.id ?? '')).publishedAt).toBeNull();
    expect(await relayBatch(pool, publisher, { ...options, now: () => at(10_001) })).toEqual({
      published: [later?.id],
      failed: [],
    });
  });

  it('keeps a failed row unpublished, records the error and backs off, and still publishes the rest', async () => {
    const [ok, bad, alsoOk] = await insertOutbox(pool, [
      { createdAt: at(0) },
      { createdAt: at(1), attempts: 2 },
      { createdAt: at(2) },
    ]);
    const publisher = createFakePublisher();
    publisher.failFor([bad?.id ?? ''], 'connection closed: 320 (CONNECTION-FORCED)');
    const asked: number[] = [];
    const backoffMs = (attempts: number) => {
      asked.push(attempts);
      return 4_000;
    };

    const result = await relayBatch(pool, publisher, { ...options, backoffMs });
    expect(result).toEqual({ published: [ok?.id, alsoOk?.id], failed: [bad?.id] });
    expect(asked, 'backoffMs gets the attempts before this failure').toEqual([2]);
    expect(await outboxRow(pool, bad?.id ?? '')).toMatchObject({
      publishedAt: null,
      attempts: 3,
      lastError: 'connection closed: 320 (CONNECTION-FORCED)',
      nextAttemptAt: at(14_000),
    });
  });

  it('retries a failed row once it is due again', async () => {
    const [event] = await insertOutbox(pool, [{ createdAt: at(0) }]);
    const publisher = createFakePublisher();
    publisher.failFor([event?.id ?? '']);
    await relayBatch(pool, publisher, { ...options, backoffMs: () => 2_500 });

    const working = createFakePublisher();
    expect(await relayBatch(pool, working, { ...options, now: () => at(12_499) })).toEqual({
      published: [],
      failed: [],
    });
    expect(await relayBatch(pool, working, { ...options, now: () => at(12_500) })).toEqual({
      published: [event?.id],
      failed: [],
    });
    expect(await outboxRow(pool, event?.id ?? '')).toMatchObject({ attempts: 1, publishedAt: at(12_500) });
  });

  it('cuts a long error message to 1,000 characters', async () => {
    const [event] = await insertOutbox(pool, [{}]);
    const publisher = createFakePublisher();
    publisher.failFor([event?.id ?? ''], 'x'.repeat(5_000));
    await relayBatch(pool, publisher, options);
    const { lastError } = await outboxRow(pool, event?.id ?? '');
    expect(lastError?.length).toBeGreaterThan(0);
    expect(lastError?.length).toBeLessThanOrEqual(1_000);
  });

  it('skips rows another relay holds instead of waiting for them', async () => {
    const events = await insertOutbox(
      pool,
      Array.from({ length: 10 }, (_, i) => ({ createdAt: at(i) })),
    );
    const relayA = db.pool({ name: 'relay-a' });
    // If relay B waits for A's row locks, its claim fails after 2 s instead of hanging the test.
    const relayB = db.pool({ name: 'relay-b', lockTimeoutMs: 2_000 });
    const publisherA = createFakePublisher();
    const publisherB = createFakePublisher();
    const aIsPublishing = deferred();
    const releaseA = deferred();
    publisherA.onPublish(async () => {
      aIsPublishing.resolve();
      await releaseA.promise; // A holds its five rows (and their locks) until the test lets go
    });

    const passA = relayBatch(relayA, publisherA, { ...options, batchSize: 5 });
    await Promise.race([aIsPublishing.promise, passA]);
    // B runs its whole pass while A is still inside its transaction; A goes on once B is done.
    const resultB = await relayBatch(relayB, publisherB, { ...options, batchSize: 10 }).finally(() => {
      releaseA.resolve();
    });
    const resultA = await passA;

    expect(resultA.published).toEqual(ids(events.slice(0, 5)));
    expect(resultB.published).toEqual(ids(events.slice(5)));
    expect(ids(publisherA.published)).toEqual(ids(events.slice(0, 5)));
    expect(ids(publisherB.published)).toEqual(ids(events.slice(5)));
  });

  it('publishes every row exactly once while four relays drain the outbox together', async () => {
    const events = await insertOutbox(
      pool,
      Array.from({ length: 120 }, (_, i) => ({ createdAt: at(i) })),
    );
    const publisher = createFakePublisher();
    const relays = ['r1', 'r2', 'r3', 'r4'].map((name) => db.pool({ name: `drain-${name}`, max: 1 }));
    await Promise.all(
      relays.map(async (relay) => {
        for (;;) {
          const result = await relayBatch(relay, publisher, { ...options, batchSize: 7 });
          if (result.published.length === 0) return;
        }
      }),
    );
    expect(ids(publisher.published).sort()).toEqual(ids(events).sort());
    expect((await readOutbox(pool)).filter((row) => row.publishedAt === null)).toEqual([]);
  });

  it('publishes again after a crash between the publish and the commit: a duplicate, never a loss', async () => {
    const [first, second] = await insertOutbox(pool, [{ createdAt: at(0) }, { createdAt: at(1) }]);
    const crashing = db.pool({ name: 'relay-crash' });
    const publisher = createFakePublisher();
    let crashed = false;
    publisher.onPublish(async () => {
      if (crashed) return;
      crashed = true;
      await db.crash('relay-crash'); // the broker confirmed, then the relay's process died
    });

    await relayBatch(crashing, publisher, options).catch(rethrowTodo);
    expect(crashed, 'the relay published').toBe(true);
    expect(
      (await readOutbox(pool)).map((row) => row.publishedAt),
      'nothing was committed as published',
    ).toEqual([null, null]);

    const restarted = db.pool({ name: 'relay-restarted' });
    await relayBatch(restarted, publisher, options);
    const publishedIds = ids(publisher.published);
    expect(
      publishedIds.filter((id) => id === first?.id),
      'the first row was published twice',
    ).toHaveLength(2);
    expect(publishedIds).toContain(second?.id);
    expect((await readOutbox(pool)).map((row) => row.publishedAt)).toEqual([at(10_000), at(10_000)]);
  });

  it('returns the client to the pool after every pass', async () => {
    const single = db.pool({ name: 'relay-single', max: 1 });
    const [event] = await insertOutbox(pool, [{}]);
    const publisher = createFakePublisher();
    publisher.failFor([event?.id ?? '']);
    await relayBatch(single, publisher, options);
    await relayBatch(single, publisher, options);
    expect(await relayBatch(single, createFakePublisher(), options)).toEqual({ published: [], failed: [] });
    const { rows } = await single.query<{ one: number }>('SELECT 1 AS one');
    expect(rows).toEqual([{ one: 1 }]);
  });
});
