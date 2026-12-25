/**
 * Exercise 4 (checkpoint 1.1): branded IDs.
 *
 * Every ID in the SaaS platform is a UUID string, so `getMembers(userId, orgId)` with the
 * arguments swapped compiles fine and fails at runtime, or worse, returns the wrong tenant's data.
 * Branded types make that a compile error.
 *
 * TODO:
 * 1. Brand `OrgId` and `UserId` so that a plain string, or one kind of ID, can't be used where
 *    the other is expected. A branded ID must still be usable as a string.
 *    type-tests/ids.test-d.ts checks this. Your brand must be erasable: no enums, no classes.
 * 2. Implement the parsers. Accept a UUID in any letter case (8-4-4-4-12 hex digits) and return
 *    it lowercased. Reject anything else with an InvalidId error.
 */
import { todo } from '../../todo.ts';
import type { Result } from './result.ts';

export type OrgId = string;
export type UserId = string;

export interface InvalidId {
  readonly code: 'invalid_id';
  readonly kind: 'org' | 'user';
  readonly value: string;
}

export function parseOrgId(value: string): Result<OrgId, InvalidId> {
  return todo('1.1', 'parseOrgId', value);
}

export function parseUserId(value: string): Result<UserId, InvalidId> {
  return todo('1.1', 'parseUserId', value);
}
