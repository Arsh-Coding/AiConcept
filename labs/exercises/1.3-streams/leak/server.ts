/**
 * Exercise 6 (checkpoint 1.3): find and fix a memory leak.
 *
 * This report server leaks memory on every request. Don't read the code looking for it yet.
 * Find it the way you would in production, with heap snapshots:
 *
 * 1. Start it with the inspector:   node --inspect labs/exercises/1.3-streams/leak/run.ts
 * 2. Open chrome://inspect in Chrome (or Edge: edge://inspect) and click "inspect" under the target.
 * 3. In the Memory tab, take a heap snapshot.
 * 4. Send traffic:                  node labs/exercises/1.3-streams/leak/load.ts
 * 5. Take a second snapshot, choose "Comparison" against the first, and sort by "Size Delta".
 *    Expand what grew and follow the "Retainers" panel until you reach code you recognize.
 * 6. Fix the leak in this file, repeat the experiment, and write up what you found in ../NOTES.md.
 */
import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { createServer, type Server } from 'node:http';

/** Broadcasts settings changes to in-flight report renders. */
export const settingsEvents = new EventEmitter();

let currency = 'USD';

export function changeCurrency(next: string): void {
  currency = next;
  settingsEvents.emit('change', next);
}

/** Exposed for the test: how many listeners are subscribed to settings changes. */
export function settingsListenerCount(): number {
  return settingsEvents.listenerCount('change');
}

export function createReportServer(): Server {
  return createServer((_request, response) => {
    // Simulates building a large report (1 MiB of row data).
    const report = { id: randomUUID(), rows: Buffer.alloc(1024 * 1024, 1), currency };

    // If the currency changes while the report is being built, use the new one.
    const onCurrencyChange = (next: string): void => {
      report.currency = next;
    };
    settingsEvents.on('change', onCurrencyChange);

    response.setHeader('content-type', 'application/json');
    response.end(JSON.stringify({ id: report.id, bytes: report.rows.length, currency: report.currency }));
  });
}
