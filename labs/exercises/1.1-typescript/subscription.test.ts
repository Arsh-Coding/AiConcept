import { describe, expect, it } from 'vitest';
import {
  transition,
  type SubscriptionEvent,
  type SubscriptionStatus,
} from '#impl/1.1-typescript/subscription.ts';

const statuses: SubscriptionStatus[] = ['trialing', 'active', 'past_due', 'canceled'];
const events: SubscriptionEvent[] = [
  { type: 'trial_ended', hasPaymentMethod: true },
  { type: 'trial_ended', hasPaymentMethod: false },
  { type: 'payment_succeeded' },
  { type: 'payment_failed' },
  { type: 'retries_exhausted' },
  { type: 'canceled' },
];

const describeEvent = (event: SubscriptionEvent) =>
  event.type === 'trial_ended'
    ? `trial_ended (hasPaymentMethod: ${String(event.hasPaymentMethod)})`
    : event.type;

// Every allowed transition. Any combination not listed here must be rejected.
const allowed: Record<string, SubscriptionStatus> = {
  'trialing + trial_ended (hasPaymentMethod: true)': 'active',
  'trialing + trial_ended (hasPaymentMethod: false)': 'canceled',
  'trialing + payment_succeeded': 'active',
  'trialing + canceled': 'canceled',
  'active + payment_succeeded': 'active',
  'active + payment_failed': 'past_due',
  'active + canceled': 'canceled',
  'past_due + payment_succeeded': 'active',
  'past_due + payment_failed': 'past_due',
  'past_due + retries_exhausted': 'canceled',
  'past_due + canceled': 'canceled',
};

const cases = statuses.flatMap((from) =>
  events.map((event) => ({ from, event, name: `${from} + ${describeEvent(event)}` })),
);

describe('transition', () => {
  it.each(cases.filter(({ name }) => name in allowed))('allows $name', ({ from, event, name }) => {
    expect(transition(from, event)).toEqual({ ok: true, value: allowed[name] });
  });

  it.each(cases.filter(({ name }) => !(name in allowed)))('rejects $name', ({ from, event }) => {
    expect(transition(from, event)).toEqual({
      ok: false,
      error: { code: 'invalid_transition', from, event: event.type },
    });
  });
});
