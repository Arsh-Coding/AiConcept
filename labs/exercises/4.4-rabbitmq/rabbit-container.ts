/**
 * Provided test setup: a throwaway RabbitMQ broker (with the management plugin) per test file.
 * Don't change it.
 *
 * The tests use AMQP for messages and the management HTTP API (the same one the management UI
 * uses) to look at queue types, arguments and bindings.
 */
import { RabbitMQContainer, type StartedRabbitMQContainer } from '@testcontainers/rabbitmq';
import { connect, type ChannelModel } from 'amqplib';
import { z } from 'zod';

/**
 * Pinned minor version, the same image as the project's Compose file. To try a newer broker:
 * RABBITMQ_IMAGE=rabbitmq:4.3-management-alpine npm run lab 4.4
 */
export const RABBITMQ_IMAGE = process.env['RABBITMQ_IMAGE'] ?? 'rabbitmq:4.2-management-alpine';

const queueInfo = z.object({
  name: z.string(),
  type: z.string(),
  durable: z.boolean(),
  arguments: z.record(z.string(), z.unknown()),
});
const exchangeInfo = z.object({ name: z.string(), type: z.string(), durable: z.boolean() });
const bindingInfo = z.object({
  source: z.string(),
  destination: z.string(),
  destination_type: z.string(),
  routing_key: z.string(),
});

export type QueueInfo = z.infer<typeof queueInfo>;
export type ExchangeInfo = z.infer<typeof exchangeInfo>;
export interface BindingInfo {
  readonly destination: string;
  readonly routingKey: string;
}

export interface TestRabbit {
  readonly url: string;
  /** A new connection, like another process would open. stop() closes it. */
  connect(): Promise<ChannelModel>;
  /** A queue's type, durability and arguments, or undefined if it doesn't exist. */
  queue(name: string): Promise<QueueInfo | undefined>;
  exchange(name: string): Promise<ExchangeInfo | undefined>;
  /** Bindings whose source is `exchange`. */
  bindings(exchange: string): Promise<BindingInfo[]>;
  /** Deletes every queue and every exchange the tests declared, so each test starts clean. */
  reset(): Promise<void>;
  stop(): Promise<void>;
}

export async function startRabbit(): Promise<TestRabbit> {
  const container: StartedRabbitMQContainer = await new RabbitMQContainer(RABBITMQ_IMAGE).start();
  const url = container.getAmqpUrl();
  const api = `http://${container.getHost()}:${container.getMappedPort(15672)}/api`;
  const authorization = `Basic ${Buffer.from('guest:guest').toString('base64')}`;
  const connections: ChannelModel[] = [];

  async function request(method: string, path: string): Promise<unknown> {
    const response = await fetch(`${api}${path}`, { method, headers: { authorization } });
    if (response.status === 404) return undefined;
    if (!response.ok) throw new Error(`${method} ${path}: HTTP ${response.status}`);
    return response.status === 204 ? undefined : response.json();
  }
  const vhost = '%2F';
  const name = (value: string) => encodeURIComponent(value);

  return {
    url,
    async connect() {
      const connection = await connect(url);
      // A test that kills a connection on purpose must not crash the test run.
      connection.on('error', () => undefined);
      connections.push(connection);
      return connection;
    },
    async queue(queueName) {
      const body = await request('GET', `/queues/${vhost}/${name(queueName)}`);
      return body === undefined ? undefined : queueInfo.parse(body);
    },
    async exchange(exchangeName) {
      const body = await request('GET', `/exchanges/${vhost}/${name(exchangeName)}`);
      return body === undefined ? undefined : exchangeInfo.parse(body);
    },
    async bindings(exchangeName) {
      const body = await request('GET', `/exchanges/${vhost}/${name(exchangeName)}/bindings/source`);
      return z
        .array(bindingInfo)
        .parse(body ?? [])
        .filter((binding) => binding.destination_type === 'queue')
        .map((binding) => ({ destination: binding.destination, routingKey: binding.routing_key }));
    },
    async reset() {
      const queues = z.array(queueInfo).parse(await request('GET', `/queues/${vhost}`));
      for (const queue of queues) await request('DELETE', `/queues/${vhost}/${name(queue.name)}`);
      const exchanges = z.array(exchangeInfo).parse(await request('GET', `/exchanges/${vhost}`));
      for (const exchange of exchanges) {
        if (exchange.name === '' || exchange.name.startsWith('amq.')) continue;
        await request('DELETE', `/exchanges/${vhost}/${name(exchange.name)}`);
      }
    },
    async stop() {
      await Promise.all(connections.map((connection) => connection.close().catch(() => undefined)));
      await container.stop();
    },
  };
}
