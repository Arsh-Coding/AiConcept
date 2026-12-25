/** Reference solution for lab 6.6, exercise 4. */
import { z } from 'zod';
import type { VersionedStore } from '../../exercises/6.6-ai-security/budget-store.ts';

export interface BudgetOptions {
  readonly store: VersionedStore;
  readonly now: () => number;
  readonly newId: () => string;
  readonly limitFor: (tenantId: string) => Promise<number>;
  readonly thresholds: readonly number[];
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
  // toISOString is always UTC: the month boundary doesn't move with the server's time zone.
  return new Date(epochMs).toISOString().slice(0, 7);
}

// The store is a database: what comes back is validated, and a record that doesn't parse is an
// error. Treating it as "no record" would hand the tenant a fresh month.
const recordSchema = z.object({
  limit: z.number().int().nonnegative(),
  used: z.number().int().nonnegative(),
  reservations: z.array(
    z.object({ id: z.string(), tokens: z.number().int().positive(), expiresAt: z.number() }),
  ),
  alerted: z.array(z.number()),
});
type BudgetRecord = z.infer<typeof recordSchema>;

const keyOf = (tenantId: string, period: string) => `budget:${tenantId}:${period}`;

/** The current limit on top of the stored record, or a fresh month. */
const withLimit = (record: BudgetRecord | undefined, limit: number): BudgetRecord => ({
  ...(record ?? { used: 0, reservations: [], alerted: [] }),
  limit,
});

function checkTokens(tokens: number, allowZero: boolean): void {
  const ok = Number.isSafeInteger(tokens) && (allowZero ? tokens >= 0 : tokens > 0);
  if (!ok)
    throw new RangeError(
      `token count must be a ${allowZero ? 'non-negative' : 'positive'} integer, got ${tokens}`,
    );
}

export function createBudgets(options: BudgetOptions): Budgets {
  const { store } = options;
  const maxAttempts = options.maxAttempts ?? 100;

  const active = (record: BudgetRecord, now: number) =>
    record.reservations.filter((reservation) => reservation.expiresAt > now);
  const reservedOf = (record: BudgetRecord, now: number) =>
    active(record, now).reduce((sum, reservation) => sum + reservation.tokens, 0);
  const remainingOf = (record: BudgetRecord, now: number) =>
    Math.max(0, record.limit - record.used - reservedOf(record, now));

  async function read(
    key: string,
  ): Promise<{ record: BudgetRecord | undefined; version: number | undefined }> {
    const stored = await store.get(key);
    if (stored === undefined) return { record: undefined, version: undefined };
    return { record: recordSchema.parse(JSON.parse(stored.value)), version: stored.version };
  }

  /**
   * Optimistic concurrency: read, decide, write only if nobody wrote in between, else start over.
   * `change` returns the new record and a result, or just a result when nothing must be written.
   * Each attempt makes its decision from fresh data, so retries never double-count.
   */
  async function update<T>(
    key: string,
    change: (record: BudgetRecord | undefined, now: number) => { next?: BudgetRecord; result: T },
  ): Promise<T> {
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      const { record, version } = await read(key);
      const now = options.now();
      const { next, result } = change(record, now);
      if (next === undefined) return result;
      const tidy = { ...next, reservations: active(next, now) }; // expired reservations go on every write
      if (await store.compareAndSet(key, version, JSON.stringify(tidy))) return result;
    }
    throw new Error(`budget store contention: ${maxAttempts} writes to ${key} lost to other writers`);
  }

  return {
    async reserve(tenantId, tokens) {
      checkTokens(tokens, false);
      const limit = await options.limitFor(tenantId); // once, outside the retry loop
      const period = periodOf(options.now());
      return update<ReserveResult>(keyOf(tenantId, period), (current, now) => {
        const record = withLimit(current, limit);
        const remaining = remainingOf(record, now);
        if (tokens > remaining) return { result: { ok: false, reason: 'budget-exceeded', remaining, limit } };
        const reservation = { id: options.newId(), tokens, expiresAt: now + options.reservationTtlMs };
        return {
          next: { ...record, reservations: [...record.reservations, reservation] },
          result: { ok: true, reservation: { ...reservation, tenantId, period } },
        };
      });
    },

    async settle(reservation, actualTokens) {
      checkTokens(actualTokens, true);
      // The reservation's own period: a call that started last month is charged to last month.
      return update<SettleResult>(keyOf(reservation.tenantId, reservation.period), (record, now) => {
        // Settled, released or expired: charging now could count the same call twice.
        if (record === undefined || !active(record, now).some((item) => item.id === reservation.id)) {
          return { result: { charged: false, alerts: [] } };
        }
        const used = record.used + actualTokens; // the provider's count wins, even above the estimate
        const crossed = [...options.thresholds]
          .sort((a, b) => a - b)
          .filter((threshold) => used >= threshold * record.limit && !record.alerted.includes(threshold));
        const alerts = crossed.map((threshold) => ({
          tenantId: reservation.tenantId,
          period: reservation.period,
          threshold,
          used,
          limit: record.limit,
        }));
        return {
          // The alert marks are in the same conditional write as the charge, so a threshold is
          // claimed by exactly one settle, however many cross it at once.
          next: {
            ...record,
            used,
            reservations: record.reservations.filter((item) => item.id !== reservation.id),
            alerted: [...record.alerted, ...crossed],
          },
          result: { charged: true, alerts },
        };
      });
    },

    async release(reservation) {
      await update<undefined>(keyOf(reservation.tenantId, reservation.period), (record, now) => {
        if (record === undefined || !active(record, now).some((item) => item.id === reservation.id)) {
          return { result: undefined };
        }
        return {
          next: { ...record, reservations: record.reservations.filter((item) => item.id !== reservation.id) },
          result: undefined,
        };
      });
    },

    async status(tenantId) {
      const limit = await options.limitFor(tenantId);
      const now = options.now();
      const period = periodOf(now);
      const { record } = await read(keyOf(tenantId, period));
      const current = withLimit(record, limit);
      return {
        period,
        limit,
        used: current.used,
        reserved: reservedOf(current, now),
        remaining: remainingOf(current, now),
      };
    },
  };
}
