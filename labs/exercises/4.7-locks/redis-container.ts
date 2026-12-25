/**
 * Provided test setup: a throwaway Valkey (Redis-compatible) container per test file. Don't change it.
 */
import { Redis } from 'ioredis';
import { GenericContainer, Wait, type StartedTestContainer } from 'testcontainers';

export const VALKEY_IMAGE = 'valkey/valkey:8-alpine';

export interface TestRedis {
  readonly url: string;
  /** Opens a new connection, like another process would. stop() closes it. */
  connect(): Redis;
  stop(): Promise<void>;
}

export async function startRedis(): Promise<TestRedis> {
  const container: StartedTestContainer = await new GenericContainer(VALKEY_IMAGE)
    .withExposedPorts(6379)
    .withWaitStrategy(Wait.forLogMessage(/Ready to accept connections/))
    .start();
  const url = `redis://${container.getHost()}:${container.getMappedPort(6379)}`;
  const clients: Redis[] = [];
  return {
    url,
    connect() {
      const client = new Redis(url);
      clients.push(client);
      return client;
    },
    async stop() {
      await Promise.all(clients.map((client) => client.quit().catch(() => undefined)));
      await container.stop();
    },
  };
}
