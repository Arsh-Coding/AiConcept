/**
 * Exercise 1 (checkpoint 4.3): idempotency keys for POST /orders.
 *
 * A phone on a train sends POST /orders, the response is lost, and the app retries. Without
 * protection the customer gets two orders and two charges. The client sends an `Idempotency-Key`
 * header (a UUID per checkout attempt); the server runs the first request and replays its
 * response to every retry with the same key, like Stripe's API does.
 *
 * TODO: implement `createIdempotency(options).run(call, execute)` over the provided store
 * (./store.ts). The tests check:
 * - First request for (scope, key): claim the key with one atomic `setIfAbsent` (it expires after
 *   `leaseMs`), run `execute()`, store its response for `ttlMs`, and return
 *   { outcome: 'executed', response }. A get-then-set claim lets two simultaneous requests both run.
 * - Same key and same fingerprint, finished: return { outcome: 'replayed', response } without
 *   running `execute`. That includes 4xx responses such as a declined payment.
 * - Same key, different fingerprint (finished or still running): { outcome: 'mismatch' }
 *   (the API answers 422 idempotency-key-reused).
 * - Same key and fingerprint while the first request still runs: { outcome: 'in-progress' }
 *   (the API answers 409 idempotency-key-in-use). Of 10 simultaneous requests, exactly one runs.
 * - `execute` throws (an unexpected error, not a 4xx outcome): delete the key and rethrow the
 *   same error, so the client's retry runs again.
 * - Keys are scoped: the same key from another user (`scope`) is a different request.
 * - A key that disappears between your failed claim and your read (its request just failed and
 *   released it): claim it again instead of giving up.
 * - Expiry comes from the store: completed keys vanish after `ttlMs`, and a key whose request died
 *   mid-way can be claimed again after `leaseMs`.
 * You choose what to store: the store holds strings, so serialize a small record (state,
 * fingerprint, response) as JSON, and validate it with Zod when you read it back.
 *
 * Also implement `canonicalJson(value)`: JSON with object keys sorted (by code unit, the default
 * string sort) at every level, arrays in order, no whitespace, `undefined` properties left out (as
 * JSON.stringify does), and `undefined` itself as `null`. And `fingerprint(method, path, body)`:
 * the SHA-256 hex digest of `${METHOD} ${path}\n${canonicalJson(body)}` with the method uppercased.
 *
 * Docs: https://docs.stripe.com/api/idempotent_requests,
 * https://datatracker.ietf.org/doc/draft-ietf-httpapi-idempotency-key-header/,
 * https://nodejs.org/api/crypto.html#cryptocreatehashalgorithm-options
 */
import { todo } from '../../todo.ts';
import type { IdempotencyStore } from './store.ts';

export interface StoredResponse {
  readonly status: number;
  /** JSON-serializable. */
  readonly body: unknown;
}

export type IdempotencyResult =
  | { readonly outcome: 'executed'; readonly response: StoredResponse }
  | { readonly outcome: 'replayed'; readonly response: StoredResponse }
  | { readonly outcome: 'in-progress' }
  | { readonly outcome: 'mismatch' };

export interface IdempotencyOptions {
  readonly store: IdempotencyStore;
  /** How long a finished request's response is kept for replays (24 hours in the shop). */
  readonly ttlMs: number;
  /** How long a running request holds its key. Longer than the slowest request, payment timeout included. */
  readonly leaseMs: number;
}

export interface IdempotentCall {
  /** Who the key belongs to: the authenticated user's ID. */
  readonly scope: string;
  /** The Idempotency-Key header, already validated. */
  readonly key: string;
  /** fingerprint(method, path, body) of this request. */
  readonly fingerprint: string;
}

export interface Idempotency {
  run(call: IdempotentCall, execute: () => Promise<StoredResponse>): Promise<IdempotencyResult>;
}

export function createIdempotency(options: IdempotencyOptions): Idempotency {
  return todo('4.3', 'createIdempotency', options);
}

export function canonicalJson(value: unknown): string {
  return todo('4.3', 'canonicalJson', value);
}

export function fingerprint(method: string, path: string, body: unknown): string {
  return todo('4.3', 'fingerprint', method, path, body);
}
