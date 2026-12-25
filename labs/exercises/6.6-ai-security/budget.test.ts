import { describe, expect, it } from 'vitest';
import {
  createBudgets,
  periodOf,
  type BudgetOptions,
  type Budgets,
  type Reservation,
} from '#impl/6.6-ai-security/budget.ts';
import { createMemoryVersionedStore, type VersionedStore } from './budget-store.ts';

const TENANT = 'tenant-a';
const TTL_MS = 120_000;

function setup(overrides: Partial<BudgetOptions> = {}) {
  let now = Date.UTC(2026, 11, 26, 9);
  let next = 0;
  const store = createMemoryVersionedStore();
  const limits = new Map([
    [TENANT, 10_000],
    ['tenant-b', 5_000],
  ]);
  let limitCalls = 0;
  const budgets = createBudgets({
    store,
    now: () => now,
    newId: () => `r-${String((next += 1))}`,
    async limitFor(tenantId) {
      await Promise.resolve();
      limitCalls += 1;
      return limits.get(tenantId) ?? 0;
    },
    thresholds: [0.5, 0.8, 1],
    reservationTtlMs: TTL_MS,
    ...overrides,
  });
  return {
    budgets,
    store,
    limits,
    limitCalls: () => limitCalls,
    advance: (ms: number) => {
      now += ms;
    },
    setNow: (ms: number) => {
      now = ms;
    },
  };
}

async function reserve(budgets: Budgets, tokens: number, tenantId = TENANT): Promise<Reservation> {
  const result = await budgets.reserve(tenantId, tokens);
  if (!result.ok) throw new Error(`expected a reservation of ${tokens}, got ${JSON.stringify(result)}`);
  return result.reservation;
}

/** The error a call throws or rejects with. Rethrows the stub's "Not implemented yet". */
async function rejection(fn: () => Promise<unknown>): Promise<Error> {
  try {
    await fn();
  } catch (error) {
    if (!(error instanceof Error)) throw new Error(`threw a non-Error: ${String(error)}`, { cause: error });
    if (error.message.startsWith('Not implemented yet')) throw error;
    return error;
  }
  throw new Error('expected the call to fail');
}

describe('4. periodOf', () => {
  it('is the UTC calendar month', () => {
    expect(periodOf(Date.UTC(2026, 11, 26, 9))).toBe('2026-12');
    expect(periodOf(Date.UTC(2026, 11, 31, 23, 59, 59, 999))).toBe('2026-12');
    expect(periodOf(Date.UTC(2027, 0, 1))).toBe('2027-01');
    expect(periodOf(Date.UTC(2027, 8, 15))).toBe('2027-09');
  });
});

