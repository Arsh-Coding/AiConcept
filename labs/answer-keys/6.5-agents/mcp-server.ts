/** Reference solution for lab 6.5, exercise 2. */
import { McpServer, type AuthInfo } from '@modelcontextprotocol/server';
import { z } from 'zod';

export type Role = 'admin' | 'editor' | 'viewer';

export interface Principal {
  readonly tenantId: string;
  readonly userId: string;
  readonly role: Role;
}

export interface SearchHit {
  readonly chunkId: string;
  readonly documentId: string;
  readonly title: string;
  readonly text: string;
  readonly score: number;
}

export interface Ticket {
  readonly id: string;
  readonly title: string;
  readonly status: 'open' | 'pending' | 'closed';
  readonly updatedAt: string;
  readonly history: readonly { readonly at: string; readonly author: string; readonly note: string }[];
}

export interface SearchRequest {
  readonly query: string;
  readonly collectionIds: readonly string[] | undefined;
  readonly limit: number;
}

export interface KnowledgeBackends {
  searchDocuments(principal: Principal, request: SearchRequest): Promise<readonly SearchHit[]>;
  getTicket(principal: Principal, ticketId: string): Promise<Ticket | undefined>;
}

export interface KnowledgeServerOptions {
  readonly principal: Principal;
  readonly backends: KnowledgeBackends;
  readonly onError: (error: unknown, tool: string) => void;
}

// The token was verified before we get here, but its claims are still input: parse them.
const principalClaims = z.object({
  tenantId: z.uuid(),
  userId: z.string().min(1),
  role: z.enum(['admin', 'editor', 'viewer']),
});

export function principalFromAuthInfo(authInfo: AuthInfo | undefined): Principal {
  if (authInfo === undefined) throw new Error('no verified token for this MCP request');
  return principalClaims.parse(authInfo.extra ?? {});
}

const hitSchema = z.object({
  chunkId: z.string(),
  documentId: z.string(),
  title: z.string(),
  text: z.string(),
  score: z.number(),
});

const ticketSchema = z.object({
  id: z.string(),
  title: z.string(),
  status: z.enum(['open', 'pending', 'closed']),
  updatedAt: z.string(),
  history: z.array(z.object({ at: z.string(), author: z.string(), note: z.string() })),
});

// Hints for clients (an IDE may skip the confirmation prompt for read-only tools). Clients must
// not trust hints from servers they don't trust; for our own clients they're accurate.
const READ_ONLY = { readOnlyHint: true, openWorldHint: false };

const toolError = (text: string) => ({ content: [{ type: 'text' as const, text }], isError: true as const });

export function createKnowledgeServer(options: KnowledgeServerOptions): McpServer {
  const { principal, backends, onError } = options;
  const server = new McpServer({ name: 'knowledge-assistant', version: '1.0.0' });

  /** The SDK would put error.message in the result; the client gets a generic line instead. */
  const internalError = (tool: string, error: unknown) => {
    onError(error, tool);
    return toolError(`${tool} failed: internal error`);
  };

  server.registerTool(
    'search_documents',
    {
      title: 'Search documents',
      description:
        "Search the tenant's knowledge base. Returns the best matching chunks, with the document ID to cite.",
      // Strict: a `tenantId` written by the model is rejected, never used. The tenant is `principal`.
      inputSchema: z.strictObject({
        query: z.string().trim().min(1).max(500),
        collectionIds: z.array(z.uuid()).max(10).optional(),
        limit: z.number().int().min(1).max(20).default(5),
      }),
      outputSchema: z.object({ results: z.array(hitSchema) }),
      annotations: READ_ONLY,
    },
    async ({ query, collectionIds, limit }) => {
      try {
        const results = await backends.searchDocuments(principal, { query, collectionIds, limit });
        return { structuredContent: { results: [...results] } };
      } catch (error) {
        return internalError('search_documents', error);
      }
    },
  );

  server.registerTool(
    'get_ticket',
    {
      title: 'Get ticket',
      description: 'Fetch a support ticket of this tenant, with its history, by ID (for example T-1001).',
      inputSchema: z.strictObject({ ticketId: z.string().regex(/^T-\d{1,8}$/) }),
      outputSchema: z.object({ ticket: ticketSchema }),
      annotations: READ_ONLY,
    },
    async ({ ticketId }) => {
      let ticket: Ticket | undefined;
      try {
        ticket = await backends.getTicket(principal, ticketId);
      } catch (error) {
        return internalError('get_ticket', error);
      }
      // Missing and "another tenant's" give the same answer: no way to probe other tenants' IDs.
      if (ticket === undefined) return toolError(`Ticket ${ticketId} not found`);
      return { structuredContent: { ticket: { ...ticket, history: [...ticket.history] } } };
    },
  );

  return server;
}
