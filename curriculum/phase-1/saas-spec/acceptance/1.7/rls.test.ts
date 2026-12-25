// Acceptance tests for checkpoint 1.7 (SPEC.md, "Tenant isolation"): row-level security.
//
// These tests check the database directly, so they need two facts about your design.
// Fill in the TODOs below; that's part of the checkpoint. Don't change the assertions.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type pg from 'pg';
import { createOrg, createProject, invite, signUp } from '#tests/helpers/api.ts';
import { connectAs } from '#tests/helpers/database.ts';
import { useTestApp } from '#tests/helpers/test-app.ts';

/**
 * TODO: every table that holds one organization's data, with the column that holds the org ID.
 * Include at least the tables behind projects and invitations.
 */
const TENANT_TABLES: readonly { table: string; orgColumn: string }[] = [
  // { table: 'projects', orgColumn: 'org_id' },
];

/** TODO: the setting your code passes to set_config() to select the current tenant. */
const TENANT_SETTING = 'app.TODO';

describe('1.7 row-level security', () => {
  const app = useTestApp();
  let asAppUser: pg.Pool;

  beforeAll(() => {
    asAppUser = connectAs(app.database, 'app_user');
  });
  afterAll(async () => {
    await asAppUser.end();
  });

  // Two orgs with one project and one invitation each.
  let orgIds: [string, string];
  beforeEach(async () => {
    const alice = await signUp(app);
    const bob = await signUp(app);
    const acme = await createOrg(app, alice);
    const beta = await createOrg(app, bob);
    for (const [session, org] of [
      [alice, acme],
      [bob, beta],
    ] as const) {
      await createProject(app, session, org.id);
      await invite(app, session, org.id, `invitee.${org.slug}@example.com`, 'member');
    }
    orgIds = [acme.id, beta.id];
  });

  it('names the tenant tables and the tenant setting (fill in the TODOs above)', () => {
    expect(TENANT_TABLES.length).toBeGreaterThanOrEqual(2);
    expect(TENANT_SETTING).not.toBe('app.TODO');
  });

  it('runs the API as a role that is not a superuser, owns no tables and cannot bypass RLS', async () => {
    const role = await app.sql.query<{ rolsuper: boolean; rolbypassrls: boolean }>(
      `SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = 'app_user'`,
    );
    expect(role.rows[0]).toEqual({ rolsuper: false, rolbypassrls: false });

    const owned = await app.sql.query(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tableowner = 'app_user'`,
    );
    expect(owned.rows).toEqual([]);
  });

  it('enables and forces RLS, with at least one policy, on every tenant table', async () => {
    for (const { table } of TENANT_TABLES) {
      const { rows } = await app.sql.query<{ enabled: boolean; forced: boolean; policies: number }>(
        `SELECT c.relrowsecurity AS enabled, c.relforcerowsecurity AS forced,
                (SELECT count(*)::int FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = c.relname) AS policies
         FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public' AND c.relname = $1`,
        [table],
      );
      expect(rows[0], `table ${table}`).toEqual({
        enabled: true,
        forced: true,
        policies: expect.any(Number),
      });
      expect(rows[0]?.policies, `policies on ${table}`).toBeGreaterThan(0);
    }
  });

  it('shows app_user no tenant rows when no tenant is selected', async () => {
    for (const { table } of TENANT_TABLES) {
      const { rows } = await asAppUser.query<{ n: number }>(`SELECT count(*)::int AS n FROM "${table}"`);
      expect(rows[0]?.n, `rows visible in ${table} without a tenant`).toBe(0);
    }
  });

  it('shows app_user only the selected tenant’s rows', async () => {
    const [acmeId] = orgIds;
    const client = await asAppUser.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT set_config($1, $2, true)', [TENANT_SETTING, acmeId]);
      for (const { table, orgColumn } of TENANT_TABLES) {
        const { rows } = await client.query<{ org: string }>(
          `SELECT DISTINCT "${orgColumn}"::text AS org FROM "${table}"`,
        );
        expect(
          rows.map((row) => row.org),
          `orgs visible in ${table}`,
        ).toEqual([acmeId]);
      }
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  });

  it('forgets the tenant when the transaction ends, so pooled connections can’t leak it', async () => {
    const [acmeId] = orgIds;
    const client = await asAppUser.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT set_config($1, $2, true)', [TENANT_SETTING, acmeId]);
      await client.query('COMMIT');
      for (const { table } of TENANT_TABLES) {
        const { rows } = await client.query<{ n: number }>(`SELECT count(*)::int AS n FROM "${table}"`);
        expect(rows[0]?.n, `rows visible in ${table} after the transaction`).toBe(0);
      }
    } finally {
      client.release();
    }
  });

  it('stops app_user from moving a row into another tenant', async () => {
    const [acmeId, betaId] = orgIds;
    const client = await asAppUser.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT set_config($1, $2, true)', [TENANT_SETTING, acmeId]);
      for (const { table, orgColumn } of TENANT_TABLES) {
        // An UPDATE that matches no rows can't violate a policy, so only check tables with Acme rows.
        const visible = await client.query<{ n: number }>(`SELECT count(*)::int AS n FROM "${table}"`);
        if ((visible.rows[0]?.n ?? 0) === 0) continue;
        await client.query('SAVEPOINT attempt');
        const attempt = client.query(`UPDATE "${table}" SET "${orgColumn}" = $1`, [betaId]);
        await expect(attempt, `moving rows of ${table} to another tenant`).rejects.toThrow(
          /row-level security/,
        );
        await client.query('ROLLBACK TO SAVEPOINT attempt');
      }
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  });
});
