/** Reference solution for lab 3.2, exercise 2. */
import {
  valueAt,
  type ConfigResource,
  type ModuleConfig,
  type Plan,
  type ResourceChange,
} from '../../exercises/3.2-terraform/plan.ts';
import { classify } from './plan-summary.ts';

export type RuleId =
  | 'open-ingress'
  | 's3-public-access-block'
  | 'rds-public'
  | 'rds-unencrypted'
  | 'rds-no-deletion-protection'
  | 'missing-tags'
  | 'protected-delete';

export interface Finding {
  readonly rule: RuleId;
  readonly severity: 'violation' | 'warning';
  readonly address: string;
  readonly message: string;
}

export interface PolicyOptions {
  readonly requiredTags: readonly string[];
  readonly protectedTypes: readonly string[];
  readonly allowDelete: readonly string[];
  readonly publicPorts: readonly number[];
}

type Path = readonly (string | number)[];

/** True when `after_unknown` marks the path, or any parent of it, as unknown until apply. */
function isUnknown(afterUnknown: unknown, path: Path): boolean {
  let node = afterUnknown;
  for (const step of path) {
    if (node === true) return true;
    if (node === null || typeof node !== 'object') return false;
    node = (node as Readonly<Record<string, unknown>>)[String(step)];
  }
  return node === true;
}

const PUBLIC_IPV4 = '0.0.0.0/0';
const PUBLIC_IPV6 = '::/0';
const EXISTS_AFTER_APPLY = new Set(['create', 'update', 'no-op', 'replace']);
const PAB_FLAGS = [
  'block_public_acls',
  'block_public_policy',
  'ignore_public_acls',
  'restrict_public_buckets',
];

const listOf = (value: unknown): readonly unknown[] => (Array.isArray(value) ? (value as unknown[]) : []);

/** One ingress rule, read from wherever its resource type keeps the fields. */
interface IngressRule {
  readonly path: Path;
  readonly sources: Readonly<Record<string, Path>>;
  readonly protocol: Path;
}

function ingressRules(change: ResourceChange): readonly IngressRule[] {
  const after = change.change.after;
  switch (change.type) {
    case 'aws_security_group':
      return listOf(valueAt(after, ['ingress'])).map((_, i) => ({
        path: ['ingress', i],
        sources: {
          [PUBLIC_IPV4]: ['ingress', i, 'cidr_blocks'],
          [PUBLIC_IPV6]: ['ingress', i, 'ipv6_cidr_blocks'],
        },
        protocol: ['ingress', i, 'protocol'],
      }));
    case 'aws_security_group_rule':
      return valueAt(after, ['type']) === 'ingress'
        ? [
            {
              path: [],
              sources: { [PUBLIC_IPV4]: ['cidr_blocks'], [PUBLIC_IPV6]: ['ipv6_cidr_blocks'] },
              protocol: ['protocol'],
            },
          ]
        : [];
    case 'aws_vpc_security_group_ingress_rule':
      return [
        {
          path: [],
          sources: { [PUBLIC_IPV4]: ['cidr_ipv4'], [PUBLIC_IPV6]: ['cidr_ipv6'] },
          protocol: ['ip_protocol'],
        },
      ];
    default:
      return [];
  }
}

function checkIngress(change: ResourceChange, options: PolicyOptions, report: Report): void {
  const { after, after_unknown: unknown } = change.change;
  if (change.type === 'aws_security_group' && isUnknown(unknown, ['ingress'])) {
    report('open-ingress', 'warning', 'the ingress rules are unknown until apply');
    return;
  }
  for (const rule of ingressRules(change)) {
    const fromPort = valueAt(after, [...rule.path, 'from_port']);
    const toPort = valueAt(after, [...rule.path, 'to_port']);
    const protocol = valueAt(after, rule.protocol);
    const allProtocols = protocol === '-1' || protocol === 'all';
    const ports = allProtocols
      ? 'every protocol and port'
      : `${String(protocol)} ${String(fromPort)}-${String(toPort)}`;
    for (const [source, path] of Object.entries(rule.sources)) {
      if (isUnknown(unknown, path)) {
        report('open-ingress', 'warning', `the source of ${ports} is unknown until apply`);
        continue;
      }
      const value = valueAt(after, path);
      const open = Array.isArray(value) ? value.includes(source) : value === source;
      if (!open) continue;
      const tcp = protocol === 'tcp' || protocol === '6';
      const allowed =
        tcp && typeof fromPort === 'number' && fromPort === toPort && options.publicPorts.includes(fromPort);
      if (!allowed) report('open-ingress', 'violation', `${source} can reach ${ports}`);
    }
  }
}

/** The configuration of the module that a resource change belongs to. */
function moduleConfigFor(plan: Plan, change: ResourceChange): ModuleConfig | undefined {
  let current: ModuleConfig | undefined = plan.configuration.root_module;
  // `module.a["x"].module.b` → ["a", "b"]: configuration has one entry per module call, not per instance.
  const calls = [...(change.module_address ?? '').matchAll(/module\.([A-Za-z0-9_-]+)(?:\[[^\]]*\])?/g)];
  for (const call of calls) current = current?.module_calls?.[call[1] ?? '']?.module;
  return current;
}

