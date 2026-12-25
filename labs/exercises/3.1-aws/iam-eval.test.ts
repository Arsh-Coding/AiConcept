import { describe, expect, it } from 'vitest';
import {
  evaluate,
  type AccessRequest,
  type NamedPolicy,
  type PolicySet,
  type Statement,
} from '#impl/3.1-aws/iam-eval.ts';

const ACCOUNT = '111122223333';
const OTHER_ACCOUNT = '444455556666';
const APP_ROLE = `arn:aws:iam::${ACCOUNT}:role/saas-app`;
const AUDITOR_ROLE = `arn:aws:iam::${OTHER_ACCOUNT}:role/auditor`;
const LOGOS = 'arn:aws:s3:::saas-logos';
const LOGO = `${LOGOS}/orgs/42/logo.png`;

const policy = (name: string, ...statements: Statement[]): NamedPolicy => ({
  name,
  document: { Version: '2012-10-17', Statement: statements },
});

function request(action: string, resource: string, context: Record<string, string> = {}): AccessRequest {
  return {
    principal: { arn: APP_ROLE, accountId: ACCOUNT },
    action,
    resource,
    resourceAccountId: ACCOUNT,
    context,
  };
}

const crossAccount = (
  action: string,
  resource: string,
  context: Record<string, string> = {},
): AccessRequest => ({
  ...request(action, resource, context),
  principal: { arn: AUDITOR_ROLE, accountId: OTHER_ACCOUNT },
});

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

const allowAll = policy('allow-all', { Effect: 'Allow', Action: '*', Resource: '*' });
const only = (...identityPolicies: NamedPolicy[]): PolicySet => ({ identityPolicies });
const decisionOf = (req: AccessRequest, policies: PolicySet) => evaluate(req, policies).decision;

