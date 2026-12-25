import { describe, expect, it } from 'vitest';
import {
  formatTraceparent,
  newSpanContext,
  parseTraceparent,
  type RandomHex,
  type TraceContext,
} from '#impl/5.3-observability/traceparent.ts';

const TRACE = '4bf92f3577b34da6a3ce929d0e0e4736';
const PARENT = '00f067aa0ba902b7';

/** A random source with one queue per size, so the order of trace and span draws doesn't matter. */
function scripted(values: Record<number, string[]>): RandomHex {
  return (bytes) => {
    const next = values[bytes]?.shift();
    if (next === undefined) throw new Error(`no scripted value left for ${bytes} bytes`);
    return next;
  };
}

function thrownBy(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('Not implemented yet')) throw error;
    return error;
  }
  return undefined;
}

describe('1. parseTraceparent', () => {
  it('parses the examples from the specification', () => {
    expect(parseTraceparent(`00-${TRACE}-${PARENT}-01`)).toEqual({
      traceId: TRACE,
      parentId: PARENT,
      sampled: true,
    });
    expect(parseTraceparent(`00-${TRACE}-${PARENT}-00`)).toEqual({
      traceId: TRACE,
      parentId: PARENT,
      sampled: false,
    });
  });

  it.each([
    ['01', true],
    ['09', true],
    ['ff', true],
    ['00', false],
    ['02', false],
    ['fe', false],
  ])('reads only the sampled bit of flags %s', (flags, sampled) => {
    expect(parseTraceparent(`00-${TRACE}-${PARENT}-${flags}`)?.sampled).toBe(sampled);
  });

  it('trims spaces and tabs around the value', () => {
    expect(parseTraceparent(` \t00-${TRACE}-${PARENT}-01 `)).toEqual({
      traceId: TRACE,
      parentId: PARENT,
      sampled: true,
    });
  });

  it.each([
    ['a higher version with extra fields', `cc-${TRACE}-${PARENT}-01-what-the-future-will-bring`],
    ['a higher version with exactly the known fields', `01-${TRACE}-${PARENT}-01`],
    ['a higher version with an empty extra field', `fe-${TRACE}-${PARENT}-09-`],
  ])('parses %s leniently', (_label, header) => {
    expect(parseTraceparent(header)).toEqual({ traceId: TRACE, parentId: PARENT, sampled: true });
  });

  it.each([
    ['undefined', undefined],
    ['empty', ''],
    ['version ff', `ff-${TRACE}-${PARENT}-01`],
    ['an uppercase version', `0A-${TRACE}-${PARENT}-01`],
    ['a version that is not hex', `0x-${TRACE}-${PARENT}-01`],
    ['a one-digit version', `0-${TRACE}-${PARENT}-01`],
    ['version 00 with extra fields', `00-${TRACE}-${PARENT}-01-extra`],
    ['version 00 with a trailing character', `00-${TRACE}-${PARENT}-01x`],
    ['a higher version whose flags run on', `cc-${TRACE}-${PARENT}-01x`],
    ['a higher version that is too short', `cc-${TRACE}-${PARENT}-1`],
    ['an uppercase trace ID', `00-${TRACE.toUpperCase()}-${PARENT}-01`],
    ['an uppercase parent-id', `00-${TRACE}-00F067AA0BA902B7-01`],
    ['uppercase flags', `00-${TRACE}-${PARENT}-0F`],
    ['an all-zero trace ID', `00-${'0'.repeat(32)}-${PARENT}-01`],
    ['an all-zero parent-id', `00-${TRACE}-${'0'.repeat(16)}-01`],
    ['a short trace ID', `00-${TRACE.slice(1)}-${PARENT}-01`],
    ['a long parent-id', `00-${TRACE}-${PARENT}0-01`],
    ['a non-hex character', `00-${TRACE.slice(0, 31)}g-${PARENT}-01`],
    ['underscores instead of dashes', `00_${TRACE}_${PARENT}_01`],
    ['a missing field', `00-${TRACE}-01`],
    ['an oversized higher version', `cc-${TRACE}-${PARENT}-01-${'x'.repeat(250)}`],
  ])('ignores %s', (_label, header) => {
    expect(parseTraceparent(header)).toBeUndefined();
  });
});

describe('1. formatTraceparent', () => {
  it('writes version 00 and the sampled flag', () => {
    expect(formatTraceparent({ traceId: TRACE, parentId: PARENT, sampled: true })).toBe(
      `00-${TRACE}-${PARENT}-01`,
    );
    expect(formatTraceparent({ traceId: TRACE, parentId: PARENT, sampled: false })).toBe(
      `00-${TRACE}-${PARENT}-00`,
    );
  });

  it('answers a higher version with version 00, dropping unknown flags and fields', () => {
    const parsed = parseTraceparent(`cc-${TRACE}-${PARENT}-ff-future`);
    if (parsed === undefined) throw new Error('expected a context');
    expect(formatTraceparent(parsed)).toBe(`00-${TRACE}-${PARENT}-01`);
  });

  it.each<[string, TraceContext]>([
    ['a short trace ID', { traceId: 'abc', parentId: PARENT, sampled: true }],
    ['an uppercase parent-id', { traceId: TRACE, parentId: PARENT.toUpperCase(), sampled: true }],
    ['an all-zero trace ID', { traceId: '0'.repeat(32), parentId: PARENT, sampled: true }],
    ['an all-zero parent-id', { traceId: TRACE, parentId: '0'.repeat(16), sampled: false }],
  ])('refuses to write %s', (_label, context) => {
    expect(thrownBy(() => formatTraceparent(context))).toBeInstanceOf(TypeError);
  });

  it('round-trips through the parser', () => {
    const context = { traceId: TRACE, parentId: PARENT, sampled: false };
    expect(parseTraceparent(formatTraceparent(context))).toEqual(context);
  });
});

describe('1. newSpanContext', () => {
  const SPAN = 'b7ad6b7169203331';

  it('continues the parent trace with a new span ID and the parent sampling decision', () => {
    const parent = { traceId: TRACE, parentId: PARENT, sampled: false };
    expect(newSpanContext(parent, scripted({ 8: [SPAN] }), true)).toEqual({
      traceId: TRACE,
      parentId: SPAN,
      sampled: false,
    });
  });

  it('starts a new trace without a parent, sampled as decided for new traces', () => {
    const random = scripted({
      16: ['0af7651916cd43dd8448eb211c80319c', 'a'.repeat(32)],
      8: [SPAN, 'c'.repeat(16)],
    });
    expect(newSpanContext(undefined, random, true)).toEqual({
      traceId: '0af7651916cd43dd8448eb211c80319c',
      parentId: SPAN,
      sampled: true,
    });
    expect(newSpanContext(undefined, random, false)).toEqual({
      traceId: 'a'.repeat(32),
      parentId: 'c'.repeat(16),
      sampled: false,
    });
  });

  it('draws again when the random source returns an all-zero ID', () => {
    const random = scripted({ 16: ['0'.repeat(32), TRACE], 8: ['0'.repeat(16), SPAN] });
    expect(newSpanContext(undefined, random, true)).toEqual({
      traceId: TRACE,
      parentId: SPAN,
      sampled: true,
    });
  });

  it('asks for 16 bytes for a trace ID and 8 for a span ID', () => {
    const sizes: number[] = [];
    newSpanContext(
      undefined,
      (bytes) => {
        sizes.push(bytes);
        return bytes === 16 ? TRACE : SPAN;
      },
      true,
    );
    expect([...sizes].sort((a, b) => a - b)).toEqual([8, 16]);
  });
});
