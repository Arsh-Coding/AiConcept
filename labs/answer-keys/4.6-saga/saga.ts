/** Reference solution for lab 4.6, exercise 2. */
import {
  VersionConflictError,
  type CommandName,
  type OrderEvent,
  type OrderState,
  type OrderStatus,
  type OutgoingMessage,
  type PlacedOrder,
  type SagaAction,
  type SagaDeps,
  type SagaRecord,
  type Transition,
} from '../../exercises/4.6-saga/model.ts';
import { startOrder, transition } from './order-state.ts';

export interface Orchestrator {
  start(order: PlacedOrder): Promise<SagaRecord>;
  handle(orderId: string, event: OrderEvent): Promise<SagaRecord | undefined>;
  sweep(): Promise<void>;
  resume(): Promise<void>;
}

const CONFLICT_RETRIES = 5;

/** The command that moves each forward status on, which the sweeper sends again. */
const STEP: Partial<Record<OrderStatus, CommandName>> = {
  pending: 'inventory.reserve',
  stock_reserved: 'payments.authorize',
  payment_authorized: 'payments.capture',
};

/** `order:<orderId>:<step>`: the same key whenever the saga asks for this step, so receivers do it once. */
function idempotencyKey(orderId: string, command: CommandName): string {
  return `order:${orderId}:${command.slice(command.indexOf('.') + 1)}`;
}

function commandData(order: PlacedOrder, command: CommandName): Record<string, unknown> {
  const key = idempotencyKey(order.orderId, command);
  switch (command) {
    case 'inventory.reserve':
      return { items: order.items, idempotencyKey: key };
    case 'payments.authorize':
      return {
        amountMinor: order.amountMinor,
        currency: order.currency,
        cardToken: order.cardToken,
        idempotencyKey: key,
      };
    case 'inventory.release':
    case 'inventory.commit':
    case 'payments.capture':
    case 'payments.void':
      return { idempotencyKey: key };
    default: {
      const unknown: never = command;
      throw new Error(`Unknown command ${String(unknown)}`);
    }
  }
}

function sameState(a: OrderState, b: OrderState): boolean {
  return (
    a.status === b.status &&
    a.cancellationReason === b.cancellationReason &&
    a.stockRelease === b.stockRelease &&
    a.paymentVoid === b.paymentVoid
  );
}

