/** Reference solution for lab 5.6, exercise 1. */
import { createHash } from 'node:crypto';

export type FlagValue = boolean | string | number;
export type AttributeValue = string | number | boolean;

export interface EvaluationContext {
  readonly targetingKey?: string;
  readonly attributes?: Readonly<Record<string, AttributeValue>>;
}

export type Condition =
  | { readonly attribute: string; readonly in: readonly AttributeValue[] }
  | { readonly attribute: string; readonly endsWith: string };

export interface TargetingRule {
  readonly conditions: readonly Condition[];
  readonly variant: string;
}

export interface Rollout {
  readonly variant: string;
  readonly percentage: number;
}

export interface FlagDefinition {
  readonly enabled: boolean;
  readonly variants: Readonly<Record<string, FlagValue>>;
  readonly offVariant: string;
  readonly defaultVariant: string;
  readonly rules?: readonly TargetingRule[];
  readonly rollout?: Rollout;
}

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

const BUCKETS = 10_000;

/** What the rules decided: a variant with its reason, or an error code. */
type Choice = { readonly variant: string; readonly reason: Reason } | { readonly errorCode: ErrorCode };

export function bucketOf(flagKey: string, targetingKey: string): number {
  // The flag key is part of the input, so two flags at 10% pick different customers.
  const digest = createHash('sha256').update(`${flagKey}:${targetingKey}`, 'utf8').digest();
  return digest.readUInt32BE(0) % BUCKETS;
}

function holds(condition: Condition, context: EvaluationContext): boolean {
  const attributes = context.attributes ?? {};
  if (!Object.hasOwn(attributes, condition.attribute)) return false;
  const value = attributes[condition.attribute];
  if ('in' in condition) return condition.in.some((candidate) => candidate === value);
  return typeof value === 'string' && value.toLowerCase().endsWith(condition.endsWith.toLowerCase());
}

function chooseVariant(flag: FlagDefinition, flagKey: string, context: EvaluationContext): Choice {
  if (!flag.enabled) return { variant: flag.offVariant, reason: 'DISABLED' };

  for (const rule of flag.rules ?? []) {
    if (rule.conditions.every((condition) => holds(condition, context))) {
      return { variant: rule.variant, reason: 'TARGETING_MATCH' };
    }
  }

  if (flag.rollout !== undefined) {
    const { variant, percentage } = flag.rollout;
    // Written so that NaN fails too: every comparison with NaN is false.
    if (!(percentage >= 0 && percentage <= 100)) return { errorCode: 'PARSE_ERROR' };
    const { targetingKey } = context;
    if (targetingKey === undefined || targetingKey === '') return { errorCode: 'TARGETING_KEY_MISSING' };
    // Only this threshold moves when the percentage grows, so nobody who had the feature loses it.
    if (bucketOf(flagKey, targetingKey) < Math.round(percentage * 100)) return { variant, reason: 'SPLIT' };
  }

  return { variant: flag.defaultVariant, reason: 'DEFAULT' };
}

export function evaluateFlag<T extends FlagValue>(
  snapshot: FlagSnapshot | undefined,
  flagKey: string,
  defaultValue: T,
  context: EvaluationContext = {},
): EvaluationDetails<T> {
  const failed = (errorCode: ErrorCode): EvaluationDetails<T> => ({
    flagKey,
    value: defaultValue,
    reason: 'ERROR',
    errorCode,
  });

  try {
    if (snapshot === undefined) return failed('PROVIDER_NOT_READY');
    // hasOwn, because snapshot.flags['constructor'] would find Object.prototype's.
    const flag = Object.hasOwn(snapshot.flags, flagKey) ? snapshot.flags[flagKey] : undefined;
    if (flag === undefined) return failed('FLAG_NOT_FOUND');

    const choice = chooseVariant(flag, flagKey, context);
    if ('errorCode' in choice) return failed(choice.errorCode);

    const { variant, reason } = choice;
    const value = Object.hasOwn(flag.variants, variant) ? flag.variants[variant] : undefined;
    if (value === undefined) return failed('PARSE_ERROR');
    if (typeof value !== typeof defaultValue) return failed('TYPE_MISMATCH');
    return { flagKey, value: value as T, variant, reason };
  } catch {
    // A flag lookup must never fail the request that asked.
    return failed('GENERAL');
  }
}
