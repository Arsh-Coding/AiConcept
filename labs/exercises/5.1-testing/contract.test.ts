import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { checkCompatibility, verifyConsumer, verifyProducer } from '#impl/5.1-testing/contract.ts';
import {
  orderCancelledV1,
  orderConfirmedV1,
  orderPlacedV1,
  paymentFailedV1,
  SHOP_CONTRACTS,
  UNKNOWN_FIELD,
  UNKNOWN_VALUE,
  type EventContract,
} from './events.ts';

const ORDER_ID = '7f9c2e1a-3b4d-4c5e-8f60-718293a4b5c6';

function envelope(contract: EventContract, data: unknown, overrides: Record<string, unknown> = {}) {
  return {
    id: '0b1c7a8e-4d2f-4f6a-9c3e-1a2b3c4d5e6f',
    type: contract.type,
    occurredAt: '2030-01-15T09:00:00.000Z',
    version: contract.version,
    orderId: ORDER_ID,
    correlationId: 'req-7Hq2mK9p',
    causationId: '5e6f7a8b-9c0d-4e1f-a2b3-c4d5e6f7a8b9',
    data,
    ...overrides,
  };
}

function firstExample(contract: EventContract): Record<string, unknown> {
  const [example] = contract.examples;
  return { ...(example as Record<string, unknown>) };
}

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const item of Object.values(value)) deepFreeze(item);
    Object.freeze(value);
  }
  return value;
}

describe('3. verifyProducer', () => {
  it('accepts valid messages for every contract', () => {
    const messages = SHOP_CONTRACTS.flatMap((contract) =>
      contract.examples.map((data) => envelope(contract, data)),
    );
    expect(verifyProducer(SHOP_CONTRACTS, messages)).toEqual({
      ok: true,
      checked: messages.length,
      problems: [],
    });
  });

  it('reports a bad data field with its path from the message root', () => {
    const bad = envelope(orderConfirmedV1, { ...firstExample(orderConfirmedV1), totalMinor: 39.98 });
    const report = verifyProducer(SHOP_CONTRACTS, [
      envelope(orderConfirmedV1, firstExample(orderConfirmedV1)),
      bad,
    ]);
    expect(report.ok).toBe(false);
    expect(report.problems).toEqual([
      {
        index: 1,
        messageId: '0b1c7a8e-4d2f-4f6a-9c3e-1a2b3c4d5e6f',
        type: 'order.confirmed',
        path: 'data.totalMinor',
        message: expect.any(String) as unknown,
      },
    ]);
  });

  it('joins nested paths with dots, array indexes included', () => {
    const data = firstExample(orderPlacedV1);
    const items = [
      { productId: '7d8e9f00-1a2b-4c3d-8e4f-5a6b7c8d9e0f', sku: 'tee-m', quantity: 0, unitPriceMinor: 1999 },
    ];
    const report = verifyProducer(SHOP_CONTRACTS, [envelope(orderPlacedV1, { ...data, items })]);
    expect(report.problems.map((problem) => problem.path)).toEqual([
      'data.items.0.sku',
      'data.items.0.quantity',
    ]);
  });

  it('reports envelope problems first, then data problems, without stopping at the first', () => {
    const message = envelope(
      paymentFailedV1,
      { paymentId: 'not-a-uuid', reason: 'card_declined' },
      { id: undefined, occurredAt: 'yesterday' },
    );
    const report = verifyProducer(SHOP_CONTRACTS, [message]);
    expect(report.problems.map(({ path, messageId, type }) => ({ path, messageId, type }))).toEqual([
      { path: 'id', messageId: null, type: 'payment.failed' },
      { path: 'occurredAt', messageId: null, type: 'payment.failed' },
      { path: 'data.paymentId', messageId: null, type: 'payment.failed' },
    ]);
  });

  it('reports a type and version without a contract', () => {
    const report = verifyProducer(SHOP_CONTRACTS, [
      envelope(orderConfirmedV1, firstExample(orderConfirmedV1), { version: 2 }),
      envelope(orderConfirmedV1, {}, { type: 'order.shipped' }),
    ]);
    expect(report.problems).toHaveLength(2);
    expect(report.problems[0]).toMatchObject({ index: 0, path: 'type', type: 'order.confirmed' });
    expect(report.problems[0]?.message).toMatch(/order\.confirmed.*2/);
    expect(report.problems[1]).toMatchObject({ index: 1, path: 'type', type: 'order.shipped' });
    expect(report.problems[1]?.message).toContain('order.shipped');
  });

  it('reports a message that is not an object at the root, and skips the data check', () => {
    const report = verifyProducer(SHOP_CONTRACTS, ['{"type":"order.confirmed"}', null]);
    expect(report.problems).toEqual([
      { index: 0, messageId: null, type: null, path: '', message: expect.any(String) as unknown },
      { index: 1, messageId: null, type: null, path: '', message: expect.any(String) as unknown },
    ]);
  });

  it('checks every message in order', () => {
    const good = envelope(orderConfirmedV1, firstExample(orderConfirmedV1));
    const badEmail = envelope(orderConfirmedV1, { ...firstExample(orderConfirmedV1), customerEmail: 'ada' });
    const badReason = envelope(orderCancelledV1, {
      ...firstExample(orderCancelledV1),
      cancellationReason: 'bored',
    });
    const report = verifyProducer(SHOP_CONTRACTS, [good, badEmail, good, badReason]);
    expect(report.checked).toBe(4);
    expect(report.problems.map(({ index, path }) => [index, path])).toEqual([
      [1, 'data.customerEmail'],
      [3, 'data.cancellationReason'],
    ]);
  });

  it('accepts an empty list', () => {
    expect(verifyProducer(SHOP_CONTRACTS, [])).toEqual({ ok: true, checked: 0, problems: [] });
  });
});

