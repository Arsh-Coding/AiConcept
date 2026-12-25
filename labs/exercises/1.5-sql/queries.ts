/**
 * Lab 1.5 (checkpoint 1.5): SQL you'll use every week.
 *
 * Each function receives a database handle and must answer with ONE SQL statement (CTEs and
 * subqueries are fine). Compute in SQL, not in JavaScript after fetching rows. Always pass values
 * as parameters ($1, $2, ...), never by building the SQL string.
 *
 * Explore the data first: dataset/model.ts explains it, and compose.yaml starts a database you can
 * query with psql. The node-postgres driver returns count(*) and sum() as strings (they're bigint
 * or numeric in PostgreSQL), so cast them, e.g. count(*)::int, when the result fits in a number.
 */
import type { Pool } from 'pg';
import { todo } from '../../todo.ts';

export type Db = Pick<Pool, 'query'>;

/** 1. How many orgs are on each plan, ordered by plan name. (GROUP BY) */
export function planCounts(db: Db): Promise<{ plan: string; orgs: number }[]> {
  return todo('1.5', 'planCounts', db);
}

/** 2. IDs of orgs that have no admin user, ascending. (anti-join: NOT EXISTS or LEFT JOIN ... IS NULL) */
export function orgsWithoutAdmins(db: Db): Promise<number[]> {
  return todo('1.5', 'orgsWithoutAdmins', db);
}

/**
 * 3. Paid revenue per month of `year`: exactly 12 rows, January first, `month` formatted 'YYYY-MM',
 * including months with no paid invoices (revenueCents 0). Use UTC months.
 * (generate_series, LEFT JOIN, date_trunc, COALESCE)
 */
export function revenueByMonth(db: Db, year: number): Promise<{ month: string; revenueCents: number }[]> {
  return todo('1.5', 'revenueByMonth', db, year);
}

/** 4. The `limit` orgs with the most paid revenue, highest first; ties broken by orgId ascending. */
export function topOrgsByRevenue(db: Db, limit: number): Promise<{ orgId: number; revenueCents: number }[]> {
  return todo('1.5', 'topOrgsByRevenue', db, limit);
}

/**
 * 5. Every paid invoice of one org in issue order, with the running total of paid revenue so far.
 * (window function: SUM(...) OVER (ORDER BY ...))
 */
export function runningTotals(
  db: Db,
  orgId: number,
): Promise<{ invoiceId: number; amountCents: number; runningTotalCents: number }[]> {
  return todo('1.5', 'runningTotals', db, orgId);
}

/**
 * 6. The most recent invoice (any status) of each org, ordered by orgId. If two invoices share the
 * latest issued_at, take the higher id. (DISTINCT ON, or ROW_NUMBER() OVER (PARTITION BY ...))
 */
export function latestInvoicePerOrg(db: Db): Promise<{ orgId: number; invoiceId: number; issuedAt: Date }[]> {
  return todo('1.5', 'latestInvoicePerOrg', db);
}

/**
 * 7. A team and everything under it, with depth (0 for the team itself), ordered by depth, then id.
 * (WITH RECURSIVE)
 */
export function teamTree(db: Db, rootTeamId: number): Promise<{ id: number; name: string; depth: number }[]> {
  return todo('1.5', 'teamTree', db, rootTeamId);
}

/**
 * 8. Add `calls` to an org's API usage for `day` ('YYYY-MM-DD'), creating the row if needed, and
 * return the new total. Must be correct when many requests do this at the same moment.
 * (INSERT ... ON CONFLICT ... DO UPDATE ... RETURNING)
 */
export function recordUsage(db: Db, orgId: number, day: string, calls: number): Promise<number> {
  return todo('1.5', 'recordUsage', db, orgId, day, calls);
}

/**
 * 9. Users whose email is at exactly `domain`, ordered by id.
 *
 * This one already works, but it's vulnerable to SQL injection. Run the tests to see what an
 * attacker can do with it, then fix it. Treat the domain as data: a user searching for "%" or
 * "acme.%" must not match anything.
 */
export async function usersByEmailDomain(db: Db, domain: string): Promise<{ id: number; email: string }[]> {
  const { rows } = await db.query<{ id: number; email: string }>(
    `SELECT id, email FROM users WHERE email LIKE '%@${domain}' ORDER BY id`,
  );
  return rows;
}
