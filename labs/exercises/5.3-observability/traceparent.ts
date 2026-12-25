/**
 * Exercise 1 (checkpoint 5.3): the W3C `traceparent` header, by hand.
 *
 * Every hop of a trace (HTTP request, RabbitMQ message, outbox row) carries one header:
 * `00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01`, that is version, trace ID, the
 * caller's span ID (parent-id) and flags. The OpenTelemetry propagator does this for you in the
 * project; writing it once shows what "the trace broke at the queue" means and why a malformed
 * header must start a new trace instead of crashing a consumer. (Don't call `parseTraceParent`
 * from @opentelemetry/core here: this is the exercise.)
 *
 * `parseTraceparent(value)` returns the context, or undefined when the header must be ignored:
 * - undefined, empty, or longer than 256 characters (the OpenTelemetry JS limit). Spaces and
 *   tabs around the value are trimmed first.
 * - The version is 2 lowercase hex digits followed by `-`; `ff` is invalid.
 * - Version `00`: exactly `00-<32 hex>-<16 hex>-<2 hex>`, 55 characters, nothing after.
 * - A higher version (a future spec): parse the same three fields at the same positions and
 *   ignore the rest, but only if the value has at least 55 characters and the flags are followed
 *   by the end or a `-`. You then answer with version `00`.
 * - Hex digits are lowercase only. A trace ID or parent-id of all zeros is invalid.
 * - `sampled` is bit 0 of the flags (`01`, `09` and `ff` are sampled; `00` and `02` are not).
 *   Other bits are dropped, since this version defines no other flag.
 *
 * `formatTraceparent(context)` writes version `00` and flags `01` or `00`. It throws TypeError
 * for a context your own parser would reject (bad length, uppercase, all zeros).
 *
 * `newSpanContext(parent, random, sampleNewTrace)` gives the context to send downstream from a
 * new span: with a parent, the same trace ID and sampled flag (parent-based sampling) and a new
 * span ID as parent-id; without one, a new trace ID and span ID, sampled when `sampleNewTrace`
 * is true. IDs come from `random(bytes)` (16 bytes for a trace ID, 8 for a span ID, as lowercase
 * hex); an all-zero ID is drawn again.
 *
 * Docs: https://www.w3.org/TR/trace-context/#traceparent-header,
 * https://www.w3.org/TR/trace-context/#versioning-of-traceparent,
 * https://opentelemetry.io/docs/concepts/context-propagation/
 */
import { todo } from '../../todo.ts';

export interface TraceContext {
  /** 32 lowercase hex characters, not all zeros. */
  readonly traceId: string;
  /** The span ID of the caller: 16 lowercase hex characters, not all zeros. */
  readonly parentId: string;
  readonly sampled: boolean;
}

/** `bytes` random bytes as lowercase hex: `(n) => randomBytes(n).toString('hex')` in production. */
export type RandomHex = (bytes: number) => string;

export function parseTraceparent(value: string | undefined): TraceContext | undefined {
  return todo('5.3', 'parseTraceparent', value);
}

export function formatTraceparent(context: TraceContext): string {
  return todo('5.3', 'formatTraceparent', context);
}

export function newSpanContext(
  parent: TraceContext | undefined,
  random: RandomHex,
  sampleNewTrace: boolean,
): TraceContext {
  return todo('5.3', 'newSpanContext', parent, random, sampleNewTrace);
}
