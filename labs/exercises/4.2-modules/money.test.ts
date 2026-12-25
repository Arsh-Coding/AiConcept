import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  add,
  allocate,
  CurrencyMismatchError,
  money,
  multiply,
  percentage,
  subtract,
  type Money,
} from '#impl/4.2-modules/money.ts';

const usd = (amountMinor: number): Money => money(amountMinor, 'USD');
const amounts = (shares: readonly Money[]): number[] => shares.map((share) => share.amountMinor);

/**
 * Passes if `fn` throws an instance of `type`. Any other error fails the test and shows that error
 * (an unfinished exercise shows "Not implemented yet").
 */
function expectThrows(fn: () => unknown, type: new (...args: never[]) => Error): void {
  try {
    fn();
  } catch (error) {
    if (error instanceof type) return;
    throw new Error(`Expected a ${type.name}, got: ${String(error)}`, { cause: error });
  }
  expect.fail(`Expected a ${type.name} to be thrown`);
}

describe('1. money', () => {
  describe('money()', () => {
    it('holds an integer amount of minor units and a currency', () => {
      expect(money(1999, 'USD')).toEqual({ amountMinor: 1999, currency: 'USD' });
      expect(money(-250, 'EUR')).toEqual({ amountMinor: -250, currency: 'EUR' });
    });

    it.each([19.99, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53])('rejects %d as an amount', (amount) => {
      expectThrows(() => money(amount, 'USD'), RangeError);
    });

    it.each(['usd', 'US', 'USDT', ''])('rejects "%s" as a currency code', (currency) => {
      expectThrows(() => money(100, currency), RangeError);
    });
  });

  describe('add and subtract', () => {
    it('work in minor units', () => {
      expect(add(usd(1999), usd(1))).toEqual(usd(2000));
      expect(subtract(usd(500), usd(1250))).toEqual(usd(-750));
    });

    it('refuse to mix currencies', () => {
      expectThrows(() => add(usd(100), money(100, 'EUR')), CurrencyMismatchError);
      expectThrows(() => subtract(money(100, 'EUR'), usd(100)), CurrencyMismatchError);
    });

    it('refuse results beyond Number.MAX_SAFE_INTEGER', () => {
      expectThrows(() => add(usd(Number.MAX_SAFE_INTEGER), usd(1)), RangeError);
      expectThrows(() => subtract(usd(Number.MIN_SAFE_INTEGER), usd(1)), RangeError);
    });
  });

  describe('multiply', () => {
    it('multiplies a unit price by a quantity', () => {
      expect(multiply(usd(1999), 3)).toEqual(usd(5997));
      expect(multiply(usd(1999), 0)).toEqual(usd(0));
    });

    it.each([-1, 1.5, Number.NaN])('rejects a quantity of %d', (quantity) => {
      expectThrows(() => multiply(usd(100), quantity), RangeError);
    });

    it('rejects a product that is not a safe integer', () => {
      expectThrows(() => multiply(usd(4_503_599_627_370_497), 2), RangeError);
    });
  });

  describe('percentage in basis points', () => {
    it.each([
      // amount, basis points, half-even, half-up
      [1000, 825, 82, 83], // 82.5: a tie
      [125, 1000, 12, 13], // 12.5: a tie, rounds down to even
      [135, 1000, 14, 14], // 13.5: a tie, rounds up to even
      [1999, 825, 165, 165], // 164.9175
      [1001, 825, 83, 83], // 82.5825
      [-125, 1000, -12, -13], // ties away from zero for half-up
      [-1999, 825, -165, -165],
      [4999, 0, 0, 0],
      [4999, 10_000, 4999, 4999],
      [4999, 15_000, 7498, 7499], // 7498.5: a tie, and 7498 is even
    ])('%d minor units at %d bp is %d (half-even) and %d (half-up)', (amount, bp, halfEven, halfUp) => {
      expect(percentage(usd(amount), bp, 'half-even')).toEqual(usd(halfEven));
      expect(percentage(usd(amount), bp, 'half-up')).toEqual(usd(halfUp));
    });

    it('stays exact when amount × basis points passes 2^53', () => {
      // 900719925474503 × 825 / 10000 = 74309393851646.4975. Float math gets ...647.
      expect(percentage(usd(900_719_925_474_503), 825, 'half-even')).toEqual(usd(74_309_393_851_646));
      expect(percentage(usd(900_719_925_474_503), 825, 'half-up')).toEqual(usd(74_309_393_851_646));
    });

    it.each([-1, 2.5])('rejects %d basis points', (bp) => {
      expectThrows(() => percentage(usd(100), bp, 'half-even'), RangeError);
    });
  });

  describe('allocate', () => {
    it.each([
      [100, [1, 1, 1], [34, 33, 33]],
      [100, [1, 1], [50, 50]],
      [5, [3, 7], [2, 3]], // both remainders are 0.5: the earlier share wins the tie
      [1000, [1, 2, 3], [167, 333, 500]],
      [11, [0, 1, 1], [0, 6, 5]],
      [0, [1, 2], [0, 0]],
      [-100, [1, 1, 1], [-34, -33, -33]],
      // A $15.00 order discount split across lines worth $29.99, $49.99 and $10.00.
      [-1500, [2999, 4999, 1000], [-500, -833, -167]],
    ])('splits %d by %j into %j', (amount, ratios, expected) => {
      expect(amounts(allocate(usd(amount), ratios))).toEqual(expected);
    });

    it('keeps the currency on every share', () => {
      expect(allocate(money(10, 'EUR'), [1, 1]).map((share) => share.currency)).toEqual(['EUR', 'EUR']);
    });

    it('always sums to the original amount, each share within one unit of its exact part', async () => {
      expect(amounts(allocate(usd(7), [1, 1]))).toEqual([4, 3]);
      // fast-check 5's assert returns a promise: without the await, a failing property would pass.
      await fc.assert(
        fc.property(
          fc.integer({ min: -1_000_000_000, max: 1_000_000_000 }),
          fc.array(fc.integer({ min: 0, max: 1_000_000 }), { minLength: 1, maxLength: 12 }),
          (amount, ratios) => {
            fc.pre(ratios.some((ratio) => ratio > 0));
            const shares = amounts(allocate(usd(amount), ratios));
            const total = ratios.reduce((sum, ratio) => sum + ratio, 0);
            expect(shares.reduce((sum, share) => sum + share, 0)).toBe(amount);
            shares.forEach((share, i) => {
              const exact = (amount * (ratios[i] ?? 0)) / total;
              expect(Math.abs(share - exact)).toBeLessThan(1 + 1e-6);
            });
          },
        ),
        { seed: 42, numRuns: 300 },
      );
    });

    it.each([[[]], [[0, 0]], [[1, -1]], [[1, 0.5]]])('rejects ratios %j', (ratios) => {
      expectThrows(() => allocate(usd(100), ratios), RangeError);
    });
  });
});
