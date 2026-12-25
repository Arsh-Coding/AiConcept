import { SpanKind, SpanStatusCode, trace } from '@opentelemetry/api';
import type { ReadableSpan } from '@opentelemetry/sdk-trace';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createTracedPublisher,
  destinationName,
  traceHandler,
  type Delivery,
  type OutgoingMessage,
  type PublishRequest,
} from '#impl/5.3-observability/messaging.ts';
import { setupTracing, type TestTracing } from './tracing.ts';

let tracing: TestTracing;
beforeAll(() => {
  tracing = setupTracing();
});
afterAll(async () => {
  await tracing.shutdown();
});
beforeEach(() => {
  tracing.reset();
});

const BODY = Buffer.from('{"id":"0b1c7a8e-4d2f-4f6a-9c3e-1a2b3c4d5e6f","type":"order.confirmed"}');

const confirmed = (overrides: Partial<OutgoingMessage> = {}): OutgoingMessage => ({
  exchange: 'shop.events',
  routingKey: 'order.confirmed',
  messageId: '0b1c7a8e-4d2f-4f6a-9c3e-1a2b3c4d5e6f',
  correlationId: 'req-7Hq2mK9p',
  body: BODY,
  ...overrides,
});

/** A broker stand-in: remembers what was published. */
function fakeBroker() {
  const published: PublishRequest[] = [];
  const send = (request: PublishRequest) => {
    published.push(request);
    return Promise.resolve();
  };
  return { published, send };
}

/** What a consumer of `queue` receives for a published request, as amqplib would deliver it. */
function deliveryOf(request: PublishRequest, queue = 'notifications.events', deliveryTag = 1): Delivery {
  return {
    queue,
    content: request.content,
    fields: { deliveryTag, redelivered: false, exchange: request.exchange, routingKey: request.routingKey },
    properties: {
      messageId: request.options.messageId,
      correlationId: request.options.correlationId,
      headers: request.options.headers,
    },
  };
}

function only(spans: readonly ReadableSpan[]): ReadableSpan {
  expect(spans).toHaveLength(1);
  const [span] = spans;
  if (span === undefined) throw new Error('no span');
  return span;
}

function traceparentOf(span: ReadableSpan): string {
  const { traceId, spanId } = span.spanContext();
  return `00-${traceId}-${spanId}-01`;
}

async function publishOne(message = confirmed()) {
  const broker = fakeBroker();
  await createTracedPublisher(tracing.tracer, broker.send)(message);
  const [request] = broker.published;
  if (request === undefined) throw new Error('nothing was published');
  return { request, producer: only(tracing.spansNamed('publish shop.events:order.confirmed')) };
}

describe('2. destinationName', () => {
  it.each([
    ['shop.events', 'order.confirmed', undefined, 'shop.events:order.confirmed'],
    ['', 'notifications.events', undefined, 'notifications.events'],
    ['shop.events', '', undefined, 'shop.events'],
    ['', '', undefined, 'amq.default'],
    [
      'shop.events',
      'order.confirmed',
      'notifications.events',
      'shop.events:order.confirmed:notifications.events',
    ],
    ['', 'notifications.events', 'notifications.events', 'notifications.events'],
    [
      'shop.dlx',
      'notifications.events',
      'notifications.events.dlq',
      'shop.dlx:notifications.events:notifications.events.dlq',
    ],
    ['shop.commands', '', 'payments.commands', 'shop.commands:payments.commands'],
    ['', '', 'orders.events', 'orders.events'],
  ])('names exchange %j, routing key %j, queue %j as %j', (exchange, routingKey, queue, expected) => {
    expect(destinationName(exchange, routingKey, queue)).toBe(expected);
  });
});

