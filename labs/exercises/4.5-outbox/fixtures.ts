/**
 * Provided test helpers: events, outbox rows written directly, a fake publisher, and ways to make
 * one test step wait for another. Don't change them.
 */
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import type pg from 'pg';
import type { EventEnvelope, Publisher } from './messages.ts';

/** The tests' clock starts here, as in the e-commerce spec. */
export const T0 = new Date('2030-01-15T09:00:00.000Z');
export const at = (ms: number): Date => new Date(T0.getTime() + ms);

export function makeEvent(overrides: Partial<EventEnvelope> = {}): EventEnvelope {
  return {
    id: randomUUID(),
    type: 'order.placed',
    occurredAt: T0.toISOString(),
    version: 1,
    orderId: randomUUID(),
    correlationId: 'req-test',
    causationId: 'req-test',
    data: {},
    ...overrides,
  };
}

export interface OutboxRowSpec {
  readonly event?: Partial<EventEnvelope>;
  readonly createdAt?: Date;
  readonly nextAttemptAt?: Date;
  readonly attempts?: number;
  readonly publishedAt?: Date | null;
}

/** Writes outbox rows directly (as exercise 1 would) and returns their events in the given order. */
export async function insertOutbox(pool: pg.Pool, specs: readonly OutboxRowSpec[]): Promise<EventEnvelope[]> {
  const events: EventEnvelope[] = [];
  for (const spec of specs) {
    const createdAt = spec.createdAt ?? T0;
    const event = makeEvent({ occurredAt: createdAt.toISOString(), ...spec.event });
    await pool.query(
      `INSERT INTO outbox (id, order_id, type, payload, created_at, next_attempt_at, attempts, published_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        event.id,
        event.orderId,
        event.type,
        JSON.stringify(event),
        createdAt,
        spec.nextAttemptAt ?? createdAt,
        spec.attempts ?? 0,
        spec.publishedAt ?? null,
      ],
    );
    events.push(event);
  }
  return events;
}

export interface OutboxRow {
  readonly id: string;
  readonly orderId: string;
  readonly type: string;
  readonly payload: unknown;
  readonly createdAt: Date;
  readonly publishedAt: Date | null;
  readonly attempts: number;
  readonly nextAttemptAt: Date;
  readonly lastError: string | null;
}

/** Every outbox row, in (created_at, id) order. */
export async function readOutbox(pool: pg.Pool): Promise<OutboxRow[]> {
  const { rows } = await pool.query<OutboxRow>(
    `SELECT id, order_id AS "orderId", type, payload, created_at AS "createdAt",
            published_at AS "publishedAt", attempts, next_attempt_at AS "nextAttemptAt",
            last_error AS "lastError"
       FROM outbox ORDER BY created_at, id`,
  );
  return rows;
}

export async function outboxRow(pool: pg.Pool, id: string): Promise<OutboxRow> {
  const row = (await readOutbox(pool)).find((candidate) => candidate.id === id);
  if (row === undefined) throw new Error(`No outbox row ${id}`);
  return row;
}

export interface FakePublisher extends Publisher {
  /** Every event handed to publish() and confirmed, in order. A republished event appears again. */
  readonly published: EventEnvelope[];
  /** From now on, publishing an event with one of these IDs rejects with `message`. */
  failFor(ids: readonly string[], message?: string): void;
  /**
   * Runs inside publish(), after the broker "confirmed" the event and before publish() resolves:
   * lets a test hold the relay at that point, or crash it there.
   */
  onPublish(hook: (event: EventEnvelope) => Promise<void>): void;
}

export function createFakePublisher(): FakePublisher {
  const published: EventEnvelope[] = [];
  const failing = new Map<string, string>();
  let hook: ((event: EventEnvelope) => Promise<void>) | undefined;
  return {
    published,
    failFor(ids, message = 'broker unavailable') {
      for (const id of ids) failing.set(id, message);
    },
    onPublish(next) {
      hook = next;
    },
    async publish(event) {
      const failure = failing.get(event.id);
      if (failure !== undefined) throw new Error(failure);
      published.push(event);
      await hook?.(event);
    },
  };
}

export interface Deferred<T> {
  readonly promise: Promise<T>;
  resolve(value: T): void;
}

export function deferred<T = void>(): Deferred<T> {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

/**
 * Polls `check` until it returns true; fails after 5 seconds with `what`. Used to wait for a state
 * that can only be observed from outside (a session waiting for a lock), never to wait for time.
 */
export async function waitUntil(check: () => Promise<boolean> | boolean, what: string): Promise<void> {
  for (let elapsed = 0; elapsed < 5_000; elapsed += 10) {
    if (await check()) return;
    await delay(10);
  }
  throw new Error(`Timed out waiting until ${what}`);
}

/** Tracks whether a promise has settled, without handling its rejection for the caller. */
export function settled(promise: Promise<unknown>): () => boolean {
  let done = false;
  promise.then(
    () => (done = true),
    () => (done = true),
  );
  return () => done;
}

/**
 * The error a promise rejects with. A stub's "Not implemented yet" error is rethrown, so a test
 * that expects a failure can't pass before the exercise is done.
 */
export async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    rethrowTodo(error);
    return error;
  }
  throw new Error('Expected the promise to reject, but it resolved');
}

export function rethrowTodo(error: unknown): void {
  if (error instanceof Error && error.message.startsWith('Not implemented yet')) throw error;
}
