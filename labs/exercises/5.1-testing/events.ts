/**
 * Provided code (not an exercise): the message envelope and four event contracts of the shop, in
 * the shape `packages/contracts` takes in checkpoint 4.8. Don't change it.
 *
 * A contract is an event type, a version, a Zod schema for the envelope's `data`, and examples:
 * realistic `data` payloads that both sides test against. The producer proves it only sends
 * messages that validate; each consumer proves it handles every example, including fields it has
 * never seen.
 */
import { z } from 'zod';

export interface EventContract {
  /** The envelope's `type`, also the routing key on `shop.events`. */
  readonly type: string;
  /** The envelope's `version`. A breaking change publishes a new version side by side. */
  readonly version: number;
  /** Validates the envelope's `data`. */
  readonly data: z.ZodType;
  /** Example `data` payloads, valid against `data`. */
  readonly examples: readonly unknown[];
}

/** Every message body, as in the e-commerce spec (with `version` open for new versions). */
export const envelopeSchema = z.object({
  id: z.uuid(),
  type: z.string().min(1),
  occurredAt: z.iso.datetime(),
  version: z.int().positive(),
  orderId: z.uuid(),
  correlationId: z.string().min(1).max(128),
  causationId: z.string().min(1).max(128),
  data: z.record(z.string(), z.unknown()),
});

/** verifyConsumer adds this field, with UNKNOWN_VALUE, to every object in an example. */
export const UNKNOWN_FIELD = 'addedByContractTest';
export const UNKNOWN_VALUE = 'a field this consumer has never seen';

const uuid = z.uuid();
const amount = z.int().nonnegative();

export const orderPlacedV1: EventContract = {
  type: 'order.placed',
  version: 1,
  data: z.object({
    customerId: uuid,
    items: z
      .array(
        z.object({
          productId: uuid,
          sku: z.string().regex(/^[A-Z0-9-]{3,40}$/),
          quantity: z.int().min(1).max(99),
          unitPriceMinor: amount,
        }),
      )
      .min(1),
    totalMinor: amount,
    currency: z.literal('USD'),
  }),
  examples: [
    {
      customerId: '3c4d5e6f-7a8b-4c9d-8e0f-1a2b3c4d5e6f',
      items: [
        {
          productId: '7d8e9f00-1a2b-4c3d-8e4f-5a6b7c8d9e0f',
          sku: 'TEE-M',
          quantity: 2,
          unitPriceMinor: 1999,
        },
      ],
      totalMinor: 3998,
      currency: 'USD',
    },
    {
      customerId: '3c4d5e6f-7a8b-4c9d-8e0f-1a2b3c4d5e6f',
      items: [
        {
          productId: '7d8e9f00-1a2b-4c3d-8e4f-5a6b7c8d9e0f',
          sku: 'TEE-M',
          quantity: 1,
          unitPriceMinor: 1999,
        },
        { productId: '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d', sku: 'MUG-01', quantity: 3, unitPriceMinor: 0 },
      ],
      totalMinor: 1999,
      currency: 'USD',
    },
  ],
};

export const orderConfirmedV1: EventContract = {
  type: 'order.confirmed',
  version: 1,
  data: z.object({
    customerId: uuid,
    customerEmail: z.email(),
    totalMinor: amount,
    currency: z.literal('USD'),
    orderVersion: z.int().positive(),
  }),
  examples: [
    {
      customerId: '3c4d5e6f-7a8b-4c9d-8e0f-1a2b3c4d5e6f',
      customerEmail: 'ada@example.com',
      totalMinor: 3998,
      currency: 'USD',
      orderVersion: 4,
    },
  ],
};

export const orderCancelledV1: EventContract = {
  type: 'order.cancelled',
  version: 1,
  data: z.object({
    customerId: uuid,
    customerEmail: z.email(),
    cancellationReason: z.enum(['payment_declined', 'payment_timeout', 'customer_cancelled']),
    orderVersion: z.int().positive(),
  }),
  examples: [
    {
      customerId: '3c4d5e6f-7a8b-4c9d-8e0f-1a2b3c4d5e6f',
      customerEmail: 'ada@example.com',
      cancellationReason: 'payment_declined',
      orderVersion: 4,
    },
    {
      customerId: '3c4d5e6f-7a8b-4c9d-8e0f-1a2b3c4d5e6f',
      customerEmail: 'ada@example.com',
      cancellationReason: 'customer_cancelled',
      orderVersion: 3,
    },
  ],
};

export const paymentFailedV1: EventContract = {
  type: 'payment.failed',
  version: 1,
  data: z.object({
    paymentId: uuid,
    reason: z.enum(['card_declined', 'provider_error', 'timeout']),
  }),
  examples: [
    { paymentId: '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d', reason: 'card_declined' },
    { paymentId: '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d', reason: 'timeout' },
  ],
};

export const SHOP_CONTRACTS: readonly EventContract[] = [
  orderPlacedV1,
  orderConfirmedV1,
  orderCancelledV1,
  paymentFailedV1,
];
