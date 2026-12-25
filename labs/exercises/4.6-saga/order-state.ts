/**
 * Exercise 1 (checkpoint 4.6): the order state machine.
 *
 * Once inventory and payments answer through messages, the saga receives events late, twice, or in
 * an order nobody planned: a `payment.authorized` for an order the customer already cancelled, a
 * second `inventory.reserved` after a redelivery. A state machine with an explicit list of allowed
 * transitions decides each case on purpose instead of by accident, and a pure function is easy to
 * test against every event in every state. The types and names are in ./model.ts.
 *
 * TODO: implement the four functions. `transition` returns a new state (never mutate the input) and
 * the actions to run, in order. Switch on the status and the event type, and end with a `never`
 * check so TypeScript reports any case you forget.
 * - `startOrder()`: status 'pending', no reason, both compensations 'none'; action: send
 *   `inventory.reserve`.
 * - Moving forward (the spec's transition table):
 *   - pending + inventory.reserved → stock_reserved; send payments.authorize.
 *   - pending + inventory.reservation_failed → rejected; publish order.rejected.
 *   - stock_reserved + payment.authorized → payment_authorized; send payments.capture.
 *   - payment_authorized + payment.captured → confirmed; send inventory.commit, then publish
 *     order.confirmed.
 * - Cancelling: payment.failed (from stock_reserved or payment_authorized) and cancel.requested
 *   (from pending, stock_reserved or payment_authorized) → cancelling. The reason is
 *   customer_cancelled for cancel.requested; for payment.failed, payment_declined when the reason is
 *   card_declined and payment_timeout otherwise. Compensate in reverse order of the steps: from
 *   payment_authorized send payments.void, then inventory.release; from the other two, only
 *   inventory.release (from pending the reservation may still be on its way, and releasing an
 *   order that holds nothing is harmless). Each compensation sent becomes 'requested'.
 * - While cancelling or stuck: inventory.released and payment.voided turn a 'requested'
 *   compensation into 'done'; when none is 'requested' any more → cancelled, publish
 *   order.cancelled. cancelling + compensation.exhausted → stuck, action alert. stuck +
 *   retry.requested → cancelling, and send every 'requested' compensation again (void first).
 * - Late events, in rejected, cancelling, cancelled and stuck: stock or money arrived that the order
 *   no longer wants. inventory.reserved with stockRelease 'none' → stockRelease 'requested', send
 *   inventory.release; payment.authorized or payment.captured with paymentVoid 'none' →
 *   paymentVoid 'requested', send payments.void. The status doesn't change. A confirmation that
 *   matches a 'requested' compensation in rejected or cancelled turns it 'done', also without a
 *   status change.
 * - Everything else (duplicates, events from the past, cancel.requested after the point of no
 *   return) returns the state unchanged with no actions.
 * - `allowedEvents(status)`: the event types that can change the status from `status`, in any
 *   order (the API uses it to answer `409 order-not-cancellable`). `isTerminal(status)`: confirmed,
 *   rejected and cancelled (stuck waits for a human, so it isn't terminal).
 *
 * Docs: https://learn.microsoft.com/en-us/azure/architecture/patterns/saga,
 * https://www.typescriptlang.org/docs/handbook/2/narrowing.html#exhaustiveness-checking
 */
import { todo } from '../../todo.ts';
import type { OrderEvent, OrderEventType, OrderState, OrderStatus, Transition } from './model.ts';

export function startOrder(): Transition {
  return todo('4.6', 'startOrder');
}

export function transition(state: OrderState, event: OrderEvent): Transition {
  return todo('4.6', 'transition', state, event);
}

export function allowedEvents(status: OrderStatus): readonly OrderEventType[] {
  return todo('4.6', 'allowedEvents', status);
}

export function isTerminal(status: OrderStatus): boolean {
  return todo('4.6', 'isTerminal', status);
}
