/**
 * Exercise 2 (checkpoint 6.5): an MCP server for the knowledge base.
 *
 * MCP lets any compatible client (an IDE agent, a desktop assistant, another team's agent) call
 * your tools without integration code: the server lists tools with JSON Schemas and clients call
 * them. The tools run as the caller, so your HTTP API's rules apply here too: the tenant comes
 * from the authenticated principal, inputs are validated, and errors don't leak internals.
 *
 * TODO: implement `principalFromAuthInfo` and `createKnowledgeServer` with the v2 SDK: `McpServer`
 * and its `registerTool` from '@modelcontextprotocol/server' (read the types in
 * node_modules/@modelcontextprotocol/server/dist/*.d.mts). The tests check:
 * - `createKnowledgeServer({ principal, backends, onError })` returns a new McpServer named
 *   'knowledge-assistant', version '1.0.0', with two tools. Both have a description, an
 *   outputSchema, and the annotations { readOnlyHint: true, openWorldHint: false }.
 *   - `search_documents`: input z.strictObject with `query` (string, trimmed, 1 to 500
 *     characters), `collectionIds` (optional array of at most 10 UUIDs) and `limit` (integer 1 to
 *     20, default 5). Calls backends.searchDocuments(principal, { query, collectionIds, limit })
 *     and returns structuredContent { results } with the hits the backend returned.
 *   - `get_ticket`: input z.strictObject with `ticketId` (string matching /^T-\d{1,8}$/). Calls
 *     backends.getTicket(principal, ticketId) and returns structuredContent { ticket }. When the
 *     backend returns undefined, the result is { isError: true } with one text block
 *     `Ticket <id> not found`: another tenant's ticket must look exactly like a missing one.
 *   - Strict input schemas reject unknown keys such as `tenantId`. The SDK answers invalid input
 *     with an isError result, and the backend never runs.
 *   - When a backend throws, the result is { isError: true } with one text block
 *     `<tool name> failed: internal error`, and onError(error, toolName) receives the original
 *     error. Left alone, the SDK would send the error's own message to the client.
 * - `principalFromAuthInfo(authInfo)`: the principal from the AuthInfo your bearer-token check
 *   produces. Its `extra` must hold tenantId (a UUID), userId (a non-empty string) and role
 *   ('admin', 'editor' or 'viewer'); validate it with Zod and throw when authInfo is undefined or
 *   `extra` doesn't parse.
 *
 * Docs: https://modelcontextprotocol.io/specification/2026-07-28/server/tools,
 * https://ts.sdk.modelcontextprotocol.io/v2/servers/tools,
 * https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization
 */
import type { AuthInfo, McpServer } from '@modelcontextprotocol/server';
import { todo } from '../../todo.ts';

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

/** The app's services, already scoped by the principal they receive. */
export interface KnowledgeBackends {
  searchDocuments(principal: Principal, request: SearchRequest): Promise<readonly SearchHit[]>;
  getTicket(principal: Principal, ticketId: string): Promise<Ticket | undefined>;
}

export interface KnowledgeServerOptions {
  readonly principal: Principal;
  readonly backends: KnowledgeBackends;
  /** For your logs and error tracking: the client only sees "internal error". */
  readonly onError: (error: unknown, tool: string) => void;
}

export function principalFromAuthInfo(authInfo: AuthInfo | undefined): Principal {
  return todo('6.5', 'principalFromAuthInfo', authInfo);
}

export function createKnowledgeServer(options: KnowledgeServerOptions): McpServer {
  return todo('6.5', 'createKnowledgeServer', options);
}
