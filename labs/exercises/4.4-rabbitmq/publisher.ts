/**
 * Exercise 2 (checkpoint 4.4): a publisher that knows the broker has the message.
 *
 * `channel.publish()` returns as soon as the bytes are in a local buffer. If the broker is down,
 * the exchange doesn't exist or no queue is bound for the routing key, the message is gone and
 * nobody knows. Two features fix that: publisher confirms (the broker acks each message once every
 * queue it routed to has it; for quorum queues, once a majority of replicas stored it) and the
 * `mandatory` flag (an unroutable message comes back as basic.return instead of being dropped).
 *
 * TODO: implement `createPublisher(connection)` and `publishEvent(publisher, event)`.
 * - Use a confirm channel (`connection.createConfirmChannel()`), opened when the publisher is
 *   created. `publish(exchange, routingKey, body, properties)` resolves only after the broker's ack.
 * - Every message is `persistent: true`, `mandatory: true` and `contentType: 'application/json'`,
 *   with `messageId` and, when given, `type`, `timestamp` and `headers` from `properties`.
 * - A message the broker returns rejects with `UnroutableError` (./messaging.ts). RabbitMQ sends
 *   basic.return before the ack of the same message, so a 'return' listener can record the
 *   returned messageId for the confirm callback to check. Many publishes may be in flight at once.
 * - A nack, or a channel that closes before the ack, rejects with an Error.
 * - Publishing to an exchange that doesn't exist makes the broker close the channel (404). Listen
 *   for 'error' on the channel (an unhandled 'error' event crashes the process), reject, and open a
 *   new channel for the next publish.
 * - `close()` waits for outstanding confirms, including publishes still waiting for a channel, then
 *   closes the channel (amqplib ignores acks that arrive once closing started); later publishes
 *   reject.
 * - `publishEvent` sends an event envelope to `shop.events` with routing key = event type,
 *   messageId = event id, type = event type, timestamp = occurredAt in whole seconds since the epoch
 *   (AMQP timestamps have one-second precision), body = the envelope as JSON.
 *
 * Docs: https://www.rabbitmq.com/docs/4.2/confirms#publisher-confirms,
 * https://www.rabbitmq.com/docs/4.2/publishers#unroutable,
 * https://amqp-node.github.io/amqplib/channel_api.html#confirmchannel
 */
import type { ChannelModel } from 'amqplib';
import { todo } from '../../todo.ts';
import type { EventEnvelope } from './messaging.ts';

export interface PublishProperties {
  /** Required: consumers deduplicate by it, and a returned message is matched by it. */
  readonly messageId: string;
  readonly type?: string;
  /** Seconds since the epoch. */
  readonly timestamp?: number;
  readonly headers?: Readonly<Record<string, string | number>>;
}

export interface Publisher {
  /** Resolves once the broker confirms the message; rejects if it's returned, nacked or lost with its channel. */
  publish(exchange: string, routingKey: string, body: Buffer, properties: PublishProperties): Promise<void>;
  close(): Promise<void>;
}

export function createPublisher(connection: ChannelModel): Promise<Publisher> {
  return todo('4.4', 'createPublisher', connection);
}

export function publishEvent(publisher: Publisher, event: EventEnvelope): Promise<void> {
  return todo('4.4', 'publishEvent', publisher, event);
}
