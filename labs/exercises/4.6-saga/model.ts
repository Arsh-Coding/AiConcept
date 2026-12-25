/**
 * Provided code (not an exercise): the order saga's vocabulary, with the names of the e-commerce
 * spec (statuses, reasons, commands, events), and the ports the orchestrator talks to. Don't change it.
 */

export const ORDER_STATUSES = [
  'pending',
  'stock_reserved',
  'payment_authorized',
  'confirmed',
  'rejected',
  'cancelling',
  'cancelled',
  'stuck',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export type CancellationReason = 'payment_declined' | 'payment_timeout' | 'customer_cancelled';

/** `reason` of a `payment.failed` event. */
export type PaymentFailureReason = 'card_declined' | 'provider_error' | 'timeout';

/** Where one compensation stands: not needed yet, sent and not confirmed, or confirmed. */
export type CompensationStatus = 'none' | 'requested' | 'done';

export interface OrderState {
  readonly status: OrderStatus;
  readonly cancellationReason: CancellationReason | null;
  /** `inventory.release`, confirmed by `inventory.released`. */
  readonly stockRelease: CompensationStatus;
  /** `payments.void`, confirmed by `payment.voided`. */
  readonly paymentVoid: CompensationStatus;
}

/** What can happen to an order: the answers of inventory and payments, plus three triggers of our own. */
export type OrderEvent =
  | { readonly type: 'inventory.reserved' }
  | { readonly type: 'inventory.reservation_failed' }
  | { readonly type: 'inventory.released' }
  | { readonly type: 'payment.authorized' }
  | { readonly type: 'payment.failed'; readonly reason: PaymentFailureReason }
  | { readonly type: 'payment.captured' }
  | { readonly type: 'payment.voided' }
  /** `POST /orders/:id/cancel`. */
  | { readonly type: 'cancel.requested' }
  /** The sweeper gave up on the compensations after COMPENSATION_MAX_ATTEMPTS. */
  | { readonly type: 'compensation.exhausted' }
  /** `POST /admin/orders/:id/retry` on a stuck order. */
  | { readonly type: 'retry.requested' };
export type OrderEventType = OrderEvent['type'];

/** One event of each type, for tests that try every event in every state. */
export const SAMPLE_EVENTS: readonly OrderEvent[] = [
  { type: 'inventory.reserved' },
  { type: 'inventory.reservation_failed' },
  { type: 'inventory.released' },
  { type: 'payment.authorized' },
  { type: 'payment.failed', reason: 'card_declined' },
  { type: 'payment.failed', reason: 'provider_error' },
  { type: 'payment.failed', reason: 'timeout' },
  { type: 'payment.captured' },
  { type: 'payment.voided' },
  { type: 'cancel.requested' },
  { type: 'compensation.exhausted' },
  { type: 'retry.requested' },
];

export type CommandName =
  | 'inventory.reserve'
  | 'inventory.release'
  | 'inventory.commit'
  | 'payments.authorize'
  | 'payments.capture'
  | 'payments.void';

export type PublishedEvent = 'order.confirmed' | 'order.cancelled' | 'order.rejected';

/** What a transition asks the orchestrator to do. */
export type SagaAction =
  | { readonly kind: 'send'; readonly command: CommandName }
  | { readonly kind: 'publish'; readonly event: PublishedEvent }
  /** The saga is stuck: tell a human (log an error with the order ID). */
  | { readonly kind: 'alert' };

export interface Transition {
  readonly state: OrderState;
  readonly actions: readonly SagaAction[];
}

// ----- The orchestrator's ports (exercise 2) -----

export interface PlacedOrder {
  readonly orderId: string;
  readonly items: readonly { readonly sku: string; readonly quantity: number }[];
  readonly amountMinor: number;
  readonly currency: 'USD';
  readonly cardToken: string;
}

/** A command or an event the saga sends. Commands carry `idempotencyKey` in `data`. */
export interface OutgoingMessage {
  /** The message ID. Sending the same message again (after a crash) keeps it. */
  readonly id: string;
  readonly type: CommandName | PublishedEvent;
  readonly orderId: string;
  readonly data: Readonly<Record<string, unknown>>;
}

export interface HistoryEntry {
  readonly status: OrderStatus;
  /** ISO timestamp from the injected clock. */
  readonly at: string;
}

/** One saga, as the orders module stores it (a row of a `sagas` table in the project). */
export interface SagaRecord {
  readonly order: PlacedOrder;
  readonly state: OrderState;
  /** 1 when created, +1 on every save. */
  readonly version: number;
  /** How many times the current compensations were sent, the first time included. */
  readonly compensationAttempts: number;
  /** When the sweeper looks at this saga again (ISO), or null when nothing is outstanding. */
  readonly deadlineAt: string | null;
  readonly history: readonly HistoryEntry[];
}

export interface SagaRepository {
  load(orderId: string): Promise<SagaRecord | undefined>;
  /**
   * Stores the record and queues `messages` for sending, atomically (one transaction in the project:
   * the saga row and the outbox rows). `expectedVersion` is the version you loaded, 0 for a new
   * saga. Rejects with VersionConflictError when the stored version differs.
   */
  save(record: SagaRecord, expectedVersion: number, messages: readonly OutgoingMessage[]): Promise<void>;
  /** Queued messages not marked sent yet, oldest first. */
  unsent(): Promise<readonly OutgoingMessage[]>;
  markSent(messageId: string): Promise<void>;
  /** Sagas whose deadlineAt is at or before `now`. */
  due(now: Date): Promise<readonly SagaRecord[]>;
}

export interface MessageBus {
  /** Resolves once the broker has the message. */
  send(message: OutgoingMessage): Promise<void>;
}

export class VersionConflictError extends Error {
  readonly orderId: string;

  constructor(orderId: string, expected: number, actual: number) {
    super(`Saga ${orderId} is at version ${actual}, not ${expected}`);
    this.name = 'VersionConflictError';
    this.orderId = orderId;
  }
}

export interface SagaOptions {
  /** SAGA_STUCK_AFTER_MS: how long a saga may go without progress before the sweeper acts. */
  readonly stuckAfterMs: number;
  /** PAYMENT_DEADLINE_MS: how long the saga waits for a payment outcome. */
  readonly paymentDeadlineMs: number;
  /** COMPENSATION_MAX_ATTEMPTS: sends of the compensations before the saga is stuck. */
  readonly compensationMaxAttempts: number;
}

export interface SagaDeps {
  readonly repository: SagaRepository;
  readonly bus: MessageBus;
  readonly clock: () => Date;
  /** A new message ID. */
  readonly newId: () => string;
  /** Tells a human about a stuck saga (an error log line in the project). */
  readonly alert: (orderId: string, message: string) => void;
  readonly options: SagaOptions;
}