describe('2. traced publisher', () => {
  it('records one PRODUCER span with the messaging attributes', async () => {
    const { producer } = await publishOne();
    expect(producer.kind).toBe(SpanKind.PRODUCER);
    expect(producer.attributes).toEqual({
      'messaging.system.name': 'rabbitmq',
      'messaging.operation.name': 'publish',
      'messaging.operation.type': 'send',
      'messaging.destination.name': 'shop.events:order.confirmed',
      'rabbitmq.destination.routing_key': 'order.confirmed',
      'messaging.message.id': '0b1c7a8e-4d2f-4f6a-9c3e-1a2b3c4d5e6f',
      'messaging.message.conversation_id': 'req-7Hq2mK9p',
      'messaging.message.body.size': BODY.byteLength,
    });
    expect(producer.status.code).toBe(SpanStatusCode.UNSET);
  });

  it('sends the message with the producer span as traceparent, keeping other headers', async () => {
    const stale = '00-11111111111111111111111111111111-2222222222222222-01';
    const { request, producer } = await publishOne(
      confirmed({ headers: { 'shop-attempt': '2', traceparent: stale, tracestate: 'old=1' } }),
    );
    expect(request).toEqual({
      exchange: 'shop.events',
      routingKey: 'order.confirmed',
      content: BODY,
      options: {
        messageId: '0b1c7a8e-4d2f-4f6a-9c3e-1a2b3c4d5e6f',
        correlationId: 'req-7Hq2mK9p',
        headers: { 'shop-attempt': '2', traceparent: traceparentOf(producer) },
      },
    });
  });

  it('is a child of the active span, such as the HTTP request', async () => {
    let requestSpanId = '';
    await tracing.tracer.startActiveSpan('POST /orders', async (span) => {
      requestSpanId = span.spanContext().spanId;
      await createTracedPublisher(tracing.tracer, fakeBroker().send)(confirmed());
      span.end();
    });
    const producer = only(tracing.spansNamed('publish shop.events:order.confirmed'));
    const request = only(tracing.spansNamed('POST /orders'));
    expect(producer.spanContext().traceId).toBe(request.spanContext().traceId);
    expect(producer.parentSpanContext?.spanId).toBe(requestSpanId);
  });

  it("continues the trace stored with an outbox row instead of the relay's own span", async () => {
    const stored = '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01';
    await tracing.tracer.startActiveSpan('relay poll', async (span) => {
      await createTracedPublisher(tracing.tracer, fakeBroker().send)(confirmed({ parent: stored }));
      span.end();
    });
    const producer = only(tracing.spansNamed('publish shop.events:order.confirmed'));
    expect(producer.spanContext().traceId).toBe('4bf92f3577b34da6a3ce929d0e0e4736');
    expect(producer.parentSpanContext?.spanId).toBe('00f067aa0ba902b7');
  });

  it('falls back to the active context when the stored traceparent is invalid', async () => {
    let pollSpanId = '';
    await tracing.tracer.startActiveSpan('relay poll', async (span) => {
      pollSpanId = span.spanContext().spanId;
      await createTracedPublisher(
        tracing.tracer,
        fakeBroker().send,
      )(confirmed({ parent: 'not-a-traceparent' }));
      span.end();
    });
    expect(only(tracing.spansNamed('publish shop.events:order.confirmed')).parentSpanContext?.spanId).toBe(
      pollSpanId,
    );
  });

  it('calls send inside the producer span, and ends the span after send settles', async () => {
    let activeInSend: string | undefined;
    let endedDuringSend = -1;
    const publish = createTracedPublisher(tracing.tracer, (request) => {
      activeInSend = trace.getActiveSpan()?.spanContext().spanId;
      endedDuringSend = tracing.spans().length;
      expect(request.options.headers['traceparent']).toContain(activeInSend ?? 'missing');
      return Promise.resolve();
    });
    await publish(confirmed());
    expect(endedDuringSend).toBe(0);
    expect(only(tracing.spans()).spanContext().spanId).toBe(activeInSend);
  });

  it('records a failed send with ERROR status and error.type, and rethrows the same error', async () => {
    class UnroutableError extends Error {
      override name = 'UnroutableError';
    }
    const failure = new UnroutableError('reached no queue');
    const publish = createTracedPublisher(tracing.tracer, () => Promise.reject(failure));
    await expect(publish(confirmed())).rejects.toBe(failure);
    const producer = only(tracing.spans());
    expect(producer.status).toEqual({ code: SpanStatusCode.ERROR, message: 'reached no queue' });
    expect(producer.attributes['error.type']).toBe('UnroutableError');
  });

  it('uses _OTHER as error.type when send rejects with something that is not an Error', async () => {
    const thrown: unknown = 'channel closed';
    const publish = createTracedPublisher(tracing.tracer, () => Promise.reject(thrown as Error));
    await expect(publish(confirmed())).rejects.toBe(thrown);
    const producer = only(tracing.spans());
    expect(producer.attributes['error.type']).toBe('_OTHER');
    expect(producer.status).toEqual({ code: SpanStatusCode.ERROR, message: 'channel closed' });
  });

  it('names a republish through the default exchange after the queue, without an empty routing key', async () => {
    const publish = createTracedPublisher(tracing.tracer, fakeBroker().send);
    await publish(confirmed({ exchange: '', routingKey: 'notifications.events' }));
    const retry = only(tracing.spansNamed('publish notifications.events'));
    expect(retry.attributes['messaging.destination.name']).toBe('notifications.events');
    expect(retry.attributes['rabbitmq.destination.routing_key']).toBe('notifications.events');
    tracing.reset();
    await publish(confirmed({ exchange: 'shop.events', routingKey: '' }));
    expect(only(tracing.spansNamed('publish shop.events')).attributes).not.toHaveProperty(
      'rabbitmq.destination.routing_key',
    );
  });
});

