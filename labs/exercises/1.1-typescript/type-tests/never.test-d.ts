// Type tests: checked by `tsc` (npm run lab 1.1), never executed.
import { assertNever } from '#impl/1.1-typescript/never.ts';

type Shape = { kind: 'circle'; radius: number } | { kind: 'square'; side: number };

export function area(shape: Shape): number {
  switch (shape.kind) {
    case 'circle':
      return Math.PI * shape.radius ** 2;
    case 'square':
      return shape.side ** 2;
    default:
      // Compiles because every kind is handled, so `shape` is `never` here.
      return assertNever(shape);
  }
}

export function incomplete(shape: Shape): number {
  switch (shape.kind) {
    case 'circle':
      return Math.PI * shape.radius ** 2;
    default:
      // @ts-expect-error 'square' isn't handled, so `shape` isn't `never` and this must not compile.
      return assertNever(shape);
  }
}

export function wrongArgument(): never {
  // @ts-expect-error a string is not `never`.
  return assertNever('a string');
}
