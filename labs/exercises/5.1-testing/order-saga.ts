/**
 * Provided code (not an exercise): the order saga of checkpoint 4.6 as a pure state machine, the
 * correct version. Don't change it.
 *
 * Exercise 2 writes properties for it. ./mutants.ts holds copies with one realistic bug each.
 *
 * `handle(state, input)` takes the order's saga state and one input (an event from
 * `orders.events` or the customer's cancel) and returns the new state, the commands to send and
 * the order events to publish. The transitions follow the e-commerce spec (section 4.6), with two
 * simplifications: there is no `stuck` status (every compensation succeeds in this lab), and
 * `payments.void` also refunds a payment that was captured in the meantime.
 *
 * Why cancelling sends `payments.void` from `stock_reserved` and `payment_authorized`: the
 * `payments.authorize` or `payments.capture` sent earlier may still succeed. Participants handle
 * their commands in order, so a void queued behind them always sees their result. The saga
 * declares `cancelled` only once every compensation it sent is confirmed.
 */

export type OrderStatus =
  'pending' | 'stock_reserved' | 'payment_authorized' | 'confirmed' | 'cancelling' | 'cancelled' | 'rejected';

export type CancellationReason = 'payment_declined' | 'payment_timeout' | 'customer_cancelled';

export type PaymentFailureReason = 'card_declined' | 'provider_error' | 'timeout';

/** What the saga reacts to: participants' events and the customer's `POST /orders/:id/cancel`. */
export type SagaInput =
  | { readonly type: 'inventory.reserved' }
  | { readonly type: 'inventory.reservation_failed' }
  | { readonly type: 'inventory.released' }
  | { readonly type: 'payment.authorized' }
  | { readonly type: 'payment.failed'; readonly reason: PaymentFailureReason }
  | { readonly type: 'payment.captured' }
  | { readonly type: 'payment.voided' }
  | { readonly type: 'cancel' };

export type SagaCommand =
  | 'inventory.reserve'
  | 'inventory.release'
  | 'inventory.commit'
  | 'payments.authorize'
  | 'payments.capture'
  | 'payments.void';

export type OrderEventType = 'order.confirmed' | 'order.cancelled' | 'order.rejected';

export interface SagaState {
  readonly status: OrderStatus;
  /** Starts at 1 and grows by exactly 1 on every status change. */
  readonly version: number;
  /** Every status the order has had, oldest first. */
  readonly history: readonly OrderStatus[];
  readonly cancellationReason: CancellationReason | null;
  /** Compensations sent while cancelling whose confirmation hasn't arrived yet. */
  readonly awaiting: { readonly release: boolean; readonly void: boolean };
}

export interface SagaStep {
  readonly state: SagaState;
  readonly commands: readonly SagaCommand[];
  readonly events: readonly OrderEventType[];
}

export interface OrderSaga {
  /** A new order: `pending`, and `inventory.reserve` goes out. */
  start(): SagaStep;
  handle(state: SagaState, input: SagaInput): SagaStep;
}

export const FINAL_STATUSES: readonly OrderStatus[] = ['confirmed', 'rejected', 'cancelled'];

/** Changes the status: bumps the version and appends to the history. Exported for ./mutants.ts. */
export function moveTo(state: SagaState, status: OrderStatus, changes: Partial<SagaState> = {}): SagaState {
  return {
    ...state,
    ...changes,
    status,
    version: state.version + 1,
    history: [...state.history, status],
  };
}

/** `card_declined` means the card said no; anything else means no successful payment in time. */
export function reasonFor(failure: PaymentFailureReason): CancellationReason {
  return failure === 'card_declined' ? 'payment_declined' : 'payment_timeout';
}

/** Moves to `cancelling` and sends the compensations. Exported for ./mutants.ts. */
export function startCancelling(
  state: SagaState,
  reason: CancellationReason,
  compensate: { readonly release: boolean; readonly void: boolean },
): SagaStep {
  const commands: SagaCommand[] = [];
  if (compensate.release) commands.push('inventory.release');
  if (compensate.void) commands.push('payments.void');
  return {
    state: moveTo(state, 'cancelling', { cancellationReason: reason, awaiting: compensate }),
    commands,
    events: [],
  };
}

function unchanged(state: SagaState): SagaStep {
  return { state, commands: [], events: [] };
}

function confirmCompensation(state: SagaState, which: 'release' | 'void'): SagaStep {
  if (!state.awaiting[which]) return unchanged(state); // a duplicate confirmation
  const awaiting = { ...state.awaiting, [which]: false };
  if (awaiting.release || awaiting.void) return { state: { ...state, awaiting }, commands: [], events: [] };
  return { state: moveTo(state, 'cancelled', { awaiting }), commands: [], events: ['order.cancelled'] };
}

export const orderSaga: OrderSaga = {
  start() {
    const state: SagaState = {
      status: 'pending',
      version: 1,
      history: ['pending'],
      cancellationReason: null,
      awaiting: { release: false, void: false },
    };
    return { state, commands: ['inventory.reserve'], events: [] };
  },

  handle(state, input) {
    switch (state.status) {
      case 'pending':
        switch (input.type) {
          case 'inventory.reserved':
            return { state: moveTo(state, 'stock_reserved'), commands: ['payments.authorize'], events: [] };
          case 'inventory.reservation_failed':
            return { state: moveTo(state, 'rejected'), commands: [], events: ['order.rejected'] };
          case 'cancel':
            // The reserve may still succeed: release whatever it holds.
            return startCancelling(state, 'customer_cancelled', { release: true, void: false });
          default:
            return unchanged(state);
        }
      case 'stock_reserved':
        switch (input.type) {
          case 'payment.authorized':
            return { state: moveTo(state, 'payment_authorized'), commands: ['payments.capture'], events: [] };
          case 'payment.failed':
            return startCancelling(state, reasonFor(input.reason), { release: true, void: false });
          case 'cancel':
            // The authorize sent earlier may still succeed: void it as well.
            return startCancelling(state, 'customer_cancelled', { release: true, void: true });
          default:
            return unchanged(state);
        }
      case 'payment_authorized':
        switch (input.type) {
          case 'payment.captured':
            return {
              state: moveTo(state, 'confirmed'),
              commands: ['inventory.commit'],
              events: ['order.confirmed'],
            };
          case 'payment.failed':
            // The capture failed, and the authorization still holds the money.
            return startCancelling(state, reasonFor(input.reason), { release: true, void: true });
          case 'cancel':
            return startCancelling(state, 'customer_cancelled', { release: true, void: true });
          default:
            return unchanged(state);
        }
      case 'cancelling':
        switch (input.type) {
          case 'inventory.released':
            return confirmCompensation(state, 'release');
          case 'payment.voided':
            return confirmCompensation(state, 'void');
          default:
            // Late results of commands sent before the cancel: their compensations are queued behind them.
            return unchanged(state);
        }
      case 'confirmed':
      case 'rejected':
      case 'cancelled':
        return unchanged(state);
      default: {
        const unknown: never = state.status;
        throw new Error(`Unknown status ${String(unknown)}`);
      }
    }
  },
};