function protectingBlock(plan: Plan, bucket: ResourceChange): ResourceChange | undefined {
  const bucketAddress = `${bucket.type}.${bucket.name}`;
  const blocks: readonly ConfigResource[] = (moduleConfigFor(plan, bucket)?.resources ?? []).filter(
    (resource) => {
      if (resource.type !== 'aws_s3_bucket_public_access_block' || resource.mode !== 'managed') return false;
      const references = valueAt(resource.expressions, ['bucket', 'references']);
      return Array.isArray(references) && references.includes(bucketAddress);
    },
  );
  for (const block of blocks) {
    const instances = plan.resource_changes.filter(
      (change) =>
        change.module_address === bucket.module_address &&
        change.type === block.type &&
        change.name === block.name &&
        change.mode === 'managed' &&
        change.deposed === undefined,
    );
    // With count/for_each on both, the block for bucket ["logos"] is block ["logos"].
    const found =
      instances.find((change) => change.index !== undefined && change.index === bucket.index) ??
      (instances.length === 1 && instances[0]?.index === undefined ? instances[0] : undefined);
    if (found !== undefined) return found;
  }
  return undefined;
}

function checkPublicAccessBlock(plan: Plan, bucket: ResourceChange, report: Report): void {
  const block = protectingBlock(plan, bucket);
  if (block === undefined || !EXISTS_AFTER_APPLY.has(classify(block.change.actions))) {
    report(
      's3-public-access-block',
      'violation',
      'no aws_s3_bucket_public_access_block protects this bucket',
    );
    return;
  }
  const unknownFlags = PAB_FLAGS.filter((flag) => isUnknown(block.change.after_unknown, [flag]));
  const offFlags = PAB_FLAGS.filter(
    (flag) => !unknownFlags.includes(flag) && valueAt(block.change.after, [flag]) !== true,
  );
  if (offFlags.length > 0) {
    report('s3-public-access-block', 'violation', `${block.address} leaves ${offFlags.join(', ')} off`);
  } else if (unknownFlags.length > 0) {
    report(
      's3-public-access-block',
      'warning',
      `${block.address}: ${unknownFlags.join(', ')} unknown until apply`,
    );
  }
}

function checkDatabase(change: ResourceChange, report: Report): void {
  const rules: readonly [RuleId, string, boolean, string][] = [
    ['rds-public', 'publicly_accessible', true, 'the database gets a public endpoint'],
    ['rds-unencrypted', 'storage_encrypted', false, 'storage is not encrypted'],
    ['rds-no-deletion-protection', 'deletion_protection', false, 'deletion protection is off'],
  ];
  for (const [rule, attribute, bad, message] of rules) {
    if (isUnknown(change.change.after_unknown, [attribute])) {
      report(rule, 'warning', `${attribute} is unknown until apply`);
      continue;
    }
    // Absent means the provider default, which is false for all three.
    const value = valueAt(change.change.after, [attribute]) ?? false;
    if (value === bad) report(rule, 'violation', message);
  }
}

function checkTags(change: ResourceChange, options: PolicyOptions, report: Report): void {
  const { after, after_unknown: unknown } = change.change;
  const hasTags = valueAt(after, ['tags_all']) !== undefined || valueAt(unknown, ['tags_all']) !== undefined;
  if (!hasTags) return;
  const unknownTags = options.requiredTags.filter((tag) => isUnknown(unknown, ['tags_all', tag]));
  const missing = options.requiredTags.filter((tag) => {
    if (unknownTags.includes(tag)) return false;
    const value = valueAt(after, ['tags_all', tag]);
    return typeof value !== 'string' || value.trim() === '';
  });
  if (missing.length > 0) report('missing-tags', 'violation', `missing tags: ${missing.join(', ')}`);
  if (unknownTags.length > 0)
    report('missing-tags', 'warning', `tags unknown until apply: ${unknownTags.join(', ')}`);
}

type Report = (rule: RuleId, severity: Finding['severity'], message: string) => void;

export function checkPlan(plan: Plan, options: PolicyOptions): readonly Finding[] {
  const findings: Finding[] = [];
  for (const change of plan.resource_changes) {
    if (change.mode !== 'managed') continue;
    const report: Report = (rule, severity, message) =>
      findings.push({ rule, severity, address: change.address, message });
    const kind = classify(change.change.actions);

    if (EXISTS_AFTER_APPLY.has(kind)) {
      checkIngress(change, options, report);
      if (change.type === 'aws_s3_bucket') checkPublicAccessBlock(plan, change, report);
      if (change.type === 'aws_db_instance') checkDatabase(change, report);
      checkTags(change, options, report);
    }

    // Scan for "delete" instead of matching known lists, so future destructive actions still count.
    const deletes = change.change.actions.includes('delete');
    if (
      deletes &&
      options.protectedTypes.includes(change.type) &&
      !options.allowDelete.includes(change.address)
    ) {
      const what = kind === 'replace' ? 'replacing it destroys the existing object' : 'it will be deleted';
      report('protected-delete', 'violation', `${change.type} is protected and ${what}`);
    }
  }
  return findings;
}
