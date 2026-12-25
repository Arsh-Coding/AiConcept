/** Reference solution for lab 4.6, exercise 1. */
import type {
  CancellationReason,
  CommandName,
  OrderEvent,
  OrderEventType,
  OrderState,
  OrderStatus,
  PaymentFailureReason,
  PublishedEvent,
  SagaAction,
  Transition,
} from '../../exercises/4.6-saga/model.ts';

const send = (command: CommandName): SagaAction => ({ kind: 'send', command });
const publish = (event: PublishedEvent): SagaAction => ({ kind: 'publish', event });
const unchanged = (state: OrderState): Transition => ({ state, actions: [] });

export function startOrder(): Transition {
  return {
    state: { status: 'pending', cancellationReason: null, stockRelease: 'none', paymentVoid: 'none' },
    actions: [send('inventory.reserve')],
  };
}

function reasonFor(failure: PaymentFailureReason): CancellationReason {
  // Only a decline is a definite "no". A provider error or a timeout means "no successful payment
  // in time", which the spec reports as payment_timeout.
  return failure === 'card_declined' ? 'payment_declined' : 'payment_timeout';
}

/** Starts compensating: the last completed step is undone first. */
function cancel(state: OrderState, reason: CancellationReason): Transition {
  const holdsPayment = state.status === 'payment_authorized';
  return {
    state: {
      status: 'cancelling',
      cancellationReason: reason,
      // From pending the reservation may still arrive; a release of nothing is harmless.
      stockRelease: 'requested',
      paymentVoid: holdsPayment ? 'requested' : 'none',
    },
    actions: holdsPayment ? [send('payments.void'), send('inventory.release')] : [send('inventory.release')],
  };
}

/** A compensation was confirmed. A cancelling (or stuck) saga ends once nothing is outstanding. */
function confirm(state: OrderState, which: 'stockRelease' | 'paymentVoid'): Transition {
  if (state[which] !== 'requested') return unchanged(state);
  const next: OrderState =
    which === 'stockRelease' ? { ...state, stockRelease: 'done' } : { ...state, paymentVoid: 'done' };
  const outstanding = next.stockRelease === 'requested' || next.paymentVoid === 'requested';
  if ((state.status === 'cancelling' || state.status === 'stuck') && !outstanding) {
    return { state: { ...next, status: 'cancelled' }, actions: [publish('order.cancelled')] };
  }
  return { state: next, actions: [] };
}

/**
 * Stock or money arrived after the order stopped wanting it. If that compensation was never sent,
 * send it now. If it was, the compensation already covers it: inventory and payments refuse to
 * reserve or authorize for an order they have released or voided (see the checkpoint doc).
 */
function giveBack(state: OrderState, which: 'stockRelease' | 'paymentVoid'): Transition {
  if (state[which] !== 'none') return unchanged(state);
  return which === 'stockRelease'
    ? { state: { ...state, stockRelease: 'requested' }, actions: [send('inventory.release')] }
    : { state: { ...state, paymentVoid: 'requested' }, actions: [send('payments.void')] };
}

function resend(state: OrderState): Transition {
  const actions: SagaAction[] = [];
  if (state.paymentVoid === 'requested') actions.push(send('payments.void'));
  if (state.stockRelease === 'requested') actions.push(send('inventory.release'));
  return { state: { ...state, status: 'cancelling' }, actions };
}

/** rejected, cancelling, cancelled and stuck: only compensations and late arrivals matter here. */
function afterTheFact(state: OrderState, event: OrderEvent): Transition {
  switch (event.type) {
    case 'inventory.reserved':
      return giveBack(state, 'stockRelease');
    case 'payment.authorized':
    case 'payment.captured':
      return giveBack(state, 'paymentVoid');
    case 'inventory.released':
      return confirm(state, 'stockRelease');
    case 'payment.voided':
      return confirm(state, 'paymentVoid');
    case 'compensation.exhausted':
      return state.status === 'cancelling'
        ? { state: { ...state, status: 'stuck' }, actions: [{ kind: 'alert' }] }
        : unchanged(state);
    case 'retry.requested':
      return state.status === 'stuck' ? resend(state) : unchanged(state);
    case 'inventory.reservation_failed':
    case 'payment.failed':
    case 'cancel.requested':
      return unchanged(state);
    default: {
      const unknown: never = event;
      throw new Error(`Unhandled event ${JSON.stringify(unknown)}`);
    }
  }
}

export function transition(state: OrderState, event: OrderEvent): Transition {
  switch (state.status) {
    case 'pending':
      if (event.type === 'inventory.reserved') {
        return { state: { ...state, status: 'stock_reserved' }, actions: [send('payments.authorize')] };
      }
      if (event.type === 'inventory.reservation_failed') {
        return { state: { ...state, status: 'rejected' }, actions: [publish('order.rejected')] };
      }
      if (event.type === 'cancel.requested') return cancel(state, 'customer_cancelled');
      return unchanged(state);
    case 'stock_reserved':
      if (event.type === 'payment.authorized') {
        return { state: { ...state, status: 'payment_authorized' }, actions: [send('payments.capture')] };
      }
      if (event.type === 'payment.failed') return cancel(state, reasonFor(event.reason));
      if (event.type === 'cancel.requested') return cancel(state, 'customer_cancelled');
      return unchanged(state);
    case 'payment_authorized':
      if (event.type === 'payment.captured') {
        return {
          state: { ...state, status: 'confirmed' },
          actions: [send('inventory.commit'), publish('order.confirmed')],
        };
      }
      if (event.type === 'payment.failed') return cancel(state, reasonFor(event.reason));
      if (event.type === 'cancel.requested') return cancel(state, 'customer_cancelled');
      return unchanged(state);
    case 'confirmed':
      return unchanged(state); // the stock is committed and the money captured: nothing can undo it here
    case 'rejected':
    case 'cancelling':
    case 'cancelled':
    case 'stuck':
      return afterTheFact(state, event);
    default: {
      const unknown: never = state.status;
      throw new Error(`Unknown status ${String(unknown)}`);
    }
  }
}

const ALLOWED: Readonly<Record<OrderStatus, readonly OrderEventType[]>> = {
  pending: ['inventory.reserved', 'inventory.reservation_failed', 'cancel.requested'],
  stock_reserved: ['payment.authorized', 'payment.failed', 'cancel.requested'],
  payment_authorized: ['payment.captured', 'payment.failed', 'cancel.requested'],
  cancelling: ['inventory.released', 'payment.voided', 'compensation.exhausted'],
  stuck: ['inventory.released', 'payment.voided', 'retry.requested'],
  confirmed: [],
  rejected: [],
  cancelled: [],
};

export function allowedEvents(status: OrderStatus): readonly OrderEventType[] {
  return ALLOWED[status];
}

export function isTerminal(status: OrderStatus): boolean {
  return status === 'confirmed' || status === 'rejected' || status === 'cancelled';
}
