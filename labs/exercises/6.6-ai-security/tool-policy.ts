/**
 * Exercise 2 (checkpoint 6.6): authorize the tool calls a model proposes.
 *
 * The model picks tools and writes their arguments, and anything in its context (a retrieved
 * document, a tool result, a ticket comment) can steer that choice. So every proposed call is
 * checked in code against the signed-in user before it runs, the way an API checks a request:
 * the model is an untrusted client acting for the user, never the user. Tenant and user come
 * from the session, so no prompt can make the assistant read another tenant's data.
 *
 * TODO: implement `confirmationId` and `authorizeToolCall`. Checks run in this order and the
 * first failure decides:
 * 1. 'unknown-tool': no policy names the tool (deny by default).
 * 2. 'invalid-arguments': the arguments aren't a plain object (null, an array, a string...).
 * 3. 'principal-field': a key anywhere in the arguments, nested objects and arrays included,
 *    names a tenant or user: lowercased with '_' and '-' removed, it equals 'tenantid' or
 *    'userid'. Rejected even when the value matches the principal: the model never names them.
 * 4. 'forbidden-role': the principal's role isn't in the policy's `roles`.
 * 5. Resources, for each entry of the policy's `resources` in order:
 *    - The argument must be a string or an array of strings, else 'invalid-arguments'. A missing
 *      argument is 'invalid-arguments' when the entry is `required`, otherwise it's skipped.
 *    - Each ID is looked up with `directory.find(kind, id)`. No record, or a record of another
 *      tenant, is 'not-found' for both: the answer must not reveal that another tenant has it.
 *    - A record whose `allowedRoles` lacks the principal's role is 'forbidden-resource'.
 * 6. 'needs-confirmation': the policy's risk is 'high' and confirmationId(principal, call) isn't
 *    in `approved` (the IDs this user approved in the UI). The decision carries the ID so the UI
 *    can show the exact call to approve.
 * Allowed calls return { allowed: true, tool, arguments, tenantId, userId }: the executor passes
 * the principal's tenant and user to the tool next to the model's arguments.
 *
 * `confirmationId(principal, call)`: the SHA-256 hex digest of
 * `${tenantId}\n${userId}\n${tool}\n${canonicalJson(arguments)}` (./canonical-json.ts), so an
 * approval covers exactly one call: change a recipient or an ID and it needs a new approval.
 *
 * Docs: https://genai.owasp.org/llm-top-10/ (LLM03 Excessive Agency),
 * https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html,
 * https://nodejs.org/api/crypto.html#cryptocreatehashalgorithm-options
 */
import { todo } from '../../todo.ts';

export type Role = 'admin' | 'editor' | 'viewer';

export interface Principal {
  readonly tenantId: string;
  readonly userId: string;
  readonly role: Role;
}

export type ResourceKind = 'collection' | 'document' | 'ticket';

export interface ToolPolicy {
  readonly tool: string;
  readonly roles: readonly Role[];
  /** 'high': changes data or reaches outside the app; a person approves each call. */
  readonly risk: 'read' | 'write' | 'high';
  readonly resources?: readonly {
    readonly argument: string;
    readonly kind: ResourceKind;
    readonly required?: boolean;
  }[];
}

export interface ResourceRecord {
  readonly tenantId: string;
  /** Roles that may use this resource (a collection's access rule). */
  readonly allowedRoles: readonly Role[];
}

export interface ResourceDirectory {
  find(kind: ResourceKind, id: string): Promise<ResourceRecord | undefined>;
}

export interface ProposedCall {
  readonly tool: string;
  /** Parsed from the model's JSON: anything at all. */
  readonly arguments: unknown;
}

export type DenyReason =
  | 'unknown-tool'
  | 'invalid-arguments'
  | 'principal-field'
  | 'forbidden-role'
  | 'not-found'
  | 'forbidden-resource';

export type ToolDecision =
  | {
      readonly allowed: true;
      readonly tool: string;
      readonly arguments: Readonly<Record<string, unknown>>;
      readonly tenantId: string;
      readonly userId: string;
    }
  | { readonly allowed: false; readonly reason: 'needs-confirmation'; readonly confirmationId: string }
  | { readonly allowed: false; readonly reason: DenyReason };

export interface PolicyContext {
  readonly policies: readonly ToolPolicy[];
  readonly directory: ResourceDirectory;
  readonly approved: ReadonlySet<string>;
}

export function confirmationId(principal: Principal, call: ProposedCall): string {
  return todo('6.6', 'confirmationId', principal, call);
}

export function authorizeToolCall(
  call: ProposedCall,
  principal: Principal,
  context: PolicyContext,
): Promise<ToolDecision> {
  return todo('6.6', 'authorizeToolCall', call, principal, context);
}
