/** Reference solution for lab 6.6, exercise 2. */
import { createHash } from 'node:crypto';
import { canonicalJson } from '../../exercises/6.6-ai-security/canonical-json.ts';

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
  readonly risk: 'read' | 'write' | 'high';
  readonly resources?: readonly {
    readonly argument: string;
    readonly kind: ResourceKind;
    readonly required?: boolean;
  }[];
}

export interface ResourceRecord {
  readonly tenantId: string;
  readonly allowedRoles: readonly Role[];
}

export interface ResourceDirectory {
  find(kind: ResourceKind, id: string): Promise<ResourceRecord | undefined>;
}

export interface ProposedCall {
  readonly tool: string;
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
  return createHash('sha256')
    .update(`${principal.tenantId}\n${principal.userId}\n${call.tool}\n${canonicalJson(call.arguments)}`)
    .digest('hex');
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const PRINCIPAL_KEYS = new Set(['tenantid', 'userid']);

/** True when any key at any depth names a tenant or a user: tenant_id, TenantId, user-id... */
function hasPrincipalField(value: unknown): boolean {
  if (Array.isArray(value)) return value.some((item: unknown) => hasPrincipalField(item));
  if (!isPlainObject(value)) return false;
  return Object.entries(value).some(
    ([key, item]) => PRINCIPAL_KEYS.has(key.toLowerCase().replaceAll(/[_-]/g, '')) || hasPrincipalField(item),
  );
}

const deny = (reason: DenyReason): ToolDecision => ({ allowed: false, reason });

export async function authorizeToolCall(
  call: ProposedCall,
  principal: Principal,
  context: PolicyContext,
): Promise<ToolDecision> {
  // Deny by default: a tool nobody wrote a policy for doesn't run.
  const policy = context.policies.find((candidate) => candidate.tool === call.tool);
  if (policy === undefined) return deny('unknown-tool');
  const args = call.arguments;
  if (!isPlainObject(args)) return deny('invalid-arguments');
  // The tenant comes from the session. A model that tries to name one has been steered.
  if (hasPrincipalField(args)) return deny('principal-field');
  if (!policy.roles.includes(principal.role)) return deny('forbidden-role');

  for (const resource of policy.resources ?? []) {
    const value = Object.hasOwn(args, resource.argument) ? args[resource.argument] : undefined;
    if (value === undefined) {
      if (resource.required === true) return deny('invalid-arguments');
      continue;
    }
    const ids: readonly unknown[] = Array.isArray(value) ? value : [value];
    if (!ids.every((id): id is string => typeof id === 'string')) return deny('invalid-arguments');
    for (const id of ids) {
      const record = await context.directory.find(resource.kind, id);
      // Same answer for "missing" and "someone else's": no oracle for other tenants' IDs.
      if (record?.tenantId !== principal.tenantId) return deny('not-found');
      if (!record.allowedRoles.includes(principal.role)) return deny('forbidden-resource');
    }
  }

  // Confirmation comes last: never ask a person to approve a call that would be refused anyway.
  if (policy.risk === 'high') {
    const id = confirmationId(principal, call);
    if (!context.approved.has(id))
      return { allowed: false, reason: 'needs-confirmation', confirmationId: id };
  }
  return {
    allowed: true,
    tool: call.tool,
    arguments: args,
    tenantId: principal.tenantId,
    userId: principal.userId,
  };
}
