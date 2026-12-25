import { setTimeout as sleep } from 'node:timers/promises';
import type { Channel, ChannelModel, GetMessage } from 'amqplib';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  startConsumer,
  type Consumer,
  type ConsumerOptions,
  type Delivery,
  type Handler,
} from '#impl/4.4-rabbitmq/consumer.ts';
import { createPublisher, type Publisher } from '#impl/4.4-rabbitmq/publisher.ts';
import { declareTopology } from '#impl/4.4-rabbitmq/topology.ts';
import { deferred, makeEvent } from './fixtures.ts';
import { EXCHANGES, HEADERS, NonRetryableError, type EventEnvelope } from './messaging.ts';
import { startRabbit, type TestRabbit } from './rabbit-container.ts';

let rabbit: TestRabbit;
let admin: ChannelModel;
let channel: Channel;
const running: Consumer[] = [];

const INVENTORY = { queue: 'inventory.events', bindings: ['order.placed'], retryDelaysMs: [100, 200] };
const PAYMENTS = { queue: 'payments.events', bindings: ['order.placed'], retryDelaysMs: [100] };
const NOW = new Date('2030-01-15T09:00:00.000Z');

beforeAll(async () => {
  rabbit = await startRabbit();
  admin = await rabbit.connect();
});
afterAll(async () => {
  await rabbit.stop();
});
beforeEach(async () => {
  await rabbit.reset();
  channel = await admin.createChannel();
  channel.on('error', () => undefined);
  await declareTopology(channel, [INVENTORY, PAYMENTS]);
});
afterEach(async () => {
  await Promise.allSettled(running.splice(0).map((consumer) => consumer.stop()));
});

/** Starts a consumer on its own connection, like a separate worker process. */
async function start(
  handler: Handler,
  overrides: Partial<ConsumerOptions> = {},
  spec: { queue: string; retryDelaysMs: number[] } = INVENTORY,
): Promise<{ consumer: Consumer; connection: ChannelModel }> {
  const connection = await rabbit.connect();
  const publisher: Publisher = overrides.publisher ?? (await createPublisher(connection));
  const consumer = await startConsumer(
    connection,
    {
      queue: spec.queue,
      prefetch: 10,
      retryDelaysMs: spec.retryDelaysMs,
      publisher,
      clock: () => NOW,
      ...overrides,
    },
    handler,
  );
  running.push(consumer);
  return { consumer, connection };
}

async function send(event: EventEnvelope, headers: Record<string, string> = {}): Promise<void> {
  await sendRaw(event.type, Buffer.from(JSON.stringify(event)), {
    messageId: event.id,
    type: event.type,
    headers,
  });
}

async function sendRaw(
  routingKey: string,
  body: Buffer,
  properties: { messageId?: string; type?: string; headers?: Record<string, string> } = {},
): Promise<void> {
  const confirmChannel = await admin.createConfirmChannel();
  confirmChannel.publish(EXCHANGES.events, routingKey, body, { persistent: true, ...properties });
  await confirmChannel.waitForConfirms();
  await confirmChannel.close();
}

const count = async (queue: string): Promise<number> => (await channel.checkQueue(queue)).messageCount;

async function takeDeadLetter(queue = 'inventory.events.dlq'): Promise<GetMessage> {
  return vi.waitFor(
    async () => {
      const message = await channel.get(queue, { noAck: true });
      if (message === false) throw new Error(`nothing in ${queue} yet`);
      return message;
    },
    { timeout: 10_000, interval: 50 },
  );
}

const waitUntil = (assertion: () => void | Promise<void>) =>
  vi.waitFor(assertion, { timeout: 10_000, interval: 25 });

