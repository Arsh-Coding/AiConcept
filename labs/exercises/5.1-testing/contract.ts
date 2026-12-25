/**
 * Exercise 3 (checkpoint 5.1): event contracts, checked on both sides without an end-to-end run.
 *
 * In 4.8 the payments and notifications services deploy on their own. Nothing then stops the API
 * from renaming `totalMinor` on a Friday and breaking every consumer, except a test that runs in
 * each service's CI against the shared contracts (./events.ts). Three checks:
 *
 * `verifyProducer(contracts, messages)`: every message a producer emits (its outbox rows, as
 * parsed JSON) is a valid envelope (`envelopeSchema`) and its `data` validates against the
 * contract with the same `type` and `version`.
 * - One problem per Zod issue, in order: envelope issues first, then `data` issues. `path` joins
 *   the issue path with dots from the message root: `id`, `data.totalMinor`, `data.items.0.sku`;
 *   `''` for the root. `message` is Zod's issue message.
 * - When the message's `type` (a string) and `version` (a number) match no contract, one problem
 *   with path `type` whose message names both, e.g. `No contract for order.confirmed version 2`.
 *   When `type` or `version` is missing or of the wrong kind, the envelope issues cover it and
 *   `data` isn't checked.
 * - `messageId` and `type` repeat the message's `id` and `type` when they are strings, else `null`.
 * - `checked` is the number of messages; `ok` is true when there are no problems.
 *
 * `verifyConsumer(contract, handle)`: calls the consumer's handler with every example twice, as
 * is and with an unknown field (UNKNOWN_FIELD: UNKNOWN_VALUE from ./events.ts) added to every
 * object, nested objects and objects inside arrays included. A tolerant reader ignores fields it
 * doesn't know; a strict one breaks the day a producer adds an optional field.
 * - Calls happen one at a time, in example order, as-is before with-unknown-fields.
 * - Every call gets its own deep copy: the contract's examples are never modified, even if the
 *   handler mutates its input.
 * - A handler that throws or rejects is a failure `{ example, variant, error }`, where `error` is
 *   the error's message (or `String(thrown)` for non-errors). `ok` is true when nothing failed.
 *
 * `checkCompatibility(previous, next)`: can both versions be in flight at once (old messages in
 * queues during a deploy, consumers upgraded after producers)? Backward: every example of
 * `previous` must validate against `next.data`. Forward: every example of `next` must validate
 * against `previous.data`. Each Zod issue is a break `{ direction, example, path, message }`
 * (path as above but relative to `data`, `''` for the root): backward breaks first, then forward,
 * each in example order. Throws TypeError when the two contracts are for different types.
 * Examples prove only what they exercise: a field no example uses is never checked.
 *
 * Docs: https://zod.dev/api, https://zod.dev/basics#handling-errors,
 * https://docs.pact.io/getting_started/how_pact_works#non-http-testing-message-pact
 */
import { todo } from '../../todo.ts';
import type { EventContract } from './events.ts';

export interface ProducerProblem {
  /** Position of the message in the list. */
  readonly index: number;
  readonly messageId: string | null;
  readonly type: string | null;
  readonly path: string;
  readonly message: string;
}

export interface ProducerReport {
  readonly ok: boolean;
  readonly checked: number;
  readonly problems: readonly ProducerProblem[];
}

export function verifyProducer(
  contracts: readonly EventContract[],
  messages: readonly unknown[],
): ProducerReport {
  return todo('5.1', 'verifyProducer', contracts, messages);
}

export interface ConsumerFailure {
  /** Position of the example in `contract.examples`. */
  readonly example: number;
  readonly variant: 'as-is' | 'with-unknown-fields';
  readonly error: string;
}

export interface ConsumerReport {
  readonly ok: boolean;
  readonly failures: readonly ConsumerFailure[];
}

export function verifyConsumer(
  contract: EventContract,
  handle: (data: unknown) => Promise<void> | void,
): Promise<ConsumerReport> {
  return todo('5.1', 'verifyConsumer', contract, handle);
}

export interface CompatibilityBreak {
  /** `backward`: an old message fails the new schema. `forward`: a new message fails the old schema. */
  readonly direction: 'backward' | 'forward';
  /** Position of the example in the contract it comes from (`previous` for backward, `next` for forward). */
  readonly example: number;
  readonly path: string;
  readonly message: string;
}

export interface CompatibilityReport {
  readonly compatible: boolean;
  readonly breaks: readonly CompatibilityBreak[];
}

export function checkCompatibility(previous: EventContract, next: EventContract): CompatibilityReport {
  return todo('5.1', 'checkCompatibility', previous, next);
}
