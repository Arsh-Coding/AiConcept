/** Reference solution for lab 4.4, exercise 3. */
import { randomUUID } from 'node:crypto';
import type { Channel, ChannelModel, ConsumeMessage } from 'amqplib';
import { z } from 'zod';
import {
  EXCHANGES,
  eventEnvelopeSchema,
  HEADERS,
  NonRetryableError,
  retryQueueName,
  type DeadLetterReason,
  type EventEnvelope,
} from '../../exercises/4.4-rabbitmq/messaging.ts';
import type { Publisher, PublishProperties } from './publisher.ts';

export interface Delivery {
  readonly event: EventEnvelope;
  readonly attempt: number;
  readonly redelivered: boolean;
}

export type Handler = (delivery: Delivery) => Promise<void>;

export interface ConsumerOptions {
  readonly queue: string;
  readonly prefetch: number;
  readonly retryDelaysMs: readonly number[];
  readonly publisher: Publisher;
  readonly clock: () => Date;
}

export interface Consumer {
  stop(): Promise<void>;
}

const MAX_ERROR_LENGTH = 1_000; // header tables are size-limited, and a stack trace can be huge

type Parsed =
  { readonly ok: true; readonly event: EventEnvelope } | { readonly ok: false; readonly error: string };

function parse(content: Buffer): Parsed {
  let json: unknown;
  try {
    json = JSON.parse(content.toString('utf8'));
  } catch (error) {
    return { ok: false, error: `Body is not JSON: ${errorText(error)}` };
  }
  const result = eventEnvelopeSchema.safeParse(json);
  return result.success
    ? { ok: true, event: result.data }
    : { ok: false, error: z.prettifyError(result.error) };
}

function errorText(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).slice(0, MAX_ERROR_LENGTH);
}

/** Absent on the first delivery; our retries set it to the number of the attempt they carry. */
function attemptOf(message: ConsumeMessage): number {
  const value: unknown = message.properties.headers?.[HEADERS.attempt];
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 ? value : 1;
}

/** Application headers to carry along. x- headers belong to the broker (x-death, x-delivery-count). */
function applicationHeaders(message: ConsumeMessage): Record<string, string | number> {
  const copied: Record<string, string | number> = {};
  for (const [key, value] of Object.entries(message.properties.headers ?? {})) {
    if (key.startsWith('x-')) continue;
    if (typeof value === 'string' || typeof value === 'number') copied[key] = value;
  }
  return copied;
}

/** The same message, as a new publish: same body, same messageId (consumers deduplicate by it). */
function republished(message: ConsumeMessage, headers: Record<string, string | number>): PublishProperties {
  const messageId: unknown = message.properties.messageId;
  const type: unknown = message.properties.type;
  const timestamp: unknown = message.properties.timestamp;
  return {
    messageId: typeof messageId === 'string' ? messageId : randomUUID(),
    ...(typeof type === 'string' ? { type } : {}),
    ...(typeof timestamp === 'number' ? { timestamp } : {}),
    headers,
  };
}

export async function startConsumer(
  connection: ChannelModel,
  options: ConsumerOptions,
  handler: Handler,
): Promise<Consumer> {
  const { queue, publisher } = options;
  const channel: Channel = await connection.createChannel();
  // A channel error closes the channel; the broker then requeues every unacked message.
  channel.on('error', () => undefined);
  // At most `prefetch` unacked messages on this consumer: the broker waits for acks before sending more.
  await channel.prefetch(options.prefetch);

  const deadLetter = (message: ConsumeMessage, attempt: number, reason: DeadLetterReason, error: string) =>
    publisher.publish(
      EXCHANGES.deadLetter,
      queue,
      message.content,
      republished(message, {
        ...applicationHeaders(message),
        [HEADERS.attempt]: attempt,
        [HEADERS.reason]: reason,
        [HEADERS.error]: error,
        [HEADERS.failedQueue]: queue,
        [HEADERS.failedAt]: options.clock().toISOString(),
      }),
    );

  const retry = (message: ConsumeMessage, attempt: number, delayMs: number) =>
    publisher.publish(
      EXCHANGES.retry,
      retryQueueName(queue, delayMs),
      message.content,
      republished(message, { ...applicationHeaders(message), [HEADERS.attempt]: attempt + 1 }),
    );

  async function handle(message: ConsumeMessage): Promise<void> {
    const attempt = attemptOf(message);
    try {
      const parsed = parse(message.content);
      if (!parsed.ok) {
        await deadLetter(message, attempt, 'invalid-message', parsed.error);
      } else {
        try {
          await handler({ event: parsed.event, attempt, redelivered: message.fields.redelivered });
        } catch (error) {
          const delayMs = options.retryDelaysMs[attempt - 1];
          if (error instanceof NonRetryableError) {
            await deadLetter(message, attempt, 'non-retryable', errorText(error));
          } else if (delayMs === undefined) {
            await deadLetter(message, attempt, 'retries-exhausted', errorText(error));
          } else {
            await retry(message, attempt, delayMs);
          }
        }
      }
      // Ack only after the broker confirmed the copy (or the handler succeeded). A crash between the
      // confirm and this ack delivers the message twice, which consumers tolerate; acking first
      // and crashing before the confirm would lose it.
      channel.ack(message);
    } catch {
      // The retry or dead-letter publish failed (unroutable, nacked, channel closed): give the
      // message back. reject, not nack: from RabbitMQ 4.3 only reject counts toward the delivery limit.
      try {
        channel.reject(message, true);
      } catch {
        // The channel is already closed, and the broker requeues the message by itself.
      }
    }
  }

  const inFlight = new Set<Promise<void>>();
  const { consumerTag } = await channel.consume(
    queue,
    (message) => {
      if (message === null) return; // the broker cancelled the consumer (the queue was deleted)
      const work: Promise<void> = handle(message).finally(() => inFlight.delete(work));
      inFlight.add(work);
    },
    { noAck: false },
  );

  let stopping: Promise<void> | undefined;
  return {
    stop() {
      stopping ??= (async () => {
        // Cancel first: no new deliveries, and the ones already here stay ours to finish.
        await channel.cancel(consumerTag).catch(() => undefined);
        await Promise.allSettled([...inFlight]);
        await channel.close().catch(() => undefined);
      })();
      return stopping;
    },
  };
}
