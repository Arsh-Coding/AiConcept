/** Reference solution for lab 1.3, exercise 6. */
import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { createServer, type Server } from 'node:http';

export const settingsEvents = new EventEmitter();

let currency = 'USD';

export function changeCurrency(next: string): void {
  currency = next;
  settingsEvents.emit('change', next);
}

export function settingsListenerCount(): number {
  return settingsEvents.listenerCount('change');
}

export function createReportServer(): Server {
  return createServer((_request, response) => {
    const report = { id: randomUUID(), rows: Buffer.alloc(1024 * 1024, 1), currency };

    const onCurrencyChange = (next: string): void => {
      report.currency = next;
    };
    settingsEvents.on('change', onCurrencyChange);
    // The leak: the long-lived emitter kept every request's listener, and each listener's closure
    // kept its 1 MiB report alive. 'close' fires when the response finishes or the client
    // disconnects early ('finish' would miss the second case).
    response.once('close', () => {
      settingsEvents.off('change', onCurrencyChange);
    });

    response.setHeader('content-type', 'application/json');
    response.end(JSON.stringify({ id: report.id, bytes: report.rows.length, currency: report.currency }));
  });
}
