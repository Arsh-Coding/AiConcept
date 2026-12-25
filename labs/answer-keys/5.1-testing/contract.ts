/** Reference solution for lab 5.1-testing, exercise 3. */
import type { z } from 'zod';
import {
  envelopeSchema,
  UNKNOWN_FIELD,
  UNKNOWN_VALUE,
  type EventContract,
} from '../../exercises/5.1-testing/events.ts';

export interface ProducerProblem {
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

export interface ConsumerFailure {
  readonly example: number;
  readonly variant: 'as-is' | 'with-unknown-fields';
  readonly error: string;
}

export interface ConsumerReport {
  readonly ok: boolean;
  readonly failures: readonly ConsumerFailure[];
}

export interface CompatibilityBreak {
  readonly direction: 'backward' | 'forward';
  readonly example: number;
  readonly path: string;
  readonly message: string;
}

export interface CompatibilityReport {
  readonly compatible: boolean;
  readonly breaks: readonly CompatibilityBreak[];
}

/** `['items', 0, 'sku']` → `'items.0.sku'`, with an optional prefix for paths inside `data`. */
function joinPath(path: readonly PropertyKey[], prefix?: string): string {
  const parts = [...(prefix === undefined ? [] : [prefix]), ...path.map((key) => String(key))];
  return parts.join('.');
}

function issuesOf(schema: z.ZodType, value: unknown) {
  const result = schema.safeParse(value);
  return result.success ? [] : result.error.issues;
}

function field(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[key] : undefined;
}

export function verifyProducer(
  contracts: readonly EventContract[],
  messages: readonly unknown[],
): ProducerReport {
  const problems: ProducerProblem[] = [];
  messages.forEach((message, index) => {
    const id = field(message, 'id');
    const type = field(message, 'type');
    const version = field(message, 'version');
    const report = (path: string, text: string) => {
      problems.push({
        index,
        messageId: typeof id === 'string' ? id : null,
        type: typeof type === 'string' ? type : null,
        path,
        message: text,
      });
    };

    for (const issue of issuesOf(envelopeSchema, message)) report(joinPath(issue.path), issue.message);

    // Without a usable type and version there is no contract to check `data` against; the
    // envelope issues above already say why.
    if (typeof type !== 'string' || typeof version !== 'number') return;
    const contract = contracts.find((candidate) => candidate.type === type && candidate.version === version);
    if (contract === undefined) {
      report('type', `No contract for ${type} version ${version}`);
      return;
    }
    for (const issue of issuesOf(contract.data, field(message, 'data'))) {
      report(joinPath(issue.path, 'data'), issue.message);
    }
  });
  return { ok: problems.length === 0, checked: messages.length, problems };
}

/** A deep copy with the unknown field added to every plain object, arrays walked through. */
function withUnknownFields(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item: unknown) => withUnknownFields(item));
  if (typeof value === 'object' && value !== null) {
    const copy: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) copy[key] = withUnknownFields(item);
    copy[UNKNOWN_FIELD] = UNKNOWN_VALUE;
    return copy;
  }
  return value;
}

export async function verifyConsumer(
  contract: EventContract,
  handle: (data: unknown) => Promise<void> | void,
): Promise<ConsumerReport> {
  const failures: ConsumerFailure[] = [];
  const attempt = async (example: number, variant: ConsumerFailure['variant'], data: unknown) => {
    try {
      await handle(data);
    } catch (error) {
      failures.push({ example, variant, error: error instanceof Error ? error.message : String(error) });
    }
  };
  // Sequential on purpose: failures come back in a stable order, and a handler that shares
  // state between calls (a fake repository) sees one call at a time.
  for (const [index, example] of contract.examples.entries()) {
    await attempt(index, 'as-is', structuredClone(example));
    await attempt(index, 'with-unknown-fields', withUnknownFields(example));
  }
  return { ok: failures.length === 0, failures };
}

export function checkCompatibility(previous: EventContract, next: EventContract): CompatibilityReport {
  if (previous.type !== next.type) {
    throw new TypeError(`Cannot compare ${previous.type} with ${next.type}: they are different events`);
  }
  const breaks: CompatibilityBreak[] = [];
  const check = (
    direction: CompatibilityBreak['direction'],
    examples: readonly unknown[],
    schema: z.ZodType,
  ) => {
    examples.forEach((example, index) => {
      for (const issue of issuesOf(schema, example)) {
        breaks.push({ direction, example: index, path: joinPath(issue.path), message: issue.message });
      }
    });
  };
  // Backward: consumers already on `next` still receive messages produced with `previous`.
  check('backward', previous.examples, next.data);
  // Forward: consumers still on `previous` receive messages produced with `next`.
  check('forward', next.examples, previous.data);
  return { compatible: breaks.length === 0, breaks };
}
