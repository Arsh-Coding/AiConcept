import type { Channel, ChannelModel, GetMessage } from 'amqplib';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { declareTopology, type ConsumerSpec } from '#impl/4.4-rabbitmq/topology.ts';
import { deadLetterQueueName, EXCHANGES, retryQueueName } from './messaging.ts';
import { startRabbit, type TestRabbit } from './rabbit-container.ts';

let rabbit: TestRabbit;
let connection: ChannelModel;
let channel: Channel;

beforeAll(async () => {
  rabbit = await startRabbit();
  connection = await rabbit.connect();
});
afterAll(async () => {
  await rabbit.stop();
});
beforeEach(async () => {
  await rabbit.reset();
  channel = await connection.createChannel();
  channel.on('error', () => undefined);
});

const inventory: ConsumerSpec = {
  queue: 'inventory.events',
  bindings: ['order.placed', 'payment.failed'],
  retryDelaysMs: [500, 2_000],
};
const payments: ConsumerSpec = {
  queue: 'payments.events',
  bindings: ['order.placed', 'inventory.*'],
  retryDelaysMs: [500],
};
const notifications: ConsumerSpec = {
  queue: 'notifications.events',
  bindings: ['order.confirmed', 'order.cancelled'],
  retryDelaysMs: [500],
};
const shop = [inventory, payments, notifications];

/** Publishes on a separate confirm channel and waits until the broker has it. */
async function publish(exchange: string, routingKey: string, messageId: string): Promise<void> {
  const confirmChannel = await connection.createConfirmChannel();
  confirmChannel.publish(exchange, routingKey, Buffer.from('{}'), { persistent: true, messageId });
  await confirmChannel.waitForConfirms();
  await confirmChannel.close();
}

const count = async (queue: string): Promise<number> => (await channel.checkQueue(queue)).messageCount;

async function waitForMessage(queue: string): Promise<GetMessage> {
  return vi.waitFor(
    async () => {
      const message = await channel.get(queue, { noAck: false });
      if (message === false) throw new Error(`no message in ${queue} yet`);
      return message;
    },
    { timeout: 10_000, interval: 50 },
  );
}

function deathOf(message: GetMessage): { reason: unknown; queue: unknown } {
  const deaths: unknown = message.properties.headers?.['x-death'];
  expect(Array.isArray(deaths), 'the broker adds an x-death header when it dead-letters').toBe(true);
  const [latest] = deaths as { reason: unknown; queue: unknown }[];
  return { reason: latest?.reason, queue: latest?.queue };
}

