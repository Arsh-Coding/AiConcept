/**
 * Exercise 3 (checkpoint 4.4): a consumer that retries, dead-letters and stops cleanly.
 *
 * A consumer that acks before its work is done loses messages when it crashes; one that requeues
 * failures straight back to the head of the queue spins on a poison message at full speed; one
 * that exits on SIGTERM mid-message leaves the work half done. This consumer acks after the work,
 * retries through delay queues, sends hopeless messages to a dead-letter queue with the reason, and
 * drains in-flight messages before it stops. It builds on exercises 1 and 2: the tests declare your
 * topology, and the consumer republishes through your publisher.
 *
 * TODO: implement `startConsumer(connection, options, handler)`. Names are in ./messaging.ts.
 * - Open a channel (listen for 'error' on it), set `prefetch(options.prefetch)`, and consume
 *   `options.queue` with manual acks.
 * - For each message: parse the body as JSON and validate it with `eventEnvelopeSchema`. Then call
 *   the handler with { event, attempt, redelivered }, where `attempt` is the `shop-attempt` header
 *   (1 when absent) and `redelivered` is the broker's flag.
 *   - Handler resolves: ack.
 *   - Handler throws and attempt n has a delay (n <= retryDelaysMs.length): publish the message to
 *     `shop.retry` with routing key `retryQueueName(queue, retryDelaysMs[n - 1])` and header
 *     `shop-attempt: n + 1`, wait for the confirm, then ack. The broker brings it back after the delay.
 *   - Handler throws NonRetryableError, or the last attempt fails: publish to `shop.dlx` with routing
 *     key = the queue name, headers `shop-attempt` (n), `shop-dead-letter-reason`
 *     ('non-retryable' or 'retries-exhausted'), `shop-error` (the error message, at most 1,000
 *     characters), `shop-failed-queue`, `shop-failed-at` (options.clock(), ISO), then ack.
 *   - The body isn't JSON or isn't a valid envelope: the same, with reason 'invalid-message',
 *     without calling the handler.
 *   - Copies keep the body, messageId (generate a UUID if missing), type, timestamp, and the
 *     application headers. Drop `x-` headers: they belong to the broker (x-death, x-delivery-count).
 *   - Publish first, ack second. If the publish fails (unroutable, nacked, channel closed), don't
 *     ack: requeue with `channel.reject(message, true)`. From RabbitMQ 4.3, nack with requeue no
 *     longer counts toward the quorum queue's delivery limit; reject does in every version.
 * - `stop()`: cancel the consumer (no new deliveries), wait until every message already delivered
 *   has been acked or requeued, then close the channel. Messages arrive concurrently up to
 *   `prefetch`, so keep track of the ones in progress.
 *
 * Docs: https://www.rabbitmq.com/docs/4.2/confirms#acknowledgement-modes,
 * https://www.rabbitmq.com/docs/4.2/consumers#acknowledgement-modes,
 * https://amqp-node.github.io/amqplib/channel_api.html#channel_consume
 */
import type { ChannelModel } from 'amqplib';
import { todo } from '../../todo.ts';
import type { EventEnvelope } from './messaging.ts';
import type { Publisher } from './publisher.ts';

export interface Delivery {
  readonly event: EventEnvelope;
  /** 1 for the first try, 2 for the first retry, and so on. */
  readonly attempt: number;
  /** True when the broker delivers it again because a consumer died or closed its channel without acking. */
  readonly redelivered: boolean;
}

export type Handler = (delivery: Delivery) => Promise<void>;

export interface ConsumerOptions {
  readonly queue: string;
  /** Unacked messages this consumer holds at most. */
  readonly prefetch: number;
  /** The same delays as the queue's topology: attempt n waits retryDelaysMs[n - 1] before attempt n + 1. */
  readonly retryDelaysMs: readonly number[];
  /** Your publisher from exercise 2, for retries and dead letters. */
  readonly publisher: Publisher;
  readonly clock: () => Date;
}

export interface Consumer {
  /** Stops taking messages and resolves once the ones in progress are finished. */
  stop(): Promise<void>;
}

export function startConsumer(
  connection: ChannelModel,
  options: ConsumerOptions,
  handler: Handler,
): Promise<Consumer> {
  return todo('4.4', 'startConsumer', connection, options, handler);
}
