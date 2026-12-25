/**
 * Exercise 1 (checkpoint 5.6): feature flags you can roll out, target and switch off.
 *
 * A flag separates deploying code from releasing it. The new checkout ships dark; staff try it
 * first, then 5%, 25% and 100% of customers; and if something breaks, turning the flag off takes
 * seconds where a redeploy takes minutes. Percentage rollouts need stable buckets: hash
 * `flagKey:targetingKey`, and the same customer always gets the same answer, raising 10% to 25%
 * keeps the first 10% in (the threshold moves, the buckets don't), and two flags at 10% reach
 * different customers, because the flag key is part of the hash.
 *
 * The names follow OpenFeature: an evaluation context with a `targetingKey`, and evaluation details
 * with a value, a variant, a reason and, on errors, an error code. Evaluation never throws. When
 * anything is wrong, the caller's default value comes back with reason ERROR, so a missing or
 * broken flag file falls back to the behavior the code had before the flag existed.
 *
 * TODO: implement both functions.
 * - `bucketOf(flagKey, targetingKey)`: SHA-256 (node:crypto) of the UTF-8 string
 *   `${flagKey}:${targetingKey}`; read the digest's first 4 bytes as an unsigned big-endian integer
 *   and take it modulo 10,000: a bucket from 0 to 9999.
 * - `evaluateFlag(snapshot, flagKey, defaultValue, context = {})` picks a variant:
 *   1. a disabled flag (`enabled: false`) serves its `offVariant`, reason DISABLED;
 *   2. otherwise the first rule whose conditions all hold serves the rule's variant, reason
 *      TARGETING_MATCH (a rule without conditions matches everyone). `{ attribute, in }` holds when
 *      the context attribute is strictly equal to one of the values; `{ attribute, endsWith }` when
 *      the attribute is a string that ends with the suffix, ignoring case. A missing attribute
 *      holds no condition;
 *   3. otherwise a `rollout` serves its variant when bucketOf(flagKey, targetingKey) <
 *      Math.round(percentage × 100), reason SPLIT, and the `defaultVariant` otherwise, reason DEFAULT;
 *   4. otherwise the `defaultVariant`, reason DEFAULT.
 *   It returns { flagKey, value: variants[variant], variant, reason }. These errors return
 *   { flagKey, value: defaultValue, reason: 'ERROR', errorCode }, with no variant:
 *   - PROVIDER_NOT_READY: there's no snapshot (the flag file couldn't be loaded);
 *   - FLAG_NOT_FOUND: the snapshot has no flag with that key (own properties only: 'toString' and
 *     'constructor' aren't flags);
 *   - TARGETING_KEY_MISSING: step 3 needs a bucket, and the context has no targetingKey (or '');
 *   - PARSE_ERROR: the chosen variant isn't in `variants`, or the rollout's percentage isn't a
 *     number from 0 to 100;
 *   - TYPE_MISMATCH: the variant's value doesn't have the type of defaultValue;
 *   - GENERAL: anything else that throws (a broken snapshot object). No error may escape.
 *
 * Docs: https://openfeature.dev/specification/sections/flag-evaluation, https://openfeature.dev/specification/types,
 * https://nodejs.org/docs/latest-v24.x/api/crypto.html#cryptocreatehashalgorithm-options
 */
import { todo } from '../../todo.ts';

export type FlagValue = boolean | string | number;
export type AttributeValue = string | number | boolean;

export interface EvaluationContext {
  /** Who is asking, usually the customer ID. Rollouts need it. */
  readonly targetingKey?: string;
  readonly attributes?: Readonly<Record<string, AttributeValue>>;
}

export type Condition =
  | { readonly attribute: string; readonly in: readonly AttributeValue[] }
  | { readonly attribute: string; readonly endsWith: string };

export interface TargetingRule {
  /** All must hold. */
  readonly conditions: readonly Condition[];
  readonly variant: string;
}

export interface Rollout {
  readonly variant: string;
  /** From 0 to 100, in steps of 0.01: 12.5 means buckets 0 to 1249. */
  readonly percentage: number;
}

export interface FlagDefinition {
  readonly enabled: boolean;
  readonly variants: Readonly<Record<string, FlagValue>>;
  /** Served while the flag is disabled: the kill switch position. */
  readonly offVariant: string;
  /** Served when the flag is enabled and no rule or rollout picked a variant. */
  readonly defaultVariant: string;
  readonly rules?: readonly TargetingRule[];
  readonly rollout?: Rollout;
}

/** The flag file, loaded and validated at startup and on each reload. */
export interface FlagSnapshot {
  readonly flags: Readonly<Record<string, FlagDefinition>>;
}

export type Reason = 'DISABLED' | 'TARGETING_MATCH' | 'SPLIT' | 'DEFAULT' | 'ERROR';

export type ErrorCode =
  | 'PROVIDER_NOT_READY'
  | 'FLAG_NOT_FOUND'
  | 'TARGETING_KEY_MISSING'
  | 'PARSE_ERROR'
  | 'TYPE_MISMATCH'
  | 'GENERAL';

export interface EvaluationDetails<T extends FlagValue> {
  readonly flagKey: string;
  readonly value: T;
  readonly reason: Reason;
  readonly variant?: string;
  readonly errorCode?: ErrorCode;
}

export function bucketOf(flagKey: string, targetingKey: string): number {
  return todo('5.6', 'bucketOf', flagKey, targetingKey);
}

export function evaluateFlag<T extends FlagValue>(
  snapshot: FlagSnapshot | undefined,
  flagKey: string,
  defaultValue: T,
  context: EvaluationContext = {},
): EvaluationDetails<T> {
  return todo('5.6', 'evaluateFlag', snapshot, flagKey, defaultValue, context);
}
