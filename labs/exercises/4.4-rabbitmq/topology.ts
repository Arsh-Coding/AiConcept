/**
 * Exercise 1 (checkpoint 4.4): declare the shop's RabbitMQ topology.
 *
 * Every process declares the topology it needs at startup. Declaring is idempotent when the
 * arguments match, and a 406 PRECONDITION_FAILED channel error when they don't, so the topology
 * lives in one function that every process calls. Each consumer gets its own queue, so one slow or
 * failing consumer never blocks the others, and its own retry queues and DLQ, so retries reach only
 * the consumer that failed.
 *
 * TODO: implement `declareTopology(channel, consumers, options)`. Names are in ./messaging.ts.
 * - Exchanges, all durable: `shop.events` (topic), `shop.retry` (direct), `shop.dlx` (direct).
 * - For each consumer:
 *   - Its main queue: durable, `x-queue-type: quorum`, dead-lettering to `shop.dlx` with the
 *     queue's own name as `x-dead-letter-routing-key`, `x-dead-letter-strategy: at-least-once`
 *     with `x-overflow: reject-publish` (required by at-least-once), and `x-delivery-limit` only
 *     when `options.deliveryLimit` is set. Bound to `shop.events` with each pattern in `bindings`.
 *   - One retry queue per entry in `retryDelaysMs`, named `retryQueueName(queue, delayMs)`:
 *     durable quorum, `x-message-ttl: delayMs`, dead-lettering to the default exchange ('') with
 *     the main queue's name as routing key (at-least-once, reject-publish), bound to `shop.retry`
 *     with its own name as routing key.
 *   - Its DLQ, `deadLetterQueueName(queue)`: durable quorum, bound to `shop.dlx` with the main
 *     queue's name as routing key.
 * - Running it twice changes nothing.
 * amqplib's assertQueue takes the x-arguments in `options.arguments`. (It also has named options
 * such as `deadLetterExchange` and `messageTtl` for some of them; either works.)
 *
 * Docs: https://www.rabbitmq.com/docs/4.2/quorum-queues, https://www.rabbitmq.com/docs/4.2/dlx,
 * https://www.rabbitmq.com/docs/4.2/ttl, https://amqp-node.github.io/amqplib/channel_api.html
 */
import type { Channel } from 'amqplib';
import { todo } from '../../todo.ts';

export interface ConsumerSpec {
  /** Main queue name, e.g. 'inventory.events'. */
  readonly queue: string;
  /** Routing-key patterns on shop.events, e.g. ['order.placed', 'payment.*']. */
  readonly bindings: readonly string[];
  /** One retry queue per delay: the n-th retry of a message waits retryDelaysMs[n - 1]. */
  readonly retryDelaysMs: readonly number[];
}

export interface TopologyOptions {
  /** x-delivery-limit for the main queues. Leave it out to keep the broker default (20). */
  readonly deliveryLimit?: number;
}

export function declareTopology(
  channel: Channel,
  consumers: readonly ConsumerSpec[],
  options: TopologyOptions = {},
): Promise<void> {
  return todo('4.4', 'declareTopology', channel, consumers, options);
}
