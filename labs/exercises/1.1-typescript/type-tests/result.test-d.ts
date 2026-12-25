// Type tests: checked by `tsc` (npm run lab 1.1), never executed.
import { expectTypeOf } from 'vitest';
import {
  andThen,
  combine,
  err,
  fromPromise,
  map,
  mapErr,
  ok,
  unwrapOr,
  type Err,
  type Ok,
  type Result,
} from '#impl/1.1-typescript/result.ts';

declare const numberOrE1: Result<number, 'e1'>;
declare const many: Result<number, 'e1'>[];

export function resultTypeTests(): void {
  expectTypeOf(ok(1)).toEqualTypeOf<Ok<number>>();
  expectTypeOf(err('boom' as const)).toEqualTypeOf<Err<'boom'>>();

  // map keeps the error type and changes the value type.
  expectTypeOf(map(numberOrE1, (n) => String(n))).toEqualTypeOf<Result<string, 'e1'>>();

  // mapErr keeps the value type and changes the error type.
  expectTypeOf(mapErr(numberOrE1, (e) => e.length)).toEqualTypeOf<Result<number, number>>();

  // andThen's error type is the union of both steps' error types.
  const positive = (n: number): Result<boolean, 'e2'> => (n > 0 ? ok(true) : err('e2' as const));
  expectTypeOf(andThen(numberOrE1, positive)).toEqualTypeOf<Result<boolean, 'e1' | 'e2'>>();

  expectTypeOf(unwrapOr(numberOrE1, 0)).toEqualTypeOf<number>();
  expectTypeOf(fromPromise(Promise.resolve(1), () => 'failed' as const)).toEqualTypeOf<
    Promise<Result<number, 'failed'>>
  >();
  expectTypeOf(combine(many)).toEqualTypeOf<Result<number[], 'e1'>>();
}