/** The notifications consumer of order.confirmed: reads only the fields it needs. */
const tolerantReader = z.object({ customerEmail: z.email(), totalMinor: z.int() });
const strictReader = z.strictObject({
  customerId: z.uuid(),
  customerEmail: z.email(),
  totalMinor: z.int(),
  currency: z.literal('USD'),
  orderVersion: z.int(),
});

/** order.confirmed after an additive change: an optional gift message. */
const orderConfirmedWithGift: EventContract = {
  ...orderConfirmedV1,
  data: (orderConfirmedV1.data as z.ZodObject).extend({ giftMessage: z.string().max(200).optional() }),
  examples: [
    ...orderConfirmedV1.examples,
    { ...firstExample(orderConfirmedV1), giftMessage: 'Happy birthday!' },
  ],
};

describe('3. verifyConsumer', () => {
  it('passes a tolerant consumer, calling it twice per example', async () => {
    const handle = vi.fn((data: unknown) => {
      tolerantReader.parse(data);
    });
    await expect(verifyConsumer(orderCancelledV1, () => undefined)).resolves.toEqual({
      ok: true,
      failures: [],
    });
    await expect(verifyConsumer(orderConfirmedWithGift, handle)).resolves.toEqual({ ok: true, failures: [] });
    expect(handle).toHaveBeenCalledTimes(4);
  });

  it('fails a strict consumer on the unknown field, for every example', async () => {
    const report = await verifyConsumer(orderConfirmedV1, (data) => {
      strictReader.parse(data);
    });
    expect(report.ok).toBe(false);
    expect(report.failures).toEqual([
      {
        example: 0,
        variant: 'with-unknown-fields',
        error: expect.stringContaining(UNKNOWN_FIELD) as unknown,
      },
    ]);
  });

  it('adds the unknown field to every object, nested ones and those in arrays included', async () => {
    const received: unknown[] = [];
    await verifyConsumer(orderPlacedV1, (data) => {
      received.push(data);
    });
    expect(received).toHaveLength(4);
    const [asIs, withUnknown] = received;
    expect(asIs).toEqual(orderPlacedV1.examples[0]);
    expect(withUnknown).toEqual({
      ...firstExample(orderPlacedV1),
      [UNKNOWN_FIELD]: UNKNOWN_VALUE,
      items: [
        {
          productId: '7d8e9f00-1a2b-4c3d-8e4f-5a6b7c8d9e0f',
          sku: 'TEE-M',
          quantity: 2,
          unitPriceMinor: 1999,
          [UNKNOWN_FIELD]: UNKNOWN_VALUE,
        },
      ],
    });
  });

  it('fails a consumer that requires a field the contract makes optional, on the example without it', async () => {
    const needsGift = z.object({ giftMessage: z.string() });
    const report = await verifyConsumer(orderConfirmedWithGift, (data) => {
      needsGift.parse(data);
    });
    expect(report.failures.map(({ example, variant }) => ({ example, variant }))).toEqual([
      { example: 0, variant: 'as-is' },
      { example: 0, variant: 'with-unknown-fields' },
    ]);
  });

  it('records rejections and non-Error throws with their message', async () => {
    let calls = 0;
    const notAnError: unknown = 'template missing';
    const report = await verifyConsumer(orderCancelledV1, async () => {
      calls += 1;
      await Promise.resolve();
      if (calls === 2) throw new Error('mail server down');
      if (calls === 3) throw notAnError;
    });
    expect(report.failures).toEqual([
      { example: 0, variant: 'with-unknown-fields', error: 'mail server down' },
      { example: 1, variant: 'as-is', error: 'template missing' },
    ]);
  });

  it('gives every call its own copy, so a handler that mutates its input changes nothing', async () => {
    // Only the examples are frozen: writing to them throws, so a handler given the originals fails.
    const frozen: EventContract = {
      ...orderPlacedV1,
      examples: deepFreeze(structuredClone(orderPlacedV1.examples)),
    };
    const before = structuredClone(frozen.examples);
    const report = await verifyConsumer(frozen, (data) => {
      const record = data as { items: { quantity: number }[]; totalMinor?: number };
      delete record.totalMinor;
      for (const item of record.items) item.quantity = 0;
    });
    expect(report).toEqual({ ok: true, failures: [] });
    expect(frozen.examples).toEqual(before);
  });

  it('calls the handler one at a time, in example order, as-is first', async () => {
    const order: string[] = [];
    let running = 0;
    let overlapped = false;
    await verifyConsumer(orderCancelledV1, async (data) => {
      running += 1;
      if (running > 1) overlapped = true;
      await new Promise((resolve) => setImmediate(resolve));
      const record = data as Record<string, unknown>;
      order.push(`${String(record['cancellationReason'])}:${UNKNOWN_FIELD in record ? 'unknown' : 'as-is'}`);
      running -= 1;
    });
    expect(overlapped).toBe(false);
    expect(order).toEqual([
      'payment_declined:as-is',
      'payment_declined:unknown',
      'customer_cancelled:as-is',
      'customer_cancelled:unknown',
    ]);
  });
});

