import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { changeCurrency, createReportServer, settingsListenerCount } from '#impl/1.3-streams/leak/server.ts';

const server = createReportServer();
let baseUrl: string;

beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => {
      if (error) reject(error);
      else resolve();
    });
  });
});

describe('report server', () => {
  it('still serves reports in the current currency', async () => {
    changeCurrency('EUR');
    const response = await fetch(`${baseUrl}/report`);
    await expect(response.json()).resolves.toMatchObject({ bytes: 1024 * 1024, currency: 'EUR' });
  });

  it('does not keep per-request state alive after the response', async () => {
    for (let i = 0; i < 50; i += 1) {
      const response = await fetch(`${baseUrl}/report`);
      await response.arrayBuffer();
    }
    // Give 'close' events on finished responses a turn to run.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(settingsListenerCount()).toBeLessThanOrEqual(1);
  });
});
