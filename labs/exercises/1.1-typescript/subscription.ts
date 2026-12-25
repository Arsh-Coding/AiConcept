/**
 * Exercise 3 (checkpoint 1.1): a state machine with a discriminated union.
 *
 * The SaaS platform's subscriptions move between these statuses. Implement `transition` with a
 * `switch` on `from` and, inside each case, a `switch` on `event.type`. End every switch with
 * `assertNever` so a new status or event fails to compile until it's handled.
 *
 * Allowed transitions (everything else is an InvalidTransition):
 *
 * | from      | event                                     | to       |
 * | --------- | ----------------------------------------- | -------- |
 * | trialing  | trial_ended with hasPaymentMethod: true   | active   |
 * | trialing  | trial_ended with hasPaymentMethod: false  | canceled |
 * | trialing  | payment_succeeded                         | active   |
 * | active    | payment_succeeded (renewal)               | active   |
 * | active    | payment_failed                            | past_due |
 * | past_due  | payment_succeeded                         | active   |
 * | past_due  | payment_failed (another retry failed)     | past_due |
 * | past_due  | retries_exhausted                         | canceled |
 * | any except canceled | canceled                        | canceled |
 */
import { todo } from '../../todo.ts';
import type { Result } from './result.ts';

export type SubscriptionStatus = 'trialing' | 'active' | 'past_due' | 'canceled';

export type SubscriptionEvent =
  | { readonly type: 'trial_ended'; readonly hasPaymentMethod: boolean }
  | { readonly type: 'payment_succeeded' }
  | { readonly type: 'payment_failed' }
  | { readonly type: 'retries_exhausted' }
  | { readonly type: 'canceled' };

export interface InvalidTransition {
  readonly code: 'invalid_transition';
  readonly from: SubscriptionStatus;
  readonly event: SubscriptionEvent['type'];
}

export function transition(
  from: SubscriptionStatus,
  event: SubscriptionEvent,
): Result<SubscriptionStatus, InvalidTransition> {
  return todo('1.1', 'transition', from, event);
}
