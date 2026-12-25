import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { allowedEvents, isTerminal, startOrder, transition } from '#impl/4.6-saga/order-state.ts';
import {
  ORDER_STATUSES,
  SAMPLE_EVENTS,
  type CommandName,
  type OrderEvent,
  type OrderEventType,
  type OrderState,
  type OrderStatus,
  type PublishedEvent,
  type SagaAction,
} from './model.ts';

function state(overrides: Partial<OrderState> = {}): OrderState {
  return Object.freeze({
    status: 'pending',
    cancellationReason: null,
    stockRelease: 'none',
    paymentVoid: 'none',
    ...overrides,
  });
}

const send = (command: CommandName): SagaAction => ({ kind: 'send', command });
const publish = (event: PublishedEvent): SagaAction => ({ kind: 'publish', event });
const event = (type: Exclude<OrderEventType, 'payment.failed'>): OrderEvent => ({ type });
const declined: OrderEvent = { type: 'payment.failed', reason: 'card_declined' };

/** Applies events one after the other from the given state. */
function run(from: OrderState, events: readonly OrderEvent[]) {
  let current = from;
  let actions: SagaAction[] = [];
  for (const next of events) {
    const result = transition(current, next);
    current = result.state;
    actions = [...result.actions];
  }
  return { state: current, lastActions: actions };
}

