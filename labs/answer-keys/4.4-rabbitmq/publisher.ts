/** Reference solution for lab 4.4, exercise 2. */
import type { ChannelModel, ConfirmChannel, Message, Options } from 'amqplib';
import { EXCHANGES, UnroutableError, type EventEnvelope } from '../../exercises/4.4-rabbitmq/messaging.ts';

export interface PublishProperties {
  readonly messageId: string;
  readonly type?: string;
  readonly timestamp?: number;
  readonly headers?: Readonly<Record<string, string | number>>;
}

export interface Publisher {
  publish(exchange: string, routingKey: string, body: Buffer, properties: PublishProperties): Promise<void>;
  close(): Promise<void>;
}

export async function createPublisher(connection: ChannelModel): Promise<Publisher> {
  let channel: Promise<ConfirmChannel> | undefined;
  let closed = false;
  const pending = new Set<Promise<void>>();
  // messageIds the broker returned; basic.return arrives before the basic.ack of the same message.
  const returned = new Set<string>();

  function currentChannel(): Promise<ConfirmChannel> {
    if (channel !== undefined) return channel;
    const opening = connection.createConfirmChannel().then((confirmChannel) => {
      // Without an 'error' listener, a channel error (say, a missing exchange) crashes the process.
      confirmChannel.on('error', () => undefined);
      // A closed channel can't publish: open a new one on the next publish.
      confirmChannel.on('close', () => {
        if (channel === opening) channel = undefined;
      });
      confirmChannel.on('return', (message: Message) => {
        const messageId: unknown = message.properties.messageId;
        if (typeof messageId === 'string') returned.add(messageId);
      });
      return confirmChannel;
    });
    channel = opening;
    opening.catch(() => {
      if (channel === opening) channel = undefined;
    });
    return opening;
  }

  function send(
    confirmChannel: ConfirmChannel,
    exchange: string,
    routingKey: string,
    body: Buffer,
    properties: PublishProperties,
  ): Promise<void> {
    const options: Options.Publish = {
      persistent: true, // delivery mode 2: written to disk, survives a broker restart
      mandatory: true, // return it instead of silently dropping it when no queue matches
      contentType: 'application/json',
      messageId: properties.messageId,
    };
    if (properties.type !== undefined) options.type = properties.type;
    if (properties.timestamp !== undefined) options.timestamp = properties.timestamp;
    if (properties.headers !== undefined) options.headers = { ...properties.headers };

    return new Promise<void>((resolve, reject) => {
      try {
        // We don't wait for 'drain' when publish() returns false: the promise only resolves on the
        // confirm, so callers that await each publish slow down by themselves.
        confirmChannel.publish(exchange, routingKey, body, options, (error: unknown) => {
          // Called once per message: on the broker's ack, its nack, or when the channel closes.
          if (returned.delete(properties.messageId)) {
            reject(new UnroutableError(exchange, routingKey, properties.messageId));
          } else if (error !== null && error !== undefined) {
            reject(error instanceof Error ? error : new Error('The broker did not confirm the message'));
          } else {
            resolve();
          }
        });
      } catch (error) {
        // The channel closed between currentChannel() and here: publish throws synchronously.
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  await currentChannel(); // fail at startup if the broker refuses the channel

  return {
    publish(exchange, routingKey, body, properties) {
      if (closed) return Promise.reject(new Error('The publisher is closed'));
      // Track the publish before the first await, so a close() that starts meanwhile waits for it.
      const confirmed = currentChannel().then((confirmChannel) =>
        send(confirmChannel, exchange, routingKey, body, properties),
      );
      pending.add(confirmed);
      const forget = () => pending.delete(confirmed);
      confirmed.then(forget, forget);
      return confirmed;
    },

    async close() {
      closed = true;
      // amqplib ignores acks that arrive after close() starts, so wait for every confirm first.
      await Promise.allSettled([...pending]);
      const current = channel;
      channel = undefined;
      const confirmChannel = await current?.catch(() => undefined);
      await confirmChannel?.close().catch(() => undefined);
    },
  };
}

export function publishEvent(publisher: Publisher, event: EventEnvelope): Promise<void> {
  return publisher.publish(EXCHANGES.events, event.type, Buffer.from(JSON.stringify(event)), {
    messageId: event.id,
    type: event.type,
    // AMQP timestamps are whole seconds since the epoch.
    timestamp: Math.floor(Date.parse(event.occurredAt) / 1000),
  });
}
