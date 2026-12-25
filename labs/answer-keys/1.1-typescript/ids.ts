/** Reference solution for lab 1.1, exercise 4. */
import { err, ok, type Result } from './result.ts';

// `declare const` creates a type-only symbol: no runtime code, so Node can strip it.
declare const orgIdBrand: unique symbol;
declare const userIdBrand: unique symbol;

export type OrgId = string & { readonly [orgIdBrand]: true };
export type UserId = string & { readonly [userIdBrand]: true };

export interface InvalidId {
  readonly code: 'invalid_id';
  readonly kind: 'org' | 'user';
  readonly value: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseOrgId(value: string): Result<OrgId, InvalidId> {
  if (!UUID.test(value)) return err({ code: 'invalid_id', kind: 'org', value });
  // The only place a string becomes an OrgId: after validation.
  return ok(value.toLowerCase() as OrgId);
}

export function parseUserId(value: string): Result<UserId, InvalidId> {
  if (!UUID.test(value)) return err({ code: 'invalid_id', kind: 'user', value });
  return ok(value.toLowerCase() as UserId);
}
