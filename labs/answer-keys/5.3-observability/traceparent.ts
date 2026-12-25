/** Reference solution for lab 5.3-observability, exercise 1. */

export interface TraceContext {
  readonly traceId: string;
  readonly parentId: string;
  readonly sampled: boolean;
}

export type RandomHex = (bytes: number) => string;

const HEX = /^[0-9a-f]+$/;
const MAX_LENGTH = 256;

function isId(value: string, length: number): boolean {
  return value.length === length && HEX.test(value) && !/^0+$/.test(value);
}

export function parseTraceparent(value: string | undefined): TraceContext | undefined {
  if (value === undefined || value.length > MAX_LENGTH) return undefined;
  const header = value.replace(/^[ \t]+|[ \t]+$/g, '');

  const version = header.slice(0, 2);
  if (!/^[0-9a-f]{2}$/.test(version) || header[2] !== '-' || version === 'ff') return undefined;
  // Version 00 has an exact format. A higher version may append fields after the flags.
  if (version === '00' ? header.length !== 55 : header.length < 55) return undefined;
  if (header.length > 55 && header[55] !== '-') return undefined;
  if (header[35] !== '-' || header[52] !== '-') return undefined;

  const traceId = header.slice(3, 35);
  const parentId = header.slice(36, 52);
  const flags = header.slice(53, 55);
  if (!isId(traceId, 32) || !isId(parentId, 16) || !/^[0-9a-f]{2}$/.test(flags)) return undefined;
  // Bit field: mask instead of comparing the whole byte with "01".
  return { traceId, parentId, sampled: (Number.parseInt(flags, 16) & 0x01) === 0x01 };
}

export function formatTraceparent(context: TraceContext): string {
  if (!isId(context.traceId, 32) || !isId(context.parentId, 16)) {
    throw new TypeError(
      'Invalid trace context: IDs must be lowercase hex of the right length and not all zeros',
    );
  }
  return `00-${context.traceId}-${context.parentId}-${context.sampled ? '01' : '00'}`;
}

function newId(random: RandomHex, bytes: number): string {
  // An all-zero ID is invalid. With real randomness the first draw is fine (a 2^-64 chance otherwise).
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const id = random(bytes);
    if (isId(id, bytes * 2)) return id;
  }
  throw new Error(`The random source gave no valid ${bytes}-byte ID in 10 draws`);
}

export function newSpanContext(
  parent: TraceContext | undefined,
  random: RandomHex,
  sampleNewTrace: boolean,
): TraceContext {
  const spanId = newId(random, 8);
  if (parent !== undefined) return { traceId: parent.traceId, parentId: spanId, sampled: parent.sampled };
  return { traceId: newId(random, 16), parentId: spanId, sampled: sampleNewTrace };
}
