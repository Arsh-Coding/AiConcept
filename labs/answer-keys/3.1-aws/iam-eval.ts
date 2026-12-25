/** Reference solution for lab 3.1, exercise 1. */
import { contains } from './cidr.ts';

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

export type ConditionBlock = Readonly<
  Partial<Record<ConditionOperator, Readonly<Record<string, OneOrMany<string>>>>>
>;

export interface Statement {
  readonly Sid?: string;
  readonly Effect: 'Allow' | 'Deny';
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
  readonly resourcePolicy?: NamedPolicy;
  readonly permissionsBoundary?: NamedPolicy;
  readonly scps?: readonly NamedPolicy[];
  readonly rcps?: readonly NamedPolicy[];
}

export interface AccessRequest {
  readonly principal: { readonly arn: string; readonly accountId: string };
  readonly action: string;
  readonly resource: string;
  readonly resourceAccountId: string;
  readonly context: Readonly<Record<string, string>>;
}

export type PolicyKind = 'rcp' | 'scp' | 'resource' | 'identity' | 'boundary';

export interface StatementRef {
  readonly kind: PolicyKind;
  readonly policy: string;
  readonly index: number;
  readonly sid: string | undefined;
}

export type Decision =
  | { readonly decision: 'allow'; readonly statement: StatementRef }
  | { readonly decision: 'explicit-deny'; readonly statement: StatementRef }
  | { readonly decision: 'implicit-deny'; readonly missingAllow: PolicyKind };

const list = <T>(value: OneOrMany<T> | undefined): readonly T[] => {
  if (value === undefined) return [];
  return Array.isArray(value) ? (value as readonly T[]) : [value as T];
};

/**
 * Wildcard match without regular expressions: `*` is any run, `?` one character. Greedy with
 * backtracking to the last `*`, which runs in O(pattern × text) at worst (LeetCode 44).
 */
export function wildcardMatch(pattern: string, text: string): boolean {
  let p = 0;
  let t = 0;
  let star = -1;
  let starText = 0;
  while (t < text.length) {
    if (p < pattern.length && (pattern[p] === '?' || pattern[p] === text[t])) {
      p += 1;
      t += 1;
    } else if (p < pattern.length && pattern[p] === '*') {
      star = p;
      starText = t;
      p += 1;
    } else if (star !== -1) {
      // Let the last `*` swallow one more character and retry from there.
      p = star + 1;
      starText += 1;
      t = starText;
    } else {
      return false;
    }
  }
  while (p < pattern.length && pattern[p] === '*') p += 1;
  return p === pattern.length;
}

/** The six colon-separated parts of an ARN; the sixth (the resource) keeps any further colons. */
function arnParts(arn: string): readonly string[] | undefined {
  const parts = arn.split(':');
  if (parts.length < 6) return undefined;
  return [...parts.slice(0, 5), parts.slice(5).join(':')];
}

function arnLike(pattern: string, value: string): boolean {
  const patternParts = arnParts(pattern);
  const valueParts = arnParts(value);
  if (patternParts === undefined || valueParts === undefined) return false;
  return patternParts.every((part, i) => wildcardMatch(part, valueParts[i] ?? ''));
}

function ipInRange(range: string, address: string): boolean {
  let ok: boolean;
  try {
    ok = contains(range.includes('/') ? range : `${range}/32`, address);
  } catch {
    // An address that isn't IPv4 matches no range. (A malformed range in the policy would be
    // rejected by IAM when the policy is saved; here it also matches nothing.)
    ok = false;
  }
  return ok;
}

type Matcher = (policyValue: string, contextValue: string) => boolean;

const MATCHERS: Readonly<Record<BaseOperator, { readonly negated: boolean; readonly match: Matcher }>> = {
  StringEquals: { negated: false, match: (p, v) => p === v },
  StringNotEquals: { negated: true, match: (p, v) => p === v },
  StringEqualsIgnoreCase: { negated: false, match: (p, v) => p.toLowerCase() === v.toLowerCase() },
  StringNotEqualsIgnoreCase: { negated: true, match: (p, v) => p.toLowerCase() === v.toLowerCase() },
  StringLike: { negated: false, match: wildcardMatch },
  StringNotLike: { negated: true, match: wildcardMatch },
  ArnEquals: { negated: false, match: arnLike },
  ArnLike: { negated: false, match: arnLike },
  ArnNotEquals: { negated: true, match: arnLike },
  ArnNotLike: { negated: true, match: arnLike },
  Bool: { negated: false, match: (p, v) => p.toLowerCase() === v.toLowerCase() },
  IpAddress: { negated: false, match: ipInRange },
  NotIpAddress: { negated: true, match: ipInRange },
};

const isBaseOperator = (name: string): name is BaseOperator => Object.hasOwn(MATCHERS, name);

/** Condition key names are case-insensitive, so look them up lowercased. */
type Context = ReadonlyMap<string, string>;

function conditionHolds(operator: string, key: string, policyValues: readonly string[], context: Context) {
  const value = context.get(key.toLowerCase());
  if (operator === 'Null') {
    // "true": the key must be absent. "false": it must be present.
    return policyValues.some((wanted) => (wanted.toLowerCase() === 'true') === (value === undefined));
  }
  const ifExists = operator.endsWith('IfExists');
  const base = ifExists ? operator.slice(0, -'IfExists'.length) : operator;
  if (!isBaseOperator(base)) {
    // Skipping an unknown condition would silently widen an Allow or disable a Deny.
    throw new Error(`Unsupported condition operator: ${operator}`);
  }
  const { negated, match } = MATCHERS[base];
  if (value === undefined) return ifExists || negated;
  const anyMatch = policyValues.some((policyValue) => match(policyValue, value));
  return negated ? !anyMatch : anyMatch;
}

