import type { Channel, ChannelModel, GetMessage } from 'amqplib';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createPublisher, publishEvent } from '#impl/4.4-rabbitmq/publisher.ts';
import { makeEvent } from './fixtures.ts';
import { EXCHANGES, UnroutableError } from './messaging.ts';
import { startRabbit, type TestRabbit } from './rabbit-container.ts';

let rabbit: TestRabbit;
let connection: ChannelModel;
let channel: Channel;
const QUEUE = 'test.orders';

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
  await channel.assertExchange(EXCHANGES.events, 'topic', { durable: true });
  await channel.assertQueue(QUEUE, { durable: true, arguments: { 'x-queue-type': 'quorum' } });
  await channel.bindQueue(QUEUE, EXCHANGES.events, 'order.*');
});

const count = async (): Promise<number> => (await channel.checkQueue(QUEUE)).messageCount;

async function take(): Promise<GetMessage> {
  const message = await channel.get(QUEUE, { noAck: true });
  if (message === false) throw new Error(`${QUEUE} is empty`);
  return message;
}

describe('2. publisher', () => {
  it('publishes an event as persistent JSON with its id, type and timestamp', async () => {
    const publisher = await createPublisher(connection);
    const event = makeEvent('order.placed');
    await publishEvent(publisher, event);

    const message = await take();
    expect(message.fields).toMatchObject({ exchange: EXCHANGES.events, routingKey: 'order.placed' });
    expect(JSON.parse(message.content.toString('utf8'))).toEqual(event);
    expect(message.properties).toMatchObject({
      deliveryMode: 2,
      contentType: 'application/json',
      messageId: event.id,
      type: 'order.placed',
      timestamp: Math.floor(Date.parse(event.occurredAt) / 1000),
    });
  });

  it('resolves only once the broker has the message', async () => {
    const publisher = await createPublisher(connection);
    await publishEvent(publisher, makeEvent('order.placed'));
    expect(await count()).toBe(1);
  });

  it('passes custom properties and headers through', async () => {
    const publisher = await createPublisher(connection);
    await publisher.publish(EXCHANGES.events, 'order.cancelled', Buffer.from('{"x":1}'), {
      messageId: 'm-42',
      headers: { 'shop-attempt': 2, 'trace-id': 'abc' },
    });
    const message = await take();
    expect(message.properties.messageId).toBe('m-42');
    expect(message.properties.headers).toMatchObject({ 'shop-attempt': 2, 'trace-id': 'abc' });
  });

  it('rejects with UnroutableError when no queue is bound for the routing key', async () => {
    const publisher = await createPublisher(connection);
    const event = makeEvent('payment.authorized');
    const error: unknown = await publishEvent(publisher, event).catch((rejection: unknown) => rejection);
    expect(error).toBeInstanceOf(UnroutableError);
    expect(error).toMatchObject({
      exchange: EXCHANGES.events,
      routingKey: 'payment.authorized',
      messageId: event.id,
    });
  });

  it('tells routable and unroutable messages apart when many are in flight', async () => {
    const publisher = await createPublisher(connection);
    const events = Array.from({ length: 40 }, (_, i) =>
      makeEvent(i % 2 === 0 ? 'order.placed' : 'payment.failed'),
    );
    const results = await Promise.allSettled(events.map((event) => publishEvent(publisher, event)));

    results.forEach((result, i) => {
      const routable = events[i]?.type === 'order.placed';
      expect(result.status, `event ${i}`).toBe(routable ? 'fulfilled' : 'rejected');
      if (result.status === 'rejected') {
        const reason: unknown = result.reason;
        expect(reason).toBeInstanceOf(UnroutableError);
      }
    });
    expect(await count()).toBe(20);
  });

  it('rejects when the exchange does not exist, then keeps publishing on a new channel', async () => {
    const publisher = await createPublisher(connection);
    await expect(
      publisher.publish('no.such.exchange', 'order.placed', Buffer.from('{}'), { messageId: 'lost-1' }),
    ).rejects.toThrow();
    await publishEvent(publisher, makeEvent('order.placed'));
    expect(await count()).toBe(1);
  });

  it('rejects when the broker refuses the message (a nack)', async () => {
    // A classic queue that holds one message and refuses the rest.
    await channel.assertExchange('test.direct', 'direct', { durable: true });
    await channel.assertQueue('test.full', {
      durable: true,
      arguments: { 'x-queue-type': 'classic', 'x-max-length': 1, 'x-overflow': 'reject-publish' },
    });
    await channel.bindQueue('test.full', 'test.direct', 'full');
    const publisher = await createPublisher(connection);
    const body = Buffer.from('{}');

    await publisher.publish('test.direct', 'full', body, { messageId: 'fits' });
    const error: unknown = await publisher
      .publish('test.direct', 'full', body, { messageId: 'refused' })
      .catch((rejection: unknown) => rejection);
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(UnroutableError);
  });

  it('waits for outstanding confirms before closing', async () => {
    const publisher = await createPublisher(connection);
    const published = publishEvent(publisher, makeEvent('order.placed'));
    await publisher.close();
    await expect(published).resolves.toBeUndefined();
    expect(await count()).toBe(1);
  });

  it('refuses to publish once closed', async () => {
    const publisher = await createPublisher(connection);
    await publisher.close();
    await expect(publishEvent(publisher, makeEvent('order.placed'))).rejects.toThrow();
  });
});
