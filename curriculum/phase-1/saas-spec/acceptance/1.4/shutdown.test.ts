// Acceptance tests for checkpoint 1.4 (SPEC.md, "Graceful shutdown"). Don't change the assertions.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { pino } from 'pino';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startServer } from '#src/server.ts';
import { createTestDatabase, type TestDatabase } from '#tests/helpers/database.ts';
import { testEnv } from '#tests/helpers/env.ts';

const logger = pino({ level: 'silent' });
const options = { port: 0, host: '127.0.0.1', shutdownTimeoutMs: 1_000, logger };

describe('1.4 startServer', () => {
  it('listens on a free port and reports its URL', async () => {
    const running = await startServer((_request, response) => {
      response.end('hello');
    }, options);
    try {
      expect(running.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
      expect(running.url).not.toMatch(/:0$/);
      await expect(fetch(running.url).then((response) => response.text())).resolves.toBe('hello');
    } finally {
      await running.close();
    }
  });

  it('lets an in-flight request finish before close() resolves', async () => {
    let responded = false;
    const running = await startServer((_request, response) => {
      setTimeout(() => {
        responded = true;
        response.end('finished');
      }, 300);
    }, options);
    const inFlight = fetch(running.url).then((response) => response.text());
    await sleep(50); // the request has reached the handler

    await running.close();
    expect(responded, 'close() resolved before the in-flight response was sent').toBe(true);
    await expect(inFlight).resolves.toBe('finished');
  });

  it('refuses new connections once shutdown has started', async () => {
    const running = await startServer((_request, response) => {
      setTimeout(() => response.end('slow'), 300);
    }, options);
    const inFlight = fetch(running.url).then((response) => response.text());
    await sleep(50);

    const closing = running.close();
    await expect(fetch(running.url)).rejects.toThrow();
    await expect(inFlight).resolves.toBe('slow');
    await closing;
  });

  it('closes idle keep-alive connections right away instead of waiting for them to time out', async () => {
    const running = await startServer(
      (_request, response) => {
        response.end('ok');
      },
      { ...options, shutdownTimeoutMs: 10_000 },
    );
    await fetch(running.url).then((response) => response.text()); // leaves an idle keep-alive connection

    const started = Date.now();
    await running.close();
    expect(Date.now() - started).toBeLessThan(2_000);
  });

  it('force-closes connections still open after shutdownTimeoutMs', async () => {
    const running = await startServer(
      () => {
        // never responds
      },
      { ...options, shutdownTimeoutMs: 500 },
    );
    const hung = fetch(running.url).then(
      () => 'responded',
      () => 'connection closed',
    );
    await sleep(50);

    const started = Date.now();
    await running.close();
    const elapsed = Date.now() - started;
    expect(elapsed, 'close() should wait for the timeout before forcing').toBeGreaterThanOrEqual(450);
    expect(elapsed).toBeLessThan(3_000);
    await expect(hung).resolves.toBe('connection closed');
  });
});

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  await new Promise((resolve) => server.close(resolve));
  if (address === null || typeof address === 'string') throw new Error('no port');
  return address.port;
}

// Windows can't deliver SIGTERM to a child process, so this runs in CI (Linux) and WSL.
describe.skipIf(process.platform === 'win32')('1.4 the server process', () => {
  let database: TestDatabase;
  beforeAll(async () => {
    database = await createTestDatabase();
  });
  afterAll(async () => {
    await database.drop();
  });

  it('starts with npm start, serves /healthz, and exits with code 0 on SIGTERM', async () => {
    const port = await freePort();
    const child = spawn(process.execPath, [fileURLToPath(new URL('../../../src/main.ts', import.meta.url))], {
      env: { ...process.env, ...testEnv(database), PORT: String(port), LOG_LEVEL: 'info' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    child.stdout.on('data', (chunk: Buffer) => (output += chunk.toString()));
    child.stderr.on('data', (chunk: Buffer) => (output += chunk.toString()));

    try {
      const deadline = Date.now() + 15_000;
      for (;;) {
        if (child.exitCode !== null)
          throw new Error(`main.ts exited early with ${child.exitCode}:\n${output}`);
        const healthy = await fetch(`http://127.0.0.1:${port}/healthz`).then(
          (response) => response.ok,
          () => false,
        );
        if (healthy) break;
        if (Date.now() > deadline) throw new Error(`main.ts never became healthy:\n${output}`);
        await sleep(100);
      }

      child.kill('SIGTERM');
      const [code] = (await once(child, 'exit')) as [number | null];
      expect(code, output).toBe(0);
    } finally {
      if (child.exitCode === null) child.kill('SIGKILL');
    }
  });
});
