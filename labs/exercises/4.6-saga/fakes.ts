/**
 * Provided test doubles for the orchestrator (exercise 2): an in-memory saga repository with
 * version checks, a message bus that can crash on cue, a clock that only moves when told, and
 * predictable IDs. Don't change them.
 *
 * Every repository call waits a turn of the event loop before it does its work, like a database
 * round trip, so two handlers running at once really interleave.
 */
import { setImmediate as nextTurn } from 'node:timers/promises';
import {
  VersionConflictError,
  type MessageBus,
  type OutgoingMessage,
  type SagaRecord,
  type SagaRepository,
} from './model.ts';

export interface MemoryRepository extends SagaRepository {
  /** The stored record, read without waiting. */
  peek(orderId: string): SagaRecord | undefined;
  /** Every message ever queued, in order, with whether it was marked sent. */
  readonly queued: readonly { readonly message: OutgoingMessage; readonly sent: boolean }[];
}

export function createMemoryRepository(): MemoryRepository {
  const records = new Map<string, SagaRecord>();
  const queued: { message: OutgoingMessage; sent: boolean }[] = [];
  return {
    queued,
    peek: (orderId) => records.get(orderId),
    async load(orderId) {
      await nextTurn();
      const record = records.get(orderId);
      return record === undefined ? undefined : structuredClone(record);
    },
    async save(record, expectedVersion, messages) {
      await nextTurn();
      const stored = records.get(record.order.orderId)?.version ?? 0;
      if (stored !== expectedVersion)
        throw new VersionConflictError(record.order.orderId, expectedVersion, stored);
      if (record.version !== expectedVersion + 1) {
        throw new Error(`A save must set version to ${expectedVersion + 1}, got ${record.version}`);
      }
      records.set(record.order.orderId, structuredClone(record));
      for (const message of messages) queued.push({ message: structuredClone(message), sent: false });
    },
    async unsent() {
      await nextTurn();
      return queued.filter((entry) => !entry.sent).map((entry) => structuredClone(entry.message));
    },
    async markSent(messageId) {
      await nextTurn();
      for (const entry of queued) if (entry.message.id === messageId) entry.sent = true;
    },
    async due(now) {
      await nextTurn();
      return [...records.values()]
        .filter((record) => record.deadlineAt !== null && Date.parse(record.deadlineAt) <= now.getTime())
        .map((record) => structuredClone(record));
    },
  };
}

/** The process died at this point: nothing after it ran. */
export class CrashError extends Error {
  constructor(message = 'The process crashed') {
    super(message);
    this.name = 'CrashError';
  }
}

export interface FakeBus extends MessageBus {
  /** Messages the broker accepted, in order. A message sent twice appears twice. */
  readonly sent: readonly OutgoingMessage[];
  /** The `nth` send from now (1 = the next one) crashes before its message reaches the broker. */
  crashBeforeSend(nth?: number): void;
  /** The next send reaches the broker, then the process crashes before it learns so. */
  crashAfterSend(): void;
  ofType(type: OutgoingMessage['type']): OutgoingMessage[];
}

export function createFakeBus(): FakeBus {
  const sent: OutgoingMessage[] = [];
  let sendsUntilCrash = 0;
  let crashAfter = false;
  return {
    sent,
    crashBeforeSend(nth = 1) {
      sendsUntilCrash = nth;
    },
    crashAfterSend() {
      crashAfter = true;
    },
    ofType: (type) => sent.filter((message) => message.type === type),
    async send(message) {
      await nextTurn();
      if (sendsUntilCrash > 0) {
        sendsUntilCrash -= 1;
        if (sendsUntilCrash === 0) throw new CrashError(`Crashed before sending ${message.type}`);
      }
      sent.push(structuredClone(message));
      if (crashAfter) {
        crashAfter = false;
        throw new CrashError(`Crashed right after sending ${message.type}`);
      }
    },
  };
}

export interface FakeClock {
  readonly now: () => Date;
  advance(ms: number): void;
}

export function createClock(start = new Date('2030-01-15T09:00:00.000Z')): FakeClock {
  let current = start.getTime();
  return {
    now: () => new Date(current),
    advance(ms) {
      current += ms;
    },
  };
}

/** IDs `msg-1`, `msg-2`, ... */
export function sequentialIds(prefix = 'msg'): () => string {
  let next = 0;
  return () => `${prefix}-${++next}`;
}
