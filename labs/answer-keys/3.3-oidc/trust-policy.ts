/** Reference solution for lab 3.3, exercises 2-3. */

export type SubjectFormat = 'classic' | 'immutable';

export interface Repository {
  readonly owner: string;
  readonly ownerId: number;
  readonly name: string;
  readonly id: number;
}

export interface JobFacts {
  readonly eventName: string;
  readonly ref: string;
  readonly environment?: string;
}

export type TrustOperator = 'StringEquals' | 'StringNotEquals' | 'StringLike' | 'StringNotLike';

export interface TrustStatement {
  readonly Sid?: string;
  readonly Effect: 'Allow' | 'Deny';
  readonly Principal: { readonly Federated: string | readonly string[] };
  readonly Action: string | readonly string[];
  readonly Condition?: Readonly<
    Partial<Record<TrustOperator, Readonly<Record<string, string | readonly string[]>>>>
  >;
}

export interface TrustPolicy {
  readonly Version: '2012-10-17';
  readonly Statement: readonly TrustStatement[];
}

export interface AssumeRoleRequest {
  readonly providerArn: string;
  readonly claims: Readonly<Record<string, unknown>>;
}

export type TrustDecision =
  | { readonly allowed: true; readonly statementIndex: number }
  | { readonly allowed: false; readonly reason: 'explicit-deny'; readonly statementIndex: number }
  | { readonly allowed: false; readonly reason: 'no-matching-statement' };

const PROVIDER_HOST = 'token.actions.githubusercontent.com';
/** The GitHub claims AWS turns into condition keys (IAM's "Available keys for AWS OIDC federation"). */
const MAPPED_CLAIMS = [
  'aud',
  'sub',
  'actor',
  'actor_id',
  'job_workflow_ref',
  'repository',
  'repository_id',
  'repository_owner_id',
  'workflow',
  'ref',
  'environment',
  'enterprise_id',
];

const BAD_NAME = /[/:@\s]/;
const escape = (value: string): string => value.replaceAll(':', '%3A');

function checkName(kind: string, value: string): void {
  if (value === '' || BAD_NAME.test(value)) throw new Error(`Invalid ${kind} name: ${JSON.stringify(value)}`);
}

function checkId(kind: string, value: number): void {
  if (!Number.isSafeInteger(value) || value < 1) throw new Error(`Invalid ${kind} ID: ${value}`);
}

export function expectedSubject(repo: Repository, job: JobFacts, format: SubjectFormat): string {
  checkName('owner', repo.owner);
  checkName('repository', repo.name);
  checkId('owner', repo.ownerId);
  checkId('repository', repo.id);
  // '@' can't appear in GitHub names, so it safely separates a name from its ID.
  const repoPart =
    format === 'immutable'
      ? `repo:${repo.owner}@${repo.ownerId}/${repo.name}@${repo.id}`
      : `repo:${repo.owner}/${repo.name}`;
  // The environment wins over everything: that's what makes environment-scoped roles strong.
  const context =
    job.environment !== undefined && job.environment !== ''
      ? `environment:${escape(job.environment)}`
      : job.eventName === 'pull_request'
        ? 'pull_request'
        : `ref:${escape(job.ref)}`;
  return `${repoPart}:${context}`;
}

/** Same linear-time wildcard matcher as lab 3.1: `*` any run, `?` one character. */
function wildcardMatch(pattern: string, text: string): boolean {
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

const OPERATORS: Readonly<
  Record<TrustOperator, { negated: boolean; match: (p: string, v: string) => boolean }>
> = {
  StringEquals: { negated: false, match: (p, v) => p === v },
  StringNotEquals: { negated: true, match: (p, v) => p === v },
  StringLike: { negated: false, match: wildcardMatch },
  StringNotLike: { negated: true, match: wildcardMatch },
};

const isOperator = (name: string): name is TrustOperator => Object.hasOwn(OPERATORS, name);
const asList = (value: string | readonly string[]): readonly string[] =>
  typeof value === 'string' ? [value] : value;

/** What IAM sees: lowercased keys, and only the claims it maps, with string values. */
function contextFrom(claims: Readonly<Record<string, unknown>>): ReadonlyMap<string, string> {
  const context = new Map<string, string>();
  for (const claim of MAPPED_CLAIMS) {
    const value = claims[claim];
    if (typeof value === 'string') context.set(`${PROVIDER_HOST}:${claim}`, value);
  }
  return context;
}

function conditionsHold(statement: TrustStatement, context: ReadonlyMap<string, string>): boolean {
  return Object.entries(statement.Condition ?? {}).every(([operator, keys]) => {
    if (!isOperator(operator)) throw new Error(`Unsupported condition operator: ${operator}`);
    const { negated, match } = OPERATORS[operator];
    return Object.entries(keys).every(([key, values]) => {
      const value = context.get(key.toLowerCase());
      if (value === undefined) return negated;
      const anyMatch = asList(values).some((policyValue) => match(policyValue, value));
      return negated ? !anyMatch : anyMatch;
    });
  });
}

function applies(
  statement: TrustStatement,
  request: AssumeRoleRequest,
  context: ReadonlyMap<string, string>,
) {
  const action = 'sts:assumerolewithwebidentity';
  return (
    asList(statement.Principal.Federated).includes(request.providerArn) &&
    asList(statement.Action).some((pattern) => wildcardMatch(pattern.toLowerCase(), action)) &&
    conditionsHold(statement, context)
  );
}

export function evaluateTrustPolicy(policy: TrustPolicy, request: AssumeRoleRequest): TrustDecision {
  const context = new Map(
    [...contextFrom(request.claims)].map(([key, value]) => [key.toLowerCase(), value] as const),
  );
  const matching = policy.Statement.map((statement, index) => ({ statement, index })).filter(
    ({ statement }) => applies(statement, request, context),
  );
  const deny = matching.find(({ statement }) => statement.Effect === 'Deny');
  if (deny !== undefined) return { allowed: false, reason: 'explicit-deny', statementIndex: deny.index };
  const allow = matching.find(({ statement }) => statement.Effect === 'Allow');
  if (allow !== undefined) return { allowed: true, statementIndex: allow.index };
  return { allowed: false, reason: 'no-matching-statement' };
}