describe('1. IAM policy evaluation', () => {
  it('allows what an identity policy grants and names the deciding statement', () => {
    const app = policy('app', {
      Sid: 'ReadLogos',
      Effect: 'Allow',
      Action: 's3:GetObject',
      Resource: `${LOGOS}/*`,
    });
    expect(evaluate(request('s3:GetObject', LOGO), only(app))).toEqual({
      decision: 'allow',
      statement: { kind: 'identity', policy: 'app', index: 0, sid: 'ReadLogos' },
    });
    expect(evaluate(request('s3:PutObject', LOGO), only(app))).toEqual({
      decision: 'implicit-deny',
      missingAllow: 'identity',
    });
    expect(decisionOf(request('s3:GetObject', 'arn:aws:s3:::other-bucket/x'), only(app))).toBe(
      'implicit-deny',
    );
  });

  it('matches actions case-insensitively with * and ?', () => {
    const app = policy(
      'app',
      { Effect: 'Allow', Action: 'S3:get*', Resource: '*' },
      { Effect: 'Allow', Action: ['iam:*AccessKey*', 'sqs:?eceiveMessage'], Resource: '*' },
    );
    expect(decisionOf(request('s3:GetObject', LOGO), only(app))).toBe('allow');
    expect(decisionOf(request('s3:PutObject', LOGO), only(app))).toBe('implicit-deny');
    expect(decisionOf(request('iam:CreateAccessKey', '*'), only(app))).toBe('allow');
    expect(decisionOf(request('iam:CreateUser', '*'), only(app))).toBe('implicit-deny');
    expect(decisionOf(request('sqs:ReceiveMessage', '*'), only(app))).toBe('allow');
    expect(decisionOf(request('sqs:XReceiveMessage', '*'), only(app))).toBe('implicit-deny');
  });

  it('matches resources case-sensitively, and * spans slashes', () => {
    const app = policy('app', { Effect: 'Allow', Action: 's3:GetObject', Resource: `${LOGOS}/orgs/*` });
    expect(decisionOf(request('s3:GetObject', `${LOGOS}/orgs/42/2030/logo.png`), only(app))).toBe('allow');
    expect(decisionOf(request('s3:GetObject', 'arn:aws:s3:::SAAS-LOGOS/orgs/42/logo.png'), only(app))).toBe(
      'implicit-deny',
    );
    expect(decisionOf(request('s3:GetObject', `${LOGOS}/public/logo.png`), only(app))).toBe('implicit-deny');
  });

  it('lets an explicit deny win over any allow, and reports the deny', () => {
    const tlsOnly = policy('logos-bucket-policy', {
      Sid: 'DenyInsecureTransport',
      Effect: 'Deny',
      Principal: '*',
      Action: 's3:*',
      Resource: [LOGOS, `${LOGOS}/*`],
      Condition: { Bool: { 'aws:SecureTransport': 'false' } },
    });
    const policies: PolicySet = { identityPolicies: [allowAll], resourcePolicy: tlsOnly };
    expect(evaluate(request('s3:GetObject', LOGO, { 'aws:SecureTransport': 'false' }), policies)).toEqual({
      decision: 'explicit-deny',
      statement: { kind: 'resource', policy: 'logos-bucket-policy', index: 0, sid: 'DenyInsecureTransport' },
    });
    expect(evaluate(request('s3:GetObject', LOGO, { 'aws:SecureTransport': 'true' }), policies)).toEqual({
      decision: 'allow',
      statement: { kind: 'identity', policy: 'allow-all', index: 0, sid: undefined },
    });
  });

  it('applies NotAction and NotResource to everything except the listed values', () => {
    const app = policy(
      'app',
      { Effect: 'Allow', NotAction: ['iam:*', 'organizations:*'], Resource: '*' },
      { Sid: 'StayInOwnBucket', Effect: 'Deny', Action: 's3:*', NotResource: [LOGOS, `${LOGOS}/*`] },
    );
    expect(decisionOf(request('s3:GetObject', LOGO), only(app))).toBe('allow');
    expect(decisionOf(request('ec2:DescribeInstances', '*'), only(app))).toBe('allow');
    expect(decisionOf(request('iam:CreateUser', '*'), only(app))).toBe('implicit-deny');
    expect(evaluate(request('s3:GetObject', 'arn:aws:s3:::saas-backups/pg/latest.dump'), only(app))).toEqual({
      decision: 'explicit-deny',
      statement: { kind: 'identity', policy: 'app', index: 1, sid: 'StayInOwnBucket' },
    });
  });

  it('ORs the values of one key and ANDs keys and operators', () => {
    const app = policy('app', {
      Effect: 'Allow',
      Action: 's3:ListBucket',
      Resource: LOGOS,
      Condition: {
        StringLike: { 's3:prefix': ['orgs/42/*', 'public/*'] },
        StringEquals: { 'aws:PrincipalTag/team': 'platform', 'aws:RequestedRegion': 'eu-west-1' },
      },
    });
    const ok = {
      's3:prefix': 'public/',
      'aws:PrincipalTag/team': 'platform',
      'aws:RequestedRegion': 'eu-west-1',
    };
    expect(decisionOf(request('s3:ListBucket', LOGOS, ok), only(app))).toBe('allow');
    expect(
      decisionOf(request('s3:ListBucket', LOGOS, { ...ok, 's3:prefix': 'orgs/42/2030' }), only(app)),
    ).toBe('allow');
    expect(decisionOf(request('s3:ListBucket', LOGOS, { ...ok, 's3:prefix': 'orgs/7/' }), only(app))).toBe(
      'implicit-deny',
    );
    expect(
      decisionOf(request('s3:ListBucket', LOGOS, { ...ok, 'aws:RequestedRegion': 'us-east-1' }), only(app)),
    ).toBe('implicit-deny');
  });

  it('treats a missing key as no match: the Allow does not apply, and neither does a Deny', () => {
    const app = policy(
      'app',
      {
        Effect: 'Allow',
        Action: 's3:GetObject',
        Resource: '*',
        Condition: { StringEquals: { 'aws:PrincipalTag/team': 'platform' } },
      },
      {
        Effect: 'Deny',
        Action: '*',
        Resource: '*',
        Condition: { StringEquals: { 'aws:SourceVpce': 'vpce-0bad0bad0bad0bad0' } },
      },
    );
    expect(decisionOf(request('s3:GetObject', LOGO, {}), only(app))).toBe('implicit-deny');
    expect(
      decisionOf(request('s3:GetObject', LOGO, { 'aws:PrincipalTag/team': 'platform' }), only(app)),
    ).toBe('allow');
  });

  it('treats a missing key as a match for negated operators, which switches a Deny on', () => {
    // A data perimeter: only requests through our VPC endpoint may touch the bucket.
    const perimeter = policy('logos-bucket-policy', {
      Sid: 'OnlyThroughOurEndpoint',
      Effect: 'Deny',
      Principal: '*',
      Action: 's3:*',
      Resource: [LOGOS, `${LOGOS}/*`],
      Condition: {
        StringNotEquals: { 'aws:SourceVpce': ['vpce-1a2b3c4d5e6f7a8b9', 'vpce-0f0e0d0c0b0a09080'] },
      },
    });
    const policies: PolicySet = { identityPolicies: [allowAll], resourcePolicy: perimeter };
    expect(
      decisionOf(request('s3:GetObject', LOGO, { 'aws:SourceVpce': 'vpce-1a2b3c4d5e6f7a8b9' }), policies),
    ).toBe('allow');
    expect(
      decisionOf(request('s3:GetObject', LOGO, { 'aws:SourceVpce': 'vpce-0f0e0d0c0b0a09080' }), policies),
    ).toBe('allow');
    expect(
      decisionOf(request('s3:GetObject', LOGO, { 'aws:SourceVpce': 'vpce-99999999999999999' }), policies),
    ).toBe('explicit-deny');
    expect(decisionOf(request('s3:GetObject', LOGO, {}), policies)).toBe('explicit-deny');
  });

  it('...IfExists makes a missing key count as a match', () => {
    // AWS's "force MFA" pattern: long-term access keys carry no MFA key at all.
    const forceMfa = policy(
      'force-mfa',
      { Effect: 'Allow', Action: '*', Resource: '*' },
      {
        Sid: 'DenyWithoutMfa',
        Effect: 'Deny',
        NotAction: ['iam:ChangePassword', 'sts:GetSessionToken'],
        Resource: '*',
        Condition: { BoolIfExists: { 'aws:MultiFactorAuthPresent': 'false' } },
      },
    );
    expect(decisionOf(request('s3:GetObject', LOGO, {}), only(forceMfa))).toBe('explicit-deny');
    expect(
      decisionOf(request('s3:GetObject', LOGO, { 'aws:MultiFactorAuthPresent': 'false' }), only(forceMfa)),
    ).toBe('explicit-deny');
    expect(
      decisionOf(request('s3:GetObject', LOGO, { 'aws:MultiFactorAuthPresent': 'true' }), only(forceMfa)),
    ).toBe('allow');
    expect(decisionOf(request('sts:GetSessionToken', '*', {}), only(forceMfa))).toBe('allow');

    const instanceTypes = policy('launch', {
      Effect: 'Allow',
      Action: 'ec2:RunInstances',
      Resource: '*',
      Condition: { StringLikeIfExists: { 'ec2:InstanceType': ['t4g.*', 't3.micro'] } },
    });
    const image = 'arn:aws:ec2:eu-west-1::image/ami-0abcdef1234567890';
    expect(decisionOf(request('ec2:RunInstances', image, {}), only(instanceTypes))).toBe('allow');
    expect(
      decisionOf(request('ec2:RunInstances', '*', { 'ec2:InstanceType': 't4g.small' }), only(instanceTypes)),
    ).toBe('allow');
    expect(
      decisionOf(request('ec2:RunInstances', '*', { 'ec2:InstanceType': 'm7i.large' }), only(instanceTypes)),
    ).toBe('implicit-deny');
  });

  it('Null checks whether a key is present', () => {
    const app = policy(
      'app',
      { Effect: 'Allow', Action: 's3:PutObject', Resource: `${LOGOS}/*` },
      {
        Effect: 'Deny',
        Action: 's3:PutObject',
        Resource: '*',
        Condition: { Null: { 's3:x-amz-server-side-encryption': 'true' } },
      },
      {
        Effect: 'Allow',
        Action: 'ec2:DescribeInstances',
        Resource: '*',
        Condition: { Null: { 'aws:TokenIssueTime': 'false' } },
      },
    );
    expect(decisionOf(request('s3:PutObject', LOGO, {}), only(app))).toBe('explicit-deny');
    expect(
      decisionOf(request('s3:PutObject', LOGO, { 's3:x-amz-server-side-encryption': 'AES256' }), only(app)),
    ).toBe('allow');
    expect(decisionOf(request('ec2:DescribeInstances', '*', {}), only(app))).toBe('implicit-deny');
    expect(
      decisionOf(
        request('ec2:DescribeInstances', '*', { 'aws:TokenIssueTime': '2030-01-15T09:00:00Z' }),
        only(app),
      ),
    ).toBe('allow');
  });

  it('matches IpAddress ranges, and a missing aws:SourceIp makes NotIpAddress deny', () => {
    const officeOnly = policy(
      'office-only',
      { Effect: 'Allow', Action: '*', Resource: '*' },
      {
        Sid: 'DenyOutsideOffice',
        Effect: 'Deny',
        Action: '*',
        Resource: '*',
        Condition: { NotIpAddress: { 'aws:SourceIp': ['203.0.113.0/24', '198.51.100.7'] } },
      },
    );
    expect(
      decisionOf(request('s3:GetObject', LOGO, { 'aws:SourceIp': '203.0.113.200' }), only(officeOnly)),
    ).toBe('allow');
    expect(
      decisionOf(request('s3:GetObject', LOGO, { 'aws:SourceIp': '198.51.100.7' }), only(officeOnly)),
    ).toBe('allow');
    expect(
      decisionOf(request('s3:GetObject', LOGO, { 'aws:SourceIp': '198.51.100.8' }), only(officeOnly)),
    ).toBe('explicit-deny');
    // Requests through a VPC endpoint carry no aws:SourceIp, so this Deny blocks them too.
    expect(decisionOf(request('s3:GetObject', LOGO, {}), only(officeOnly))).toBe('explicit-deny');

    const allowRange = policy('range', {
      Effect: 'Allow',
      Action: '*',
      Resource: '*',
      Condition: { IpAddress: { 'aws:SourceIp': '10.0.0.0/16' } },
    });
    expect(
      decisionOf(request('s3:GetObject', LOGO, { 'aws:SourceIp': '10.0.255.255' }), only(allowRange)),
    ).toBe('allow');
    expect(decisionOf(request('s3:GetObject', LOGO, { 'aws:SourceIp': '10.1.0.0' }), only(allowRange))).toBe(
      'implicit-deny',
    );
    expect(decisionOf(request('s3:GetObject', LOGO, { 'aws:SourceIp': 'not-an-ip' }), only(allowRange))).toBe(
      'implicit-deny',
    );
  });

  it('compares condition key names case-insensitively and values by the operator', () => {
    const exact = policy('exact', {
      Effect: 'Allow',
      Action: '*',
      Resource: '*',
      Condition: { StringEquals: { 'AWS:principaltag/Team': 'platform' } },
    });
    const ignoreCase = policy('ignore-case', {
      Effect: 'Allow',
      Action: '*',
      Resource: '*',
      Condition: { StringEqualsIgnoreCase: { 'aws:PrincipalTag/team': 'platform' } },
    });
    expect(
      decisionOf(request('s3:GetObject', LOGO, { 'aws:PrincipalTag/team': 'platform' }), only(exact)),
    ).toBe('allow');
    expect(
      decisionOf(request('s3:GetObject', LOGO, { 'aws:PrincipalTag/team': 'Platform' }), only(exact)),
    ).toBe('implicit-deny');
    expect(
      decisionOf(request('s3:GetObject', LOGO, { 'aws:PrincipalTag/team': 'Platform' }), only(ignoreCase)),
    ).toBe('allow');
  });

  it('compares the six ARN parts one by one in ArnLike', () => {
    const roles = (pattern: string) =>
      only(
        policy('arn', {
          Effect: 'Allow',
          Action: '*',
          Resource: '*',
          Condition: { ArnLike: { 'aws:PrincipalArn': pattern } },
        }),
      );
    const ctx = { 'aws:PrincipalArn': APP_ROLE };
    expect(decisionOf(request('s3:GetObject', LOGO, ctx), roles('arn:aws:iam::*:role/saas-*'))).toBe('allow');
    expect(decisionOf(request('s3:GetObject', LOGO, ctx), roles('arn:aws:iam::*:role/admin-*'))).toBe(
      'implicit-deny',
    );
    // Five parts: the `*` would have to span the colon before the account ID.
    expect(decisionOf(request('s3:GetObject', LOGO, ctx), roles('arn:aws:iam:*:role/saas-app'))).toBe(
      'implicit-deny',
    );
    const notLike = only(
      policy(
        'not-like',
        { Effect: 'Allow', Action: '*', Resource: '*' },
        {
          Effect: 'Deny',
          Action: '*',
          Resource: '*',
          Condition: { ArnNotLike: { 'aws:PrincipalArn': 'arn:aws:iam::*:role/saas-*' } },
        },
      ),
    );
    expect(decisionOf(request('s3:GetObject', LOGO, ctx), notLike)).toBe('allow');
    expect(decisionOf(request('s3:GetObject', LOGO, {}), notLike)).toBe('explicit-deny');
  });

  it('caps identity policies with the permissions boundary', () => {
    const boundary = policy(
      'boundary',
      { Effect: 'Allow', Action: ['s3:GetObject', 's3:PutObject'], Resource: `${LOGOS}/*` },
      { Sid: 'NoKeyDeletion', Effect: 'Deny', Action: 'kms:ScheduleKeyDeletion', Resource: '*' },
      { Effect: 'Allow', Action: 'kms:*', Resource: '*' },
    );
    const policies: PolicySet = { identityPolicies: [allowAll], permissionsBoundary: boundary };
    expect(evaluate(request('s3:GetObject', LOGO), policies)).toEqual({
      decision: 'allow',
      statement: { kind: 'identity', policy: 'allow-all', index: 0, sid: undefined },
    });
    expect(evaluate(request('s3:DeleteObject', LOGO), policies)).toEqual({
      decision: 'implicit-deny',
      missingAllow: 'boundary',
    });
    expect(evaluate(request('kms:ScheduleKeyDeletion', '*'), policies)).toEqual({
      decision: 'explicit-deny',
      statement: { kind: 'boundary', policy: 'boundary', index: 1, sid: 'NoKeyDeletion' },
    });
    // A boundary grants nothing by itself.
    expect(
      decisionOf(request('s3:GetObject', LOGO), { identityPolicies: [], permissionsBoundary: boundary }),
    ).toBe('implicit-deny');
  });

  it('requires every SCP level to allow, and lets an SCP deny win', () => {
    const denyOtherRegions: Statement = {
      Sid: 'DenyOtherRegions',
      Effect: 'Deny',
      NotAction: ['iam:*', 'sts:*', 'organizations:*', 'support:*'],
      Resource: '*',
      Condition: { StringNotEquals: { 'aws:RequestedRegion': ['eu-west-1', 'us-east-1'] } },
    };
    const root = policy('FullAWSAccess', { Effect: 'Allow', Action: '*', Resource: '*' });
    const workloadsOu = policy('workloads-ou', {
      Effect: 'Allow',
      Action: ['s3:*', 'ec2:*', 'sts:*'],
      Resource: '*',
    });
    const account = policy('account', { Effect: 'Allow', Action: '*', Resource: '*' }, denyOtherRegions);
    const policies: PolicySet = { identityPolicies: [allowAll], scps: [root, workloadsOu, account] };
    const region = (name: string) => ({ 'aws:RequestedRegion': name });

    expect(decisionOf(request('s3:GetObject', LOGO, region('eu-west-1')), policies)).toBe('allow');
    // The OU's SCP doesn't allow DynamoDB, so no identity policy can grant it.
    expect(evaluate(request('dynamodb:GetItem', '*', region('eu-west-1')), policies)).toEqual({
      decision: 'implicit-deny',
      missingAllow: 'scp',
    });
    expect(evaluate(request('s3:GetObject', LOGO, region('ap-south-1')), policies)).toEqual({
      decision: 'explicit-deny',
      statement: { kind: 'scp', policy: 'account', index: 1, sid: 'DenyOtherRegions' },
    });
    // A level that only denies lets nothing through, even in an allowed region.
    const denyOnly = policy('deny-only', denyOtherRegions);
    expect(
      evaluate(request('s3:GetObject', LOGO, region('eu-west-1')), { ...policies, scps: [root, denyOnly] }),
    ).toEqual({ decision: 'implicit-deny', missingAllow: 'scp' });
  });

  it('lets an RCP stop principals outside the organization, even when the bucket policy allows them', () => {
    const enforceOrgIdentities: Statement = {
      Sid: 'EnforceOrgIdentities',
      Effect: 'Deny',
      Principal: '*',
      Action: 's3:*',
      Resource: '*',
      Condition: {
        StringNotEqualsIfExists: { 'aws:PrincipalOrgID': 'o-saas1234' },
        BoolIfExists: { 'aws:PrincipalIsAWSService': 'false' },
      },
    };
    const rcpFull = policy('RCPFullAWSAccess', {
      Effect: 'Allow',
      Principal: '*',
      Action: '*',
      Resource: '*',
    });
    const orgOnly = policy(
      'org-only',
      { Effect: 'Allow', Principal: '*', Action: '*', Resource: '*' },
      enforceOrgIdentities,
    );
    const bucketPolicy = policy('logos-bucket-policy', {
      Effect: 'Allow',
      Principal: { AWS: AUDITOR_ROLE },
      Action: 's3:GetObject',
      Resource: `${LOGOS}/*`,
    });
    const auditorPolicy = policy('auditor', { Effect: 'Allow', Action: 's3:GetObject', Resource: '*' });
    const policies: PolicySet = {
      identityPolicies: [auditorPolicy],
      resourcePolicy: bucketPolicy,
      rcps: [rcpFull, orgOnly],
    };
    const fromOutside = { 'aws:PrincipalOrgID': 'o-someoneelse', 'aws:PrincipalIsAWSService': 'false' };
    expect(evaluate(crossAccount('s3:GetObject', LOGO, fromOutside), policies)).toEqual({
      decision: 'explicit-deny',
      statement: { kind: 'rcp', policy: 'org-only', index: 1, sid: 'EnforceOrgIdentities' },
    });
    const fromInside = { 'aws:PrincipalOrgID': 'o-saas1234', 'aws:PrincipalIsAWSService': 'false' };
    expect(decisionOf(crossAccount('s3:GetObject', LOGO, fromInside), policies)).toBe('allow');
    // Every level needs an Allow (AWS attaches RCPFullAWSAccess for that); a deny-only level blocks all.
    const denyOnly = policy('deny-only', enforceOrgIdentities);
    expect(
      evaluate(crossAccount('s3:GetObject', LOGO, fromInside), { ...policies, rcps: [denyOnly] }),
    ).toEqual({
      decision: 'implicit-deny',
      missingAllow: 'rcp',
    });
  });

  it('same account: a resource policy that names the role grants access without an identity policy', () => {
    const bucketPolicy = policy('logos-bucket-policy', {
      Sid: 'AppReadsLogos',
      Effect: 'Allow',
      Principal: { AWS: [AUDITOR_ROLE, APP_ROLE] },
      Action: 's3:GetObject',
      Resource: `${LOGOS}/*`,
    });
    expect(
      evaluate(request('s3:GetObject', LOGO), { identityPolicies: [], resourcePolicy: bucketPolicy }),
    ).toEqual({
      decision: 'allow',
      statement: { kind: 'resource', policy: 'logos-bucket-policy', index: 0, sid: 'AppReadsLogos' },
    });
    // The role's boundary still caps a grant made to the role.
    const boundary = policy('boundary', { Effect: 'Allow', Action: 's3:ListBucket', Resource: '*' });
    expect(
      evaluate(request('s3:GetObject', LOGO), {
        identityPolicies: [],
        resourcePolicy: bucketPolicy,
        permissionsBoundary: boundary,
      }),
    ).toEqual({ decision: 'implicit-deny', missingAllow: 'boundary' });
  });

  it('same account: naming the account in a resource policy delegates to identity policies', () => {
    for (const accountPrincipal of [`arn:aws:iam::${ACCOUNT}:root`, ACCOUNT]) {
      const bucketPolicy = policy('logos-bucket-policy', {
        Effect: 'Allow',
        Principal: { AWS: accountPrincipal },
        Action: 's3:GetObject',
        Resource: `${LOGOS}/*`,
      });
      expect(
        evaluate(request('s3:GetObject', LOGO), { identityPolicies: [], resourcePolicy: bucketPolicy }),
      ).toEqual({ decision: 'implicit-deny', missingAllow: 'identity' });
      const reader = policy('reader', {
        Sid: 'Read',
        Effect: 'Allow',
        Action: 's3:GetObject',
        Resource: '*',
      });
      expect(
        evaluate(request('s3:GetObject', LOGO), { identityPolicies: [reader], resourcePolicy: bucketPolicy }),
      ).toEqual({
        decision: 'allow',
        statement: { kind: 'identity', policy: 'reader', index: 0, sid: 'Read' },
      });
    }
  });

  it('cross account: needs both the identity policy and the resource policy', () => {
    const auditorPolicy = policy('auditor', {
      Effect: 'Allow',
      Action: 's3:GetObject',
      Resource: `${LOGOS}/*`,
    });
    const namesRole = policy('logos-bucket-policy', {
      Sid: 'AuditorReads',
      Effect: 'Allow',
      Principal: { AWS: AUDITOR_ROLE },
      Action: 's3:GetObject',
      Resource: `${LOGOS}/*`,
    });
    const namesAccount = policy('logos-bucket-policy', {
      Effect: 'Allow',
      Principal: { AWS: `arn:aws:iam::${OTHER_ACCOUNT}:root` },
      Action: 's3:GetObject',
      Resource: `${LOGOS}/*`,
    });
    const get = crossAccount('s3:GetObject', LOGO);
    expect(evaluate(get, { identityPolicies: [auditorPolicy] })).toEqual({
      decision: 'implicit-deny',
      missingAllow: 'resource',
    });
    expect(evaluate(get, { identityPolicies: [], resourcePolicy: namesRole })).toEqual({
      decision: 'implicit-deny',
      missingAllow: 'identity',
    });
    expect(evaluate(get, { identityPolicies: [auditorPolicy], resourcePolicy: namesRole })).toEqual({
      decision: 'allow',
      statement: { kind: 'resource', policy: 'logos-bucket-policy', index: 0, sid: 'AuditorReads' },
    });
    expect(decisionOf(get, { identityPolicies: [auditorPolicy], resourcePolicy: namesAccount })).toBe(
      'allow',
    );
    // A bucket policy naming the app's own account doesn't let the other account in.
    const namesOwnAccount = policy('logos-bucket-policy', {
      Effect: 'Allow',
      Principal: { AWS: ACCOUNT },
      Action: 's3:GetObject',
      Resource: `${LOGOS}/*`,
    });
    expect(decisionOf(get, { identityPolicies: [auditorPolicy], resourcePolicy: namesOwnAccount })).toBe(
      'implicit-deny',
    );
  });

  it('accepts a single statement object instead of an array', () => {
    const single: NamedPolicy = {
      name: 'single',
      document: {
        Version: '2012-10-17',
        Statement: { Effect: 'Allow', Action: 's3:GetObject', Resource: '*' },
      },
    };
    expect(evaluate(request('s3:GetObject', LOGO), only(single))).toEqual({
      decision: 'allow',
      statement: { kind: 'identity', policy: 'single', index: 0, sid: undefined },
    });
  });

  it('refuses to skip a condition operator it does not support', () => {
    for (const operator of ['NumericLessThan', 'ForAnyValue:StringLike', 'DateGreaterThan']) {
      const unsupported = policy('unsupported', {
        Effect: 'Allow',
        Action: '*',
        Resource: '*',
        // Policies arrive as JSON, so an operator outside ConditionOperator can still show up.
        Condition: { [operator]: { 's3:max-keys': '10' } },
      });
      const error = thrownBy(() =>
        evaluate(request('s3:ListBucket', LOGOS, { 's3:max-keys': '5' }), only(unsupported)),
      );
      expect(error.message).toContain(operator);
    }
  });
});