describe('1. order state machine', () => {
  it('starts pending and reserves the stock', () => {
    expect(startOrder()).toEqual({ state: state(), actions: [send('inventory.reserve')] });
  });

  it('moves forward through the happy path', () => {
    const reserved = transition(state(), event('inventory.reserved'));
    expect(reserved).toEqual({
      state: state({ status: 'stock_reserved' }),
      actions: [send('payments.authorize')],
    });
    const authorized = transition(reserved.state, event('payment.authorized'));
    expect(authorized).toEqual({
      state: state({ status: 'payment_authorized' }),
      actions: [send('payments.capture')],
    });
    expect(transition(authorized.state, event('payment.captured'))).toEqual({
      state: state({ status: 'confirmed' }),
      actions: [send('inventory.commit'), publish('order.confirmed')],
    });
  });

  it('rejects the order when the stock is not there', () => {
    expect(transition(state(), event('inventory.reservation_failed'))).toEqual({
      state: state({ status: 'rejected' }),
      actions: [publish('order.rejected')],
    });
  });

  it.each([
    ['card_declined', 'payment_declined'],
    ['provider_error', 'payment_timeout'],
    ['timeout', 'payment_timeout'],
  ] as const)(
    'a payment failure (%s) after the reservation releases the stock (%s)',
    (reason, cancellation) => {
      expect(transition(state({ status: 'stock_reserved' }), { type: 'payment.failed', reason })).toEqual({
        state: state({ status: 'cancelling', cancellationReason: cancellation, stockRelease: 'requested' }),
        actions: [send('inventory.release')],
      });
    },
  );

  it('a failed capture voids the payment first, then releases the stock', () => {
    const failed = transition(state({ status: 'payment_authorized' }), {
      type: 'payment.failed',
      reason: 'provider_error',
    });
    expect(failed).toEqual({
      state: state({
        status: 'cancelling',
        cancellationReason: 'payment_timeout',
        stockRelease: 'requested',
        paymentVoid: 'requested',
      }),
      actions: [send('payments.void'), send('inventory.release')],
    });
  });

  it.each([
    ['pending', 'none', [send('inventory.release')]],
    ['stock_reserved', 'none', [send('inventory.release')]],
    ['payment_authorized', 'requested', [send('payments.void'), send('inventory.release')]],
  ] as const)('the customer can cancel from %s', (status, paymentVoid, actions) => {
    expect(transition(state({ status }), event('cancel.requested'))).toEqual({
      state: state({
        status: 'cancelling',
        cancellationReason: 'customer_cancelled',
        stockRelease: 'requested',
        paymentVoid,
      }),
      actions,
    });
  });

  it('is cancelled once every compensation is confirmed, in either order', () => {
    const cancelling = state({
      status: 'cancelling',
      cancellationReason: 'customer_cancelled',
      stockRelease: 'requested',
      paymentVoid: 'requested',
    });
    const released = transition(cancelling, event('inventory.released'));
    expect(released).toEqual({ state: { ...cancelling, stockRelease: 'done' }, actions: [] });
    expect(transition(released.state, event('payment.voided'))).toEqual({
      state: { ...cancelling, status: 'cancelled', stockRelease: 'done', paymentVoid: 'done' },
      actions: [publish('order.cancelled')],
    });

    const voided = transition(cancelling, event('payment.voided'));
    expect(voided.state).toEqual({ ...cancelling, paymentVoid: 'done' });
    expect(transition(voided.state, event('inventory.released')).state.status).toBe('cancelled');
  });

  it('ignores a confirmation nobody waits for', () => {
    const cancelling = state({
      status: 'cancelling',
      cancellationReason: 'payment_declined',
      stockRelease: 'requested',
    });
    expect(transition(cancelling, event('payment.voided'))).toEqual({ state: cancelling, actions: [] });
  });

  it('gets stuck when the compensations are exhausted, and goes back to cancelling on a retry', () => {
    const cancelling = state({
      status: 'cancelling',
      cancellationReason: 'payment_timeout',
      stockRelease: 'done',
      paymentVoid: 'requested',
    });
    const stuck = transition(cancelling, event('compensation.exhausted'));
    expect(stuck).toEqual({ state: { ...cancelling, status: 'stuck' }, actions: [{ kind: 'alert' }] });
    expect(transition(stuck.state, event('compensation.exhausted'))).toEqual({
      state: stuck.state,
      actions: [],
    });
    expect(transition(stuck.state, event('retry.requested'))).toEqual({
      state: cancelling,
      actions: [send('payments.void')],
    });
    expect(transition(cancelling, event('retry.requested'))).toEqual({ state: cancelling, actions: [] });
  });

  it('a stuck saga still finishes when the last confirmation arrives', () => {
    const stuck = state({
      status: 'stuck',
      cancellationReason: 'payment_declined',
      stockRelease: 'requested',
    });
    expect(transition(stuck, event('inventory.released'))).toEqual({
      state: { ...stuck, status: 'cancelled', stockRelease: 'done' },
      actions: [publish('order.cancelled')],
    });
  });

  it('voids money that arrives after the order stopped wanting it', () => {
    // The customer cancelled while the authorization was on its way.
    const cancelling = transition(state({ status: 'stock_reserved' }), event('cancel.requested')).state;
    const late = transition(cancelling, event('payment.authorized'));
    expect(late).toEqual({
      state: { ...cancelling, paymentVoid: 'requested' },
      actions: [send('payments.void')],
    });
    const released = transition(late.state, event('inventory.released'));
    expect(released.state.status, 'still waiting for the void').toBe('cancelling');
    expect(transition(released.state, event('payment.voided')).state.status).toBe('cancelled');

    const cancelled = state({
      status: 'cancelled',
      cancellationReason: 'customer_cancelled',
      stockRelease: 'done',
    });
    const afterwards = transition(cancelled, event('payment.captured'));
    expect(afterwards).toEqual({
      state: { ...cancelled, paymentVoid: 'requested' },
      actions: [send('payments.void')],
    });
    expect(transition(afterwards.state, event('payment.voided'))).toEqual({
      state: { ...cancelled, paymentVoid: 'done' },
      actions: [],
    });
  });

  it('releases stock reserved after the order was rejected', () => {
    const rejected = state({ status: 'rejected' });
    expect(transition(rejected, event('inventory.reserved'))).toEqual({
      state: { ...rejected, stockRelease: 'requested' },
      actions: [send('inventory.release')],
    });
  });

  it('ignores duplicates and events that come too late to matter', () => {
    const ignored: [OrderState, OrderEvent][] = [
      [state({ status: 'stock_reserved' }), event('inventory.reserved')],
      [state({ status: 'payment_authorized' }), event('payment.authorized')],
      [state({ status: 'confirmed' }), event('payment.captured')],
      [state({ status: 'confirmed' }), event('cancel.requested')],
      [state({ status: 'confirmed' }), declined],
      [state({ status: 'pending' }), event('payment.authorized')],
      [
        state({ status: 'cancelling', cancellationReason: 'customer_cancelled', stockRelease: 'requested' }),
        event('cancel.requested'),
      ],
      [
        state({ status: 'cancelling', cancellationReason: 'customer_cancelled', stockRelease: 'requested' }),
        event('inventory.reserved'),
      ],
      [
        state({
          status: 'cancelling',
          cancellationReason: 'payment_declined',
          stockRelease: 'requested',
          paymentVoid: 'requested',
        }),
        event('payment.authorized'),
      ],
      [
        state({ status: 'cancelled', cancellationReason: 'payment_declined', stockRelease: 'done' }),
        event('inventory.reserved'),
      ],
      [state({ status: 'rejected' }), event('inventory.reservation_failed')],
    ];
    for (const [from, next] of ignored) {
      expect(transition(from, next), `${from.status} + ${next.type}`).toEqual({ state: from, actions: [] });
    }
  });

  it('lists the events that can change each status', () => {
    const expected: Record<OrderStatus, OrderEventType[]> = {
      pending: ['cancel.requested', 'inventory.reservation_failed', 'inventory.reserved'],
      stock_reserved: ['cancel.requested', 'payment.authorized', 'payment.failed'],
      payment_authorized: ['cancel.requested', 'payment.captured', 'payment.failed'],
      cancelling: ['compensation.exhausted', 'inventory.released', 'payment.voided'],
      stuck: ['inventory.released', 'payment.voided', 'retry.requested'],
      confirmed: [],
      rejected: [],
      cancelled: [],
    };
    for (const status of ORDER_STATUSES) {
      expect([...allowedEvents(status)].sort(), status).toEqual(expected[status]);
    }
  });

  it('knows the terminal statuses, which no event changes', () => {
    expect(ORDER_STATUSES.filter((status) => isTerminal(status))).toEqual([
      'confirmed',
      'rejected',
      'cancelled',
    ]);
    for (const status of ['confirmed', 'rejected', 'cancelled'] as const) {
      for (const next of SAMPLE_EVENTS) {
        const from = state({
          status,
          cancellationReason: status === 'cancelled' ? 'payment_declined' : null,
        });
        expect(transition(from, next).state.status, `${status} + ${next.type}`).toBe(status);
      }
    }
  });

  it('holds its invariants along any sequence of events', async () => {
    const forward: readonly OrderStatus[] = ['pending', 'stock_reserved', 'payment_authorized', 'confirmed'];
    expect(startOrder().state.status).toBe('pending');
    await fc.assert(
      fc.property(fc.array(fc.constantFrom(...SAMPLE_EVENTS), { maxLength: 40 }), (events) => {
        let current = startOrder().state;
        for (const next of events) {
          const before = JSON.stringify(current);
          const { state: after, actions } = transition(current, next);
          if (JSON.stringify(current) !== before) return false; // the input was mutated
          if (after.status !== current.status && !allowedEvents(current.status).includes(next.type))
            return false;
          if (
            forward.includes(after.status) &&
            (after.stockRelease !== 'none' || after.paymentVoid !== 'none')
          ) {
            return false;
          }
          if (
            (after.cancellationReason === null) !==
            (after.status === 'pending' || forward.includes(after.status) || after.status === 'rejected')
          ) {
            return false;
          }
          for (const action of actions) {
            if (
              action.kind === 'send' &&
              action.command === 'inventory.release' &&
              after.stockRelease !== 'requested'
            )
              return false;
            if (
              action.kind === 'send' &&
              action.command === 'payments.void' &&
              after.paymentVoid !== 'requested'
            )
              return false;
          }
          current = after;
        }
        return true;
      }),
    );
  });

  it('walks a declined payment from start to finish', () => {
    const { state: end, lastActions } = run(startOrder().state, [
      event('inventory.reserved'),
      declined,
      event('inventory.reserved'), // a redelivery
      event('inventory.released'),
    ]);
    expect(end).toEqual(
      state({ status: 'cancelled', cancellationReason: 'payment_declined', stockRelease: 'done' }),
    );
    expect(lastActions).toEqual([publish('order.cancelled')]);
  });
});
