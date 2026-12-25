# Stripe webhook fixtures

Example events for your 1.11 tests. They're trimmed to the fields a billing integration usually reads; real events have many more.

| File                                                                                   | Event type                             |
| -------------------------------------------------------------------------------------- | -------------------------------------- |
| [checkout.session.completed.json](checkout.session.completed.json)                     | `checkout.session.completed`           |
| [customer.subscription.updated.json](customer.subscription.updated.json)               | `customer.subscription.updated`        |
| [customer.subscription.deleted.json](customer.subscription.deleted.json)               | `customer.subscription.deleted`        |
| [customer.subscription.trial_will_end.json](customer.subscription.trial_will_end.json) | `customer.subscription.trial_will_end` |
| [invoice.paid.json](invoice.paid.json)                                                 | `invoice.paid`                         |
| [invoice.payment_failed.json](invoice.payment_failed.json)                             | `invoice.payment_failed`               |

## Using them in tests

1. Copy the files into your project (for example `tests/fixtures/stripe/`).
2. Load one and replace the placeholders: `{{ORG_ID}}` with a real org ID from your test, and `{{EVENT_ID}}` with a unique ID per delivery you simulate (reuse the same ID to simulate a duplicate delivery).
3. Sign the exact string you'll send with stripe-node's test helper and the test secret from `tests/helpers/env.ts`:

   ```ts
   import Stripe from 'stripe';
   import { TEST_WEBHOOK_SECRET } from '#tests/helpers/env.ts';

   const payload = JSON.stringify(event);
   const signature = Stripe.webhooks.generateTestHeaderString({ payload, secret: TEST_WEBHOOK_SECRET });

   await app.http
     .post('/webhooks/stripe')
     .set('Content-Type', 'application/json')
     .set('Stripe-Signature', signature)
     .send(payload); // a string, so the bytes you signed are the bytes the server receives
   ```

4. Your billing job re-fetches the current object through your `BillingProvider`, so in tests the fake provider decides what "current" means. That's how you test out-of-order delivery: send `customer.subscription.updated` first, and the job still applies the provider's current state.

## API versions

Event shapes depend on your account's API version. In recent versions the billing period lives on subscription items (`items.data[].current_period_end`) and an invoice's subscription is under `parent.subscription_details.subscription`; these fixtures use that shape. Compare with a real event from `stripe listen` and adjust the fixtures if your version differs.
