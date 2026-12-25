/** Reference solution for lab 4.4, exercise 1. */
import type { Channel } from 'amqplib';
import { deadLetterQueueName, EXCHANGES, retryQueueName } from '../../exercises/4.4-rabbitmq/messaging.ts';

export interface ConsumerSpec {
  readonly queue: string;
  readonly bindings: readonly string[];
  readonly retryDelaysMs: readonly number[];
}

export interface TopologyOptions {
  readonly deliveryLimit?: number;
}

// Quorum queues dead-letter at most once by default: if the target can't take the message, it's
// dropped. at-least-once republishes with confirms, and RabbitMQ requires reject-publish overflow
// for it (with no length limit set, reject-publish changes nothing else).
const AT_LEAST_ONCE_DEAD_LETTERING = {
  'x-dead-letter-strategy': 'at-least-once',
  'x-overflow': 'reject-publish',
} as const;

export async function declareTopology(
  channel: Channel,
  consumers: readonly ConsumerSpec[],
  options: TopologyOptions = {},
): Promise<void> {
  // Durable exchanges and queues survive a broker restart. Every declare is idempotent as long as
  // the arguments match, which is why every process can run this at startup.
  await channel.assertExchange(EXCHANGES.events, 'topic', { durable: true });
  await channel.assertExchange(EXCHANGES.retry, 'direct', { durable: true });
  await channel.assertExchange(EXCHANGES.deadLetter, 'direct', { durable: true });

  for (const { queue, bindings, retryDelaysMs } of consumers) {
    await channel.assertQueue(queue, {
      durable: true,
      arguments: {
        'x-queue-type': 'quorum',
        // Messages rejected, or redelivered past the delivery limit (a consumer that keeps
        // crashing on them), go to this queue's DLQ instead of being dropped.
        'x-dead-letter-exchange': EXCHANGES.deadLetter,
        'x-dead-letter-routing-key': queue,
        ...AT_LEAST_ONCE_DEAD_LETTERING,
        ...(options.deliveryLimit === undefined ? {} : { 'x-delivery-limit': options.deliveryLimit }),
      },
    });
    for (const pattern of bindings) await channel.bindQueue(queue, EXCHANGES.events, pattern);

    for (const delayMs of retryDelaysMs) {
      const retryQueue = retryQueueName(queue, delayMs);
      await channel.assertQueue(retryQueue, {
        durable: true,
        arguments: {
          'x-queue-type': 'quorum',
          // Every message in this queue waits the same time, so expiry at the head of the queue
          // is exact. One queue with per-message TTLs would let a long delay block a short one.
          'x-message-ttl': delayMs,
          // The default exchange routes by queue name, so the expired message returns to this
          // consumer's queue only, not to every queue bound to its event type.
          'x-dead-letter-exchange': '',
          'x-dead-letter-routing-key': queue,
          ...AT_LEAST_ONCE_DEAD_LETTERING,
        },
      });
      await channel.bindQueue(retryQueue, EXCHANGES.retry, retryQueue);
    }

    const deadLetterQueue = deadLetterQueueName(queue);
    await channel.assertQueue(deadLetterQueue, { durable: true, arguments: { 'x-queue-type': 'quorum' } });
    await channel.bindQueue(deadLetterQueue, EXCHANGES.deadLetter, queue);
  }
}
