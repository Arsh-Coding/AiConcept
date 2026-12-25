/**
 * Exercise 1 (checkpoint 4.2): money as integer minor units.
 *
 * Floats can't represent most cents exactly (0.1 + 0.2 !== 0.3), and a rounding rule chosen per
 * call site drifts: an order total, its tax and its refunds stop adding up. The shop stores every
 * amount as an integer number of minor units (cents for USD) plus an ISO 4217 currency code, and
 * this module is the only place that does arithmetic on them. In PostgreSQL the columns are
 * `bigint` (`price_minor`, `total_minor`), never `real`, `double precision` or `money`.
 *
 * TODO: implement the functions below. The tests check:
 * - `money(amountMinor, currency)`: `amountMinor` must be a safe integer (Number.isSafeInteger)
 *   and `currency` three uppercase letters, otherwise throw a RangeError. Negative amounts are
 *   allowed (refunds, discounts). Return -0 as 0.
 * - `add`, `subtract`: throw CurrencyMismatchError for different currencies, and a RangeError when
 *   the result isn't a safe integer (it already lost precision).
 * - `multiply(price, quantity)`: quantity is a non-negative integer (RangeError otherwise); the
 *   product must be a safe integer.
 * - `percentage(amount, basisPoints, rounding)`: amount × basisPoints / 10,000, where 1 bp = 0.01%
 *   (825 bp = 8.25%). Round ties with `rounding`:
 *   'half-even' (to the even neighbor: 82.5 -> 82, 13.5 -> 14) or 'half-up' (away from zero:
 *   82.5 -> 83, -12.5 -> -13); non-ties round to the nearest integer. A negative or fractional
 *   basisPoints is a RangeError. amount × basisPoints can pass 2^53 even when the result doesn't,
 *   so do the multiply and divide in BigInt.
 * - `allocate(amount, ratios)`: split `amount` into one share per ratio, proportionally, so the
 *   shares always sum to exactly `amount` (largest remainder method): give every share the rounded
 *   down part of amount × ratio / total, then hand the leftover units out one at a time to the
 *   shares with the largest remainders, ties going to the earlier share. Split a negative amount
 *   like its positive value, then negate. Ratios are non-negative integers, at least one positive;
 *   otherwise throw a RangeError. Example: 100 by [1, 1, 1] is [34, 33, 33].
 *
 * Docs: https://martinfowler.com/eaaCatalog/money.html,
 * https://www.postgresql.org/docs/current/datatype-numeric.html,
 * https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/BigInt
 */
import { todo } from '../../todo.ts';

export interface Money {
  readonly amountMinor: number;
  readonly currency: string;
}

/** Provided: thrown when amounts in two currencies meet. Don't change it. */
export class CurrencyMismatchError extends Error {
  readonly left: string;
  readonly right: string;

  constructor(left: string, right: string) {
    super(`Currency mismatch: ${left} and ${right}`);
    this.name = 'CurrencyMismatchError';
    this.left = left;
    this.right = right;
  }
}

export type Rounding = 'half-even' | 'half-up';

export function money(amountMinor: number, currency: string): Money {
  return todo('4.2', 'money', amountMinor, currency);
}

export function add(a: Money, b: Money): Money {
  return todo('4.2', 'add', a, b);
}

export function subtract(a: Money, b: Money): Money {
  return todo('4.2', 'subtract', a, b);
}

export function multiply(price: Money, quantity: number): Money {
  return todo('4.2', 'multiply', price, quantity);
}

export function percentage(amount: Money, basisPoints: number, rounding: Rounding): Money {
  return todo('4.2', 'percentage', amount, basisPoints, rounding);
}

export function allocate(amount: Money, ratios: readonly number[]): Money[] {
  return todo('4.2', 'allocate', amount, ratios);
}
