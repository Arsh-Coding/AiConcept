/** Provided test data: valid event envelopes. Don't change it. */
import { randomUUID } from 'node:crypto';
import type { EventEnvelope } from './messaging.ts';

export function makeEvent(type = 'order.placed', overrides: Partial<EventEnvelope> = {}): EventEnvelope {
  const orderId = randomUUID();
  return {
    id: randomUUID(),
    type,
    occurredAt: '2030-01-15T09:00:00.000Z',
    version: 1,
    orderId,
    correlationId: 'req-7Hq2mK9p',
    causationId: 'req-7Hq2mK9p',
    data: { orderId, totalMinor: 4999, currency: 'USD' },
    ...overrides,
  };
}

/** A promise you resolve from the outside, to hold a handler until the test lets it finish. */
export function deferred<T = undefined>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}
