/**
 * Exercise 4 (checkpoint 5.2): verify a signed webhook before acting on it.
 *
 * From 5.2 FakePay posts `POST /webhooks/fakepay` when a slow authorization finishes. Anyone can
 * send that request, so the shop must prove FakePay sent it (an HMAC with a shared secret), that
 * it's fresh (a signed timestamp), and that it isn't a captured request sent again (a replay).
 * The scheme is Stripe's: header `FakePay-Signature: t=<unix seconds>,v1=<hex HMAC>`, where the
 * HMAC-SHA256 covers `${t}.${rawBody}`.
 *
 * `createWebhookVerifier(options).verify(rawBody, header)` checks, in this order:
 * 1. `missing-signature`: no header, or an empty one.
 * 2. `malformed-signature`: the header is comma-separated `key=value` items. It needs exactly
 *    one `t` (digits only) and at least one `v1`. Other keys are ignored (a future `v2`).
 * 3. `bad-signature`: no `v1` value equals the HMAC under any of `options.secrets` (the current
 *    secret and, during a rotation, the previous one). Compute it over the raw bytes as received:
 *    parsing and re-serializing the JSON changes them. Compare with `crypto.timingSafeEqual`, which
 *    throws when lengths differ, so a `v1` of the wrong length or with non-hex characters is a
 *    mismatch, never an exception.
 * 4. `stale-timestamp`: `t` is more than `toleranceSeconds` away from `options.now()`, in the
 *    past or in the future. Exactly `toleranceSeconds` is still fine.
 * 5. `invalid-body`: the body isn't JSON for an object with a non-empty string `id`.
 * 6. `replayed`: `options.seen.markSeen(`${id}:${t}`, (t + toleranceSeconds) * 1000)` resolves
 *    false. The key includes `t`, so FakePay's own retry (same event, new timestamp, new
 *    signature) gets through to the handler, which is idempotent anyway (4.5); a captured request
 *    sent again doesn't. The entry can expire once `t` is outside the tolerance, because step 4
 *    then rejects the request.
 * Only a request with a valid, fresh signature reaches the seen store, so forged requests can't
 * fill it. On success: `{ ok: true, eventId, timestamp: t }`.
 *
 * Docs: https://docs.stripe.com/webhooks#verify-events, https://docs.stripe.com/webhooks#replay-attacks,
 * https://nodejs.org/api/crypto.html#cryptotimingsafeequala-b,
 * https://nodejs.org/api/crypto.html#cryptocreatehmacalgorithm-key-options
 */
import { todo } from '../../todo.ts';
import type { SeenStore } from './seen-store.ts';

export interface WebhookVerifierOptions {
  /** HMAC secrets, current first. */
  readonly secrets: readonly string[];
  /** How far the signed timestamp may be from now: 300 in the shop. */
  readonly toleranceSeconds: number;
  /** Milliseconds since the epoch. */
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

export function createWebhookVerifier(options: WebhookVerifierOptions): WebhookVerifier {
  return todo('5.2', 'createWebhookVerifier', options);
}
