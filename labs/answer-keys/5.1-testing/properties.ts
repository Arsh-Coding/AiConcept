/** Reference solution for lab 5.1-testing, exercises 1-2. */
import assert from 'node:assert/strict';
import * as fc from 'fast-check';
import type { MoneyHelpers } from '../../exercises/5.1-testing/money.ts';
import {
  FINAL_STATUSES,
  type OrderEventType,
  type OrderSaga,
  type OrderStatus,
} from '../../exercises/5.1-testing/order-saga.ts';
import { simulate, type Scenario, type WorldState } from '../../exercises/5.1-testing/simulate.ts';

export interface RunOptions {
  readonly seed: number;
  readonly numRuns: number;
}

// ---------------------------------------------------------------------------------------------
// Exercise 1: money
// ---------------------------------------------------------------------------------------------

/** Any amount format accepts, with a bias toward small values (fast-check's default). */
const amount = fc.integer({ min: 0, max: Number.MAX_SAFE_INTEGER });

/** Weights with a positive total, small enough that amount × total stays exact. */
const weights = fc
  .array(fc.integer({ min: 0, max: 1_000 }), { minLength: 1, maxLength: 20 })
  .filter((list) => list.some((weight) => weight > 0));

const allocation = fc.tuple(fc.integer({ min: 0, max: 10_000_000 }), weights);

export async function checkMoneyProperties(money: MoneyHelpers, options: RunOptions): Promise<void> {
  const params = { seed: options.seed, numRuns: options.numRuns };

  // Round trip: the export and the import must agree on every amount.
  await fc.assert(
    fc.property(amount, (n) => {
      assert.equal(money.parse(money.format(n)), n);
    }),
    params,
  );

  // Shape: always units, a dot and exactly two decimals.
  await fc.assert(
    fc.property(amount, (n) => {
      assert.match(money.format(n), /^(0|[1-9]\d*)\.\d{2}$/);
    }),
    params,
  );

  // Conservation: no cent appears or disappears.
  await fc.assert(
    fc.property(allocation, ([total, list]) => {
      const parts = money.allocate(total, list);
      assert.equal(parts.length, list.length);
      for (const part of parts) assert.ok(Number.isInteger(part) && part >= 0, `bad part ${part}`);
      assert.equal(
        parts.reduce((sum, part) => sum + part, 0),
        total,
      );
    }),
    params,
  );

  // Fairness: each part is within 1 of its exact share. Integer form of
  // |part − total × weight / sum| < 1, so floats never decide.
  await fc.assert(
    fc.property(allocation, ([total, list]) => {
      const parts = money.allocate(total, list);
      const sum = BigInt(list.reduce((acc, weight) => acc + weight, 0));
      list.forEach((weight, index) => {
        const part = BigInt(parts[index] ?? Number.NaN);
        const difference = part * sum - BigInt(total) * BigInt(weight);
        const distance = difference < 0n ? -difference : difference;
        assert.ok(distance < sum, `part ${index} is ${part}, more than 1 away from its share`);
      });
    }),
    params,
  );
}

// ---------------------------------------------------------------------------------------------
// Exercise 2: the order saga
// ---------------------------------------------------------------------------------------------

/**
 * Scenarios cover every participant outcome, cancels before, during and after the flow (an
 * order needs about 8 deliveries), any delivery order, and a few redeliveries.
 */
const scenario: fc.Arbitrary<Scenario> = fc.record({
  stock: fc.constantFrom('available', 'out_of_stock'),
  authorize: fc.constantFrom('approve', 'decline', 'error'),
  capture: fc.constantFrom('ok', 'error'),
  cancelAt: fc.option(fc.nat({ max: 12 })),
  schedule: fc.array(fc.nat({ max: 7 }), { maxLength: 30 }),
  redeliver: fc.uniqueArray(fc.nat({ max: 20 }), { maxLength: 5 }),
});

const NEXT: Readonly<Record<OrderStatus, readonly OrderStatus[]>> = {
  pending: ['stock_reserved', 'rejected', 'cancelling'],
  stock_reserved: ['payment_authorized', 'cancelling'],
  payment_authorized: ['confirmed', 'cancelling'],
  cancelling: ['cancelled'],
  confirmed: [],
  rejected: [],
  cancelled: [],
};

const EVENT_FOR: Readonly<Partial<Record<OrderStatus, OrderEventType>>> = {
  confirmed: 'order.confirmed',
  rejected: 'order.rejected',
  cancelled: 'order.cancelled',
};

function holdsNothing(world: WorldState): boolean {
  return (
    world.stock !== 'reserved' &&
    world.stock !== 'committed' &&
    world.payment !== 'authorized' &&
    world.payment !== 'captured'
  );
}

export async function checkSagaProperties(saga: OrderSaga, options: RunOptions): Promise<void> {
  const params = { seed: options.seed, numRuns: options.numRuns };

  // Liveness and a single answer: every order ends final and the customer hears exactly once.
  await fc.assert(
    fc.property(scenario, (input) => {
      const trace = simulate(saga, input);
      assert.ok(FINAL_STATUSES.includes(trace.final.status), `ended ${trace.final.status}`);
      assert.deepEqual(
        trace.published.map((publication) => publication.type),
        [EVENT_FOR[trace.final.status]],
      );
    }),
    params,
  );

  // Money and stock: only a confirmed order keeps them, at the end of every run.
  await fc.assert(
    fc.property(scenario, (input) => {
      const { final, world } = simulate(saga, input);
      if (final.status === 'confirmed') {
        assert.deepEqual(world, { stock: 'committed', payment: 'captured' });
      } else {
        assert.ok(holdsNothing(world), `${final.status} order still holds ${JSON.stringify(world)}`);
      }
    }),
    params,
  );

  // What the customer is told is true at the moment it's sent.
  await fc.assert(
    fc.property(scenario, (input) => {
      for (const { type, world } of simulate(saga, input).published) {
        if (type === 'order.confirmed') assert.equal(world.payment, 'captured');
        else assert.ok(holdsNothing(world), `${type} published while holding ${JSON.stringify(world)}`);
      }
    }),
    params,
  );

  // The status path: legal transitions only, versions count changes, final statuses stay final.
  await fc.assert(
    fc.property(scenario, (input) => {
      const { states } = simulate(saga, input);
      assert.equal(states[0]?.status, 'pending');
      for (let index = 1; index < states.length; index += 1) {
        const before = states[index - 1];
        const after = states[index];
        if (before === undefined || after === undefined) continue;
        if (after.status === before.status) {
          assert.equal(after.version, before.version, `version changed without a status change`);
        } else {
          assert.ok(NEXT[before.status].includes(after.status), `${before.status} → ${after.status}`);
          assert.equal(after.version, before.version + 1);
        }
        assert.equal(after.history.length, after.version, 'history and version disagree');
      }
    }),
    params,
  );

  // A cancel the saga accepted is what ends the order.
  await fc.assert(
    fc.property(scenario, (input) => {
      const trace = simulate(saga, input);
      if (trace.cancelAccepted !== true) return;
      assert.equal(trace.final.status, 'cancelled');
      assert.equal(trace.final.cancellationReason, 'customer_cancelled');
    }),
    params,
  );
}
