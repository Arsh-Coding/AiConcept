/** Reference solution for lab 5.3-observability, exercise 2. */
import {
  context,
  propagation,
  ROOT_CONTEXT,
  SpanKind,
  SpanStatusCode,
  trace,
  type Attributes,
  type Context,
  type Link,
  type Span,
  type TextMapGetter,
  type Tracer,
} from '@opentelemetry/api';

export interface OutgoingMessage {
  readonly exchange: string;
  readonly routingKey: string;
  readonly messageId: string;
  readonly correlationId: string;
  readonly body: Buffer;
  readonly headers?: Readonly<Record<string, string>>;
  readonly parent?: string;
}

export interface PublishRequest {
  readonly exchange: string;
  readonly routingKey: string;
  readonly content: Buffer;
  readonly options: {
    readonly messageId: string;
    readonly correlationId: string;
    readonly headers: Readonly<Record<string, string>>;
  };
}

export type Send = (request: PublishRequest) => Promise<void>;

export interface Delivery {
  readonly queue: string;
  readonly content: Buffer;
  readonly fields: {
    readonly deliveryTag: number;
    readonly redelivered: boolean;
    readonly exchange: string;
    readonly routingKey: string;
  };
  readonly properties: {
    readonly messageId?: string;
    readonly correlationId?: string;
    readonly headers?: Readonly<Record<string, unknown>>;
  };
}

export type Handler = (delivery: Delivery) => Promise<void>;

export function destinationName(exchange: string, routingKey: string, queue?: string): string {
  if (queue === undefined) {
    if (exchange !== '' && routingKey !== '') return `${exchange}:${routingKey}`;
    return exchange || routingKey || 'amq.default';
  }
  const parts = [exchange, routingKey === queue ? '' : routingKey, queue].filter((part) => part !== '');
  return parts.join(':');
}

/** Reads AMQP headers: only string values can carry a traceparent. */
const headerGetter: TextMapGetter<Readonly<Record<string, unknown>>> = {
  keys: (carrier) => Object.keys(carrier),
  get: (carrier, key) => {
    const value = carrier[key];
    return typeof value === 'string' ? value : undefined;
  },
};

function recordFailure(span: Span, error: unknown): void {
  span.setAttribute('error.type', error instanceof Error ? error.name : '_OTHER');
  span.setStatus({
    code: SpanStatusCode.ERROR,
    message: error instanceof Error ? error.message : String(error),
  });
}

/** Runs `work` inside the span's context, records a failure, and always ends the span. */
async function within(span: Span, parent: Context, work: () => Promise<void>): Promise<void> {
  try {
    await context.with(trace.setSpan(parent, span), work);
  } catch (error) {
    recordFailure(span, error);
    throw error;
  } finally {
    span.end();
  }
}

export function createTracedPublisher(
  tracer: Tracer,
  send: Send,
): (message: OutgoingMessage) => Promise<void> {
  return async (message) => {
    // An outbox row keeps the request's context: the relay publishes long after the request ended.
    const stored =
      message.parent === undefined
        ? undefined
        : propagation.extract(ROOT_CONTEXT, { traceparent: message.parent });
    const parent =
      stored !== undefined && trace.getSpanContext(stored) !== undefined ? stored : context.active();

    const destination = destinationName(message.exchange, message.routingKey);
    const attributes: Attributes = {
      'messaging.system.name': 'rabbitmq',
      'messaging.operation.name': 'publish',
      'messaging.operation.type': 'send',
      'messaging.destination.name': destination,
      'messaging.message.id': message.messageId,
      'messaging.message.conversation_id': message.correlationId,
      'messaging.message.body.size': message.body.byteLength,
    };
    if (message.routingKey !== '') attributes['rabbitmq.destination.routing_key'] = message.routingKey;
    const span = tracer.startSpan(`publish ${destination}`, { kind: SpanKind.PRODUCER, attributes }, parent);

    // Copy the caller's headers, minus any trace context copied from an earlier message.
    const headers: Record<string, string> = {};
    for (const [key, value] of Object.entries(message.headers ?? {})) {
      if (key !== 'traceparent' && key !== 'tracestate') headers[key] = value;
    }
    propagation.inject(trace.setSpan(parent, span), headers);

    await within(span, parent, () =>
      send({
        exchange: message.exchange,
        routingKey: message.routingKey,
        content: message.body,
        options: { messageId: message.messageId, correlationId: message.correlationId, headers },
      }),
    );
  };
}

export function traceHandler(tracer: Tracer, handler: Handler): Handler {
  return async (delivery) => {
    // ROOT_CONTEXT, not context.active(): the parent comes from the message, never from an
    // unrelated span that happens to be active in this process.
    const creation = propagation.extract(ROOT_CONTEXT, delivery.properties.headers ?? {}, headerGetter);
    const creationSpan = trace.getSpanContext(creation);
    const links: Link[] = creationSpan === undefined ? [] : [{ context: creationSpan }];

    const { exchange, routingKey, deliveryTag } = delivery.fields;
    const destination = destinationName(exchange, routingKey, delivery.queue);
    const attributes: Attributes = {
      'messaging.system.name': 'rabbitmq',
      'messaging.operation.name': 'process',
      'messaging.operation.type': 'process',
      'messaging.destination.name': destination,
      'rabbitmq.message.delivery_tag': deliveryTag,
      'messaging.message.body.size': delivery.content.byteLength,
    };
    if (routingKey !== '') attributes['rabbitmq.destination.routing_key'] = routingKey;
    if (delivery.properties.messageId !== undefined)
      attributes['messaging.message.id'] = delivery.properties.messageId;
    if (delivery.properties.correlationId !== undefined) {
      attributes['messaging.message.conversation_id'] = delivery.properties.correlationId;
    }

    // Single-message processing may use the creation context as parent (semantic conventions);
    // the link keeps the relation explicit for backends that show links.
    const span = tracer.startSpan(
      `process ${destination}`,
      { kind: SpanKind.CONSUMER, attributes, links },
      creation,
    );
    await within(span, creation, () => handler(delivery));
  };
}
