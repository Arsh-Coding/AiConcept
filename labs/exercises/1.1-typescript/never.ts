/**
 * Exercise 1 (checkpoint 1.1): exhaustiveness checks.
 *
 * Call `assertNever(value)` in the `default` branch of a switch over a union. If every member
 * of the union is handled, `value` has type `never` there and the call compiles. If someone adds
 * a new member later, the call stops compiling and points at the switch that needs updating.
 *
 * TODO:
 * 1. Change the parameter type so passing anything except `never` is a compile error
 *    (type-tests/never.test-d.ts checks this).
 * 2. At runtime it should throw an Error whose message includes the unexpected value
 *    (JSON-encoded), in case bad data arrives from outside the type system.
 */
import { todo } from '../../todo.ts';

export function assertNever(value: unknown): never {
  return todo('1.1', 'assertNever', value);
}
