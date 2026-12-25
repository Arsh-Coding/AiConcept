import { readFile } from 'node:fs/promises';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { indexStatements } from '#impl/1.8-transactions/indexes.ts';
import { listOrgEvents, type EventRow } from '#impl/1.8-transactions/pagination.ts';
import { QUERIES } from './indexes.ts';

let container: StartedPostgreSqlContainer | undefined;
let pool: pg.Pool;

beforeAll(async () => {
  container = await new PostgreSqlContainer('postgres:18-alpine').start();
  pool = new pg.Pool({ connectionString: container.getConnectionUri() });
  await pool.query(await readFile(new URL('./dataset/events.sql', import.meta.url), 'utf8'));
  for (const statement of indexStatements) await pool.query(statement);
  // Fresh statistics for the planner, and a visibility map so index-only scans are possible.
  await pool.query('VACUUM ANALYZE events');
  await pool.query('VACUUM ANALYZE app_users');
}, 300_000);

afterAll(async () => {
  await pool.end();
  await container?.stop();
});

interface PlanNode {
  'Node Type': string;
  'Relation Name'?: string;
  'Index Name'?: string;
  Plans?: PlanNode[];
}

async function planNodes(sql: string, values: unknown[] = []): Promise<PlanNode[]> {
  const { rows } = await pool.query<{ 'QUERY PLAN': [{ Plan: PlanNode }] }>(
    `EXPLAIN (FORMAT JSON) ${sql}`,
    values,
  );
  const nodes: PlanNode[] = [];
  const walk = (node: PlanNode): void => {
    nodes.push(node);
    node.Plans?.forEach(walk);
  };
  const root = rows[0]?.['QUERY PLAN'][0].Plan;
  if (root !== undefined) walk(root);
  return nodes;
}

const types = (nodes: PlanNode[]): string[] => nodes.map((node) => node['Node Type']);
const describePlan = (nodes: PlanNode[]): string =>
  nodes
    .map((node) => `${node['Node Type']}${node['Index Name'] ? ` using ${node['Index Name']}` : ''}`)
    .join(' -> ');

describe('6. indexes', () => {
  it('orgFeed uses an index and needs no Sort', async () => {
    const nodes = await planNodes(QUERIES.orgFeed);
    expect(types(nodes), describePlan(nodes)).not.toContain('Seq Scan');
    expect(types(nodes), describePlan(nodes)).not.toContain('Sort');
    expect(types(nodes), describePlan(nodes)).not.toContain('Incremental Sort');
  });

  it('orgLoginCount is answered from the index alone', async () => {
    const nodes = await planNodes(QUERIES.orgLoginCount);
    expect(types(nodes), describePlan(nodes)).toContain('Index Only Scan');
  });

  it('userByEmail uses an index', async () => {
    const nodes = await planNodes(QUERIES.userByEmail);
    expect(types(nodes), describePlan(nodes)).not.toContain('Seq Scan');
  });

  it('userRecent is answered from the index alone, already sorted', async () => {
    const nodes = await planNodes(QUERIES.userRecent);
    expect(types(nodes), describePlan(nodes)).toContain('Index Only Scan');
    expect(types(nodes), describePlan(nodes)).not.toContain('Sort');
  });

  it('recentErrors uses an index', async () => {
    const nodes = await planNodes(QUERIES.recentErrors);
    expect(types(nodes), describePlan(nodes)).not.toContain('Seq Scan');
  });

  it('uses at most 5 indexes on events besides the primary key', async () => {
    const { rows } = await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM pg_indexes WHERE tablename = 'events' AND indexname <> 'events_pkey'`,
    );
    expect(rows[0]?.n).toBeLessThanOrEqual(5);
  });
});

describe('7. keyset pagination', () => {
  async function allPages(orgId: number, limit: number): Promise<EventRow[]> {
    const items: EventRow[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 1_000; page += 1) {
      const result = await listOrgEvents(pool, orgId, cursor === undefined ? { limit } : { limit, cursor });
      items.push(...result.items);
      if (result.nextCursor === null) return items;
      cursor = result.nextCursor;
    }
    throw new Error('nextCursor never became null');
  }

  it('returns every event of an org exactly once, newest first, across pages', async () => {
    const items = await allPages(7, 64);
    expect(items).toHaveLength(1_000);
    expect(new Set(items.map((item) => item.id)).size).toBe(1_000);
    for (let i = 1; i < items.length; i += 1) {
      const previous = items[i - 1];
      const current = items[i];
      if (previous === undefined || current === undefined) continue;
      const ordered =
        previous.createdAt.getTime() > current.createdAt.getTime() ||
        (previous.createdAt.getTime() === current.createdAt.getTime() && previous.id > current.id);
      expect(ordered, `rows ${i - 1} and ${i} are out of order`).toBe(true);
    }
  });

  it('returns null as nextCursor on the last page', async () => {
    const page = await listOrgEvents(pool, 8, { limit: 2_000 });
    expect(page.items).toHaveLength(1_000);
    expect(page.nextCursor).toBeNull();
  });

  it('is not affected by rows inserted while paging', async () => {
    const first = await listOrgEvents(pool, 9, { limit: 100 });
    await pool.query(
      `INSERT INTO events (id, org_id, user_id, type, created_at)
       SELECT 2000000 + i, 9, 1, 'view', timestamptz '2027-01-01 00:00:00+00' FROM generate_series(1, 50) AS i`,
    );
    const rest: EventRow[] = [];
    let cursor = first.nextCursor;
    while (cursor !== null) {
      const page = await listOrgEvents(pool, 9, { limit: 100, cursor });
      rest.push(...page.items);
      cursor = page.nextCursor;
    }
    const ids = [...first.items, ...rest].map((item) => item.id);
    expect(ids).toHaveLength(1_000);
    expect(new Set(ids).size).toBe(1_000);
  });

  it('rejects a cursor it did not produce', async () => {
    await expect(listOrgEvents(pool, 7, { limit: 10, cursor: 'garbage' })).rejects.toThrow(/invalid cursor/i);
  });

  it('runs each page as one indexed query without a Sort', async () => {
    const statements: { text: string; values: unknown[] }[] = [];
    const recorder = {
      query: (text: string, values: unknown[] = []) => {
        statements.push({ text, values });
        return pool.query(text, values);
      },
    } as unknown as pg.Pool;
    const first = await listOrgEvents(recorder, 7, { limit: 50 });
    await listOrgEvents(recorder, 7, { limit: 50, cursor: first.nextCursor ?? '' });

    expect(statements).toHaveLength(2);
    for (const { text, values } of statements) {
      const nodes = await planNodes(text, values);
      expect(types(nodes), describePlan(nodes)).not.toContain('Seq Scan');
      expect(types(nodes), describePlan(nodes)).not.toContain('Sort');
    }
  });
});
