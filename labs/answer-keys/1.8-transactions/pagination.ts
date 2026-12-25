/** Reference solution for lab 1.8, exercise 7. */
import type { Pool } from 'pg';
import { z } from 'zod';

export interface EventRow {
  readonly id: number;
  readonly type: string;
  readonly createdAt: Date;
}

export interface Page {
  readonly items: EventRow[];
  readonly nextCursor: string | null;
}

// The cursor carries the last row's sort key. Callers treat it as opaque; we validate it like input.
const cursorSchema = z.object({ createdAt: z.iso.datetime(), id: z.number().int().positive() });

function encodeCursor(row: EventRow): string {
  return Buffer.from(JSON.stringify({ createdAt: row.createdAt.toISOString(), id: row.id })).toString(
    'base64url',
  );
}

function decodeCursor(cursor: string): z.infer<typeof cursorSchema> {
  try {
    return cursorSchema.parse(JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')));
  } catch {
    throw new Error('invalid cursor');
  }
}

export async function listOrgEvents(
  db: Pick<Pool, 'query'>,
  orgId: number,
  options: { readonly limit: number; readonly cursor?: string },
): Promise<Page> {
  const after = options.cursor === undefined ? undefined : decodeCursor(options.cursor);
  // Fetch one extra row to know whether another page exists without a second query.
  // The row comparison (created_at, id) < (...) matches the index order exactly.
  const { rows } = await db.query<{ id: string; type: string; createdAt: Date }>(
    `SELECT id, type, created_at AS "createdAt" FROM events
     WHERE org_id = $1
       AND ($2::timestamptz IS NULL OR (created_at, id) < ($2::timestamptz, $3::bigint))
     ORDER BY created_at DESC, id DESC
     LIMIT $4`,
    [orgId, after?.createdAt ?? null, after?.id ?? null, options.limit + 1],
  );
  const items = rows
    .slice(0, options.limit)
    .map((row) => ({ id: Number(row.id), type: row.type, createdAt: row.createdAt }));
  const last = items.at(-1);
  return { items, nextCursor: rows.length > options.limit && last !== undefined ? encodeCursor(last) : null };
}
