import { describe, expect, it } from 'vitest';
import { createOrchestrator } from '#impl/4.6-saga/saga.ts';
import { CrashError, createClock, createFakeBus, createMemoryRepository, sequentialIds } from './fakes.ts';
import type { OrderEvent, PlacedOrder, SagaDeps, SagaOptions } from './model.ts';

const ORDER: PlacedOrder = {
  orderId: 'o-1',
  items: [{ sku: 'TEE-M', quantity: 2 }],
  amountMinor: 3998,
  currency: 'USD',
  cardToken: 'tok_approve',
};
const MINUTE = 60_000;

function setup(options: Partial<SagaOptions> = {}) {
  const repository = createMemoryRepository();
  const bus = createFakeBus();
  const clock = createClock();
  const alerts: string[] = [];
  const deps: SagaDeps = {
    repository,
    bus,
    clock: clock.now,
    newId: sequentialIds(),
    alert: (orderId) => alerts.push(orderId),
    options: { stuckAfterMs: 10 * MINUTE, paymentDeadlineMs: MINUTE, compensationMaxAttempts: 5, ...options },
  };
  return { repository, bus, clock, alerts, deps, saga: createOrchestrator(deps) };
}

const key = (step: string) => `order:o-1:${step}`;
const at = (clock: { now: () => Date }, plusMs = 0) => new Date(clock.now().getTime() + plusMs).toISOString();
const reserved: OrderEvent = { type: 'inventory.reserved' };
const declined: OrderEvent = { type: 'payment.failed', reason: 'card_declined' };

/** Rethrows a stub's "Not implemented yet" error; returns any other rejection. */
async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('Not implemented yet')) throw error;
    return error;
  }
  throw new Error('Expected the promise to reject, but it resolved');
}

