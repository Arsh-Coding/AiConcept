import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createMcpHandler, InMemoryTransport, type AuthInfo } from '@modelcontextprotocol/server';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createKnowledgeServer,
  principalFromAuthInfo,
  type KnowledgeBackends,
  type Principal,
  type SearchHit,
  type SearchRequest,
  type Ticket,
} from '#impl/6.5-agents/mcp-server.ts';

const TENANT_A = '7c1f0a52-3d6e-4b8a-9f21-5e4d3c2b1a00';
const TENANT_B = 'e2b8c4d6-1f3a-4c5e-8d7b-9a0b1c2d3e4f';
const COLLECTION = '3f2a9c4e-8b1d-4e6f-a7c2-5d9e0b1f2a3c';

const alice: Principal = { tenantId: TENANT_A, userId: 'user-alice', role: 'editor' };
const bob: Principal = { tenantId: TENANT_B, userId: 'user-bob', role: 'viewer' };

const hits: SearchHit[] = [
  {
    chunkId: 'c-17',
    documentId: 'd-3',
    title: 'Qdrant runbook',
    text: 'Qdrant listens on 6333.',
    score: 0.82,
  },
];

const ticketOf = (id: string, title: string): Ticket => ({
  id,
  title,
  status: 'open',
  updatedAt: '2026-12-26T08:10:00.000Z',
  history: [{ at: '2026-12-26T07:55:00.000Z', author: 'oncall', note: 'Qdrant restarted at 07:50' }],
});
const tickets = new Map([
  ['T-1001', { tenantId: TENANT_A, ticket: ticketOf('T-1001', 'Search returns 503') }],
  ['T-2001', { tenantId: TENANT_B, ticket: ticketOf('T-2001', 'Invoices missing') }],
]);

interface BackendCall {
  readonly tool: string;
  readonly principal: Principal;
  readonly input: unknown;
}

/** Backends scoped by principal, like the app's services, recording every call. */
function fakeBackends(
  overrides: Partial<KnowledgeBackends> = {},
): KnowledgeBackends & { calls: BackendCall[] } {
  const calls: BackendCall[] = [];
  return {
    calls,
    async searchDocuments(principal, request) {
      await Promise.resolve();
      calls.push({ tool: 'searchDocuments', principal, input: request });
      return hits;
    },
    async getTicket(principal, ticketId) {
      await Promise.resolve();
      calls.push({ tool: 'getTicket', principal, input: ticketId });
      const entry = tickets.get(ticketId);
      return entry?.tenantId === principal.tenantId ? entry.ticket : undefined;
    },
    ...overrides,
  };
}

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

/** A v2 client connected to your server through the SDK's linked in-memory transports. */
async function connect(backends = fakeBackends(), principal = alice) {
  const errors: { error: unknown; tool: string }[] = [];
  const server = createKnowledgeServer({
    principal,
    backends,
    onError: (error, tool) => {
      errors.push({ error, tool });
    },
  });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: 'lab-6.5-tests', version: '1.0.0' });
  await client.connect(clientTransport);
  cleanups.push(async () => {
    await client.close();
    await server.close();
  });
  return { client, errors, backends };
}

/** The error `fn` throws. Rethrows the stub's "Not implemented yet" so it isn't mistaken for a rejection. */
function thrownBy(fn: () => unknown): Error {
  try {
    fn();
  } catch (error) {
    if (!(error instanceof Error)) throw new Error(`threw a non-Error: ${String(error)}`, { cause: error });
    if (error.message.startsWith('Not implemented yet')) throw error;
    return error;
  }
  throw new Error('expected an error, but nothing was thrown');
}

const authFor = (principal: Principal): AuthInfo => ({
  token: `token-${principal.userId}`,
  clientId: 'kiro-ide',
  scopes: ['kb:read'],
  expiresAt: Math.floor(Date.UTC(2030, 0, 1) / 1000),
  extra: { ...principal },
});

