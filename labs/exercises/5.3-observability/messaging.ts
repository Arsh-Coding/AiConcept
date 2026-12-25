/**
 * Exercise 2 (checkpoint 5.3): carry the trace through RabbitMQ.
 *
 * HTTP instrumentation propagates `traceparent` for you. A message isn't a request: unless the
 * publisher writes the trace context into the message headers and the consumer reads it back,
 * the trace of `POST /orders` stops at the queue and the payment and email work starts unrelated
 * traces. Use the OpenTelemetry API (`trace`, `context`, `propagation`, `SpanKind`,
 * `SpanStatusCode`); the tests register the SDK (./tracing.ts) and read the finished spans.
 *
 * Attribute names follow the messaging semantic conventions (status: development, December 2026):
 * `messaging.system.name` = `rabbitmq`, `messaging.operation.name`, `messaging.operation.type`,
 * `messaging.destination.name`, `rabbitmq.destination.routing_key` (only when not empty),
 * `messaging.message.id`, `messaging.message.conversation_id` (the envelope's correlationId) and
 * `messaging.message.body.size` (bytes). Span names are `<operation name> <destination name>`.
 *
 * `destinationName(exchange, routingKey, queue?)`: for a publish, `exchange:routingKey`, or the
 * one that isn't empty, or `amq.default` when both are. For a consumer (with `queue`),
 * `exchange:routingKey:queue` without the empty parts, and the routing key only once when it
 * equals the queue name (a retry dead-lettered back through the default exchange).
 *
 * `createTracedPublisher(tracer, send)` returns `publish(message)`:
 * - Starts a PRODUCER span `publish <destination>` with operation name `publish`, type `send`,
 *   and the attributes above. Its parent is the context stored in `message.parent` (the
 *   traceparent an outbox row saved when the request wrote it) if that's valid, otherwise the
 *   active context.
 * - Injects the span's context into the headers (`propagation.inject`), replacing any old
 *   `traceparent` or `tracestate` and keeping the other headers, then calls `send` inside the
 *   span's context with `{ exchange, routingKey, content, options: { messageId, correlationId,
 *   headers } }`.
 * - Ends the span after `send` settles. If `send` throws, the span gets status ERROR with the
 *   error's message and `error.type` (the error's `name`, or `_OTHER` for a non-Error), and the
 *   same error is rethrown.
 *
 * `traceHandler(tracer, handler)` wraps a consumer's handler:
 * - Extracts the creation context from `delivery.properties.headers` (string values only) into
 *   a context based on ROOT_CONTEXT, so whatever span happens to be active never becomes the parent.
 * - Starts a CONSUMER span `process <destination>` (operation name `process`, type `process`,
 *   plus `rabbitmq.message.delivery_tag`) whose parent is that creation context and that also has
 *   a link to it. Without a valid traceparent the span is the root of a new trace, without links.
 * - Runs the handler inside the span's context, so its logs and child spans belong to it.
 * - Ends the span when the handler settles; errors are recorded as for publish and rethrown.
 * Optional attributes (message ID, conversation ID) are left out when the delivery has no value.
 *
 * Docs: https://opentelemetry.io/docs/specs/semconv/messaging/messaging-spans/,
 * https://opentelemetry.io/docs/specs/semconv/messaging/rabbitmq/,
 * https://opentelemetry.io/docs/languages/js/propagation/,
 * https://opentelemetry.io/docs/specs/semconv/general/recording-errors/
 */
import type { Tracer } from '@opentelemetry/api';
import { todo } from '../../todo.ts';

/** What a publisher sends: one domain event for `shop.events` (or a retry for the default exchange). */
export interface OutgoingMessage {
  readonly exchange: string;
  readonly routingKey: string;
  readonly messageId: string;
  /** The envelope's correlationId: the request ID that started the flow. */
  readonly correlationId: string;
  readonly body: Buffer;
  /** Headers to send as well, such as `shop-attempt`. */
  readonly headers?: Readonly<Record<string, string>>;
  /** A traceparent saved with the outbox row: the PRODUCER span's parent when it's valid. */
  readonly parent?: string;
}

/** The publish call, in the shape of amqplib's `channel.publish(exchange, routingKey, content, options)`. */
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

/** A delivery, in the shape of amqplib's `ConsumeMessage`, plus the queue it was consumed from. */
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
  return todo('5.3', 'destinationName', exchange, routingKey, queue);
}

export function createTracedPublisher(
  tracer: Tracer,
  send: Send,
): (message: OutgoingMessage) => Promise<void> {
  return todo('5.3', 'createTracedPublisher', tracer, send);
}

export function traceHandler(tracer: Tracer, handler: Handler): Handler {
  return todo('5.3', 'traceHandler', tracer, handler);
}
