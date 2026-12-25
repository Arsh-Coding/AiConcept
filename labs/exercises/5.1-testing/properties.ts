/**
 * Exercises 1-2 (checkpoint 5.1): property-based tests that kill mutants.
 *
 * Example tests check the cases you thought of. A property states a rule that must hold for every
 * input, and fast-check generates hundreds of inputs, including the edge cases you didn't think
 * of, then shrinks a failure to a small counterexample. You write the properties here; the lab
 * tests run them against the correct code (every property must pass) and against the mutants in
 * ./mutants.ts (each mutant must make at least one property fail).
 *
 * Both functions run their properties with `await fc.assert(fc.property(...), options)`:
 * - Pass `options` (seed and numRuns) to every `fc.assert`, so a run is repeatable.
 * - Let fast-check's error propagate. Its message carries the seed and the counterexample, which
 *   is how you replay a failure. Don't catch it.
 * - A property fails by throwing (node:assert/strict works well) or by returning false.
 *
 * Exercise 1, `checkMoneyProperties(money, options)`, for the helpers in ./money.ts. Rules to
 * turn into properties (choose the generators; read each function's contract for the domain):
 * - `parse(format(n))` gives back `n`, and `format` always writes two decimals.
 * - `allocate` parts always add up to the amount, one part per weight, integers and never negative.
 * - Each part is within 1 of its exact share, amount × weight / total weight (compare with
 *   integers or BigInt, not floats).
 *
 * Exercise 2, `checkSagaProperties(saga, options)`, for the order saga in ./order-saga.ts. Generate
 * a `Scenario` (participants' outcomes, a delivery schedule, redeliveries, a cancel or none), run
 * it with `simulate(saga, scenario)` from ./simulate.ts, and check the trace:
 * - The order always ends `confirmed`, `rejected` or `cancelled`, and exactly one order event was
 *   published: the one for that status.
 * - Only a confirmed order keeps stock and money: confirmed means the payment is captured and the
 *   stock committed; otherwise no stock is reserved or committed and no money is authorized or
 *   captured. Check `trace.world`.
 * - What the customer is told is true when it's said: when `order.cancelled` or `order.rejected`
 *   is published, nothing is held at that moment (`published[i].world`); when `order.confirmed`
 *   is published, the payment is captured.
 * - The statuses follow the spec's transition table (pending → stock_reserved, rejected or
 *   cancelling; stock_reserved → payment_authorized or cancelling; payment_authorized →
 *   confirmed or cancelling; cancelling → cancelled), `version` grows by 1 exactly when the
 *   status changes, and a final status never changes. Check `trace.states`.
 * - A cancel the saga accepted (`trace.cancelAccepted`) ends `cancelled` with `customer_cancelled`.
 * Your generator decides whether the interesting cases happen: a cancel at different moments,
 * different delivery orders and redeliveries.
 *
 * Docs: https://fast-check.dev/docs/introduction/getting-started/,
 * https://fast-check.dev/docs/core-blocks/arbitraries/, https://fast-check.dev/docs/tutorials/quick-start/basic-setup/
 */
import { todo } from '../../todo.ts';
import type { MoneyHelpers } from './money.ts';
import type { OrderSaga } from './order-saga.ts';

export interface RunOptions {
  /** The same seed generates the same inputs: pass it to every fc.assert so a failure can be replayed. */
  readonly seed: number;
  readonly numRuns: number;
}

export function checkMoneyProperties(money: MoneyHelpers, options: RunOptions): Promise<void> {
  return todo('5.1', 'checkMoneyProperties', money, options);
}

export function checkSagaProperties(saga: OrderSaga, options: RunOptions): Promise<void> {
  return todo('5.1', 'checkSagaProperties', saga, options);
}