describe('3. consumer', () => {
  it('hands the parsed event to the handler and acks it', async () => {
    const seen: Delivery[] = [];
    const { consumer } = await start((delivery) => {
      seen.push(delivery);
      return Promise.resolve();
    });
    const event = makeEvent('order.placed');
    await send(event);

    await waitUntil(() => {
      expect(seen).toHaveLength(1);
    });
    expect(seen[0]).toEqual({ event, attempt: 1, redelivered: false });
    await consumer.stop();
    expect(await count('inventory.events'), 'acked, so not requeued when the channel closed').toBe(0);
  });

  it('retries a failing message through the retry queues, waiting each delay', async () => {
    const calls: { attempt: number; at: number }[] = [];
    const { consumer } = await start(({ attempt }) => {
      calls.push({ attempt, at: performance.now() });
      return attempt < 3 ? Promise.reject(new Error('stock service busy')) : Promise.resolve();
    });
    await send(makeEvent('order.placed'));

    await waitUntil(() => {
      expect(calls.map((call) => call.attempt)).toEqual([1, 2, 3]);
    });
    const [first, second, third] = calls.map((call) => call.at);
    expect((second ?? 0) - (first ?? 0), 'the first retry waits 100 ms').toBeGreaterThanOrEqual(90);
    expect((third ?? 0) - (second ?? 0), 'the second retry waits 200 ms').toBeGreaterThanOrEqual(190);
    await consumer.stop();
    expect(await count('inventory.events')).toBe(0);
    expect(await count('inventory.events.dlq')).toBe(0);
  });

  it('retries only the consumer that failed', async () => {
    let inventoryCalls = 0;
    let paymentsCalls = 0;
    await start(() => {
      inventoryCalls += 1;
      return inventoryCalls === 1 ? Promise.reject(new Error('timeout')) : Promise.resolve();
    });
    await start(
      () => {
        paymentsCalls += 1;
        return Promise.resolve();
      },
      {},
      PAYMENTS,
    );
    await send(makeEvent('order.placed'));

    await waitUntil(() => {
      expect(inventoryCalls).toBe(2);
    });
    await sleep(300);
    expect(paymentsCalls, 'payments already succeeded and must not see the retry').toBe(1);
  });

  it('moves the message to its DLQ with the error once every attempt failed', async () => {
    const attempts: number[] = [];
    await start(({ attempt }) => {
      attempts.push(attempt);
      return Promise.reject(new Error('stock service down'));
    });
    const event = makeEvent('order.placed');
    await send(event, { 'trace-id': 'abc123' });

    const dead = await takeDeadLetter();
    expect(attempts).toEqual([1, 2, 3]);
    expect(JSON.parse(dead.content.toString('utf8'))).toEqual(event);
    expect(dead.properties).toMatchObject({ messageId: event.id, type: 'order.placed' });
    expect(dead.properties.headers).toMatchObject({
      [HEADERS.attempt]: 3,
      [HEADERS.reason]: 'retries-exhausted',
      [HEADERS.error]: 'stock service down',
      [HEADERS.failedQueue]: 'inventory.events',
      [HEADERS.failedAt]: NOW.toISOString(),
      'trace-id': 'abc123',
    });
    expect(await count('inventory.events')).toBe(0);
  });

  it('sends a NonRetryableError straight to the DLQ', async () => {
    let calls = 0;
    await start(() => {
      calls += 1;
      return Promise.reject(new NonRetryableError('unknown SKU TEE-XXL'));
    });
    await send(makeEvent('order.placed'));

    const dead = await takeDeadLetter();
    expect(calls).toBe(1);
    expect(dead.properties.headers).toMatchObject({
      [HEADERS.attempt]: 1,
      [HEADERS.reason]: 'non-retryable',
      [HEADERS.error]: 'unknown SKU TEE-XXL',
    });
  });

  it('dead-letters a message that is not a valid event without calling the handler', async () => {
    const handler = vi.fn(() => Promise.resolve());
    await start(handler);
    const notJson = Buffer.from('this is not JSON');
    const missingOrderId = Buffer.from(JSON.stringify({ ...makeEvent('order.placed'), orderId: undefined }));
    await sendRaw('order.placed', notJson); // no messageId either
    await sendRaw('order.placed', missingOrderId, { messageId: 'bad-2' });

    const dead = [await takeDeadLetter(), await takeDeadLetter()];
    expect(dead.map((message) => message.content.toString('utf8')).sort()).toEqual(
      [notJson.toString('utf8'), missingOrderId.toString('utf8')].sort(),
    );
    for (const message of dead) {
      expect(message.properties.headers).toMatchObject({ [HEADERS.reason]: 'invalid-message' });
    }
    expect(handler).not.toHaveBeenCalled();
  });

  it('never has more than `prefetch` messages in progress', async () => {
    const gate = deferred();
    let active = 0;
    let maxActive = 0;
    let started = 0;
    await start(
      async () => {
        started += 1;
        active += 1;
        maxActive = Math.max(maxActive, active);
        await gate.promise;
        active -= 1;
      },
      { prefetch: 2 },
    );
    for (let i = 0; i < 6; i += 1) await send(makeEvent('order.placed'));

    await waitUntil(() => {
      expect(started).toBe(2);
    });
    await sleep(300);
    expect(started, 'the broker waits for an ack before sending a third').toBe(2);
    gate.resolve(undefined);
    await waitUntil(() => {
      expect(started).toBe(6);
    });
    expect(maxActive).toBe(2);
  });

  it('stop() lets in-flight messages finish and acks them before closing', async () => {
    const started = deferred();
    const gate = deferred();
    let finished = 0;
    const { consumer } = await start(async () => {
      started.resolve(undefined);
      await gate.promise;
      finished += 1;
    });
    await send(makeEvent('order.placed'));
    await started.promise;

    let stopped = false;
    const stopping = consumer.stop().then(() => {
      stopped = true;
    });
    await sleep(200);
    expect(stopped, 'stop() waits for the handler').toBe(false);
    gate.resolve(undefined);
    await stopping;
    expect(finished).toBe(1);
    expect(await count('inventory.events'), 'acked before the channel closed').toBe(0);

    await send(makeEvent('order.placed'));
    await sleep(200);
    expect(finished, 'a stopped consumer takes no new messages').toBe(1);
    expect(await count('inventory.events')).toBe(1);
  });

  it('keeps the message if the process dies before the retry publish is confirmed', async () => {
    const neverConfirms: Publisher = {
      publish: () => new Promise<void>(() => undefined),
      close: () => Promise.resolve(),
    };
    let calls = 0;
    const connection = await rabbit.connect();
    await startConsumer(
      connection,
      {
        queue: INVENTORY.queue,
        retryDelaysMs: INVENTORY.retryDelaysMs,
        prefetch: 10,
        publisher: neverConfirms,
        clock: () => NOW,
      },
      () => {
        calls += 1;
        return Promise.reject(new Error('stock service busy'));
      },
    );
    await send(makeEvent('order.placed'));
    await waitUntil(() => {
      expect(calls).toBe(1);
    });
    await sleep(100); // the consumer is now waiting for a confirm that never comes

    await connection.close(); // the process crashes
    await waitUntil(async () => {
      expect(await count('inventory.events'), 'not acked, so the broker requeued it').toBe(1);
    });
  });

  it('puts the message back when its retry cannot be published, and processes it again', async () => {
    const seen: Pick<Delivery, 'attempt' | 'redelivered'>[] = [];
    // 999 ms has no retry queue in the topology, so the retry publish is returned as unroutable.
    const { consumer } = await start(
      ({ attempt, redelivered }) => {
        seen.push({ attempt, redelivered });
        return seen.length === 1 ? Promise.reject(new Error('stock service busy')) : Promise.resolve();
      },
      { retryDelaysMs: [999] },
    );
    await send(makeEvent('order.placed'));

    await waitUntil(() => {
      expect(seen).toHaveLength(2);
    });
    expect(seen).toEqual([
      { attempt: 1, redelivered: false },
      { attempt: 1, redelivered: true },
    ]);
    await consumer.stop();
    expect(await count('inventory.events')).toBe(0);
    expect(await count('inventory.events.dlq')).toBe(0);
  });
});
