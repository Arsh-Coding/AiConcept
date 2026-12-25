/**
 * Exercises 2-3 (checkpoint 3.3): GitHub OIDC subjects and IAM role trust policies.
 *
 * An IAM role that trusts GitHub's OIDC provider trusts every GitHub repository in the world
 * until its conditions say otherwise. The `sub` claim is what pins the role to your repository,
 * branch or environment, so you need to know exactly which subject a job gets, and how a trust
 * policy's conditions match it. Repositories created after July 15, 2026 get subjects with
 * immutable owner and repository IDs, so policies copied from older guides stop matching.
 *
 * Exercise 2 TODO: `expectedSubject(repo, job, format)`:
 * - Repository part: 'classic' → `repo:<owner>/<name>`; 'immutable' →
 *   `repo:<owner>@<ownerId>/<name>@<id>`.
 * - Context part, after a ':': `environment:<environment>` whenever the job uses an environment
 *   (whatever the event or ref); otherwise `pull_request` when `eventName` is 'pull_request';
 *   otherwise `ref:<ref>` (e.g. `ref:refs/heads/main`, `ref:refs/tags/v1.4.0`).
 * - Every ':' inside the environment name or ref becomes '%3A'.
 * - Throw an Error when the owner or name is empty or contains '/', ':', '@' or whitespace, or
 *   when an ID isn't a positive safe integer.
 *
 * Exercise 3 TODO: `evaluateTrustPolicy(policy, request)` for sts:AssumeRoleWithWebIdentity:
 * - A statement applies when Principal.Federated (one ARN or a list) contains
 *   `request.providerArn`, Action (one or a list; `*` and `?` wildcards, case-insensitive)
 *   matches `sts:AssumeRoleWithWebIdentity`, and every condition holds.
 * - Conditions follow lab 3.1: operators AND, keys AND, values OR (NOR for the negated
 *   StringNotEquals and StringNotLike), key names case-insensitive, StringEquals exact and
 *   case-sensitive, StringLike with `*` and `?`. A missing key is false, except for negated
 *   operators (true). Any other operator throws an Error naming it.
 * - The request context: AWS maps GitHub claims to keys named
 *   `token.actions.githubusercontent.com:<claim>`, for these claims only: aud, sub, actor,
 *   actor_id, job_workflow_ref, repository, repository_id, repository_owner_id, workflow, ref,
 *   environment, enterprise_id. Only string values count. Other claims (event_name,
 *   repository_visibility, ...) never reach the policy.
 * - Result: an applicable Deny wins ({ allowed: false, reason: 'explicit-deny', statementIndex });
 *   else the first applicable Allow ({ allowed: true, statementIndex }); else
 *   { allowed: false, reason: 'no-matching-statement' }.
 *
 * Docs: https://docs.github.com/en/actions/reference/security/oidc
 *       https://docs.aws.amazon.com/IAM/latest/UserGuide/id_roles_create_for-idp_oidc.html#idp_oidc_Create_GitHub
 *       https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_policies_iam-condition-keys.html#condition-keys-wif
 */
import { todo } from '../../todo.ts';

export type SubjectFormat = 'classic' | 'immutable';

export interface Repository {
  readonly owner: string;
  readonly ownerId: number;
  readonly name: string;
  readonly id: number;
}

export interface JobFacts {
  /** `github.event_name`, e.g. 'push', 'pull_request', 'workflow_dispatch'. */
  readonly eventName: string;
  /** `github.ref`, e.g. 'refs/heads/main', 'refs/tags/v1.4.0', 'refs/pull/7/merge'. */
  readonly ref: string;
  /** `jobs.<job_id>.environment`, when the job uses one. */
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
  /** ARN of the IAM OIDC provider that validated the token. */
  readonly providerArn: string;
  /** The verified token's claims (exercise 1's payload). */
  readonly claims: Readonly<Record<string, unknown>>;
}

export type TrustDecision =
  | { readonly allowed: true; readonly statementIndex: number }
  | { readonly allowed: false; readonly reason: 'explicit-deny'; readonly statementIndex: number }
  | { readonly allowed: false; readonly reason: 'no-matching-statement' };

export function expectedSubject(repo: Repository, job: JobFacts, format: SubjectFormat): string {
  return todo('3.3', 'expectedSubject', repo, job, format);
}

export function evaluateTrustPolicy(policy: TrustPolicy, request: AssumeRoleRequest): TrustDecision {
  return todo('3.3', 'evaluateTrustPolicy', policy, request);
}
