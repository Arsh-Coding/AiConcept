/** Reference solution for lab 4.2, exercise 1. */
export interface Money {
  readonly amountMinor: number;
  readonly currency: string;
}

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

const CURRENCY_CODE = /^[A-Z]{3}$/;

export function money(amountMinor: number, currency: string): Money {
  if (!CURRENCY_CODE.test(currency)) throw new RangeError(`Not an ISO 4217 currency code: "${currency}"`);
  // A sum or product above 2^53 - 1 has already lost precision, so refuse it instead of storing a wrong amount.
  if (!Number.isSafeInteger(amountMinor)) throw new RangeError(`Not a safe integer amount: ${amountMinor}`);
  // Normalize -0 (from negating a zero share) so amounts compare equal.
  return { amountMinor: amountMinor === 0 ? 0 : amountMinor, currency };
}

function commonCurrency(a: Money, b: Money): string {
  if (a.currency !== b.currency) throw new CurrencyMismatchError(a.currency, b.currency);
  return a.currency;
}

export function add(a: Money, b: Money): Money {
  return money(a.amountMinor + b.amountMinor, commonCurrency(a, b));
}

export function subtract(a: Money, b: Money): Money {
  return money(a.amountMinor - b.amountMinor, commonCurrency(a, b));
}

function assertNonNegativeInteger(value: number, name: string): void {
  if (!Number.isSafeInteger(value) || value < 0)
    throw new RangeError(`${name} must be a non-negative integer`);
}

export function multiply(price: Money, quantity: number): Money {
  assertNonNegativeInteger(quantity, 'quantity');
  // Exact whenever the true product is a safe integer; money() rejects the rest.
  return money(price.amountMinor * quantity, price.currency);
}

/** numerator / divisor (divisor > 0), rounded to an integer with the given rule for ties. */
function divideRounded(numerator: bigint, divisor: bigint, rounding: Rounding): bigint {
  const negative = numerator < 0n;
  const magnitude = negative ? -numerator : numerator;
  let quotient = magnitude / divisor; // BigInt division truncates
  const twiceRemainder = (magnitude % divisor) * 2n;
  const roundUp =
    twiceRemainder > divisor ||
    (twiceRemainder === divisor && (rounding === 'half-up' || quotient % 2n === 1n));
  if (roundUp) quotient += 1n;
  // Rounding the magnitude makes both rules symmetric around zero (half-up = ties away from zero).
  return negative ? -quotient : quotient;
}

export function percentage(amount: Money, basisPoints: number, rounding: Rounding): Money {
  assertNonNegativeInteger(basisPoints, 'basisPoints');
  // amount * basisPoints can pass 2^53 even when the result doesn't, so multiply in BigInt.
  const result = divideRounded(BigInt(amount.amountMinor) * BigInt(basisPoints), 10_000n, rounding);
  return money(Number(result), amount.currency);
}

export function allocate(amount: Money, ratios: readonly number[]): Money[] {
  if (ratios.length === 0) throw new RangeError('allocate needs at least one ratio');
  for (const ratio of ratios) assertNonNegativeInteger(ratio, 'each ratio');
  const total = ratios.reduce((sum, ratio) => sum + BigInt(ratio), 0n);
  if (total === 0n) throw new RangeError('at least one ratio must be positive');

  // Split the magnitude, then apply the sign, so a negative discount splits like a positive one.
  const whole = BigInt(Math.abs(amount.amountMinor));
  const shares = ratios.map((ratio, index) => {
    const exact = whole * BigInt(ratio);
    return { index, units: exact / total, remainder: exact % total };
  });

  // Largest remainder: the units lost to rounding down go, one each, to the shares that lost the most.
  let leftover = whole - shares.reduce((sum, share) => sum + share.units, 0n);
  const byRemainder = [...shares].sort((a, b) =>
    a.remainder === b.remainder ? a.index - b.index : a.remainder > b.remainder ? -1 : 1,
  );
  for (const share of byRemainder) {
    if (leftover === 0n) break;
    share.units += 1n;
    leftover -= 1n;
  }

  const sign = amount.amountMinor < 0 ? -1 : 1;
  return shares.map((share) => money(sign * Number(share.units), amount.currency));
}
