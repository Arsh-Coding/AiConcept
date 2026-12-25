/**
 * Exercise 7 (checkpoint 1.8): keyset pagination.
 *
 * OFFSET pagination re-reads and skips every earlier row (slow on deep pages) and shifts when rows
 * are inserted while someone is paging (duplicates and gaps). Keyset pagination remembers where the
 * last page ended and continues from there: WHERE (created_at, id) < ($lastCreatedAt, $lastId).
 *
 * TODO: return one page of an org's events, newest first (created_at DESC, then id DESC).
 * - `cursor` is undefined for the first page. `nextCursor` is null on the last page.
 * - The cursor is opaque to callers: encode the last row's position (for example as base64url JSON).
 * - Throw an Error whose message contains "invalid cursor" for a cursor you didn't produce.
 * - Use one indexed query per page: the test checks the plan has no Sort and no Seq Scan, which
 *   your orgFeed index from exercise 6 makes possible.
 */
import type { Pool } from 'pg';
import { todo } from '../../todo.ts';

export interface EventRow {
  readonly id: number;
  readonly type: string;
  readonly createdAt: Date;
}

export interface Page {
  readonly items: EventRow[];
  readonly nextCursor: string | null;
}

export function listOrgEvents(
  db: Pick<Pool, 'query'>,
  orgId: number,
  options: { readonly limit: number; readonly cursor?: string },
): Promise<Page> {
  return todo('1.8', 'listOrgEvents', db, orgId, options);
}