describe('2. traced handler', () => {
  it('continues the trace: a CONSUMER child of the producer, linked to it', async () => {
    const { request, producer } = await publishOne();
    await traceHandler(tracing.tracer, () => Promise.resolve())(
      deliveryOf(request, 'notifications.events', 7),
    );
    const consumer = only(tracing.spansNamed('process shop.events:order.confirmed:notifications.events'));
    expect(consumer.kind).toBe(SpanKind.CONSUMER);
    expect(consumer.spanContext().traceId).toBe(producer.spanContext().traceId);
    expect(consumer.parentSpanContext?.spanId).toBe(producer.spanContext().spanId);
    expect(consumer.links.map((link) => link.context.spanId)).toEqual([producer.spanContext().spanId]);
    expect(consumer.attributes).toEqual({
      'messaging.system.name': 'rabbitmq',
      'messaging.operation.name': 'process',
      'messaging.operation.type': 'process',
      'messaging.destination.name': 'shop.events:order.confirmed:notifications.events',
      'rabbitmq.destination.routing_key': 'order.confirmed',
      'rabbitmq.message.delivery_tag': 7,
      'messaging.message.id': '0b1c7a8e-4d2f-4f6a-9c3e-1a2b3c4d5e6f',
      'messaging.message.conversation_id': 'req-7Hq2mK9p',
      'messaging.message.body.size': BODY.byteLength,
    });
  });

  it('runs the handler inside the consumer span, so its own spans nest under it', async () => {
    const { request } = await publishOne();
    let activeInHandler: string | undefined;
    await traceHandler(tracing.tracer, async () => {
      activeInHandler = trace.getActiveSpan()?.spanContext().spanId;
      await Promise.resolve();
      tracing.tracer.startSpan('send email').end();
    })(deliveryOf(request));
    const consumer = only(tracing.spansNamed('process shop.events:order.confirmed:notifications.events'));
    expect(activeInHandler).toBe(consumer.spanContext().spanId);
    expect(only(tracing.spansNamed('send email')).parentSpanContext?.spanId).toBe(
      consumer.spanContext().spanId,
    );
  });

  it('records a failing handler with ERROR status and error.type, and rethrows the same error', async () => {
    const { request } = await publishOne();
    class NonRetryableError extends Error {
      override name = 'NonRetryableError';
    }
    const failure = new NonRetryableError('customerEmail is missing');
    await expect(
      traceHandler(tracing.tracer, () => Promise.reject(failure))(deliveryOf(request)),
    ).rejects.toBe(failure);
    const consumer = only(tracing.spansNamed('process shop.events:order.confirmed:notifications.events'));
    expect(consumer.status).toEqual({ code: SpanStatusCode.ERROR, message: 'customerEmail is missing' });
    expect(consumer.attributes['error.type']).toBe('NonRetryableError');
  });

  it.each([
    ['no headers', undefined],
    ['no traceparent', { 'shop-attempt': '1' }],
    ['an invalid traceparent', { traceparent: '00-zzzz-01' }],
    ['a traceparent that is not a string', { traceparent: 42 }],
  ])('starts a new trace without links when the message has %s', async (_label, headers) => {
    const delivery: Delivery = {
      queue: 'orders.events',
      content: BODY,
      fields: {
        deliveryTag: 3,
        redelivered: true,
        exchange: 'shop.events',
        routingKey: 'payment.authorized',
      },
      properties: headers === undefined ? {} : { headers },
    };
    await traceHandler(tracing.tracer, () => Promise.resolve())(delivery);
    const consumer = only(tracing.spansNamed('process shop.events:payment.authorized:orders.events'));
    expect(consumer.parentSpanContext).toBeUndefined();
    expect(consumer.links).toEqual([]);
    expect(consumer.attributes).not.toHaveProperty('messaging.message.id');
    expect(consumer.attributes).not.toHaveProperty('messaging.message.conversation_id');
  });

  it('ignores whatever span is active when the message arrives', async () => {
    const { request, producer } = await publishOne();
    await tracing.tracer.startActiveSpan('unrelated', async (span) => {
      await traceHandler(tracing.tracer, () => Promise.resolve())(deliveryOf(request));
      span.end();
    });
    const consumer = only(tracing.spansNamed('process shop.events:order.confirmed:notifications.events'));
    expect(consumer.parentSpanContext?.spanId).toBe(producer.spanContext().spanId);
  });

  it('keeps an unsampled trace unsampled: no span is exported, and the next hop says so', async () => {
    const unsampled = '00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-00';
    const broker = fakeBroker();
    const publish = createTracedPublisher(tracing.tracer, broker.send);
    let handled = false;
    const delivery: Delivery = {
      queue: 'payments.commands',
      content: BODY,
      fields: {
        deliveryTag: 1,
        redelivered: false,
        exchange: 'shop.commands',
        routingKey: 'payments.capture',
      },
      properties: { headers: { traceparent: unsampled } },
    };
    await traceHandler(tracing.tracer, async () => {
      handled = true;
      await publish(confirmed({ routingKey: 'payment.captured' }));
    })(delivery);
    expect(handled).toBe(true);
    expect(tracing.spans()).toEqual([]);
    expect(broker.published[0]?.options.headers['traceparent']).toMatch(
      /^00-0af7651916cd43dd8448eb211c80319c-[0-9a-f]{16}-00$/,
    );
  });

  it('names a retry delivered through the default exchange after its queue', async () => {
    const { request } = await publishOne();
    const retried = deliveryOf({ ...request, exchange: '', routingKey: 'notifications.events' });
    await traceHandler(tracing.tracer, () => Promise.resolve())(retried);
    const consumer = only(tracing.spansNamed('process notifications.events'));
    expect(consumer.attributes['messaging.destination.name']).toBe('notifications.events');
  });
});
