/**
 * Exercise 2 (checkpoint 4.6): the saga orchestrator.
 *
 * The state machine (exercise 1) decides; the orchestrator remembers and acts. It must survive a
 * crash at any point without repeating a side effect, notice when an answer never comes, give up
 * on compensations after a bounded number of tries and call a human, and cope with two events for
 * one order handled at the same moment. It builds on exercise 1: use `startOrder` and `transition`
 * from ./order-state.ts. Types and ports are in ./model.ts; the tests use the fakes in ./fakes.ts.
 *
 * TODO: implement `createOrchestrator(deps)`. Read time from `deps.clock()` and IDs from `deps.newId()`.
 * - Messages. Every action 'send' or 'publish' becomes an OutgoingMessage with a new ID. Commands
 *   carry the spec's fields plus `idempotencyKey: 'order:<orderId>:<step>'`, where step is the
 *   command name after the dot (`order:o-1:authorize`): `inventory.reserve` has { items },
 *   `payments.authorize` has { amountMinor, currency, cardToken }, the others only the key.
 *   `order.cancelled` has { cancellationReason }; the other events have {}.
 * - Saving. Every change is one `repository.save(next, loaded.version, messages)`: `version` + 1,
 *   a history entry { status, at } when the status changed, and `deadlineAt` = now +
 *   options.paymentDeadlineMs for stock_reserved, now + options.stuckAfterMs for pending,
 *   payment_authorized and cancelling, null for every other status. `compensationAttempts` is 1
 *   when the saga enters cancelling (also from stuck), and unchanged otherwise.
 * - Sending. After a save, hand its messages to `bus.send` one by one, in order, and call
 *   `repository.markSent(id)` after each. If a send rejects, stop and reject with that error: the
 *   messages not marked sent stay queued for `resume()`. When the transition asked for an alert,
 *   call `deps.alert(orderId, message)` once its save succeeded.
 * - `start(order)`: a saga that already exists is returned as it is (a duplicate order.placed).
 *   Otherwise save a new record (expected version 0, version 1, history [pending], attempts 0) with
 *   the actions of `startOrder()`.
 * - `handle(orderId, event)`: load the record (unknown order: resolve undefined, send nothing),
 *   apply `transition`, and resolve with the saved record. When the state is the same and there are
 *   no actions, save nothing and resolve with the record as loaded. When `save` rejects with
 *   VersionConflictError, another handler saved first: load again and decide again (up to 5 times).
 * - `sweep()`: for every saga `repository.due(now)` returns. In cancelling, once
 *   compensationAttempts has reached options.compensationMaxAttempts, apply
 *   `compensation.exhausted` (the saga becomes stuck and alerts); before that, send every
 *   'requested' compensation again (payments.void first) with compensationAttempts + 1. In pending,
 *   stock_reserved or payment_authorized, send that status's step command again (inventory.reserve,
 *   payments.authorize, payments.capture). Resent commands get a new message ID and the same
 *   idempotency key. Skip a saga whose save conflicts: it made progress meanwhile.
 * - `resume()`: after a restart, send every message `repository.unsent()` returns, with the ID it
 *   was saved with, and mark each sent.
 *
 * Docs: https://microservices.io/patterns/data/saga.html,
 * https://learn.microsoft.com/en-us/azure/architecture/patterns/compensating-transaction
 */
import { todo } from '../../todo.ts';
import type { OrderEvent, PlacedOrder, SagaDeps, SagaRecord } from './model.ts';

export interface Orchestrator {
  start(order: PlacedOrder): Promise<SagaRecord>;
  handle(orderId: string, event: OrderEvent): Promise<SagaRecord | undefined>;
  sweep(): Promise<void>;
  resume(): Promise<void>;
}

export function createOrchestrator(deps: SagaDeps): Orchestrator {
  return todo('4.6', 'createOrchestrator', deps);
}
