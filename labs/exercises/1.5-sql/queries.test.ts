import { readFile } from 'node:fs/promises';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  latestInvoicePerOrg,
  orgsWithoutAdmins,
  planCounts,
  recordUsage,
  revenueByMonth,
  runningTotals,
  teamTree,
  topOrgsByRevenue,
  usersByEmailDomain,
} from '#impl/1.5-sql/queries.ts';
import {
  allInvoices,
  ORG_COUNT,
  orgPlan,
  USER_COUNT,
  userEmail,
  userOrg,
  userRole,
} from './dataset/model.ts';

let container: StartedPostgreSqlContainer | undefined;
let pool: pg.Pool;

beforeAll(async () => {
  container = await new PostgreSqlContainer('postgres:18-alpine').start();
  pool = new pg.Pool({ connectionString: container.getConnectionUri(), max: 25 });
  await pool.query(await readFile(new URL('./dataset/schema.sql', import.meta.url), 'utf8'));
  await pool.query(await readFile(new URL('./dataset/seed.sql', import.meta.url), 'utf8'));
});

afterAll(async () => {
  await pool.end();
  await container?.stop();
});

const range = (from: number, to: number): number[] =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);
const paid = () => allInvoices().filter((invoice) => invoice.status === 'paid');

describe('lab 1.5 queries', () => {
  it('1. planCounts', async () => {
    const counts = { enterprise: 0, free: 0, pro: 0 };
    for (const id of range(1, ORG_COUNT)) counts[orgPlan(id)] += 1;
    await expect(planCounts(pool)).resolves.toEqual([
      { plan: 'enterprise', orgs: counts.enterprise },
      { plan: 'free', orgs: counts.free },
      { plan: 'pro', orgs: counts.pro },
    ]);
  });

  it('2. orgsWithoutAdmins', async () => {
    const withAdmin = new Set(
      range(1, USER_COUNT)
        .filter((id) => userRole(id) === 'admin')
        .map(userOrg),
    );
    await expect(orgsWithoutAdmins(pool)).resolves.toEqual(
      range(1, ORG_COUNT).filter((id) => !withAdmin.has(id)),
    );
  });

  it('3. revenueByMonth includes months without revenue', async () => {
    const expected = range(0, 11).map((month) => ({
      month: `2025-${String(month + 1).padStart(2, '0')}`,
      revenueCents: paid()
        .filter(
          (invoice) => invoice.issuedAt.getUTCFullYear() === 2025 && invoice.issuedAt.getUTCMonth() === month,
        )
        .reduce((sum, invoice) => sum + invoice.amountCents, 0),
    }));
    expect(expected[6]?.revenueCents, 'July 2025 has only voided invoices').toBe(0);
    await expect(revenueByMonth(pool, 2025)).resolves.toEqual(expected);
  });

  it('3. revenueByMonth for a year without any invoices', async () => {
    const result = await revenueByMonth(pool, 2030);
    expect(result).toHaveLength(12);
    expect(result.every((row) => row.revenueCents === 0)).toBe(true);
    expect(result[0]?.month).toBe('2030-01');
  });

  it('4. topOrgsByRevenue', async () => {
    const totals = new Map<number, number>();
    for (const invoice of paid())
      totals.set(invoice.orgId, (totals.get(invoice.orgId) ?? 0) + invoice.amountCents);
    const expected = [...totals.entries()]
      .map(([orgId, revenueCents]) => ({ orgId, revenueCents }))
      .sort((a, b) => b.revenueCents - a.revenueCents || a.orgId - b.orgId)
      .slice(0, 5);
    await expect(topOrgsByRevenue(pool, 5)).resolves.toEqual(expected);
  });

  it('5. runningTotals', async () => {
    let total = 0;
    const expected = paid()
      .filter((invoice) => invoice.orgId === 7)
      .sort((a, b) => a.issuedAt.getTime() - b.issuedAt.getTime())
      .map((invoice) => ({
        invoiceId: invoice.id,
        amountCents: invoice.amountCents,
        runningTotalCents: (total += invoice.amountCents),
      }));
    await expect(runningTotals(pool, 7)).resolves.toEqual(expected);
  });

  it('6. latestInvoicePerOrg', async () => {
    const latest = new Map<number, { invoiceId: number; issuedAt: Date }>();
    for (const invoice of allInvoices()) {
      const current = latest.get(invoice.orgId);
      const newer =
        current === undefined ||
        invoice.issuedAt.getTime() > current.issuedAt.getTime() ||
        (invoice.issuedAt.getTime() === current.issuedAt.getTime() && invoice.id > current.invoiceId);
      if (newer) latest.set(invoice.orgId, { invoiceId: invoice.id, issuedAt: invoice.issuedAt });
    }
    const expected = [...latest.entries()]
      .sort(([a], [b]) => a - b)
      .map(([orgId, value]) => ({ orgId, ...value }));
    await expect(latestInvoicePerOrg(pool)).resolves.toEqual(expected);
  });

  it('7. teamTree', async () => {
    await expect(teamTree(pool, 1)).resolves.toEqual([
      { id: 1, name: 'Engineering', depth: 0 },
      { id: 2, name: 'Platform', depth: 1 },
      { id: 5, name: 'Data', depth: 1 },
      { id: 3, name: 'Backend', depth: 2 },
      { id: 4, name: 'Frontend', depth: 2 },
      { id: 6, name: 'Machine Learning', depth: 2 },
      { id: 7, name: 'Research', depth: 3 },
    ]);
    await expect(teamTree(pool, 11)).resolves.toEqual([{ id: 11, name: 'India', depth: 0 }]);
  });

  it('8. recordUsage creates the row, then adds to it', async () => {
    await expect(recordUsage(pool, 2, '2026-03-01', 10)).resolves.toBe(10);
    await expect(recordUsage(pool, 2, '2026-03-01', 5)).resolves.toBe(15);
    await expect(recordUsage(pool, 2, '2026-03-02', 1)).resolves.toBe(1);
  });

  it('8. recordUsage loses no updates when 20 requests arrive at once', async () => {
    const totals = await Promise.all(range(1, 20).map(() => recordUsage(pool, 3, '2026-03-01', 5)));
    expect([...totals].sort((a, b) => a - b)).toEqual(range(1, 20).map((i) => i * 5));
    const { rows } = await pool.query<{ api_calls: number }>(
      `SELECT api_calls FROM daily_usage WHERE org_id = 3 AND day = '2026-03-01'`,
    );
    expect(rows[0]?.api_calls).toBe(100);
  });

  it('9. usersByEmailDomain finds users at a domain', async () => {
    const expected = range(1, USER_COUNT)
      .filter((id) => userEmail(id).endsWith('@acme.test'))
      .map((id) => ({ id, email: userEmail(id) }));
    await expect(usersByEmailDomain(pool, 'acme.test')).resolves.toEqual(expected);
  });

  it.each([
    ['an always-true condition', "x' OR '1'='1"],
    ['a UNION that reads another table', "x' UNION SELECT id, name FROM orgs --"],
    ['a LIKE wildcard', '%'],
    ['a partial wildcard', 'acme.%'],
  ])('9. usersByEmailDomain treats %s as data', async (_label, input) => {
    await expect(usersByEmailDomain(pool, input)).resolves.toEqual([]);
  });

  it('9. usersByEmailDomain survives a destructive payload', async () => {
    await usersByEmailDomain(pool, "x'; DELETE FROM users; --").catch(() => undefined);
    const { rows } = await pool.query<{ n: number }>('SELECT count(*)::int AS n FROM users');
    expect(rows[0]?.n).toBe(USER_COUNT);
  });
});

describe('lab 1.5 parameterized queries', () => {
  it('never puts input values into the SQL text', async () => {
    const statements: string[] = [];
    const spy = {
      query: (text: string, values?: unknown[]) => {
        statements.push(text);
        return pool.query(text, values);
      },
    } as unknown as pg.Pool;
    await usersByEmailDomain(spy, 'globex.test');
    await recordUsage(spy, 4, '2026-04-01', 7);
    await teamTree(spy, 8);
    for (const statement of statements) {
      for (const value of ['globex.test', '2026-04-01']) expect(statement).not.toContain(value);
    }
  });
});
