/** Reference solution for lab 5.2-security, exercise 4. */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import type { SeenStore } from '../../exercises/5.2-security/seen-store.ts';

export interface WebhookVerifierOptions {
  readonly secrets: readonly string[];
  readonly toleranceSeconds: number;
  readonly now: () => number;
  readonly seen: SeenStore;
}

export type WebhookRejection =
  | 'missing-signature'
  | 'malformed-signature'
  | 'bad-signature'
  | 'stale-timestamp'
  | 'invalid-body'
  | 'replayed';

export type WebhookVerdict =
  | { readonly ok: true; readonly eventId: string; readonly timestamp: number }
  | { readonly ok: false; readonly reason: WebhookRejection };

export interface WebhookVerifier {
  verify(rawBody: Buffer, header: string | undefined): Promise<WebhookVerdict>;
}

/** The body is only parsed after the signature checked out, and only `id` matters here. */
const eventBody = z.looseObject({ id: z.string().min(1) });

function reject(reason: WebhookRejection): WebhookVerdict {
  return { ok: false, reason };
}

function parseHeader(header: string): { timestamp: number; signatures: string[] } | undefined {
  const timestamps: string[] = [];
  const signatures: string[] = [];
  for (const item of header.split(',')) {
    const separator = item.indexOf('=');
    if (separator <= 0) return undefined;
    const key = item.slice(0, separator);
    const value = item.slice(separator + 1);
    if (key === 't') timestamps.push(value);
    else if (key === 'v1') signatures.push(value);
    // Other keys (a future v2) are ignored.
  }
  const [timestamp] = timestamps;
  if (
    timestamps.length !== 1 ||
    timestamp === undefined ||
    !/^\d{1,12}$/.test(timestamp) ||
    signatures.length === 0
  ) {
    return undefined;
  }
  return { timestamp: Number(timestamp), signatures };
}

function matches(expected: Buffer, candidate: string): boolean {
  if (!/^[0-9a-f]+$/i.test(candidate)) return false;
  const given = Buffer.from(candidate, 'hex');
  // timingSafeEqual throws on different lengths; the length isn't secret, so check it first.
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export function createWebhookVerifier(options: WebhookVerifierOptions): WebhookVerifier {
  return {
    async verify(rawBody, header) {
      if (header === undefined || header === '') return reject('missing-signature');
      const parsed = parseHeader(header);
      if (parsed === undefined) return reject('malformed-signature');
      const { timestamp, signatures } = parsed;

      // The signature covers the raw bytes: re-serialized JSON would differ in spacing or order.
      const signed = Buffer.concat([Buffer.from(`${timestamp}.`), rawBody]);
      const valid = options.secrets.some((secret) => {
        const expected = createHmac('sha256', secret).update(signed).digest();
        return signatures.some((signature) => matches(expected, signature));
      });
      if (!valid) return reject('bad-signature');

      const nowSeconds = options.now() / 1000;
      if (Math.abs(nowSeconds - timestamp) > options.toleranceSeconds) return reject('stale-timestamp');

      let body: unknown;
      try {
        body = JSON.parse(rawBody.toString('utf8'));
      } catch {
        return reject('invalid-body');
      }
      const event = eventBody.safeParse(body);
      if (!event.success) return reject('invalid-body');

      // The timestamp is part of the key: FakePay's own retries are re-signed with a new one.
      const fresh = await options.seen.markSeen(
        `${event.data.id}:${timestamp}`,
        (timestamp + options.toleranceSeconds) * 1000,
      );
      if (!fresh) return reject('replayed');
      return { ok: true, eventId: event.data.id, timestamp };
    },
  };
}
