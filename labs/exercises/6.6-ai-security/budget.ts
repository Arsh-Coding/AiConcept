/**
 * Exercise 4 (checkpoint 6.6): monthly token budgets per tenant that hold under concurrency.
 *
 * A tenant on the free plan gets 2 million tokens a month. Checking "used < limit" before each
 * call isn't enough: 40 requests that arrive together all see room and all run. So each request
 * reserves its worst case first (prompt estimate + max output tokens), settles the real usage
 * when the provider answers, and releases the reservation if the call fails. Alerts at 50%, 80%
 * and 100% go out once per month, even when two requests cross 80% at the same moment.
 *
 * TODO: implement `periodOf` and `createBudgets` over the provided ./budget-store.ts. The tests check:
 * - `periodOf(ms)`: the UTC month, 'YYYY-MM'. One record per tenant and period, under the key
 *   `budget:<tenantId>:<period>`. You choose the record's JSON; validate it with Zod when you
 *   read it back, and throw when it doesn't parse (treating it as empty would grant a full month).
 * - Every change is read, modify, compareAndSet; when compareAndSet returns false, read again and
 *   redo the change. After `maxAttempts` (default 100) failed writes, throw an Error whose
 *   message contains 'contention'.
 * - A reservation whose `expiresAt` is at or before now() counts as gone everywhere (a crashed
 *   request never settles); drop expired ones whenever you write the record.
 * - `reserve(tenantId, tokens)`: tokens must be a positive safe integer (RangeError). Calls
 *   `limitFor(tenantId)` once and stores the limit on the record. If used + active reserved +
 *   tokens > limit: { ok: false, reason: 'budget-exceeded', remaining, limit }, with
 *   remaining = max(0, limit - used - reserved), and no write. Otherwise it adds
 *   { id: newId(), tokens, expiresAt: now() + reservationTtlMs } and returns
 *   { ok: true, reservation: { id, tenantId, period, tokens, expiresAt } }.
 * - `settle(reservation, actualTokens)`: actualTokens must be a safe integer >= 0 (RangeError).
 *   Works on the reservation's period, not the current one (a call that started at 23:59:59 on
 *   the last day of the month belongs to that month). If the reservation is gone (settled,
 *   released or expired): { charged: false, alerts: [] } and no write. Otherwise it removes the
 *   reservation and adds actualTokens to `used`, even when that's more than was reserved.
 *   Alerts: for each threshold, ascending, that `used` now reaches (used >= threshold * limit)
 *   and that hasn't alerted in this period, mark it in the record and return
 *   { tenantId, period, threshold, used, limit } in `alerts`. The mark is part of the same
 *   compareAndSet, so of two settles that cross 80% together exactly one returns the alert.
 *   Returns { charged: true, alerts }.
 * - `release(reservation)`: removes the reservation without charging; a no-op when it's gone.
 * - `status(tenantId)`: for the current period, { period, limit, used, reserved, remaining },
 *   with limit from limitFor, reserved counting active reservations only, and remaining as above.
 *   A tenant with no record yet has used 0 and reserved 0.
 *
 * Docs: https://www.postgresql.org/docs/18/sql-update.html,
 * https://valkey.io/topics/transactions/ (WATCH and optimistic locking),
 * https://genai.owasp.org/llm-top-10/ (LLM06 Unbounded Consumption)
 */
import { todo } from '../../todo.ts';
import type { VersionedStore } from './budget-store.ts';

export interface BudgetOptions {
  readonly store: VersionedStore;
  /** Epoch milliseconds. */
  readonly now: () => number;
  readonly newId: () => string;
  /** The tenant's monthly token limit, from its plan. */
  readonly limitFor: (tenantId: string) => Promise<number>;
  /** Fractions of the limit that trigger an alert, e.g. [0.5, 0.8, 1]. */
  readonly thresholds: readonly number[];
  /** Longer than the slowest provider call: an expired reservation stops holding tokens. */
  readonly reservationTtlMs: number;
  readonly maxAttempts?: number;
}

export interface Reservation {
  readonly id: string;
  readonly tenantId: string;
  readonly period: string;
  readonly tokens: number;
  readonly expiresAt: number;
}

export type ReserveResult =
  | { readonly ok: true; readonly reservation: Reservation }
  | {
      readonly ok: false;
      readonly reason: 'budget-exceeded';
      readonly remaining: number;
      readonly limit: number;
    };

export interface BudgetAlert {
  readonly tenantId: string;
  readonly period: string;
  readonly threshold: number;
  readonly used: number;
  readonly limit: number;
}

export interface SettleResult {
  readonly charged: boolean;
  readonly alerts: readonly BudgetAlert[];
}

export interface BudgetStatus {
  readonly period: string;
  readonly limit: number;
  readonly used: number;
  readonly reserved: number;
  readonly remaining: number;
}

export interface Budgets {
  reserve(tenantId: string, tokens: number): Promise<ReserveResult>;
  settle(reservation: Reservation, actualTokens: number): Promise<SettleResult>;
  release(reservation: Reservation): Promise<void>;
  status(tenantId: string): Promise<BudgetStatus>;
}

export function periodOf(epochMs: number): string {
  return todo('6.6', 'periodOf', epochMs);
}

export function createBudgets(options: BudgetOptions): Budgets {
  return todo('6.6', 'createBudgets', options);
}
