import { describe, expect, it } from 'vitest';
import { assertNever } from '#impl/1.1-typescript/never.ts';

type Plan = 'free' | 'pro';
type Shape = { kind: 'circle' } | { kind: 'square' };

function planLimit(plan: Plan): number {
  switch (plan) {
    case 'free':
      return 3;
    case 'pro':
      return 50;
    default:
      return assertNever(plan);
  }
}

function shapeName(shape: Shape): string {
  switch (shape.kind) {
    case 'circle':
      return 'circle';
    case 'square':
      return 'square';
    default:
      return assertNever(shape);
  }
}

describe('assertNever', () => {
  // Types can't stop bad data that arrives at runtime, e.g. from JSON or an older client.
  it('throws an error that names the unexpected value', () => {
    expect(() => planLimit(JSON.parse('"enterprise"') as Plan)).toThrow(Error);
    expect(() => planLimit(JSON.parse('"enterprise"') as Plan)).toThrow('"enterprise"');
    expect(() => shapeName(JSON.parse('{"kind":"triangle"}') as Shape)).toThrow('{"kind":"triangle"}');
  });

  it('is never reached for known values', () => {
    expect(planLimit('pro')).toBe(50);
    expect(shapeName({ kind: 'square' })).toBe('square');
  });
});