describe('4. reserve, settle and release', () => {
  it('reserves tokens and reports them in the status', async () => {
    const { budgets } = setup();
    const result = await budgets.reserve(TENANT, 6_000);
    expect(result).toEqual({
      ok: true,
      reservation: {
        id: 'r-1',
        tenantId: TENANT,
        period: '2026-12',
        tokens: 6_000,
        expiresAt: Date.UTC(2026, 11, 26, 9) + TTL_MS,
      },
    });
    await expect(budgets.status(TENANT)).resolves.toEqual({
      period: '2026-12',
      limit: 10_000,
      used: 0,
      reserved: 6_000,
      remaining: 4_000,
    });
  });

  it('refuses a reservation that would pass the limit, without writing, and allows one that reaches it', async () => {
    const { budgets, store } = setup();
    await reserve(budgets, 6_000);
    const writes = store.writes;
    await expect(budgets.reserve(TENANT, 5_000)).resolves.toEqual({
      ok: false,
      reason: 'budget-exceeded',
      remaining: 4_000,
      limit: 10_000,
    });
    expect(store.writes).toBe(writes);
    await expect(budgets.reserve(TENANT, 4_000)).resolves.toMatchObject({ ok: true });
  });

  it('grants exactly what fits when 50 requests reserve at the same moment', async () => {
    const { budgets, store, limitCalls } = setup();
    const results = await Promise.all(Array.from({ length: 50 }, () => budgets.reserve(TENANT, 500)));
    expect(results.filter((result) => result.ok)).toHaveLength(20);
    expect(results.filter((result) => !result.ok)).toHaveLength(30);
    await expect(budgets.status(TENANT)).resolves.toMatchObject({ reserved: 10_000, remaining: 0 });
    expect(store.conflicts).toBeGreaterThan(0); // the calls really interleaved
    expect(limitCalls()).toBe(51); // once per reserve, plus the status call
  });

  it('settles the actual usage and frees the reservation', async () => {
    const { budgets } = setup();
    const reservation = await reserve(budgets, 3_000);
    await expect(budgets.settle(reservation, 1_200)).resolves.toEqual({ charged: true, alerts: [] });
    await expect(budgets.status(TENANT)).resolves.toMatchObject({
      used: 1_200,
      reserved: 0,
      remaining: 8_800,
    });
  });

  it('charges a reservation once, however often it is settled', async () => {
    const { budgets, store } = setup();
    const reservation = await reserve(budgets, 3_000);
    await budgets.settle(reservation, 1_200);
    const writes = store.writes;
    await expect(budgets.settle(reservation, 1_200)).resolves.toEqual({ charged: false, alerts: [] });
    await budgets.release(reservation);
    expect(store.writes).toBe(writes);
    await expect(budgets.status(TENANT)).resolves.toMatchObject({ used: 1_200 });
  });

  it('releases a reservation without charging it', async () => {
    const { budgets } = setup();
    const reservation = await reserve(budgets, 3_000);
    await budgets.release(reservation);
    await budgets.release(reservation);
    await expect(budgets.settle(reservation, 2_000)).resolves.toEqual({ charged: false, alerts: [] });
    await expect(budgets.status(TENANT)).resolves.toMatchObject({ used: 0, reserved: 0, remaining: 10_000 });
  });

  it('charges more than was reserved when the call used more, and never reports negative room', async () => {
    const { budgets } = setup();
    const reservation = await reserve(budgets, 9_000);
    await budgets.settle(reservation, 10_400);
    await expect(budgets.status(TENANT)).resolves.toMatchObject({ used: 10_400, remaining: 0 });
    await expect(budgets.reserve(TENANT, 1)).resolves.toEqual({
      ok: false,
      reason: 'budget-exceeded',
      remaining: 0,
      limit: 10_000,
    });
  });

  it('stops holding tokens for an expired reservation, and charges nothing when it settles late', async () => {
    const { budgets, advance } = setup();
    const stale = await reserve(budgets, 8_000);
    advance(TTL_MS);
    await expect(budgets.reserve(TENANT, 5_000)).resolves.toMatchObject({ ok: true });
    await expect(budgets.settle(stale, 7_000)).resolves.toEqual({ charged: false, alerts: [] });
    await expect(budgets.status(TENANT)).resolves.toMatchObject({ used: 0, reserved: 5_000 });
  });

  it('keeps tenants apart', async () => {
    const { budgets } = setup();
    await reserve(budgets, 10_000);
    await expect(budgets.reserve('tenant-b', 5_000)).resolves.toMatchObject({ ok: true });
    await expect(budgets.status('tenant-b')).resolves.toMatchObject({ limit: 5_000, reserved: 5_000 });
  });
});

