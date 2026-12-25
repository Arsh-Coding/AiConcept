/**
 * Provided code (not an exercise): the event envelope from the e-commerce spec and the publisher
 * interface the relay uses. Don't change it.
 */
import { z } from 'zod';

/** Every message body is one of these, as JSON (the same envelope as lab 4.4). */
export const eventEnvelopeSchema = z.object({
  id: z.uuid(),
  type: z.string().min(1),
  occurredAt: z.iso.datetime(),
  version: z.literal(1),
  orderId: z.uuid(),
  /** The request ID of the HTTP request that started the flow: joins logs across processes. */
  correlationId: z.string().min(1).max(128),
  /** The ID of the request, event or command that directly caused this one. */
  causationId: z.string().min(1).max(128),
  data: z.record(z.string(), z.unknown()),
});

export type EventEnvelope = z.infer<typeof eventEnvelopeSchema>;

/** `data` of `order.placed`. */
export const orderPlacedDataSchema = z.object({
  customerId: z.uuid(),
  items: z
    .array(
      z.object({
        productId: z.uuid(),
        sku: z.string().min(1),
        quantity: z.int().positive(),
        unitPriceMinor: z.int().nonnegative(),
      }),
    )
    .min(1),
  totalMinor: z.int().nonnegative(),
  currency: z.literal('USD'),
});

/** What the relay publishes through. In the project, it's your lab 4.4 confirm-channel publisher. */
export interface Publisher {
  /** Resolves once the broker confirmed the message; rejects when the broker didn't take it. */
  publish(event: EventEnvelope): Promise<void>;
}
