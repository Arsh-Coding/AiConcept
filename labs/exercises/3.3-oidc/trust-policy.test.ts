import { describe, expect, it } from 'vitest';
import {
  evaluateTrustPolicy,
  expectedSubject,
  type Repository,
  type TrustPolicy,
  type TrustStatement,
} from '#impl/3.3-oidc/trust-policy.ts';
import { githubClaims } from './token-factory.ts';

const PROVIDER = 'arn:aws:iam::111122223333:oidc-provider/token.actions.githubusercontent.com';
const AUD = 'token.actions.githubusercontent.com:aud';
const SUB = 'token.actions.githubusercontent.com:sub';

/** The example repository in GitHub's OIDC reference, with the IDs its immutable examples use. */
const OCTO: Repository = { owner: 'octo-org', ownerId: 123_456, name: 'octo-repo', id: 456_789 };
const LEARNER: Repository = {
  owner: 'dev-learner',
  ownerId: 90_210_001,
  name: 'saas-platform',
  id: 1_100_200_300,
};
const LEARNER_PROD = 'repo:dev-learner@90210001/saas-platform@1100200300:environment:production';
const LEARNER_MAIN = 'repo:dev-learner@90210001/saas-platform@1100200300:ref:refs/heads/main';

const push = (ref = 'refs/heads/main') => ({ eventName: 'push', ref });

const statement = (overrides: Partial<TrustStatement> = {}): TrustStatement => ({
  Effect: 'Allow',
  Principal: { Federated: PROVIDER },
  Action: 'sts:AssumeRoleWithWebIdentity',
  ...overrides,
});
const trust = (...statements: TrustStatement[]): TrustPolicy => ({
  Version: '2012-10-17',
  Statement: statements,
});
const pinned = (sub: string | string[]) =>
  trust(statement({ Condition: { StringEquals: { [AUD]: 'sts.amazonaws.com', [SUB]: sub } } }));

const assume = (policy: TrustPolicy, claims: Record<string, unknown>, providerArn = PROVIDER) =>
  evaluateTrustPolicy(policy, { providerArn, claims });
const allowed = (policy: TrustPolicy, claims: Record<string, unknown>) => assume(policy, claims).allowed;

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

describe('2. GitHub OIDC subjects', () => {
  it('builds branch subjects in the classic and the immutable format', () => {
    expect(expectedSubject(OCTO, push('refs/heads/demo-branch'), 'classic')).toBe(
      'repo:octo-org/octo-repo:ref:refs/heads/demo-branch',
    );
    expect(expectedSubject(OCTO, push(), 'immutable')).toBe(
      'repo:octo-org@123456/octo-repo@456789:ref:refs/heads/main',
    );
    expect(
      expectedSubject(LEARNER, { eventName: 'workflow_dispatch', ref: 'refs/heads/main' }, 'immutable'),
    ).toBe(LEARNER_MAIN);
  });

  it('builds tag and pull request subjects', () => {
    expect(expectedSubject(OCTO, push('refs/tags/demo-tag'), 'classic')).toBe(
      'repo:octo-org/octo-repo:ref:refs/tags/demo-tag',
    );
    const pullRequest = { eventName: 'pull_request', ref: 'refs/pull/7/merge' };
    expect(expectedSubject(OCTO, pullRequest, 'classic')).toBe('repo:octo-org/octo-repo:pull_request');
    expect(expectedSubject(OCTO, pullRequest, 'immutable')).toBe(
      'repo:octo-org@123456/octo-repo@456789:pull_request',
    );
  });

  it('uses the environment whenever the job has one, whatever the event and ref', () => {
    expect(expectedSubject(OCTO, { ...push(), environment: 'Production' }, 'classic')).toBe(
      'repo:octo-org/octo-repo:environment:Production',
    );
    expect(
      expectedSubject(
        LEARNER,
        { eventName: 'pull_request', ref: 'refs/pull/7/merge', environment: 'production' },
        'immutable',
      ),
    ).toBe(LEARNER_PROD);
  });

  it('escapes colons inside values as %3A', () => {
    expect(expectedSubject(OCTO, { ...push(), environment: 'Production:V1' }, 'classic')).toBe(
      'repo:octo-org/octo-repo:environment:Production%3AV1',
    );
    expect(expectedSubject(OCTO, { ...push(), environment: 'eu:west:1' }, 'immutable')).toBe(
      'repo:octo-org@123456/octo-repo@456789:environment:eu%3Awest%3A1',
    );
  });

  it.each<[string, Repository]>([
    ['an owner with @', { ...OCTO, owner: 'octo@org' }],
    ['a name with /', { ...OCTO, name: 'octo/repo' }],
    ['a name with :', { ...OCTO, name: 'octo:repo' }],
    ['an empty name', { ...OCTO, name: '' }],
    ['an owner with a space', { ...OCTO, owner: 'octo org' }],
    ['owner ID 0', { ...OCTO, ownerId: 0 }],
    ['a fractional repository ID', { ...OCTO, id: 1.5 }],
    ['a negative repository ID', { ...OCTO, id: -3 }],
  ])('rejects %s', (_label, repo) => {
    expect(thrownBy(() => expectedSubject(repo, push(), 'immutable'))).toBeInstanceOf(Error);
  });

  it('gives a recreated repository with a recycled name the same classic subject, but not the same immutable one', () => {
    const recreated: Repository = { owner: 'octo-org', ownerId: 777_001, name: 'octo-repo', id: 888_002 };
    expect(expectedSubject(recreated, push(), 'classic')).toBe(expectedSubject(OCTO, push(), 'classic'));
    expect(expectedSubject(recreated, push(), 'immutable')).not.toBe(
      expectedSubject(OCTO, push(), 'immutable'),
    );
  });
});