describe('2. saga orchestrator', () => {
  it('runs the happy path one command at a time and records each step', async () => {
    const { saga, bus, clock, repository } = setup();
    const started = await saga.start(ORDER);
    expect(started).toMatchObject({
      version: 1,
      state: { status: 'pending' },
      deadlineAt: at(clock, 10 * MINUTE),
    });
    expect(bus.sent).toEqual([
      {
        id: 'msg-1',
        type: 'inventory.reserve',
        orderId: 'o-1',
        data: { items: ORDER.items, idempotencyKey: key('reserve') },
      },
    ]);

    clock.advance(1_000);
    const afterReserve = await saga.handle('o-1', reserved);
    expect(afterReserve).toMatchObject({ version: 2, deadlineAt: at(clock, MINUTE) });
    expect(bus.sent.at(-1)).toEqual({
      id: 'msg-2',
      type: 'payments.authorize',
      orderId: 'o-1',
      data: {
        amountMinor: 3998,
        currency: 'USD',
        cardToken: 'tok_approve',
        idempotencyKey: key('authorize'),
      },
    });

    clock.advance(1_000);
    await saga.handle('o-1', { type: 'payment.authorized' });
    expect(bus.sent.at(-1)).toMatchObject({
      type: 'payments.capture',
      data: { idempotencyKey: key('capture') },
    });

    clock.advance(1_000);
    const confirmed = await saga.handle('o-1', { type: 'payment.captured' });
    expect(bus.sent.slice(-2)).toEqual([
      { id: 'msg-4', type: 'inventory.commit', orderId: 'o-1', data: { idempotencyKey: key('commit') } },
      { id: 'msg-5', type: 'order.confirmed', orderId: 'o-1', data: {} },
    ]);
    expect(confirmed).toMatchObject({ version: 4, deadlineAt: null, state: { status: 'confirmed' } });
    expect(confirmed?.history).toEqual([
      { status: 'pending', at: '2030-01-15T09:00:00.000Z' },
      { status: 'stock_reserved', at: '2030-01-15T09:00:01.000Z' },
      { status: 'payment_authorized', at: '2030-01-15T09:00:02.000Z' },
      { status: 'confirmed', at: '2030-01-15T09:00:03.000Z' },
    ]);
    expect(repository.peek('o-1')).toEqual(confirmed);
    expect(repository.queued.every((entry) => entry.sent)).toBe(true);
  });

  it('starts an order once', async () => {
    const { saga, bus } = setup();
    await saga.start(ORDER);
    const again = await saga.start(ORDER);
    expect(again.version).toBe(1);
    expect(bus.ofType('inventory.reserve')).toHaveLength(1);
  });

  it('rejects an order without stock and never asks for a payment', async () => {
    const { saga, bus } = setup();
    await saga.start(ORDER);
    const rejected = await saga.handle('o-1', { type: 'inventory.reservation_failed' });
    expect(rejected).toMatchObject({ state: { status: 'rejected' }, deadlineAt: null });
    expect(bus.sent.map((message) => message.type)).toEqual(['inventory.reserve', 'order.rejected']);
  });

  it('releases the stock after a declined payment, then reports the order cancelled', async () => {
    const { saga, bus, clock } = setup();
    await saga.start(ORDER);
    await saga.handle('o-1', reserved);
    const cancelling = await saga.handle('o-1', declined);
    expect(cancelling).toMatchObject({
      state: { status: 'cancelling', cancellationReason: 'payment_declined', stockRelease: 'requested' },
      compensationAttempts: 1,
      deadlineAt: at(clock, 10 * MINUTE),
    });
    expect(bus.sent.at(-1)).toMatchObject({
      type: 'inventory.release',
      data: { idempotencyKey: key('release') },
    });

    const cancelled = await saga.handle('o-1', { type: 'inventory.released' });
    expect(bus.sent.at(-1)).toMatchObject({
      type: 'order.cancelled',
      data: { cancellationReason: 'payment_declined' },
    });
    expect(cancelled?.history.map((entry) => entry.status)).toEqual([
      'pending',
      'stock_reserved',
      'cancelling',
      'cancelled',
    ]);
    expect(cancelled?.deadlineAt).toBeNull();
  });

  it('voids and releases after a failed capture, and waits for both confirmations', async () => {
    const { saga, bus } = setup();
    await saga.start(ORDER);
    await saga.handle('o-1', reserved);
    await saga.handle('o-1', { type: 'payment.authorized' });
    await saga.handle('o-1', { type: 'payment.failed', reason: 'provider_error' });
    expect(bus.sent.slice(-2).map((message) => message.type)).toEqual(['payments.void', 'inventory.release']);
    expect(bus.ofType('payments.void')[0]?.data).toEqual({ idempotencyKey: key('void') });

    const half = await saga.handle('o-1', { type: 'payment.voided' });
    expect(half?.state.status).toBe('cancelling');
    const done = await saga.handle('o-1', { type: 'inventory.released' });
    expect(done?.state).toMatchObject({ status: 'cancelled', cancellationReason: 'payment_timeout' });
    expect(bus.ofType('order.cancelled')).toHaveLength(1);
  });

  it('changes nothing for a duplicate event', async () => {
    const { saga, bus } = setup();
    await saga.start(ORDER);
    await saga.handle('o-1', reserved);
    const again = await saga.handle('o-1', reserved);
    expect(again?.version).toBe(2);
    expect(bus.sent).toHaveLength(2);
  });

  it('voids a payment that was authorized after the customer cancelled', async () => {
    const { saga, bus } = setup();
    await saga.start(ORDER);
    await saga.handle('o-1', reserved);
    await saga.handle('o-1', { type: 'cancel.requested' });
    expect(bus.sent.at(-1)?.type).toBe('inventory.release');

    await saga.handle('o-1', { type: 'payment.authorized' }); // it was already on its way
    expect(bus.sent.at(-1)).toMatchObject({ type: 'payments.void', data: { idempotencyKey: key('void') } });
    expect((await saga.handle('o-1', { type: 'inventory.released' }))?.state.status).toBe('cancelling');
    const cancelled = await saga.handle('o-1', { type: 'payment.voided' });
    expect(cancelled?.state).toMatchObject({ status: 'cancelled', cancellationReason: 'customer_cancelled' });
  });

  it('ignores events for an order it does not know', async () => {
    const { saga, bus } = setup();
    expect(await saga.handle('o-unknown', reserved)).toBeUndefined();
    expect(bus.sent).toEqual([]);
  });

  it('sends the saved command after a crash between the save and the send', async () => {
    const { saga, bus, deps, repository } = setup();
    await saga.start(ORDER);
    bus.crashBeforeSend();
    const error = await rejection(saga.handle('o-1', reserved));
    expect(error).toBeInstanceOf(CrashError);
    expect(repository.peek('o-1')?.state.status, 'the step was saved').toBe('stock_reserved');
    const queued = repository.queued.filter((entry) => !entry.sent).map((entry) => entry.message);
    expect(queued.map((message) => message.type)).toEqual(['payments.authorize']);

    const broker = createFakeBus();
    const restarted = createOrchestrator({ ...deps, bus: broker });
    await restarted.resume();
    expect(broker.sent).toEqual(queued);
    await restarted.handle('o-1', reserved); // RabbitMQ redelivers the event the crash didn't ack
    expect(broker.sent).toHaveLength(1);
    await restarted.handle('o-1', { type: 'payment.authorized' });
    expect(broker.sent.map((message) => message.type)).toEqual(['payments.authorize', 'payments.capture']);
  });

  it('resends only the messages the crash interrupted', async () => {
    const { saga, bus, deps } = setup();
    await saga.start(ORDER);
    await saga.handle('o-1', reserved);
    await saga.handle('o-1', { type: 'payment.authorized' });
    bus.crashBeforeSend(2); // the void goes out, the process dies before the release
    await rejection(saga.handle('o-1', declined));
    expect(bus.sent.at(-1)?.type).toBe('payments.void');

    const broker = createFakeBus();
    await createOrchestrator({ ...deps, bus: broker }).resume();
    expect(broker.sent.map((message) => message.type)).toEqual(['inventory.release']);
  });

  it('sends a message again with the same ID when the crash came right after the broker took it', async () => {
    const { saga, bus, deps } = setup();
    await saga.start(ORDER);
    bus.crashAfterSend();
    await rejection(saga.handle('o-1', reserved));
    await createOrchestrator(deps).resume(); // same broker, new process
    const authorizations = bus.ofType('payments.authorize');
    expect(authorizations).toHaveLength(2);
    expect(authorizations[1]?.id, 'consumers drop the second copy by its ID').toBe(authorizations[0]?.id);
  });

  it('asks again with the same idempotency key when a step gets no answer for SAGA_STUCK_AFTER_MS', async () => {
    const { saga, bus, clock, repository } = setup();
    await saga.start(ORDER);
    clock.advance(10 * MINUTE - 1);
    await saga.sweep();
    expect(bus.sent).toHaveLength(1);

    clock.advance(1);
    await saga.sweep();
    const [first, second] = bus.ofType('inventory.reserve');
    expect(second?.id).not.toBe(first?.id);
    expect(second?.data).toEqual(first?.data);
    expect(repository.peek('o-1')).toMatchObject({
      state: { status: 'pending' },
      deadlineAt: at(clock, 10 * MINUTE),
    });
  });

  it('waits PAYMENT_DEADLINE_MS for the payment, then asks again with the same key', async () => {
    const { saga, bus, clock } = setup();
    await saga.start(ORDER);
    await saga.handle('o-1', reserved);
    clock.advance(MINUTE - 1);
    await saga.sweep();
    expect(bus.ofType('payments.authorize')).toHaveLength(1);
    clock.advance(1);
    await saga.sweep();
    const [first, second] = bus.ofType('payments.authorize');
    expect(second?.id).not.toBe(first?.id);
    expect(second?.data).toEqual(first?.data);
  });

  it('gets stuck after COMPENSATION_MAX_ATTEMPTS sends of a compensation, and alerts once', async () => {
    const { saga, bus, clock, alerts, repository } = setup({ compensationMaxAttempts: 3 });
    await saga.start(ORDER);
    await saga.handle('o-1', reserved);
    await saga.handle('o-1', declined);
    for (let sweep = 1; sweep <= 3; sweep += 1) {
      clock.advance(10 * MINUTE);
      await saga.sweep();
    }
    const releases = bus.ofType('inventory.release');
    expect(releases, 'one send and two resends').toHaveLength(3);
    expect(new Set(releases.map((message) => message.data['idempotencyKey']))).toEqual(
      new Set([key('release')]),
    );
    expect(repository.peek('o-1')).toMatchObject({
      state: { status: 'stuck', cancellationReason: 'payment_declined' },
      deadlineAt: null,
    });
    expect(alerts).toEqual(['o-1']);

    clock.advance(24 * 60 * MINUTE);
    await saga.sweep();
    expect(bus.ofType('inventory.release')).toHaveLength(3);
    expect(alerts).toHaveLength(1);
  });

  it('sends the compensations again on a human retry, and finishes when they are confirmed', async () => {
    const { saga, bus, clock } = setup({ compensationMaxAttempts: 1 });
    await saga.start(ORDER);
    await saga.handle('o-1', reserved);
    await saga.handle('o-1', declined);
    clock.advance(10 * MINUTE);
    await saga.sweep();
    expect((await saga.handle('o-1', { type: 'inventory.reserved' }))?.state.status).toBe('stuck');

    const retried = await saga.handle('o-1', { type: 'retry.requested' });
    expect(retried).toMatchObject({ state: { status: 'cancelling' }, compensationAttempts: 1 });
    expect(bus.ofType('inventory.release')).toHaveLength(2);
    const cancelled = await saga.handle('o-1', { type: 'inventory.released' });
    expect(cancelled?.history.map((entry) => entry.status).slice(-3)).toEqual([
      'stuck',
      'cancelling',
      'cancelled',
    ]);
  });

  it('counts two confirmations handled at the same moment by two workers', async () => {
    const { saga, bus, deps } = setup();
    await saga.start(ORDER);
    await saga.handle('o-1', reserved);
    await saga.handle('o-1', { type: 'payment.authorized' });
    await saga.handle('o-1', { type: 'cancel.requested' });

    const otherWorker = createOrchestrator(deps);
    await Promise.all([
      saga.handle('o-1', { type: 'inventory.released' }),
      otherWorker.handle('o-1', { type: 'payment.voided' }),
    ]);
    const record = await saga.handle('o-1', { type: 'payment.voided' }); // a late duplicate
    expect(record?.state).toMatchObject({ status: 'cancelled', stockRelease: 'done', paymentVoid: 'done' });
    expect(bus.ofType('order.cancelled')).toHaveLength(1);
  });

  it('never sweeps a finished saga', async () => {
    const { saga, bus, clock } = setup();
    await saga.start(ORDER);
    await saga.handle('o-1', reserved);
    await saga.handle('o-1', { type: 'payment.authorized' });
    await saga.handle('o-1', { type: 'payment.captured' });
    const sent = bus.sent.length;
    clock.advance(365 * 24 * 60 * MINUTE);
    await saga.sweep();
    expect(bus.sent).toHaveLength(sent);
  });
});
