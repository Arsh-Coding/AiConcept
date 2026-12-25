/**
 * Provided code (not an exercise): the shop's money helpers, the correct version. Don't change it.
 *
 * Exercise 1 writes properties for these functions. ./mutants.ts holds copies with one realistic
 * bug each, and your properties must catch every one of them.
 *
 * Amounts are integers in minor units (cents), as everywhere in the e-commerce spec.
 */

export interface MoneyHelpers {
  /**
   * The decimal string used in CSV exports and emails: `1999` → `"19.99"`, `5` → `"0.05"`,
   * `0` → `"0.00"`. Throws RangeError unless `amountMinor` is a non-negative safe integer.
   */
  format(amountMinor: number): string;
  /**
   * The reverse of `format`, for the admin CSV import: `"19.99"` → `1999`, `"19.9"` → `1990`,
   * `"19"` → `1900`. Throws RangeError for anything else (signs, spaces, exponents, more than two
   * decimals, a result above `Number.MAX_SAFE_INTEGER`).
   */
  parse(text: string): number;
  /**
   * Splits `amountMinor` into parts proportional to `weights`, for example an order discount
   * across its lines by line total, or a partial refund across payments. Largest remainder
   * method: each part is floor(amountMinor × weight / totalWeight), then the parts with the
   * largest remainders get 1 more until the parts add up to `amountMinor` (ties go to the lower
   * index). So the parts always sum to `amountMinor`, and each is within 1 of its exact share.
   *
   * `amountMinor`: a non-negative safe integer. `weights`: 1 to 100 non-negative safe integers
   * with a positive sum, and amountMinor × sum must stay a safe integer. Otherwise RangeError.
   */
  allocate(amountMinor: number, weights: readonly number[]): number[];
}

const DECIMAL = /^(\d+)(?:\.(\d{1,2}))?$/;

function requireAmount(amountMinor: number): void {
  if (!Number.isSafeInteger(amountMinor) || amountMinor < 0) {
    throw new RangeError(`Amounts are non-negative safe integers in minor units, got ${String(amountMinor)}`);
  }
}

export const moneyHelpers: MoneyHelpers = {
  format(amountMinor) {
    requireAmount(amountMinor);
    const units = Math.floor(amountMinor / 100);
    const cents = amountMinor % 100;
    return `${units}.${String(cents).padStart(2, '0')}`;
  },

  parse(text) {
    const match = DECIMAL.exec(text);
    if (match === null) throw new RangeError(`Not a decimal amount: ${JSON.stringify(text)}`);
    const units = BigInt(match[1] ?? '0');
    const cents = BigInt((match[2] ?? '').padEnd(2, '0'));
    const amount = units * 100n + cents;
    if (amount > BigInt(Number.MAX_SAFE_INTEGER)) throw new RangeError(`Amount too large: ${text}`);
    return Number(amount);
  },

  allocate(amountMinor, weights) {
    requireAmount(amountMinor);
    if (weights.length === 0 || weights.length > 100) {
      throw new RangeError('allocate needs between 1 and 100 weights');
    }
    for (const weight of weights) {
      if (!Number.isSafeInteger(weight) || weight < 0) {
        throw new RangeError(`Weights are non-negative safe integers, got ${String(weight)}`);
      }
    }
    const total = weights.reduce((sum, weight) => sum + weight, 0);
    if (total === 0) throw new RangeError('At least one weight must be positive');
    if (!Number.isSafeInteger(amountMinor * total)) {
      throw new RangeError('amountMinor × total weight must be a safe integer');
    }

    // BigInt keeps every product and division exact.
    const amount = BigInt(amountMinor);
    const sum = BigInt(total);
    const shares = weights.map((weight, index) => {
      const exact = amount * BigInt(weight);
      return { index, floor: exact / sum, remainder: exact % sum };
    });
    let left = amount - shares.reduce((acc, share) => acc + share.floor, 0n);
    const parts = shares.map((share) => share.floor);
    const byRemainder = [...shares].sort((a, b) =>
      a.remainder === b.remainder ? a.index - b.index : a.remainder > b.remainder ? -1 : 1,
    );
    for (const share of byRemainder) {
      if (left === 0n) break;
      parts[share.index] = share.floor + 1n;
      left -= 1n;
    }
    return parts.map((part) => Number(part));
  },
};
