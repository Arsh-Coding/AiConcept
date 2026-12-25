/**
 * Provided code (not an exercise): the names, event envelope and errors that the exercises, the
 * tests and the e-commerce spec share. Don't change it.
 */
import { z } from 'zod';

export const EXCHANGES = {
  /** Topic exchange for domain events; the routing key is the event type. */
  events: 'shop.events',
  /** Direct exchange for delayed retries; the routing key is the retry queue's name. */
  retry: 'shop.retry',
  /** Direct exchange for dead letters; the routing key is the failing queue's name. */
  deadLetter: 'shop.dlx',
} as const;

/** One retry queue per delay, so changing a delay creates a new queue instead of a 406 on redeclare. */
export function retryQueueName(queue: string, delayMs: number): string {
  return `${queue}.retry.${delayMs}`;
}

export function deadLetterQueueName(queue: string): string {
  return `${queue}.dlq`;
}

/**
 * Headers the consumer sets. They don't start with `x-`: RabbitMQ treats `x-` headers as its own,
 * and since 3.13 it ignores an `x-death` header that a client publishes.
 */
export const HEADERS = {
  /** The attempt the next delivery will be: absent on the first delivery (attempt 1), 2 on the first retry. */
  attempt: 'shop-attempt',
  /** Why the message is in the DLQ: a DeadLetterReason. */
  reason: 'shop-dead-letter-reason',
  /** The last error message, at most 1,000 characters. */
  error: 'shop-error',
  /** The queue whose consumer gave up. */
  failedQueue: 'shop-failed-queue',
  /** When the consumer gave up, as an ISO timestamp from the injected clock. */
  failedAt: 'shop-failed-at',
} as const;

export type DeadLetterReason = 'retries-exhausted' | 'non-retryable' | 'invalid-message';

/** The event types of the order flow (see the e-commerce spec). */
export const EVENT_TYPES = [
  'order.placed',
  'inventory.reserved',
  'inventory.reservation_failed',
  'payment.authorized',
  'payment.failed',
  'payment.captured',
  'order.confirmed',
  'order.cancelled',
  'inventory.released',
  'payment.voided',
] as const;

/** Every message body is one of these, as JSON. */
export const eventEnvelopeSchema = z.object({
  id: z.uuid(),
  type: z.string().min(1),
  occurredAt: z.iso.datetime(),
  version: z.literal(1),
  orderId: z.uuid(),
  /** The request ID of the HTTP request that started the flow: joins logs across processes. */
  correlationId: z.string().min(1).max(128),
  /** The ID of the request, event or command that directly caused this one. */
  causationId: z.string().min(1).max(128),
  data: z.record(z.string(), z.unknown()),
});

export type EventEnvelope = z.infer<typeof eventEnvelopeSchema>;

/** The broker returned a mandatory message because no queue was bound for its routing key. */
export class UnroutableError extends Error {
  readonly exchange: string;
  readonly routingKey: string;
  readonly messageId: string;

  constructor(exchange: string, routingKey: string, messageId: string) {
    super(`Message ${messageId} to "${exchange}" with routing key "${routingKey}" reached no queue`);
    this.name = 'UnroutableError';
    this.exchange = exchange;
    this.routingKey = routingKey;
    this.messageId = messageId;
  }
}

/** Thrown by a handler when retrying can't help (bad data, a broken business rule): straight to the DLQ. */
export class NonRetryableError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'NonRetryableError';
  }
}