function variant(base: EventContract, data: z.ZodType, examples: readonly unknown[]): EventContract {
  return { ...base, data, examples };
}

const confirmedFields = (orderConfirmedV1.data as z.ZodObject).shape;

describe('3. checkCompatibility', () => {
  it('finds no breaks between a contract and itself', () => {
    expect(checkCompatibility(orderConfirmedV1, orderConfirmedV1)).toEqual({ compatible: true, breaks: [] });
  });

  it('accepts an added optional field in both directions', () => {
    expect(checkCompatibility(orderConfirmedV1, orderConfirmedWithGift)).toEqual({
      compatible: true,
      breaks: [],
    });
  });

  it('reports a new required field as a backward break', () => {
    const next = variant(orderConfirmedV1, z.object({ ...confirmedFields, loyaltyPoints: z.int() }), [
      { ...firstExample(orderConfirmedV1), loyaltyPoints: 40 },
    ]);
    expect(checkCompatibility(orderConfirmedV1, next)).toEqual({
      compatible: false,
      breaks: [
        { direction: 'backward', example: 0, path: 'loyaltyPoints', message: expect.any(String) as unknown },
      ],
    });
  });

  it('reports a removed required field as a forward break', () => {
    const { customerEmail: _removed, ...rest } = confirmedFields;
    const { customerEmail: _gone, ...example } = firstExample(orderConfirmedV1);
    const next = variant(orderConfirmedV1, z.object(rest), [example]);
    expect(checkCompatibility(orderConfirmedV1, next).breaks).toEqual([
      { direction: 'forward', example: 0, path: 'customerEmail', message: expect.any(String) as unknown },
    ]);
  });

  it('reports a changed type in both directions, backward first', () => {
    const next = variant(orderConfirmedV1, z.object({ ...confirmedFields, totalMinor: z.string() }), [
      { ...firstExample(orderConfirmedV1), totalMinor: '39.98' },
    ]);
    expect(
      checkCompatibility(orderConfirmedV1, next).breaks.map(({ direction, path }) => [direction, path]),
    ).toEqual([
      ['backward', 'totalMinor'],
      ['forward', 'totalMinor'],
    ]);
  });

  it('reports a renamed field in both directions', () => {
    const { totalMinor: _old, ...rest } = confirmedFields;
    const { totalMinor, ...example } = firstExample(orderConfirmedV1);
    const next = variant(orderConfirmedV1, z.object({ ...rest, amountMinor: z.int() }), [
      { ...example, amountMinor: totalMinor },
    ]);
    expect(
      checkCompatibility(orderConfirmedV1, next).breaks.map(({ direction, path }) => [direction, path]),
    ).toEqual([
      ['backward', 'amountMinor'],
      ['forward', 'totalMinor'],
    ]);
  });

  it('reports a widened enum as a forward break, only for the example that uses the new value', () => {
    const next = variant(
      orderConfirmedV1,
      z.object({ ...confirmedFields, currency: z.enum(['USD', 'EUR']) }),
      [firstExample(orderConfirmedV1), { ...firstExample(orderConfirmedV1), currency: 'EUR' }],
    );
    expect(checkCompatibility(orderConfirmedV1, next).breaks).toEqual([
      { direction: 'forward', example: 1, path: 'currency', message: expect.any(String) as unknown },
    ]);
  });

  it('reports a narrowed enum as a backward break for old examples with the removed value', () => {
    const fields = (orderCancelledV1.data as z.ZodObject).shape;
    const next = variant(
      orderCancelledV1,
      z.object({ ...fields, cancellationReason: z.enum(['payment_declined', 'payment_timeout']) }),
      [orderCancelledV1.examples[0]],
    );
    expect(checkCompatibility(orderCancelledV1, next).breaks).toEqual([
      {
        direction: 'backward',
        example: 1,
        path: 'cancellationReason',
        message: expect.any(String) as unknown,
      },
    ]);
  });

  it('shows that a strict old reader breaks forward on any added field, at the root', () => {
    const strictOld = variant(orderConfirmedV1, strictReader, orderConfirmedV1.examples);
    const next = variant(
      orderConfirmedWithGift,
      orderConfirmedWithGift.data,
      orderConfirmedWithGift.examples,
    );
    expect(checkCompatibility(strictOld, next).breaks).toEqual([
      {
        direction: 'forward',
        example: 1,
        path: '',
        message: expect.stringContaining('giftMessage') as unknown,
      },
    ]);
  });

  it('refuses to compare different event types', () => {
    let thrown: unknown;
    try {
      checkCompatibility(orderConfirmedV1, orderCancelledV1);
    } catch (error) {
      // A stub's "Not implemented yet" must fail this test, not pass it.
      if (error instanceof Error && error.message.startsWith('Not implemented yet')) throw error;
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(TypeError);
  });
});
