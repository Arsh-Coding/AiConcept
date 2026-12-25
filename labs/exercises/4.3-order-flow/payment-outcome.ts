/**
 * Exercise 2 (checkpoint 4.3): a payment call whose outcome you might not know.
 *
 * The shop calls FakePay to authorize the card, and the call times out. Did the card get charged?
 * Maybe: the request may have reached the provider, which charged the card while the response was
 * lost. Calling that "failed" and cancelling the order leaves a customer charged for nothing;
 * calling it "failed" and retrying with a new idempotency key charges them twice. The only honest
 * answer is "unknown", followed by asking the provider what happened to that idempotency key.
 *
 * TODO: implement both functions. Use `deps.timers` for every timeout and pause (the tests run on a
 * fake clock), and pass the timeout signal to the provider so it stops the call.
 * - `authorizePayment(deps, request, { timeoutMs })` never throws. It returns
 *   - { kind: 'succeeded', providerRef } when the provider authorizes,
 *   - { kind: 'declined', reason } when the provider declines (the only definite "no"),
 *   - { kind: 'unknown', reason: 'timeout' } when no answer arrives within timeoutMs
 *     (`deps.timers.timeoutSignal(timeoutMs)` aborts the call at exactly that moment),
 *   - { kind: 'unknown', reason: 'provider-error' } when the call fails any other way (500, 409).
 * - `resolveUnknown(deps, idempotencyKey, { attempts, delayMs, timeoutMs })` asks the provider
 *   (`lookup`, each with its own timeoutMs) what happened, and never authorizes again. It returns
 *   - { kind: 'succeeded', providerRef } or { kind: 'declined', reason } when the lookup finds the result,
 *   - { kind: 'not-charged' } when the provider never saw the key ('not_found'),
 *   - after a 'processing' answer, a failed lookup or a timed-out one: waits delayMs and asks again,
 *     at most `attempts` lookups in total, with no pause after the last one; then { kind: 'unknown' }.
 *
 * Docs: https://docs.stripe.com/error-low-level#server-errors,
 * https://nodejs.org/api/globals.html#static-method-abortsignaltimeoutdelay
 */
import { todo } from '../../todo.ts';
import type { Timers } from './fake-time.ts';
import type { AuthorizeRequest, PaymentProvider } from './provider.ts';

export type PaymentOutcome =
  | { readonly kind: 'succeeded'; readonly providerRef: string }
  | { readonly kind: 'declined'; readonly reason: string }
  | { readonly kind: 'unknown'; readonly reason: 'timeout' | 'provider-error' };

export type ResolvedOutcome =
  | { readonly kind: 'succeeded'; readonly providerRef: string }
  | { readonly kind: 'declined'; readonly reason: string }
  | { readonly kind: 'not-charged' }
  | { readonly kind: 'unknown' };

export interface PaymentDeps {
  readonly provider: PaymentProvider;
  readonly timers: Timers;
}

export interface AuthorizeOptions {
  readonly timeoutMs: number;
}

export interface ResolveOptions {
  /** Lookups in total, at least 1. */
  readonly attempts: number;
  /** Pause between lookups. */
  readonly delayMs: number;
  /** Timeout of each lookup. */
  readonly timeoutMs: number;
}

export function authorizePayment(
  deps: PaymentDeps,
  request: AuthorizeRequest,
  options: AuthorizeOptions,
): Promise<PaymentOutcome> {
  return todo('4.3', 'authorizePayment', deps, request, options);
}

export function resolveUnknown(
  deps: PaymentDeps,
  idempotencyKey: string,
  options: ResolveOptions,
): Promise<ResolvedOutcome> {
  return todo('4.3', 'resolveUnknown', deps, idempotencyKey, options);
}
