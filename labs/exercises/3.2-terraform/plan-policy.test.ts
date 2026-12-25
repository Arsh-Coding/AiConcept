import { describe, expect, it } from 'vitest';
import { checkPlan, type Finding, type PolicyOptions } from '#impl/3.2-terraform/plan-policy.ts';
import { change, configResource, planOf, refersTo } from './plan-builder.ts';
import { loadFixture } from './plan.ts';

const OPTIONS: PolicyOptions = {
  requiredTags: ['Project', 'Environment', 'Owner'],
  protectedTypes: ['aws_db_instance', 'aws_s3_bucket', 'aws_elasticache_replication_group'],
  allowDelete: [],
  publicPorts: [80, 443],
};
const TAGS = { Project: 'saas', Environment: 'production', Owner: 'platform' };

const brief = (findings: readonly Finding[]) =>
  findings.map(({ rule, severity, address }) => ({ rule, severity, address }));

const ingress = (from: number, to: number, protocol: string, cidrs: string[], ipv6: string[] = []) => ({
  cidr_blocks: cidrs,
  description: '',
  from_port: from,
  ipv6_cidr_blocks: ipv6,
  prefix_list_ids: [],
  protocol,
  security_groups: [],
  self: false,
  to_port: to,
});

const securityGroup = (rules: unknown[]) =>
  planOf([change('aws_security_group.web', ['update'], { ingress: rules, tags_all: TAGS })]);

const bucket = (address: string, actions: string[] = ['create']) =>
  change(
    address,
    actions,
    { bucket: 'saas-bucket', tags_all: TAGS },
    { afterUnknown: { arn: true, id: true } },
  );

const accessBlock = (address: string, flags = [true, true, true, true], actions: string[] = ['create']) =>
  change(
    address,
    actions,
    {
      block_public_acls: flags[0],
      block_public_policy: flags[1],
      ignore_public_acls: flags[2],
      restrict_public_buckets: flags[3],
    },
    { afterUnknown: { bucket: true, id: true } },
  );