describe('4. alerts', () => {
  it('returns every threshold one settle crosses, in ascending order, and never repeats one', async () => {
    const { budgets } = setup();
    const first = await reserve(budgets, 9_000);
    await expect(budgets.settle(first, 8_500)).resolves.toEqual({
      charged: true,
      alerts: [
        { tenantId: TENANT, period: '2026-12', threshold: 0.5, used: 8_500, limit: 10_000 },
        { tenantId: TENANT, period: '2026-12', threshold: 0.8, used: 8_500, limit: 10_000 },
      ],
    });
    const second = await reserve(budgets, 1_000);
    await expect(budgets.settle(second, 1_000)).resolves.toEqual({ charged: true, alerts: [] });
    const third = await reserve(budgets, 500);
    const last = await budgets.settle(third, 500);
    expect(last.alerts.map((alert) => alert.threshold)).toEqual([1]);
  });

  it('alerts once when many settles cross a threshold at the same moment', async () => {
    const { budgets, limits } = setup({ thresholds: [0.5, 0.8] });
    limits.set(TENANT, 1_000);
    const reservations: Reservation[] = [];
    for (let index = 0; index < 20; index += 1) reservations.push(await reserve(budgets, 40));
    const results = await Promise.all(reservations.map((reservation) => budgets.settle(reservation, 40)));
    expect(results.every((result) => result.charged)).toBe(true);
    const thresholds = results.flatMap((result) => result.alerts.map((alert) => alert.threshold));
    expect(thresholds.sort((a, b) => a - b)).toEqual([0.5, 0.8]);
    await expect(budgets.status(TENANT)).resolves.toMatchObject({ used: 800, reserved: 0 });
  });

  it('starts a fresh budget, alerts included, each month', async () => {
    const { budgets, setNow } = setup();
    const december = await reserve(budgets, 6_000);
    expect((await budgets.settle(december, 6_000)).alerts).toHaveLength(1);
    setNow(Date.UTC(2027, 0, 1, 0, 0, 1));
    await expect(budgets.status(TENANT)).resolves.toMatchObject({
      period: '2027-01',
      used: 0,
      remaining: 10_000,
    });
    const january = await reserve(budgets, 6_000);
    expect((await budgets.settle(january, 6_000)).alerts).toEqual([
      { tenantId: TENANT, period: '2027-01', threshold: 0.5, used: 6_000, limit: 10_000 },
    ]);
  });

  it('charges a call to the month it started in', async () => {
    const { budgets, setNow } = setup();
    setNow(Date.UTC(2026, 11, 31, 23, 59, 59, 900));
    const lateCall = await reserve(budgets, 3_000);
    setNow(Date.UTC(2027, 0, 1, 0, 0, 0, 100));
    await expect(budgets.settle(lateCall, 2_500)).resolves.toMatchObject({ charged: true });
    await expect(budgets.status(TENANT)).resolves.toMatchObject({ period: '2027-01', used: 0 });
    setNow(Date.UTC(2026, 11, 31, 23, 59, 59, 950));
    await expect(budgets.status(TENANT)).resolves.toMatchObject({
      period: '2026-12',
      used: 2_500,
      reserved: 0,
    });
  });
});

describe('4. inputs and stores it refuses', () => {
  it('rejects token counts that are not positive safe integers', async () => {
    const { budgets } = setup();
    for (const tokens of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(await rejection(() => budgets.reserve(TENANT, tokens)), String(tokens)).toBeInstanceOf(
        RangeError,
      );
    }
    const reservation = await reserve(budgets, 100);
    for (const tokens of [-1, 2.5]) {
      expect(await rejection(() => budgets.settle(reservation, tokens)), String(tokens)).toBeInstanceOf(
        RangeError,
      );
    }
  });

  it('gives up with a contention error after maxAttempts lost writes', async () => {
    const inner = createMemoryVersionedStore();
    let attempts = 0;
    const losing: VersionedStore = {
      get: (key) => inner.get(key),
      async compareAndSet() {
        await Promise.resolve();
        attempts += 1;
        return false;
      },
    };
    const { budgets } = setup({ store: losing, maxAttempts: 5 });
    const error = await rejection(() => budgets.reserve(TENANT, 100));
    expect(error.message).toContain('contention');
    expect(attempts).toBe(5);
  });

  it('refuses a record it cannot parse instead of treating it as an empty budget', async () => {
    const { budgets, store } = setup();
    await store.compareAndSet(`budget:${TENANT}:2026-12`, undefined, '{"used":"plenty"}');
    const error = await rejection(() => budgets.reserve(TENANT, 100));
    expect(error.message).not.toContain('contention');
  });
});