function conditionsHold(block: ConditionBlock | undefined, context: Context): boolean {
  if (block === undefined) return true;
  return Object.entries(block).every(([operator, keys]) =>
    Object.entries(keys).every(([key, values]) => conditionHolds(operator, key, list(values), context)),
  );
}

function actionMatches(statement: Statement, action: string): boolean {
  const matches = (patterns: readonly string[]) =>
    patterns.some((pattern) => wildcardMatch(pattern.toLowerCase(), action.toLowerCase()));
  if (statement.NotAction !== undefined) return !matches(list(statement.NotAction));
  return matches(list(statement.Action));
}

function resourceMatches(statement: Statement, resource: string): boolean {
  const matches = (patterns: readonly string[]) =>
    patterns.some((pattern) => wildcardMatch(pattern, resource));
  if (statement.NotResource !== undefined) return !matches(list(statement.NotResource));
  return matches(list(statement.Resource));
}

/** 'direct': the statement names this principal (or everyone). 'account': only its account. */
type PrincipalMatch = 'direct' | 'account' | 'none';

function principalMatch(statement: Statement, principal: AccessRequest['principal']): PrincipalMatch {
  const element = statement.Principal;
  if (element === undefined) return 'none';
  if (element === '*') return 'direct';
  let best: PrincipalMatch = 'none';
  for (const value of list(element.AWS)) {
    if (value === '*' || value === principal.arn) return 'direct';
    if (value === principal.accountId || value === `arn:aws:iam::${principal.accountId}:root`)
      best = 'account';
  }
  return best;
}

interface Source {
  readonly kind: PolicyKind;
  readonly policy: NamedPolicy;
}

/** Which principal matches count: policies without a Principal element don't check it. */
type PrincipalRule = 'none' | 'direct' | 'direct-or-account';

function findStatement(
  source: Source,
  effect: Statement['Effect'],
  request: AccessRequest,
  context: Context,
  principalRule: PrincipalRule,
): StatementRef | undefined {
  const statements = list(source.policy.document.Statement);
  for (const [index, statement] of statements.entries()) {
    if (statement.Effect !== effect) continue;
    if (principalRule !== 'none') {
      const found = principalMatch(statement, request.principal);
      if (found === 'none' || (principalRule === 'direct' && found === 'account')) continue;
    }
    if (!actionMatches(statement, request.action) || !resourceMatches(statement, request.resource)) continue;
    if (!conditionsHold(statement.Condition, context)) continue;
    return { kind: source.kind, policy: source.policy.name, index, sid: statement.Sid };
  }
  return undefined;
}

const usesPrincipal = (kind: PolicyKind): boolean => kind === 'resource' || kind === 'rcp';

export function evaluate(request: AccessRequest, policies: PolicySet): Decision {
  const context: Context = new Map(
    Object.entries(request.context).map(([key, value]) => [key.toLowerCase(), value]),
  );
  const sources = (kind: PolicyKind, items: readonly NamedPolicy[] | NamedPolicy | undefined): Source[] =>
    list(items).map((policy) => ({ kind, policy }));
  const rcps = sources('rcp', policies.rcps);
  const scps = sources('scp', policies.scps);
  const resource = sources('resource', policies.resourcePolicy);
  const identity = sources('identity', policies.identityPolicies);
  const boundary = sources('boundary', policies.permissionsBoundary);

  // 1. An explicit deny in any policy ends the evaluation.
  for (const source of [...rcps, ...scps, ...resource, ...identity, ...boundary]) {
    const rule: PrincipalRule = usesPrincipal(source.kind) ? 'direct-or-account' : 'none';
    const deny = findStatement(source, 'Deny', request, context, rule);
    if (deny !== undefined) return { decision: 'explicit-deny', statement: deny };
  }

  // 2. Organization policies are ceilings: every level must allow, and they never grant by themselves.
  if (rcps.some((source) => !findStatement(source, 'Allow', request, context, 'direct-or-account'))) {
    return { decision: 'implicit-deny', missingAllow: 'rcp' };
  }
  if (scps.some((source) => !findStatement(source, 'Allow', request, context, 'none'))) {
    return { decision: 'implicit-deny', missingAllow: 'scp' };
  }

  const sameAccount = request.principal.accountId === request.resourceAccountId;
  // Same account: only a grant to this principal stands alone; naming the account delegates to IAM.
  const resourceRule: PrincipalRule = sameAccount ? 'direct' : 'direct-or-account';
  const resourceAllow = resource
    .map((source) => findStatement(source, 'Allow', request, context, resourceRule))
    .find((ref) => ref !== undefined);
  const identityAllow = identity
    .map((source) => findStatement(source, 'Allow', request, context, 'none'))
    .find((ref) => ref !== undefined);
  // The boundary caps grants to this role from identity and resource policies alike.
  const boundaryAllows = boundary.every((source) => findStatement(source, 'Allow', request, context, 'none'));

  // 3. Same account: either policy can grant.
  if (sameAccount) {
    const granted = resourceAllow ?? identityAllow;
    if (granted === undefined) return { decision: 'implicit-deny', missingAllow: 'identity' };
    if (!boundaryAllows) return { decision: 'implicit-deny', missingAllow: 'boundary' };
    return { decision: 'allow', statement: granted };
  }

  // 4. Cross account: the resource owner and the principal's account must both say yes.
  if (resourceAllow === undefined) return { decision: 'implicit-deny', missingAllow: 'resource' };
  if (identityAllow === undefined) return { decision: 'implicit-deny', missingAllow: 'identity' };
  if (!boundaryAllows) return { decision: 'implicit-deny', missingAllow: 'boundary' };
  return { decision: 'allow', statement: resourceAllow };
}