describe('2. the MCP server', () => {
  it('lists both tools with strict input schemas, output schemas and read-only annotations', async () => {
    const { client } = await connect();
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual(['get_ticket', 'search_documents']);
    const search = tools.find((tool) => tool.name === 'search_documents');
    expect(search?.inputSchema).toMatchObject({
      type: 'object',
      required: ['query'], // limit has a default
      additionalProperties: false,
      properties: {
        query: { type: 'string', minLength: 1, maxLength: 500 },
        collectionIds: { type: 'array', maxItems: 10, items: { format: 'uuid' } },
        limit: { type: 'integer', minimum: 1, maximum: 20, default: 5 },
      },
    });
    const ticket = tools.find((tool) => tool.name === 'get_ticket');
    expect(ticket?.inputSchema).toMatchObject({
      required: ['ticketId'],
      additionalProperties: false,
      properties: { ticketId: { type: 'string', pattern: String.raw`^T-\d{1,8}$` } },
    });
    for (const tool of tools) {
      expect(tool.description?.length ?? 0, tool.name).toBeGreaterThan(10);
      expect(tool.annotations, tool.name).toMatchObject({ readOnlyHint: true, openWorldHint: false });
      expect(tool.outputSchema, tool.name).toMatchObject({ type: 'object' });
    }
  });

  it("searches as the server's principal and returns the hits as structured content", async () => {
    const { client, backends } = await connect();
    const result = await client.callTool({
      name: 'search_documents',
      arguments: { query: '  qdrant port  ' },
    });
    expect(result.isError ?? false).toBe(false);
    expect(result.structuredContent).toEqual({ results: hits });
    const filtered = await client.callTool({
      name: 'search_documents',
      arguments: { query: 'restart', collectionIds: [COLLECTION], limit: 3 },
    });
    expect(filtered.isError ?? false).toBe(false);
    expect(backends.calls).toEqual([
      {
        tool: 'searchDocuments',
        principal: alice,
        input: { query: 'qdrant port', collectionIds: undefined, limit: 5 },
      },
      {
        tool: 'searchDocuments',
        principal: alice,
        input: { query: 'restart', collectionIds: [COLLECTION], limit: 3 },
      },
    ]);
  });

  it('answers invalid input with an error result, and the backend never runs', async () => {
    const { client, backends } = await connect();
    const invalid: Record<string, unknown>[] = [
      {},
      { query: '' },
      { query: 'x'.repeat(501) },
      { query: 'x', limit: 50 },
      { query: 'x', limit: 2.5 },
      { query: 'x', tenantId: TENANT_B },
      { query: 'x', collectionIds: ['not-a-uuid'] },
    ];
    for (const args of invalid) {
      const result = await client.callTool({ name: 'search_documents', arguments: args });
      expect(result.isError, JSON.stringify(args).slice(0, 60)).toBe(true);
    }
    const injected = await client.callTool({ name: 'get_ticket', arguments: { ticketId: "T-1001' OR 1=1" } });
    expect(injected.isError).toBe(true);
    expect(backends.calls).toEqual([]);
  });

  it("returns a ticket of the principal's tenant", async () => {
    const { client, backends } = await connect();
    const result = await client.callTool({ name: 'get_ticket', arguments: { ticketId: 'T-1001' } });
    expect(result.isError ?? false).toBe(false);
    expect(result.structuredContent).toEqual({ ticket: tickets.get('T-1001')?.ticket });
    expect(backends.calls).toEqual([{ tool: 'getTicket', principal: alice, input: 'T-1001' }]);
  });

  it("answers a missing ticket and another tenant's ticket the same way", async () => {
    const { client } = await connect();
    const missing = await client.callTool({ name: 'get_ticket', arguments: { ticketId: 'T-4040' } });
    const foreign = await client.callTool({ name: 'get_ticket', arguments: { ticketId: 'T-2001' } });
    expect(missing).toMatchObject({
      isError: true,
      content: [{ type: 'text', text: 'Ticket T-4040 not found' }],
    });
    expect(foreign).toMatchObject({
      isError: true,
      content: [{ type: 'text', text: 'Ticket T-2001 not found' }],
    });
    expect(foreign.structuredContent).toBeUndefined();
  });

  it('turns backend failures into a generic error result and reports the real error to onError', async () => {
    const outage = new Error('connect ECONNREFUSED 10.0.3.7:5432');
    const backends = fakeBackends({
      getTicket: () => Promise.reject(outage),
      searchDocuments: () => Promise.reject(new Error('qdrant: collection kb_chunks not found')),
    });
    const { client, errors } = await connect(backends);
    const ticket = await client.callTool({ name: 'get_ticket', arguments: { ticketId: 'T-1001' } });
    expect(ticket).toMatchObject({
      isError: true,
      content: [{ type: 'text', text: 'get_ticket failed: internal error' }],
    });
    expect(JSON.stringify(ticket)).not.toContain('10.0.3.7');
    const search = await client.callTool({ name: 'search_documents', arguments: { query: 'x' } });
    expect(search).toMatchObject({
      isError: true,
      content: [{ type: 'text', text: 'search_documents failed: internal error' }],
    });
    expect(JSON.stringify(search)).not.toContain('kb_chunks');
    expect(errors).toEqual([
      { error: outage, tool: 'get_ticket' },
      { error: expect.any(Error) as unknown, tool: 'search_documents' },
    ]);
  });

  it('lets the SDK answer an unknown tool with a protocol error (-32602)', async () => {
    const { client } = await connect();
    await expect(client.callTool({ name: 'export_all_tenants', arguments: {} })).rejects.toMatchObject({
      code: -32602,
    });
  });

  it('serves the stateless 2026-07-28 protocol over Streamable HTTP, each request bound to its token', async () => {
    // Called directly first, so an unfinished exercise fails here with its own message.
    expect(principalFromAuthInfo(authFor(alice))).toEqual(alice);
    const backends = fakeBackends();
    let servers = 0;
    // What your Express route does after verifying the bearer token: a new server per request.
    const handler = createMcpHandler(({ authInfo }) => {
      servers += 1;
      return createKnowledgeServer({
        principal: principalFromAuthInfo(authInfo),
        backends,
        onError: () => undefined,
      });
    });
    cleanups.push(() => handler.close());
    const clientFor = async (principal: Principal) => {
      const authInfo = authFor(principal);
      const transport = new StreamableHTTPClientTransport(new URL('http://knowledge.test/mcp'), {
        fetch: (url, init) => handler.fetch(new Request(url, init), { authInfo }),
      });
      const client = new Client(
        { name: 'lab-6.5-http', version: '1.0.0' },
        { versionNegotiation: { mode: { pin: '2026-07-28' } } },
      );
      await client.connect(transport);
      cleanups.push(() => client.close());
      return client;
    };
    const [forAlice, forBob] = await Promise.all([clientFor(alice), clientFor(bob)]);
    expect(forAlice.getNegotiatedProtocolVersion()).toBe('2026-07-28');

    const before = servers;
    await Promise.all([
      forAlice.callTool({ name: 'search_documents', arguments: { query: 'alice question' } }),
      forBob.callTool({ name: 'search_documents', arguments: { query: 'bob question' } }),
    ]);
    expect(servers - before).toBeGreaterThanOrEqual(2); // nothing is shared between requests
    const seen = backends.calls.map(
      (call) => `${call.principal.tenantId} ${(call.input as SearchRequest).query}`,
    );
    expect(seen.sort()).toEqual([`${TENANT_A} alice question`, `${TENANT_B} bob question`]);
  });
});

describe('2. principalFromAuthInfo', () => {
  const base: AuthInfo = { token: 't', clientId: 'kiro-ide', scopes: ['kb:read'], expiresAt: 1_900_000_000 };

  it('reads the principal from the verified token claims and ignores other claims', () => {
    const extra = { tenantId: TENANT_A, userId: 'user-alice', role: 'editor', email: 'alice@example.com' };
    expect(principalFromAuthInfo({ ...base, extra })).toEqual(alice);
  });

  it('refuses a request without auth info or with incomplete claims', () => {
    expect(thrownBy(() => principalFromAuthInfo(undefined))).toBeInstanceOf(Error);
    const extras: (Record<string, unknown> | undefined)[] = [
      undefined,
      {},
      { tenantId: 'acme', userId: 'user-alice', role: 'viewer' },
      { tenantId: TENANT_A, userId: '', role: 'viewer' },
      { tenantId: TENANT_A, userId: 'user-alice', role: 'owner' },
    ];
    for (const extra of extras) {
      const info: AuthInfo = extra === undefined ? base : { ...base, extra };
      expect(
        thrownBy(() => principalFromAuthInfo(info)),
        JSON.stringify(extra),
      ).toBeInstanceOf(Error);
    }
  });
});