describe('2. plan policy', () => {
  it('finds the problems in a realistic plan, in plan order', () => {
    expect(brief(checkPlan(loadFixture('production-change'), OPTIONS))).toEqual([
      { rule: 'rds-no-deletion-protection', severity: 'violation', address: 'aws_db_instance.main' },
      { rule: 'protected-delete', severity: 'violation', address: 'aws_db_instance.main' },
      { rule: 'missing-tags', severity: 'violation', address: 'aws_eip.vpn' },
      { rule: 'protected-delete', severity: 'violation', address: 'aws_s3_bucket.exports_legacy' },
      { rule: 'open-ingress', severity: 'violation', address: 'aws_security_group.web' },
      {
        rule: 'open-ingress',
        severity: 'warning',
        address: 'aws_vpc_security_group_ingress_rule.admin_from_vpn',
      },
      {
        rule: 's3-public-access-block',
        severity: 'violation',
        address: 'module.storage.aws_s3_bucket.public_site',
      },
      {
        rule: 's3-public-access-block',
        severity: 'violation',
        address: 'module.storage.aws_s3_bucket.scratch',
      },
    ]);
  });

  it('explains each finding', () => {
    const findings = checkPlan(loadFixture('production-change'), OPTIONS);
    const message = (rule: string, address: string) =>
      findings.find((finding) => finding.rule === rule && finding.address === address)?.message ?? '';
    expect(message('open-ingress', 'aws_security_group.web')).toMatch(/0\.0\.0\.0\/0.*22/);
    expect(message('missing-tags', 'aws_eip.vpn')).toMatch(/Owner/);
    expect(message('missing-tags', 'aws_eip.vpn')).not.toMatch(/Project/);
    expect(message('protected-delete', 'aws_db_instance.main')).toMatch(/replac/i);
    expect(message('protected-delete', 'aws_s3_bucket.exports_legacy')).toMatch(/delet/i);
    const site = message('s3-public-access-block', 'module.storage.aws_s3_bucket.public_site');
    expect(site).toMatch(/block_public_policy/);
    expect(site).toMatch(/restrict_public_buckets/);
    expect(site).not.toMatch(/ignore_public_acls/);
  });

  it('accepts the deletes a change approves, and finds nothing in a clean plan', () => {
    const approved = checkPlan(loadFixture('production-change'), {
      ...OPTIONS,
      allowDelete: ['aws_s3_bucket.exports_legacy'],
    });
    expect(
      approved.filter((finding) => finding.rule === 'protected-delete').map((finding) => finding.address),
    ).toEqual(['aws_db_instance.main']);
    expect(checkPlan(loadFixture('no-changes'), OPTIONS)).toEqual([]);
  });

  it('allows only TCP 80 and 443 from the internet on security groups', () => {
    const fine = securityGroup([
      ingress(443, 443, 'tcp', ['0.0.0.0/0'], ['::/0']),
      ingress(80, 80, '6', ['0.0.0.0/0']),
      ingress(22, 22, 'tcp', ['203.0.113.10/32']),
      ingress(5432, 5432, 'tcp', [], []),
    ]);
    expect(checkPlan(fine, OPTIONS)).toEqual([]);
    const open = securityGroup([
      ingress(80, 443, 'tcp', ['0.0.0.0/0']),
      ingress(0, 0, '-1', ['0.0.0.0/0']),
      ingress(3000, 3000, 'tcp', [], ['::/0']),
      ingress(443, 443, 'udp', ['0.0.0.0/0']),
    ]);
    expect(brief(checkPlan(open, OPTIONS))).toEqual(
      Array.from({ length: 4 }, () => ({
        rule: 'open-ingress',
        severity: 'violation',
        address: 'aws_security_group.web',
      })),
    );
  });

  it('checks standalone ingress rule resources too', () => {
    const plan = planOf([
      change('aws_vpc_security_group_ingress_rule.https', ['create'], {
        cidr_ipv4: '0.0.0.0/0',
        cidr_ipv6: null,
        ip_protocol: 'tcp',
        from_port: 443,
        to_port: 443,
      }),
      change('aws_vpc_security_group_ingress_rule.everything', ['create'], {
        cidr_ipv4: '0.0.0.0/0',
        cidr_ipv6: null,
        ip_protocol: '-1',
        from_port: null,
        to_port: null,
      }),
      change('aws_vpc_security_group_ingress_rule.ssh_v6', ['create'], {
        cidr_ipv4: null,
        cidr_ipv6: '::/0',
        ip_protocol: 'tcp',
        from_port: 22,
        to_port: 22,
      }),
      change('aws_security_group_rule.legacy', ['create'], {
        type: 'ingress',
        cidr_blocks: ['0.0.0.0/0'],
        ipv6_cidr_blocks: [],
        protocol: 'tcp',
        from_port: 8080,
        to_port: 8080,
      }),
      change('aws_security_group_rule.egress', ['create'], {
        type: 'egress',
        cidr_blocks: ['0.0.0.0/0'],
        ipv6_cidr_blocks: ['::/0'],
        protocol: '-1',
        from_port: 0,
        to_port: 0,
      }),
    ]);
    expect(checkPlan(plan, OPTIONS).map((finding) => finding.address)).toEqual([
      'aws_vpc_security_group_ingress_rule.everything',
      'aws_vpc_security_group_ingress_rule.ssh_v6',
      'aws_security_group_rule.legacy',
    ]);
  });

  it('warns instead of guessing when a source is unknown until apply, and skips deleted groups', () => {
    const plan = planOf([
      change(
        'aws_vpc_security_group_ingress_rule.vpn',
        ['create'],
        { cidr_ipv6: null, ip_protocol: 'tcp', from_port: 22, to_port: 22 },
        { afterUnknown: { cidr_ipv4: true } },
      ),
      change(
        'aws_security_group.dynamic',
        ['create'],
        { name: 'dynamic' },
        { afterUnknown: { ingress: true } },
      ),
      change('aws_security_group.old', ['delete'], null, {
        before: { ingress: [ingress(22, 22, 'tcp', ['0.0.0.0/0'])] },
      }),
    ]);
    expect(brief(checkPlan(plan, OPTIONS))).toEqual([
      { rule: 'open-ingress', severity: 'warning', address: 'aws_vpc_security_group_ingress_rule.vpn' },
      { rule: 'open-ingress', severity: 'warning', address: 'aws_security_group.dynamic' },
    ]);
  });

  it('matches public access blocks to buckets through configuration references', () => {
    const plan = planOf(
      [
        bucket('aws_s3_bucket.assets'),
        accessBlock('aws_s3_bucket_public_access_block.assets'),
        bucket('aws_s3_bucket.reports'),
        accessBlock('aws_s3_bucket_public_access_block.misnamed'),
      ],
      {
        resources: [
          configResource('aws_s3_bucket.assets'),
          configResource('aws_s3_bucket_public_access_block.assets', {
            bucket: refersTo('aws_s3_bucket.assets'),
          }),
          configResource('aws_s3_bucket.reports'),
          // Named after the bucket in a comment, but it points at another bucket.
          configResource('aws_s3_bucket_public_access_block.misnamed', {
            bucket: refersTo('aws_s3_bucket.archive'),
          }),
        ],
      },
    );
    expect(brief(checkPlan(plan, OPTIONS))).toEqual([
      { rule: 's3-public-access-block', severity: 'violation', address: 'aws_s3_bucket.reports' },
    ]);
  });

  it('pairs for_each instances of buckets and blocks by key', () => {
    const plan = planOf(
      [
        bucket('aws_s3_bucket.this["logos"]'),
        bucket('aws_s3_bucket.this["exports"]'),
        accessBlock('aws_s3_bucket_public_access_block.this["logos"]'),
        accessBlock('aws_s3_bucket_public_access_block.this["exports"]', [true, true, false, true]),
      ],
      {
        resources: [
          configResource('aws_s3_bucket.this'),
          configResource('aws_s3_bucket_public_access_block.this', {
            bucket: { references: ['aws_s3_bucket.this', 'each.key'] },
          }),
        ],
      },
    );
    expect(brief(checkPlan(plan, OPTIONS))).toEqual([
      { rule: 's3-public-access-block', severity: 'violation', address: 'aws_s3_bucket.this["exports"]' },
    ]);
  });

  it('follows module paths, including module instances, and warns on unknown flags', () => {
    const unknownFlags = change(
      'module.tenant["globex"].aws_s3_bucket_public_access_block.files',
      ['create'],
      { block_public_acls: true, ignore_public_acls: true },
      { afterUnknown: { bucket: true, id: true, block_public_policy: true, restrict_public_buckets: true } },
    );
    const plan = planOf(
      [
        bucket('module.tenant["acme"].aws_s3_bucket.files'),
        accessBlock('module.tenant["acme"].aws_s3_bucket_public_access_block.files'),
        bucket('module.tenant["globex"].aws_s3_bucket.files'),
        unknownFlags,
      ],
      {
        resources: [],
        module_calls: {
          tenant: {
            source: './modules/tenant',
            module: {
              resources: [
                configResource('aws_s3_bucket.files'),
                configResource('aws_s3_bucket_public_access_block.files', {
                  bucket: refersTo('aws_s3_bucket.files'),
                }),
              ],
            },
          },
        },
      },
    );
    expect(brief(checkPlan(plan, OPTIONS))).toEqual([
      {
        rule: 's3-public-access-block',
        severity: 'warning',
        address: 'module.tenant["globex"].aws_s3_bucket.files',
      },
    ]);
  });

  it('does not count a public access block that is being deleted', () => {
    const plan = planOf(
      [
        bucket('aws_s3_bucket.assets', ['no-op']),
        accessBlock('aws_s3_bucket_public_access_block.assets', undefined, ['delete']),
      ],
      {
        resources: [
          configResource('aws_s3_bucket.assets'),
          configResource('aws_s3_bucket_public_access_block.assets', {
            bucket: refersTo('aws_s3_bucket.assets'),
          }),
        ],
      },
    );
    expect(brief(checkPlan(plan, OPTIONS))).toEqual([
      { rule: 's3-public-access-block', severity: 'violation', address: 'aws_s3_bucket.assets' },
    ]);
  });

  it('checks public access, encryption and deletion protection on databases', () => {
    const safe = {
      publicly_accessible: false,
      storage_encrypted: true,
      deletion_protection: true,
      tags_all: TAGS,
    };
    const plan = planOf([
      change('aws_db_instance.good', ['create'], safe),
      change('aws_db_instance.bad', ['update'], {
        publicly_accessible: true,
        storage_encrypted: false,
        deletion_protection: false,
        tags_all: TAGS,
      }),
      change('aws_db_instance.defaults', ['create'], { tags_all: TAGS }),
      change(
        'aws_db_instance.computed',
        ['create'],
        { publicly_accessible: false, deletion_protection: true, tags_all: TAGS },
        { afterUnknown: { storage_encrypted: true } },
      ),
    ]);
    expect(brief(checkPlan(plan, OPTIONS))).toEqual([
      { rule: 'rds-public', severity: 'violation', address: 'aws_db_instance.bad' },
      { rule: 'rds-unencrypted', severity: 'violation', address: 'aws_db_instance.bad' },
      { rule: 'rds-no-deletion-protection', severity: 'violation', address: 'aws_db_instance.bad' },
      { rule: 'rds-unencrypted', severity: 'violation', address: 'aws_db_instance.defaults' },
      { rule: 'rds-no-deletion-protection', severity: 'violation', address: 'aws_db_instance.defaults' },
      { rule: 'rds-unencrypted', severity: 'warning', address: 'aws_db_instance.computed' },
    ]);
  });

  it('requires tags only on taggable resources that will exist, and warns when values are unknown', () => {
    const plan = planOf([
      change('aws_instance.tagged', ['create'], { tags_all: TAGS }),
      change('aws_instance.partial', ['create'], { tags_all: { Project: 'saas', Environment: ' ' } }),
      change(
        'aws_instance.computed_owner',
        ['create'],
        { tags_all: { Project: 'saas', Environment: 'production' } },
        { afterUnknown: { tags_all: { Owner: true } } },
      ),
      change(
        'aws_instance.all_unknown',
        ['create'],
        { instance_type: 't4g.small' },
        { afterUnknown: { tags_all: true } },
      ),
      change('aws_route53_record.api', ['update'], { name: 'api.example.com', ttl: 60 }),
      change('data.aws_ami.ubuntu', ['read'], { tags_all: {} }),
      change('aws_instance.old', ['delete'], null, { before: { tags_all: {} } }),
    ]);
    const findings = checkPlan(plan, OPTIONS);
    expect(brief(findings)).toEqual([
      { rule: 'missing-tags', severity: 'violation', address: 'aws_instance.partial' },
      { rule: 'missing-tags', severity: 'warning', address: 'aws_instance.computed_owner' },
      { rule: 'missing-tags', severity: 'warning', address: 'aws_instance.all_unknown' },
    ]);
    expect(findings[0]?.message).toMatch(/Environment.*Owner/);
    expect(findings[1]?.message).toMatch(/Owner/);
    expect(findings[2]?.message).toMatch(/Project.*Environment.*Owner/);
  });

  it('protects chosen types from deletes and replacements unless approved', () => {
    const plan = planOf([
      change('aws_s3_bucket.old', ['delete'], null),
      change('aws_db_instance.main', ['create', 'delete'], {
        publicly_accessible: false,
        storage_encrypted: true,
        deletion_protection: true,
      }),
      change('aws_instance.web', ['delete'], null),
      change('aws_s3_bucket.kept', ['forget'], null),
      change('aws_s3_bucket.odd', ['delete', 'forget'], null),
    ]);
    expect(brief(checkPlan(plan, OPTIONS))).toEqual([
      { rule: 'protected-delete', severity: 'violation', address: 'aws_s3_bucket.old' },
      { rule: 'protected-delete', severity: 'violation', address: 'aws_db_instance.main' },
      { rule: 'protected-delete', severity: 'violation', address: 'aws_s3_bucket.odd' },
    ]);
    const allowDelete = ['aws_s3_bucket.old', 'aws_db_instance.main', 'aws_s3_bucket.odd'];
    expect(checkPlan(plan, { ...OPTIONS, allowDelete })).toEqual([]);
  });
});
