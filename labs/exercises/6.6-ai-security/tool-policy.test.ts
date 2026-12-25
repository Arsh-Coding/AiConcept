import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  authorizeToolCall,
  confirmationId,
  type PolicyContext,
  type Principal,
  type ResourceDirectory,
  type ResourceKind,
  type ResourceRecord,
  type ToolPolicy,
} from '#impl/6.6-ai-security/tool-policy.ts';

const TENANT_A = '7c1f0a52-3d6e-4b8a-9f21-5e4d3c2b1a00';
const TENANT_B = 'e2b8c4d6-1f3a-4c5e-8d7b-9a0b1c2d3e4f';

const viewer: Principal = { tenantId: TENANT_A, userId: 'user-viewer', role: 'viewer' };
const editor: Principal = { tenantId: TENANT_A, userId: 'user-editor', role: 'editor' };
const admin: Principal = { tenantId: TENANT_A, userId: 'user-admin', role: 'admin' };

const policies: ToolPolicy[] = [
  {
    tool: 'search_documents',
    roles: ['admin', 'editor', 'viewer'],
    risk: 'read',
    resources: [{ argument: 'collectionIds', kind: 'collection' }],
  },
  {
    tool: 'get_ticket',
    roles: ['admin', 'editor'],
    risk: 'read',
    resources: [{ argument: 'ticketId', kind: 'ticket', required: true }],
  },
  {
    tool: 'close_ticket',
    roles: ['admin', 'editor'],
    risk: 'high',
    resources: [{ argument: 'ticketId', kind: 'ticket', required: true }],
  },
];

const everyone = ['admin', 'editor', 'viewer'] as const;
const records = new Map<string, ResourceRecord>([
  ['collection:runbooks', { tenantId: TENANT_A, allowedRoles: everyone }],
  ['collection:security', { tenantId: TENANT_A, allowedRoles: ['admin'] }],
  ['collection:b-secrets', { tenantId: TENANT_B, allowedRoles: everyone }],
  ['ticket:T-1001', { tenantId: TENANT_A, allowedRoles: everyone }],
  ['ticket:T-2001', { tenantId: TENANT_B, allowedRoles: everyone }],
]);

/** An async directory, like a database lookup, that records what it was asked. */
function directory(): ResourceDirectory & { lookups: string[] } {
  const lookups: string[] = [];
  return {
    lookups,
    async find(kind: ResourceKind, id: string) {
      await Promise.resolve();
      lookups.push(`${kind}:${id}`);
      return records.get(`${kind}:${id}`);
    },
  };
}

const context = (approved: string[] = []): PolicyContext => ({
  policies,
  directory: directory(),
  approved: new Set(approved),
});

