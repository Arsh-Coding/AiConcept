/** Reference solution for lab 1.5. */
import type { Pool } from 'pg';

export type Db = Pick<Pool, 'query'>;

export async function planCounts(db: Db): Promise<{ plan: string; orgs: number }[]> {
  const { rows } = await db.query<{ plan: string; orgs: number }>(
    `SELECT plan, count(*)::int AS orgs FROM orgs GROUP BY plan ORDER BY plan`,
  );
  return rows;
}

export async function orgsWithoutAdmins(db: Db): Promise<number[]> {
  // NOT EXISTS stops at the first matching admin and handles NULLs safely (unlike NOT IN).
  const { rows } = await db.query<{ id: number }>(
    `SELECT o.id FROM orgs o
     WHERE NOT EXISTS (SELECT 1 FROM users u WHERE u.org_id = o.id AND u.role = 'admin')
     ORDER BY o.id`,
  );
  return rows.map((row) => row.id);
}

export async function revenueByMonth(
  db: Db,
  year: number,
): Promise<{ month: string; revenueCents: number }[]> {
  // generate_series produces every month, so months without invoices still get a row.
  const { rows } = await db.query<{ month: string; revenueCents: number }>(
    `WITH months AS (
       SELECT generate_series(make_timestamptz($1, 1, 1, 0, 0, 0, 'UTC'),
                              make_timestamptz($1, 12, 1, 0, 0, 0, 'UTC'),
                              interval '1 month') AS month
     )
     SELECT to_char(m.month AT TIME ZONE 'UTC', 'YYYY-MM') AS month,
            COALESCE(sum(i.amount_cents), 0)::int AS "revenueCents"
     FROM months m
     LEFT JOIN invoices i
       ON i.status = 'paid'
      AND i.issued_at >= m.month
      AND i.issued_at < m.month + interval '1 month'
     GROUP BY m.month
     ORDER BY m.month`,
    [year],
  );
  return rows;
}

export async function topOrgsByRevenue(
  db: Db,
  limit: number,
): Promise<{ orgId: number; revenueCents: number }[]> {
  const { rows } = await db.query<{ orgId: number; revenueCents: number }>(
    `SELECT org_id AS "orgId", sum(amount_cents)::int AS "revenueCents"
     FROM invoices WHERE status = 'paid'
     GROUP BY org_id
     ORDER BY "revenueCents" DESC, org_id
     LIMIT $1`,
    [limit],
  );
  return rows;
}

export async function runningTotals(
  db: Db,
  orgId: number,
): Promise<{ invoiceId: number; amountCents: number; runningTotalCents: number }[]> {
  const { rows } = await db.query<{ invoiceId: number; amountCents: number; runningTotalCents: number }>(
    `SELECT id AS "invoiceId",
            amount_cents AS "amountCents",
            (sum(amount_cents) OVER (ORDER BY issued_at, id))::int AS "runningTotalCents"
     FROM invoices
     WHERE org_id = $1 AND status = 'paid'
     ORDER BY issued_at, id`,
    [orgId],
  );
  return rows;
}

export async function latestInvoicePerOrg(
  db: Db,
): Promise<{ orgId: number; invoiceId: number; issuedAt: Date }[]> {
  // DISTINCT ON keeps the first row of each org_id group in the ORDER BY order.
  const { rows } = await db.query<{ orgId: number; invoiceId: number; issuedAt: Date }>(
    `SELECT DISTINCT ON (org_id) org_id AS "orgId", id AS "invoiceId", issued_at AS "issuedAt"
     FROM invoices
     ORDER BY org_id, issued_at DESC, id DESC`,
  );
  return rows;
}

export async function teamTree(
  db: Db,
  rootTeamId: number,
): Promise<{ id: number; name: string; depth: number }[]> {
  const { rows } = await db.query<{ id: number; name: string; depth: number }>(
    `WITH RECURSIVE tree AS (
       SELECT id, name, 0 AS depth FROM teams WHERE id = $1
       UNION ALL
       SELECT t.id, t.name, tree.depth + 1 FROM teams t JOIN tree ON t.parent_id = tree.id
     )
     SELECT id, name, depth FROM tree ORDER BY depth, id`,
    [rootTeamId],
  );
  return rows;
}

export async function recordUsage(db: Db, orgId: number, day: string, calls: number): Promise<number> {
  // One atomic statement: the conflict handling and the increment happen under the row lock,
  // so concurrent requests can't overwrite each other (no read-modify-write in application code).
  const { rows } = await db.query<{ api_calls: number }>(
    `INSERT INTO daily_usage (org_id, day, api_calls) VALUES ($1, $2, $3)
     ON CONFLICT (org_id, day) DO UPDATE SET api_calls = daily_usage.api_calls + EXCLUDED.api_calls
     RETURNING api_calls`,
    [orgId, day, calls],
  );
  return rows[0]?.api_calls ?? 0;
}

export async function usersByEmailDomain(db: Db, domain: string): Promise<{ id: number; email: string }[]> {
  // The domain travels as a parameter, so it can never change the query's structure.
  // Comparing the part after '@' exactly (instead of LIKE) also stops wildcard tricks.
  const { rows } = await db.query<{ id: number; email: string }>(
    `SELECT id, email FROM users WHERE split_part(email, '@', 2) = $1 ORDER BY id`,
    [domain],
  );
  return rows;
}
