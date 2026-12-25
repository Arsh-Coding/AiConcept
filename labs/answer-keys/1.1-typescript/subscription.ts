/** Reference solution for lab 1.1, exercise 3. */
import { assertNever } from './never.ts';
import { err, ok, type Result } from './result.ts';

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

type TransitionResult = Result<SubscriptionStatus, InvalidTransition>;

const to = (status: SubscriptionStatus): TransitionResult => ok(status);

export function transition(from: SubscriptionStatus, event: SubscriptionEvent): TransitionResult {
  const invalid: TransitionResult = err({ code: 'invalid_transition', from, event: event.type });

  switch (from) {
    case 'trialing':
      switch (event.type) {
        case 'trial_ended':
          return to(event.hasPaymentMethod ? 'active' : 'canceled');
        case 'payment_succeeded':
          return to('active');
        case 'canceled':
          return to('canceled');
        case 'payment_failed':
        case 'retries_exhausted':
          return invalid;
        default:
          return assertNever(event);
      }
    case 'active':
      switch (event.type) {
        case 'payment_succeeded':
          return to('active');
        case 'payment_failed':
          return to('past_due');
        case 'canceled':
          return to('canceled');
        case 'trial_ended':
        case 'retries_exhausted':
          return invalid;
        default:
          return assertNever(event);
      }
    case 'past_due':
      switch (event.type) {
        case 'payment_succeeded':
          return to('active');
        case 'payment_failed':
          return to('past_due');
        case 'retries_exhausted':
        case 'canceled':
          return to('canceled');
        case 'trial_ended':
          return invalid;
        default:
          return assertNever(event);
      }
    case 'canceled':
      return invalid;
    default:
      return assertNever(from);
  }
}