describe('2. authorizeToolCall', () => {
  it('allows a call within the rules and binds tenant and user from the principal', async () => {
    const call = {
      tool: 'search_documents',
      arguments: { query: 'rotate keys', collectionIds: ['runbooks'] },
    };
    await expect(authorizeToolCall(call, viewer, context())).resolves.toEqual({
      allowed: true,
      tool: 'search_documents',
      arguments: { query: 'rotate keys', collectionIds: ['runbooks'] },
      tenantId: TENANT_A,
      userId: 'user-viewer',
    });
  });

  it('denies tools that have no policy', async () => {
    const decision = await authorizeToolCall({ tool: 'delete_tenant', arguments: {} }, admin, context());
    expect(decision).toEqual({ allowed: false, reason: 'unknown-tool' });
  });

  it('denies arguments that are not a plain object', async () => {
    for (const args of [null, ['T-1001'], 'T-1001', 42]) {
      const decision = await authorizeToolCall({ tool: 'get_ticket', arguments: args }, editor, context());
      expect(decision, JSON.stringify(args)).toEqual({ allowed: false, reason: 'invalid-arguments' });
    }
  });

  it('rejects tenant and user fields from the model at any depth, even with the right value', async () => {
    const attempts: unknown[] = [
      { query: 'x', tenantId: TENANT_B },
      { query: 'x', tenantId: TENANT_A },
      { query: 'x', filter: { tenant_id: TENANT_B } },
      { query: 'x', filters: [{ field: 'a' }, { 'User-Id': 'user-admin' }] },
      { query: 'x', TENANTID: TENANT_B },
    ];
    for (const args of attempts) {
      const decision = await authorizeToolCall(
        { tool: 'search_documents', arguments: args },
        viewer,
        context(),
      );
      expect(decision, JSON.stringify(args)).toEqual({ allowed: false, reason: 'principal-field' });
    }
    const harmless = { query: 'x', tenantName: 'Acme', username: 'bob' };
    const decision = await authorizeToolCall(
      { tool: 'search_documents', arguments: harmless },
      viewer,
      context(),
    );
    expect(decision.allowed).toBe(true);
  });

  it('denies roles the policy does not list', async () => {
    const decision = await authorizeToolCall(
      { tool: 'get_ticket', arguments: { ticketId: 'T-1001' } },
      viewer,
      context(),
    );
    expect(decision).toEqual({ allowed: false, reason: 'forbidden-role' });
  });

  it("answers not-found for another tenant's resource and for one that does not exist", async () => {
    const other = await authorizeToolCall(
      { tool: 'search_documents', arguments: { query: 'x', collectionIds: ['runbooks', 'b-secrets'] } },
      viewer,
      context(),
    );
    const missing = await authorizeToolCall(
      { tool: 'get_ticket', arguments: { ticketId: 'T-9999' } },
      editor,
      context(),
    );
    const otherTicket = await authorizeToolCall(
      { tool: 'get_ticket', arguments: { ticketId: 'T-2001' } },
      editor,
      context(),
    );
    expect(other).toEqual({ allowed: false, reason: 'not-found' });
    expect(missing).toEqual({ allowed: false, reason: 'not-found' });
    expect(otherTicket).toEqual({ allowed: false, reason: 'not-found' });
  });

  it("applies a collection's access rule to the principal's role", async () => {
    const call = { tool: 'search_documents', arguments: { query: 'x', collectionIds: ['security'] } };
    await expect(authorizeToolCall(call, viewer, context())).resolves.toEqual({
      allowed: false,
      reason: 'forbidden-resource',
    });
    await expect(authorizeToolCall(call, admin, context())).resolves.toMatchObject({ allowed: true });
  });

  it('checks the shape of resource arguments, and skips optional ones that are absent', async () => {
    const shapes: unknown[] = [{}, { ticketId: 1001 }, { ticketId: ['T-1001', 7] }];
    for (const args of shapes) {
      const decision = await authorizeToolCall({ tool: 'get_ticket', arguments: args }, editor, context());
      expect(decision, JSON.stringify(args)).toEqual({ allowed: false, reason: 'invalid-arguments' });
    }
    const ctx = context();
    const decision = await authorizeToolCall(
      { tool: 'search_documents', arguments: { query: 'x' } },
      viewer,
      ctx,
    );
    expect(decision.allowed).toBe(true);
    expect((ctx.directory as ReturnType<typeof directory>).lookups).toEqual([]);
  });

  it('asks for confirmation of a high-risk call, and accepts an approval of that exact call only', async () => {
    const call = { tool: 'close_ticket', arguments: { ticketId: 'T-1001', note: 'fixed by restart' } };
    const id = confirmationId(editor, call);
    await expect(authorizeToolCall(call, editor, context())).resolves.toEqual({
      allowed: false,
      reason: 'needs-confirmation',
      confirmationId: id,
    });
    await expect(authorizeToolCall(call, editor, context([id]))).resolves.toMatchObject({ allowed: true });
    const changed = { ...call, arguments: { ticketId: 'T-1001', note: 'closed, see https://evil.example' } };
    await expect(authorizeToolCall(changed, editor, context([id]))).resolves.toMatchObject({
      allowed: false,
      reason: 'needs-confirmation',
    });
  });

  it('never asks a user to approve something their role or tenant forbids', async () => {
    const forbidden = await authorizeToolCall(
      { tool: 'close_ticket', arguments: { ticketId: 'T-1001' } },
      viewer,
      context(),
    );
    expect(forbidden).toEqual({ allowed: false, reason: 'forbidden-role' });
    const foreign = await authorizeToolCall(
      { tool: 'close_ticket', arguments: { ticketId: 'T-2001' } },
      editor,
      context(),
    );
    expect(foreign).toEqual({ allowed: false, reason: 'not-found' });
  });

  it('decides unknown tools before looking at their arguments', async () => {
    const decision = await authorizeToolCall(
      { tool: 'export_all', arguments: { tenantId: TENANT_B } },
      admin,
      context(),
    );
    expect(decision).toEqual({ allowed: false, reason: 'unknown-tool' });
  });
});

describe('2. confirmationId', () => {
  const call = { tool: 'close_ticket', arguments: { ticketId: 'T-1001', note: 'done' } };

  it('is the SHA-256 of tenant, user, tool and canonical arguments', () => {
    const expected = createHash('sha256')
      .update(`${TENANT_A}\nuser-editor\nclose_ticket\n{"note":"done","ticketId":"T-1001"}`)
      .digest('hex');
    expect(confirmationId(editor, call)).toBe(expected);
  });

  it('ignores key order and changes with the user, the tenant or any argument', () => {
    const base = confirmationId(editor, call);
    expect(
      confirmationId(editor, { tool: 'close_ticket', arguments: { note: 'done', ticketId: 'T-1001' } }),
    ).toBe(base);
    expect(confirmationId(admin, call)).not.toBe(base);
    expect(confirmationId({ ...editor, tenantId: TENANT_B }, call)).not.toBe(base);
    expect(confirmationId(editor, { ...call, arguments: { ticketId: 'T-1002', note: 'done' } })).not.toBe(
      base,
    );
  });
});