describe('1. topology', () => {
  it('declares the three durable exchanges with the right types', async () => {
    await declareTopology(channel, shop);
    await expect(rabbit.exchange(EXCHANGES.events)).resolves.toMatchObject({ type: 'topic', durable: true });
    await expect(rabbit.exchange(EXCHANGES.retry)).resolves.toMatchObject({ type: 'direct', durable: true });
    await expect(rabbit.exchange(EXCHANGES.deadLetter)).resolves.toMatchObject({
      type: 'direct',
      durable: true,
    });
  });

  it('makes each main queue a durable quorum queue that dead-letters to shop.dlx at least once', async () => {
    await declareTopology(channel, shop);
    for (const { queue } of shop) {
      const info = await rabbit.queue(queue);
      expect(info, queue).toMatchObject({ type: 'quorum', durable: true });
      expect(info?.arguments).toMatchObject({
        'x-dead-letter-exchange': EXCHANGES.deadLetter,
        'x-dead-letter-routing-key': queue,
        'x-dead-letter-strategy': 'at-least-once',
        'x-overflow': 'reject-publish',
      });
      expect(info?.arguments, 'no delivery limit unless asked: the broker default is 20').not.toHaveProperty(
        'x-delivery-limit',
      );
    }
  });

  it('sets x-delivery-limit on main queues when asked', async () => {
    await declareTopology(channel, [inventory], { deliveryLimit: 5 });
    const info = await rabbit.queue(inventory.queue);
    expect(info?.arguments).toMatchObject({ 'x-delivery-limit': 5 });
  });

  it('declares one retry queue per delay that dead-letters back to its main queue only', async () => {
    await declareTopology(channel, shop);
    for (const delayMs of inventory.retryDelaysMs) {
      const info = await rabbit.queue(retryQueueName(inventory.queue, delayMs));
      expect(info).toMatchObject({ type: 'quorum', durable: true });
      expect(info?.arguments).toMatchObject({
        'x-message-ttl': delayMs,
        'x-dead-letter-exchange': '',
        'x-dead-letter-routing-key': inventory.queue,
        'x-dead-letter-strategy': 'at-least-once',
        'x-overflow': 'reject-publish',
      });
    }
    const retryBindings = await rabbit.bindings(EXCHANGES.retry);
    expect(retryBindings).toContainEqual({
      destination: retryQueueName(inventory.queue, 2_000),
      routingKey: retryQueueName(inventory.queue, 2_000),
    });
  });

  it('binds each queue to shop.events with its patterns, and each DLQ to shop.dlx', async () => {
    await declareTopology(channel, shop);
    const eventBindings = await rabbit.bindings(EXCHANGES.events);
    expect(eventBindings).toEqual(
      expect.arrayContaining([
        { destination: 'inventory.events', routingKey: 'order.placed' },
        { destination: 'inventory.events', routingKey: 'payment.failed' },
        { destination: 'payments.events', routingKey: 'inventory.*' },
      ]),
    );
    for (const { queue } of shop) {
      await expect(rabbit.queue(deadLetterQueueName(queue))).resolves.toMatchObject({
        type: 'quorum',
        durable: true,
      });
    }
    const dlxBindings = await rabbit.bindings(EXCHANGES.deadLetter);
    expect(dlxBindings).toContainEqual({ destination: 'payments.events.dlq', routingKey: 'payments.events' });
  });

  it('routes an event to every queue bound to its type, wildcards included', async () => {
    await declareTopology(channel, shop);
    await publish(EXCHANGES.events, 'order.placed', 'e-1');
    await publish(EXCHANGES.events, 'inventory.reserved', 'e-2');
    expect(await count('inventory.events')).toBe(1);
    expect(await count('payments.events')).toBe(2);
    expect(await count('notifications.events')).toBe(0);
  });

  it('brings a retried message back to the failing consumer only, after the delay', async () => {
    await declareTopology(channel, shop);
    // inventory and payments both receive order.placed; only inventory's retry is published.
    await publish(EXCHANGES.retry, retryQueueName(inventory.queue, 500), 'retry-1');
    expect(await count('inventory.events'), 'still waiting in the retry queue').toBe(0);

    const message = await waitForMessage('inventory.events');
    expect(message.properties.messageId).toBe('retry-1');
    channel.ack(message);
    expect(await count('payments.events')).toBe(0);
  });

  it('dead-letters a rejected message to its own DLQ', async () => {
    await declareTopology(channel, shop);
    await publish(EXCHANGES.events, 'order.placed', 'poison-1');
    const delivery = await waitForMessage('inventory.events');
    channel.reject(delivery, false);

    const dead = await waitForMessage('inventory.events.dlq');
    expect(dead.properties.messageId).toBe('poison-1');
    expect(deathOf(dead)).toEqual({ reason: 'rejected', queue: 'inventory.events' });
    channel.ack(dead);
    expect(await count('payments.events.dlq')).toBe(0);
  });

  it('dead-letters a message whose consumer keeps crashing, once it passes the delivery limit', async () => {
    await declareTopology(channel, [inventory], { deliveryLimit: 2 });
    await publish(EXCHANGES.events, 'order.placed', 'crash-1');
    // Each "crash" receives the message and closes the channel without acking.
    for (let delivery = 1; delivery <= 3; delivery += 1) {
      const crashing = await connection.createChannel();
      crashing.on('error', () => undefined);
      await vi.waitFor(async () => {
        expect(await crashing.get(inventory.queue, { noAck: false }), `delivery ${delivery}`).not.toBe(false);
      });
      await crashing.close();
    }
    const dead = await waitForMessage('inventory.events.dlq');
    expect(deathOf(dead)).toEqual({ reason: 'delivery_limit', queue: 'inventory.events' });
    channel.ack(dead);
  });

  it('is safe to run again, as every process does at startup', async () => {
    await declareTopology(channel, shop);
    const before = await rabbit.bindings(EXCHANGES.events);
    await declareTopology(channel, shop);
    expect(await rabbit.bindings(EXCHANGES.events)).toHaveLength(before.length);
  });
});
