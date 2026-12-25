/**
 * Provided code (not an exercise): runs one order through a saga against fake inventory and
 * payments participants, in the delivery order a scenario chooses. Don't change it.
 *
 * Your exercise 2 properties generate scenarios and check what comes out. The world works like
 * the shop's RabbitMQ setup:
 * - Each participant handles its commands in the order they were sent (one queue per
 *   participant, one consumer).
 * - Events to the saga can arrive in any order, and a delivered event can arrive again later
 *   (a redelivery after a lost ack).
 * - The customer may cancel at any point.
 * - Participants are idempotent: a repeated command answers like the first one did.
 *
 * Inventory: `reserve` holds the stock (or answers `inventory.reservation_failed` when the
 * scenario is out of stock, or the order's stock was already released); `release` frees it and
 * answers `inventory.released` (also when nothing was held); `commit` turns a reservation into a
 * sale and answers nothing.
 * Payments (FakePay behind the payments service): `authorize` holds the money or fails as the
 * scenario says; `capture` charges an authorization (or fails, leaving it authorized); `void`
 * releases an authorization, refunds a captured payment, and answers `payment.voided`.
 */
import type {
  OrderEventType,
  OrderSaga,
  PaymentFailureReason,
  SagaCommand,
  SagaInput,
  SagaState,
  SagaStep,
} from './order-saga.ts';

export interface Scenario {
  /** `out_of_stock` makes inventory answer `inventory.reservation_failed`. */
  readonly stock: 'available' | 'out_of_stock';
  /** What FakePay does with `payments.authorize`: `decline` is `card_declined`, `error` is `provider_error`. */
  readonly authorize: 'approve' | 'decline' | 'error';
  /** What FakePay does with `payments.capture`: `error` fails it with `provider_error`. */
  readonly capture: 'ok' | 'error';
  /**
   * The customer sends `POST /orders/:id/cancel` just before delivery number `cancelAt` (0 means
   * before the first delivery), or never (`null`). If everything was delivered earlier, the
   * cancel comes after the end, when the order is already final.
   */
  readonly cancelAt: number | null;
  /**
   * Chooses the delivery order. At delivery `i`, the ready messages are, oldest first: the next
   * command of each participant and every event waiting for the saga. Number
   * `schedule[i] % ready.length` is delivered; a missing entry means 0 (the oldest).
   */
  readonly schedule: readonly number[];
  /** Deliveries (by number) whose event reaches the saga once more, later. Command deliveries are not repeated. */
  readonly redeliver: readonly number[];
}

/** What the participants hold for the order. */
export interface WorldState {
  readonly stock: 'none' | 'reserved' | 'released' | 'committed';
  readonly payment: 'none' | 'authorized' | 'captured' | 'voided' | 'refunded';
}

export interface Publication {
  readonly type: OrderEventType;
  /** What the participants held at the moment the event was published. */
  readonly world: WorldState;
}

export interface Trace {
  /** The saga's state after `start()` and after every input it handled, in order. */
  readonly states: readonly SagaState[];
  /** The last entry of `states`. */
  readonly final: SagaState;
  /** Every command the saga sent, in order. */
  readonly commands: readonly SagaCommand[];
  /** Every order event the saga published, in order. */
  readonly published: readonly Publication[];
  /** What the participants hold once every message was delivered. */
  readonly world: WorldState;
  /** Whether the customer's cancel moved the order to `cancelling`; `null` when the scenario has no cancel. */
  readonly cancelAccepted: boolean | null;
}

/** A simulation stops with an error after this many deliveries: the saga keeps sending messages. */
export const MAX_DELIVERIES = 200;

type Message =
  | { readonly to: 'inventory' | 'payments'; readonly command: SagaCommand }
  | { readonly to: 'saga'; readonly input: SagaInput };

function participantOf(command: SagaCommand): 'inventory' | 'payments' {
  return command.startsWith('inventory.') ? 'inventory' : 'payments';
}

const failed = (reason: PaymentFailureReason): SagaInput => ({ type: 'payment.failed', reason });

