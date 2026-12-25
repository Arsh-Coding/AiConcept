// Type tests: checked by `tsc` (npm run lab 1.1), never executed.
import { expectTypeOf } from 'vitest';
import { isErrnoException } from '#impl/1.1-typescript/errors.ts';

export function errnoTypeTests(error: unknown): void {
  if (isErrnoException(error)) {
    // The guard narrows `unknown` to an Error whose `code` is a string.
    expectTypeOf(error).toExtend<Error>();
    expectTypeOf(error.code).toEqualTypeOf<string>();
  }
}