describe('3. trust policy evaluation', () => {
  it('allows a token whose aud and sub match exactly', () => {
    expect(assume(pinned(LEARNER_PROD), githubClaims())).toEqual({ allowed: true, statementIndex: 0 });
  });

  it('rejects another subject, another provider or another action', () => {
    const staging = githubClaims({
      sub: LEARNER_PROD.replace('production', 'staging'),
      environment: 'staging',
    });
    expect(assume(pinned(LEARNER_PROD), staging)).toEqual({
      allowed: false,
      reason: 'no-matching-statement',
    });
    const otherAccount = 'arn:aws:iam::444455556666:oidc-provider/token.actions.githubusercontent.com';
    expect(assume(pinned(LEARNER_PROD), githubClaims(), otherAccount).allowed).toBe(false);
    const condition = { StringEquals: { [AUD]: 'sts.amazonaws.com', [SUB]: LEARNER_PROD } };
    expect(
      allowed(trust(statement({ Action: 'sts:AssumeRole', Condition: condition })), githubClaims()),
    ).toBe(false);
    expect(allowed(trust(statement({ Action: 'sts:*', Condition: condition })), githubClaims())).toBe(true);
    expect(
      allowed(
        trust(
          statement({ Action: ['sts:TagSession', 'STS:AssumeRoleWithWebIdentity'], Condition: condition }),
        ),
        githubClaims(),
      ),
    ).toBe(true);
    expect(
      allowed(
        trust(statement({ Principal: { Federated: [otherAccount, PROVIDER] }, Condition: condition })),
        githubClaims(),
      ),
    ).toBe(true);
  });

  it('ORs the values of one key and ANDs the keys', () => {
    const policy = pinned([LEARNER_PROD, LEARNER_MAIN]);
    expect(allowed(policy, githubClaims())).toBe(true);
    expect(allowed(policy, githubClaims({ sub: LEARNER_MAIN, environment: undefined }))).toBe(true);
    expect(allowed(policy, githubClaims({ aud: 'https://github.com/dev-learner' }))).toBe(false);
  });

  it('matches StringLike wildcards', () => {
    const releases = trust(
      statement({
        Condition: {
          StringEquals: { [AUD]: 'sts.amazonaws.com' },
          StringLike: {
            [SUB]: 'repo:dev-learner@90210001/saas-platform@1100200300:ref:refs/heads/release-20??.*',
          },
        },
      }),
    );
    const onBranch = (branch: string) =>
      githubClaims({ sub: `repo:dev-learner@90210001/saas-platform@1100200300:ref:refs/heads/${branch}` });
    expect(allowed(releases, onBranch('release-2030.01'))).toBe(true);
    expect(allowed(releases, onBranch('release-2030.01.hotfix'))).toBe(true);
    expect(allowed(releases, onBranch('release-30.01'))).toBe(false);
    expect(allowed(releases, onBranch('main'))).toBe(false);
  });

  it('fails a condition on a missing claim, except for negated operators', () => {
    const needsEnvironment = trust(
      statement({
        Condition: {
          StringEquals: {
            [AUD]: 'sts.amazonaws.com',
            'token.actions.githubusercontent.com:environment': 'production',
          },
        },
      }),
    );
    expect(allowed(needsEnvironment, githubClaims())).toBe(true);
    expect(allowed(needsEnvironment, githubClaims({ environment: undefined }))).toBe(false);

    const ownerOnly = trust(
      statement({
        Condition: {
          StringEquals: { [AUD]: 'sts.amazonaws.com' },
          StringLike: { [SUB]: 'repo:dev-learner@90210001/*' },
        },
      }),
      statement({
        Sid: 'OnlyOurOwner',
        Effect: 'Deny',
        Condition: {
          StringNotEquals: { 'token.actions.githubusercontent.com:repository_owner_id': '90210001' },
        },
      }),
    );
    expect(assume(ownerOnly, githubClaims())).toEqual({ allowed: true, statementIndex: 0 });
    expect(assume(ownerOnly, githubClaims({ repository_owner_id: undefined }))).toEqual({
      allowed: false,
      reason: 'explicit-deny',
      statementIndex: 1,
    });
  });

  it('sees only the GitHub claims AWS maps to condition keys', () => {
    const withEvent = (event: string) =>
      trust(
        statement({
          Condition: {
            StringEquals: {
              [AUD]: 'sts.amazonaws.com',
              [SUB]: LEARNER_PROD,
              'token.actions.githubusercontent.com:event_name': event,
            },
          },
        }),
      );
    // event_name is in the token, but IAM never puts it in the request context.
    expect(allowed(withEvent('push'), githubClaims({ event_name: 'push' }))).toBe(false);
    const workflow = trust(
      statement({
        Condition: {
          StringEquals: {
            [AUD]: 'sts.amazonaws.com',
            'token.actions.githubusercontent.com:repository_id': '1100200300',
            'token.actions.githubusercontent.com:job_workflow_ref':
              'dev-learner/deploy-platform/.github/workflows/deploy-ecs.yml@refs/heads/main',
          },
        },
      }),
    );
    expect(allowed(workflow, githubClaims())).toBe(true);
    expect(
      allowed(
        workflow,
        githubClaims({
          job_workflow_ref: 'dev-learner/saas-platform/.github/workflows/yolo.yml@refs/heads/main',
        }),
      ),
    ).toBe(false);
    // Claim values must be strings to count.
    expect(allowed(workflow, githubClaims({ repository_id: 1_100_200_300 }))).toBe(false);
  });

  it('lets an explicit Deny win over an Allow', () => {
    const policy = trust(
      statement({
        Condition: {
          StringEquals: { [AUD]: 'sts.amazonaws.com' },
          StringLike: { [SUB]: 'repo:dev-learner@90210001/saas-platform@1100200300:*' },
        },
      }),
      statement({ Effect: 'Deny', Condition: { StringLike: { [SUB]: '*:pull_request' } } }),
    );
    expect(assume(policy, githubClaims({ sub: LEARNER_MAIN }))).toEqual({ allowed: true, statementIndex: 0 });
    const pullRequest = 'repo:dev-learner@90210001/saas-platform@1100200300:pull_request';
    expect(assume(policy, githubClaims({ sub: pullRequest }))).toEqual({
      allowed: false,
      reason: 'explicit-deny',
      statementIndex: 1,
    });
  });

  it('compares condition key names case-insensitively, but values exactly', () => {
    const policy = trust(
      statement({
        Condition: {
          StringEquals: {
            'Token.Actions.GitHubUserContent.com:AUD': 'sts.amazonaws.com',
            'token.actions.githubusercontent.com:SUB': LEARNER_PROD,
          },
        },
      }),
    );
    expect(allowed(policy, githubClaims())).toBe(true);
    expect(allowed(policy, githubClaims({ sub: LEARNER_PROD.toUpperCase() }))).toBe(false);
  });

  it('refuses condition operators it does not support', () => {
    const policy: TrustPolicy = {
      Version: '2012-10-17',
      // Policies arrive as JSON, so an operator the types don't list can still show up.
      Statement: [
        statement({
          Condition: JSON.parse(`{"ForAnyValue:StringLike": {"${SUB}": "repo:*"}}`) as NonNullable<
            TrustStatement['Condition']
          >,
        }),
      ],
    };
    expect(thrownBy(() => assume(policy, githubClaims())).message).toContain('ForAnyValue:StringLike');
  });

  describe('the classic mistakes', () => {
    it('repo:<owner>/* trusts every repository of the owner, including ones created later', () => {
      const anyRepo = trust(
        statement({
          Condition: {
            StringEquals: { [AUD]: 'sts.amazonaws.com' },
            StringLike: { [SUB]: 'repo:octo-org/*' },
          },
        }),
      );
      const fromNewRepo = githubClaims({ sub: 'repo:octo-org/weekend-experiment:ref:refs/heads/main' });
      expect(allowed(anyRepo, fromNewRepo)).toBe(true);
      expect(allowed(pinned('repo:octo-org/octo-repo:environment:production'), fromNewRepo)).toBe(false);
    });

    it('without an aud condition, a token minted for another audience works too', () => {
      const subOnly = trust(statement({ Condition: { StringEquals: { [SUB]: LEARNER_PROD } } }));
      const forSomeoneElse = githubClaims({ aud: 'https://github.com/dev-learner' });
      expect(allowed(subOnly, forSomeoneElse)).toBe(true);
      expect(allowed(pinned(LEARNER_PROD), forSomeoneElse)).toBe(false);
    });

    it('a wildcard after the repository admits pull request jobs', () => {
      const wildcard = trust(
        statement({
          Condition: {
            StringEquals: { [AUD]: 'sts.amazonaws.com' },
            StringLike: { [SUB]: 'repo:dev-learner@90210001/saas-platform@1100200300:*' },
          },
        }),
      );
      const pullRequestJob = githubClaims({
        sub: 'repo:dev-learner@90210001/saas-platform@1100200300:pull_request',
        environment: undefined,
        event_name: 'pull_request',
        ref: 'refs/pull/7/merge',
      });
      expect(allowed(wildcard, pullRequestJob)).toBe(true);
      expect(allowed(pinned(LEARNER_PROD), pullRequestJob)).toBe(false);
    });

    it('a classic-format policy rejects a repository created after July 15, 2026', () => {
      const copiedFromAnOldGuide = pinned('repo:dev-learner/saas-platform:environment:production');
      expect(allowed(copiedFromAnOldGuide, githubClaims())).toBe(false);
      expect(allowed(pinned(LEARNER_PROD), githubClaims())).toBe(true);
    });

    it('a classic subject cannot tell a recreated repository from the original; an immutable one can', () => {
      const classicPolicy = pinned('repo:octo-org/octo-repo:ref:refs/heads/main');
      const impostorClassic = githubClaims({
        sub: 'repo:octo-org/octo-repo:ref:refs/heads/main',
        repository_id: '888002',
      });
      expect(allowed(classicPolicy, impostorClassic)).toBe(true);
      const immutablePolicy = pinned('repo:octo-org@123456/octo-repo@456789:ref:refs/heads/main');
      expect(
        allowed(
          immutablePolicy,
          githubClaims({ sub: 'repo:octo-org@777001/octo-repo@888002:ref:refs/heads/main' }),
        ),
      ).toBe(false);
      expect(
        allowed(
          immutablePolicy,
          githubClaims({ sub: 'repo:octo-org@123456/octo-repo@456789:ref:refs/heads/main' }),
        ),
      ).toBe(true);
    });
  });
});
