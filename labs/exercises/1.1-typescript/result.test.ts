import { describe, expect, it, vi } from 'vitest';
import {
  andThen,
  combine,
  err,
  fromPromise,
  map,
  mapErr,
  ok,
  unwrapOr,
} from '#impl/1.1-typescript/result.ts';

describe('ok and err', () => {
  it('wrap a value', () => {
    expect(ok(1)).toEqual({ ok: true, value: 1 });
    expect(err('boom')).toEqual({ ok: false, error: 'boom' });
  });
});

describe('map', () => {
  it('transforms a success', () => {
    expect(map(ok(2), (n) => n * 3)).toEqual({ ok: true, value: 6 });
  });

  it('passes a failure through without calling fn', () => {
    const fn = vi.fn((n: number) => n * 3);
    expect(map(err('e'), fn)).toEqual({ ok: false, error: 'e' });
    expect(fn).not.toHaveBeenCalled();
  });
});

describe('mapErr', () => {
  it('transforms a failure and passes a success through', () => {
    expect(mapErr(err('boom'), (e) => ({ wrapped: e }))).toEqual({ ok: false, error: { wrapped: 'boom' } });
    expect(mapErr(ok(1), (e: string) => e.toUpperCase())).toEqual({ ok: true, value: 1 });
  });
});

describe('andThen', () => {
  const half = (n: number) => (n % 2 === 0 ? ok(n / 2) : err('odd' as const));

  it('chains steps that can fail', () => {
    expect(andThen(ok(8), half)).toEqual({ ok: true, value: 4 });
    expect(andThen(ok(3), half)).toEqual({ ok: false, error: 'odd' });
  });

  it('stops at the first failure', () => {
    const fn = vi.fn(half);
    expect(andThen(err('earlier' as const), fn)).toEqual({ ok: false, error: 'earlier' });
    expect(fn).not.toHaveBeenCalled();
  });
});

describe('unwrapOr', () => {
  it('returns the value or the fallback', () => {
    expect(unwrapOr(ok(5), 0)).toBe(5);
    expect(unwrapOr(err('e'), 0)).toBe(0);
  });
});

describe('fromPromise', () => {
  it('resolves to ok for a fulfilled promise', async () => {
    await expect(fromPromise(Promise.resolve(42), () => 'failed')).resolves.toEqual({ ok: true, value: 42 });
  });

  it('resolves to err for a rejected promise and passes the reason to mapError', async () => {
    const reason = new Error('network down');
    const mapError = vi.fn((cause: unknown) => (cause instanceof Error ? cause.message : 'unknown'));
    await expect(fromPromise(Promise.reject(reason), mapError)).resolves.toEqual({
      ok: false,
      error: 'network down',
    });
    expect(mapError).toHaveBeenCalledWith(reason);
  });
});

describe('combine', () => {
  it('collects all values in order', () => {
    expect(combine([ok(1), ok(2), ok(3)])).toEqual({ ok: true, value: [1, 2, 3] });
  });

  it('returns the first failure', () => {
    expect(combine([ok(1), err('first'), err('second')])).toEqual({ ok: false, error: 'first' });
  });

  it('gives ok([]) for an empty list', () => {
    expect(combine([])).toEqual({ ok: true, value: [] });
  });
});