export function simulate(saga: OrderSaga, scenario: Scenario): Trace {
  let world: WorldState = { stock: 'none', payment: 'none' };
  const inFlight: Message[] = [];
  const commands: SagaCommand[] = [];
  const published: Publication[] = [];
  const states: SagaState[] = [];

  const apply = (step: SagaStep) => {
    states.push(step.state);
    for (const command of step.commands) {
      commands.push(command);
      inFlight.push({ to: participantOf(command), command });
    }
    for (const type of step.events) published.push({ type, world });
  };
  const current = (): SagaState => {
    const last = states.at(-1);
    if (last === undefined) throw new Error('The saga has no state yet');
    return last;
  };
  /** The customer's cancel; returns whether it moved the order to `cancelling`. */
  const cancel = (): boolean => {
    const before = current().status;
    apply(saga.handle(current(), { type: 'cancel' }));
    return before !== 'cancelling' && current().status === 'cancelling';
  };

  const inventory = (command: SagaCommand): SagaInput | undefined => {
    switch (command) {
      case 'inventory.reserve':
        if (world.stock === 'reserved' || world.stock === 'committed') return { type: 'inventory.reserved' };
        if (world.stock === 'released' || scenario.stock === 'out_of_stock') {
          return { type: 'inventory.reservation_failed' };
        }
        world = { ...world, stock: 'reserved' };
        return { type: 'inventory.reserved' };
      case 'inventory.release':
        if (world.stock !== 'committed') world = { ...world, stock: 'released' };
        return { type: 'inventory.released' };
      case 'inventory.commit':
        if (world.stock === 'reserved') world = { ...world, stock: 'committed' };
        return undefined;
      default:
        throw new Error(`${command} is not an inventory command`);
    }
  };

  const payments = (command: SagaCommand): SagaInput => {
    switch (command) {
      case 'payments.authorize':
        if (world.payment === 'authorized' || world.payment === 'captured')
          return { type: 'payment.authorized' };
        if (world.payment !== 'none') return failed('provider_error');
        if (scenario.authorize === 'decline') return failed('card_declined');
        if (scenario.authorize === 'error') return failed('provider_error');
        world = { ...world, payment: 'authorized' };
        return { type: 'payment.authorized' };
      case 'payments.capture':
        if (world.payment === 'captured') return { type: 'payment.captured' };
        if (world.payment !== 'authorized' || scenario.capture === 'error') return failed('provider_error');
        world = { ...world, payment: 'captured' };
        return { type: 'payment.captured' };
      case 'payments.void':
        if (world.payment === 'authorized') world = { ...world, payment: 'voided' };
        else if (world.payment === 'captured') world = { ...world, payment: 'refunded' };
        return { type: 'payment.voided' };
      default:
        throw new Error(`${command} is not a payments command`);
    }
  };

  apply(saga.start());
  let cancelAccepted: boolean | null = null;
  const redeliver = new Set(scenario.redeliver);
  let delivery = 0;
  while (inFlight.length > 0) {
    if (delivery >= MAX_DELIVERIES) {
      throw new Error(`The saga never settled: more than ${MAX_DELIVERIES} deliveries`);
    }
    if (scenario.cancelAt === delivery) cancelAccepted = cancel();

    // Ready: the oldest pending command of each participant, and every event for the saga.
    const ready: number[] = [];
    const busy = new Set<string>();
    inFlight.forEach((message, index) => {
      if (message.to === 'saga') ready.push(index);
      else if (!busy.has(message.to)) {
        busy.add(message.to);
        ready.push(index);
      }
    });
    const pick = ready[(scenario.schedule[delivery] ?? 0) % ready.length] ?? 0;
    const [message] = inFlight.splice(pick, 1);
    if (message === undefined) break;

    if (message.to === 'saga') {
      apply(saga.handle(current(), message.input));
      if (redeliver.has(delivery)) inFlight.push(message);
    } else {
      const reply = message.to === 'inventory' ? inventory(message.command) : payments(message.command);
      if (reply !== undefined) inFlight.push({ to: 'saga', input: reply });
    }
    delivery += 1;
  }
  if (scenario.cancelAt !== null && cancelAccepted === null) cancelAccepted = cancel();

  return { states, final: current(), commands, published, world, cancelAccepted };
}
