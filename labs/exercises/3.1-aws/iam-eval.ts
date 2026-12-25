/**
 * Exercise 1 (checkpoint 3.1): an IAM policy evaluator.
 *
 * "Why was this request denied?" is the question you answer most often on AWS, and the answer is
 * always the evaluation logic: an explicit deny anywhere wins, organization policies (RCPs and
 * SCPs) must allow, resource-based and identity-based policies grant, and a permissions boundary
 * caps what the principal can be granted. Writing the evaluator is how you learn the order.
 *
 * TODO: implement `evaluate(request, policies)`.
 *
 * Does a statement match the request?
 * - Action / NotAction: `*` matches any run of characters (including none), `?` exactly one.
 *   Case-insensitive: `S3:get*` matches `s3:GetObject`. NotAction matches every action except
 *   the listed ones. Resource / NotResource: the same wildcards, case-sensitive, and `*` also
 *   matches `/` and `:`. A statement has one of each pair.
 * - Principal (only in resource policies and RCPs): "*" or { AWS: "*" } matches everyone. A role
 *   or user ARN must equal `request.principal.arn` exactly (no wildcards in principals). An
 *   account (`arn:aws:iam::<id>:root` or the bare 12-digit ID) matches every principal of that
 *   account, but only delegates: see "Deciding" below.
 * - Condition: every operator must be true (AND) and, inside an operator, every key (AND). A key
 *   with several values is true when any value matches (OR); negated operators (StringNotEquals,
 *   StringNotEqualsIgnoreCase, StringNotLike, ArnNotEquals, ArnNotLike, NotIpAddress) are true
 *   when none matches (NOR). Key names are case-insensitive; value comparison depends on the
 *   operator. Read keys only from `request.context`.
 *   - Key missing from the context: false, except negated operators (true), `...IfExists`
 *     variants (true) and Null ("true" means the key must be absent, "false" that it's present).
 *   - StringLike: wildcards, case-sensitive. ArnEquals/ArnLike (identical): the six
 *     colon-separated parts of the ARN are compared one by one with wildcards, so `*` never
 *     spans a colon between parts (the sixth part, the resource, may itself contain colons).
 *     A value with fewer than six parts never matches. Bool: "true"/"false", case-insensitive.
 *     IpAddress/NotIpAddress: IPv4 CIDRs; a policy address without `/n` means /32; a context
 *     value that isn't an IPv4 address matches nothing. You may import your cidr.ts here.
 *   - Any other operator (NumericLessThan, ForAnyValue:StringLike, ...) throws an Error naming
 *     it: an evaluator must never skip a condition it doesn't understand.
 *
 * Deciding, in AWS's order:
 * 1. Explicit deny: the first matching Deny, searching rcps, scps, the resource policy, the
 *    identity policies, then the boundary, returns 'explicit-deny' with that statement.
 * 2. Every entry in `rcps`, then every entry in `scps`, needs a matching Allow; otherwise
 *    'implicit-deny' with missingAllow 'rcp' or 'scp'.
 * 3. Same account (principal.accountId === resourceAccountId): a resource-policy Allow that
 *    names the principal (its ARN or "*") grants access on its own. Otherwise an identity-policy
 *    Allow is needed ('identity'); a resource policy that names only the account grants nothing
 *    by itself. In both cases a permissions boundary, if set, must also allow ('boundary').
 * 4. Cross account: the resource policy must allow, naming the principal's ARN, its account or
 *    "*" ('resource'); then an identity policy must allow ('identity'); then the boundary.
 * 5. 'allow' names the granting statement: the resource-policy Allow if one granted access,
 *    otherwise the first matching identity-policy Allow.
 *
 * Statements are searched in array order. `Statement` may be a single object (its index is 0).
 *
 * Docs: https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_policies_evaluation-logic.html
 *       https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_policies_elements_condition_operators.html
 *       https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_policies_condition-logic-multiple-context-keys-or-values.html
 */
import { todo } from '../../todo.ts';

type OneOrMany<T> = T | readonly T[];

export type BaseOperator =
  | 'StringEquals'
  | 'StringNotEquals'
  | 'StringEqualsIgnoreCase'
  | 'StringNotEqualsIgnoreCase'
  | 'StringLike'
  | 'StringNotLike'
  | 'ArnEquals'
  | 'ArnLike'
  | 'ArnNotEquals'
  | 'ArnNotLike'
  | 'Bool'
  | 'IpAddress'
  | 'NotIpAddress';

export type ConditionOperator = BaseOperator | `${BaseOperator}IfExists` | 'Null';

/** `{ "StringEquals": { "aws:PrincipalTag/team": ["platform", "sre"] } }` */
export type ConditionBlock = Readonly<
  Partial<Record<ConditionOperator, Readonly<Record<string, OneOrMany<string>>>>>
>;

export interface Statement {
  readonly Sid?: string;
  readonly Effect: 'Allow' | 'Deny';
  /** Only in resource policies and RCPs. */
  readonly Principal?: '*' | { readonly AWS: OneOrMany<string> };
  readonly Action?: OneOrMany<string>;
  readonly NotAction?: OneOrMany<string>;
  readonly Resource?: OneOrMany<string>;
  readonly NotResource?: OneOrMany<string>;
  readonly Condition?: ConditionBlock;
}

export interface PolicyDocument {
  readonly Version: '2012-10-17';
  readonly Statement: OneOrMany<Statement>;
}

export interface NamedPolicy {
  readonly name: string;
  readonly document: PolicyDocument;
}

export interface PolicySet {
  readonly identityPolicies: readonly NamedPolicy[];
  /** The resource's policy, e.g. a bucket policy. */
  readonly resourcePolicy?: NamedPolicy;
  readonly permissionsBoundary?: NamedPolicy;
  /** SCPs on the principal's account: one entry per level (root, OU, account), each must allow. */
  readonly scps?: readonly NamedPolicy[];
  /** RCPs on the resource's account: one entry per level, each must allow. */
  readonly rcps?: readonly NamedPolicy[];
}

export interface AccessRequest {
  /** For a role session, the role's ARN (what `aws:PrincipalArn` holds). */
  readonly principal: { readonly arn: string; readonly accountId: string };
  readonly action: string;
  readonly resource: string;
  readonly resourceAccountId: string;
  /** Condition keys present in the request, e.g. { "aws:SecureTransport": "true" }. */
  readonly context: Readonly<Record<string, string>>;
}

export type PolicyKind = 'rcp' | 'scp' | 'resource' | 'identity' | 'boundary';

export interface StatementRef {
  readonly kind: PolicyKind;
  /** NamedPolicy.name */
  readonly policy: string;
  /** Position in the policy's Statement list. */
  readonly index: number;
  readonly sid: string | undefined;
}

export type Decision =
  | { readonly decision: 'allow'; readonly statement: StatementRef }
  | { readonly decision: 'explicit-deny'; readonly statement: StatementRef }
  | { readonly decision: 'implicit-deny'; readonly missingAllow: PolicyKind };

export function evaluate(request: AccessRequest, policies: PolicySet): Decision {
  return todo('3.1', 'evaluate', request, policies);
}