export function createOrchestrator(deps: SagaDeps): Orchestrator {
  const { repository, bus, options } = deps;

  function deadlineFor(status: OrderStatus, now: Date): string | null {
    switch (status) {
      case 'pending':
      case 'payment_authorized':
      case 'cancelling':
        return new Date(now.getTime() + options.stuckAfterMs).toISOString();
      case 'stock_reserved':
        return new Date(now.getTime() + options.paymentDeadlineMs).toISOString();
      case 'confirmed':
      case 'rejected':
      case 'cancelled':
      case 'stuck':
        return null; // finished, or waiting for a human: the sweeper leaves it alone
      default: {
        const unknown: never = status;
        throw new Error(`Unknown status ${String(unknown)}`);
      }
    }
  }

  /** Turns actions into messages. Each gets a new ID now; a resend after a crash reuses it. */
  function messagesFor(
    order: PlacedOrder,
    state: OrderState,
    actions: readonly SagaAction[],
  ): OutgoingMessage[] {
    const messages: OutgoingMessage[] = [];
    for (const action of actions) {
      if (action.kind === 'send') {
        messages.push({
          id: deps.newId(),
          type: action.command,
          orderId: order.orderId,
          data: commandData(order, action.command),
        });
      } else if (action.kind === 'publish') {
        const data =
          action.event === 'order.cancelled' ? { cancellationReason: state.cancellationReason } : {};
        messages.push({ id: deps.newId(), type: action.event, orderId: order.orderId, data });
      }
    }
    return messages;
  }

  /** Saves the new state and its messages in one write (version-checked), then alerts if asked. */
  async function persist(
    record: SagaRecord,
    result: Transition,
    compensationAttempts: number,
  ): Promise<{ readonly record: SagaRecord; readonly messages: OutgoingMessage[] }> {
    const now = deps.clock();
    const { status } = result.state;
    const next: SagaRecord = {
      ...record,
      state: result.state,
      version: record.version + 1,
      compensationAttempts,
      deadlineAt: deadlineFor(status, now),
      history:
        status === record.state.status
          ? record.history
          : [...record.history, { status, at: now.toISOString() }],
    };
    const messages = messagesFor(record.order, result.state, result.actions);
    await repository.save(next, record.version, messages);
    if (result.actions.some((action) => action.kind === 'alert')) {
      deps.alert(
        record.order.orderId,
        `Compensations failed ${record.compensationAttempts} times; the saga is stuck`,
      );
    }
    return { record: next, messages };
  }

  /** The relay's job, done inline: a message counts as sent only once the bus took it. */
  async function flush(messages: readonly OutgoingMessage[]): Promise<void> {
    for (const message of messages) {
      await bus.send(message);
      await repository.markSent(message.id);
    }
  }

  /** Runs `attempt` again on a version conflict: another handler saved first, so reload and decide again. */
  async function withConflictRetries<T>(attempt: () => Promise<T>): Promise<T> {
    for (let tries = 1; ; tries += 1) {
      try {
        return await attempt();
      } catch (error) {
        if (!(error instanceof VersionConflictError) || tries >= CONFLICT_RETRIES) throw error;
      }
    }
  }

  /** One saga past its deadline: ask again, or give up on the compensations. */
  async function sweepOne(record: SagaRecord): Promise<OutgoingMessage[]> {
    const { state } = record;
    if (state.status === 'cancelling') {
      if (record.compensationAttempts >= options.compensationMaxAttempts) {
        const stuck = transition(state, { type: 'compensation.exhausted' });
        return (await persist(record, stuck, record.compensationAttempts)).messages;
      }
      const resend: SagaAction[] = [];
      if (state.paymentVoid === 'requested') resend.push({ kind: 'send', command: 'payments.void' });
      if (state.stockRelease === 'requested') resend.push({ kind: 'send', command: 'inventory.release' });
      return (await persist(record, { state, actions: resend }, record.compensationAttempts + 1)).messages;
    }
    const step = STEP[state.status];
    if (step === undefined) return [];
    // No answer in time: ask again with a new message ID (the receiver may have dropped the first as
    // a duplicate after losing its answer) and the same idempotency key (so it's done once).
    const again: Transition = { state, actions: [{ kind: 'send', command: step }] };
    return (await persist(record, again, record.compensationAttempts)).messages;
  }

  return {
    async start(order) {
      const existing = await repository.load(order.orderId);
      if (existing !== undefined) return existing; // a duplicate order.placed
      const now = deps.clock();
      const { state, actions } = startOrder();
      const record: SagaRecord = {
        order,
        state,
        version: 1,
        compensationAttempts: 0,
        deadlineAt: deadlineFor(state.status, now),
        history: [{ status: state.status, at: now.toISOString() }],
      };
      const messages = messagesFor(order, state, actions);
      try {
        await repository.save(record, 0, messages);
      } catch (error) {
        if (error instanceof VersionConflictError) return (await repository.load(order.orderId)) ?? record;
        throw error;
      }
      await flush(messages);
      return record;
    },

    async handle(orderId, event) {
      const outcome = await withConflictRetries(async () => {
        const record = await repository.load(orderId);
        if (record === undefined) return undefined; // not ours, or not created yet: acknowledge and move on
        const result = transition(record.state, event);
        if (result.actions.length === 0 && sameState(result.state, record.state)) {
          return { record, messages: [] }; // a duplicate or an event that changes nothing
        }
        // Entering cancelling (from a forward status, or from stuck on a retry) is attempt 1.
        const entering = result.state.status === 'cancelling' && record.state.status !== 'cancelling';
        return persist(record, result, entering ? 1 : record.compensationAttempts);
      });
      if (outcome === undefined) return undefined;
      await flush(outcome.messages);
      return outcome.record;
    },

    async sweep() {
      for (const due of await repository.due(deps.clock())) {
        let messages: OutgoingMessage[];
        try {
          messages = await sweepOne(due);
        } catch (error) {
          if (error instanceof VersionConflictError) continue; // it moved on while we looked
          throw error;
        }
        await flush(messages);
      }
    },

    async resume() {
      // After a crash: everything decided and saved but not yet handed to the bus. A message the
      // bus took just before the crash goes out again with the same ID, and consumers drop it.
      await flush(await repository.unsent());
    },
  };
}
