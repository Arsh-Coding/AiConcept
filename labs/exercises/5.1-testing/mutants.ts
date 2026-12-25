/**
 * Provided code (not an exercise): copies of the money helpers and the order saga with one
 * realistic bug each, like the mutants a mutation-testing tool (StrykerJS) creates, but chosen
 * by hand. Don't change it.
 *
 * Every mutant breaks a rule the e-commerce spec states. A property that the correct code passes
 * and a mutant fails "kills" the mutant. Write your properties from the spec first, then look
 * here for the ones that survive.
 */
import { moneyHelpers, type MoneyHelpers } from './money.ts';
import {
  moveTo,
  orderSaga,
  reasonFor,
  startCancelling,
  type OrderSaga,
  type SagaCommand,
} from './order-saga.ts';

export interface Mutant<T> {
  readonly name: string;
  /** What's wrong, in one sentence. */
  readonly bug: string;
  readonly impl: T;
}

export const moneyMutants: readonly Mutant<MoneyHelpers>[] = [
  {
    name: 'format-drops-zero-padding',
    bug: 'format builds the cents with a template string, so 1905 becomes "19.5" and 5 becomes "0.5".',
    impl: {
      ...moneyHelpers,
      format(amountMinor) {
        moneyHelpers.format(amountMinor); // same validation
        return `${Math.floor(amountMinor / 100)}.${amountMinor % 100}`;
      },
    },
  },
  {
    name: 'parse-through-floats',
    bug: 'parse converts through a float and truncates: "19.99" × 100 is 1998.9999999999998, so it returns 1998.',
    impl: {
      ...moneyHelpers,
      parse(text) {
        moneyHelpers.parse(text); // same validation
        return Math.trunc(Number(text) * 100);
      },
    },
  },
  {
    name: 'allocate-rounds-each-share',
    bug: 'allocate rounds every share on its own, so 100 split three ways gives 33 + 33 + 33 = 99.',
    impl: {
      ...moneyHelpers,
      allocate(amountMinor, weights) {
        moneyHelpers.allocate(amountMinor, weights); // same validation
        const total = weights.reduce((sum, weight) => sum + weight, 0);
        return weights.map((weight) => Math.round((amountMinor * weight) / total));
      },
    },
  },
  {
    name: 'allocate-remainder-to-last',
    bug: 'allocate gives the whole rounding remainder to the last part, which can then be several cents above its share.',
    impl: {
      ...moneyHelpers,
      allocate(amountMinor, weights) {
        moneyHelpers.allocate(amountMinor, weights); // same validation
        const total = weights.reduce((sum, weight) => sum + weight, 0);
        const parts = weights.map((weight) => Math.floor((amountMinor * weight) / total));
        const given = parts.reduce((sum, part) => sum + part, 0);
        const last = parts.length - 1;
        parts[last] = (parts[last] ?? 0) + amountMinor - given;
        return parts;
      },
    },
  },
];

function commandsFor(awaiting: { readonly release: boolean; readonly void: boolean }): SagaCommand[] {
  const commands: SagaCommand[] = [];
  if (awaiting.release) commands.push('inventory.release');
  if (awaiting.void) commands.push('payments.void');
  return commands;
}

export const sagaMutants: readonly Mutant<OrderSaga>[] = [
  {
    name: 'cancel-forgets-payment-in-flight',
    bug: 'A cancel in stock_reserved releases the stock but sends no void, although the authorize sent earlier can still succeed.',
    impl: {
      start: () => orderSaga.start(),
      handle(state, input) {
        if (state.status === 'stock_reserved' && input.type === 'cancel') {
          return startCancelling(state, 'customer_cancelled', { release: true, void: false });
        }
        return orderSaga.handle(state, input);
      },
    },
  },
  {
    name: 'cancelled-after-first-compensation',
    bug: 'cancelling becomes cancelled when the first compensation is confirmed, without waiting for the other.',
    impl: {
      start: () => orderSaga.start(),
      handle(state, input) {
        if (
          state.status === 'cancelling' &&
          ((input.type === 'inventory.released' && state.awaiting.release) ||
            (input.type === 'payment.voided' && state.awaiting.void))
        ) {
          return {
            state: moveTo(state, 'cancelled', { awaiting: { release: false, void: false } }),
            commands: [],
            events: ['order.cancelled'],
          };
        }
        return orderSaga.handle(state, input);
      },
    },
  },
  {
    name: 'payment-failed-handled-twice',
    bug: 'payment.failed always starts cancelling, also while the order is already cancelling: the status repeats and the reason is overwritten.',
    impl: {
      start: () => orderSaga.start(),
      handle(state, input) {
        if (state.status === 'cancelling' && input.type === 'payment.failed') {
          return {
            state: moveTo(state, 'cancelling', { cancellationReason: reasonFor(input.reason) }),
            commands: commandsFor(state.awaiting),
            events: [],
          };
        }
        return orderSaga.handle(state, input);
      },
    },
  },
  {
    name: 'late-authorization-reopens-order',
    bug: 'payment.authorized is handled by its type alone, so a late one moves a cancelling or cancelled order back to payment_authorized and captures.',
    impl: {
      start: () => orderSaga.start(),
      handle(state, input) {
        if (
          (state.status === 'cancelling' || state.status === 'cancelled') &&
          input.type === 'payment.authorized'
        ) {
          return { state: moveTo(state, 'payment_authorized'), commands: ['payments.capture'], events: [] };
        }
        return orderSaga.handle(state, input);
      },
    },
  },
];
