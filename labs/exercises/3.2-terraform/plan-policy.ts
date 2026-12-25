/**
 * Exercise 2 (checkpoint 3.2): policy checks on a Terraform plan.
 *
 * Code review misses things that a machine never does: an SSH port opened to the internet "for
 * five minutes", a bucket created without its public access block, a database whose deletion
 * protection got switched off. Checking the plan, not the .tf files, means you check what will
 * really happen, including values that come from variables and modules.
 *
 * TODO: implement `checkPlan(plan, options)`. Findings come in `resource_changes` order and, for
 * one resource, in the order of the rules below.
 *
 * Which resources the value rules look at: managed resources (mode 'managed') that exist after
 * apply, i.e. whose actions are create, update, no-op or a replace. They read `change.after`.
 * A value the rule needs may be unknown until apply: `change.after_unknown` has `true` at its
 * path, or at a parent path (`"ingress": true` makes every ingress field unknown). Unknown means
 * "can't prove it's safe": report the rule as a 'warning' instead of a 'violation'.
 *
 * Rules:
 * - 'open-ingress': ingress open to the internet (IPv4 `0.0.0.0/0` or IPv6 `::/0`) is allowed
 *   only for protocol "tcp" (or "6") with from_port === to_port and that port in
 *   `options.publicPorts`. One finding per offending rule, the message naming the source and
 *   the protocol and ports. Three resource types:
 *   - `aws_security_group`: each entry of `after.ingress` (`cidr_blocks`, `ipv6_cidr_blocks`,
 *     `protocol`, `from_port`, `to_port`).
 *   - `aws_vpc_security_group_ingress_rule`: `cidr_ipv4`, `cidr_ipv6`, `ip_protocol`
 *     ("-1" means every protocol and port), `from_port`, `to_port`.
 *   - `aws_security_group_rule` with `type` "ingress": like an `ingress` entry.
 * - 's3-public-access-block': every `aws_s3_bucket` needs an `aws_s3_bucket_public_access_block`
 *   in the same module whose configuration `bucket` expression references it (its
 *   `references` contain the bucket's module-relative address, e.g. `aws_s3_bucket.logos`).
 *   Match the block's resource change by module address and name (and the bucket's index when
 *   the block has instances with indexes). At plan time the block's `bucket` value is usually
 *   unknown, which is why you match through the configuration. The block must exist after
 *   apply and set block_public_acls, block_public_policy, ignore_public_acls and
 *   restrict_public_buckets to true: missing block or a false (or absent) flag → violation,
 *   unknown flags → warning. One finding per bucket.
 * - 'rds-public', 'rds-unencrypted', 'rds-no-deletion-protection' for `aws_db_instance`:
 *   `publicly_accessible` true, `storage_encrypted` false, `deletion_protection` false. An
 *   absent value means the provider default, false.
 * - 'missing-tags': resources with a `tags_all` attribute (in `after` or `after_unknown`) must
 *   carry every tag in `options.requiredTags` with a non-empty value. One violation listing the
 *   missing tags; one warning listing tags whose value is unknown (or all of them when the whole
 *   `tags_all` is unknown).
 * - 'protected-delete': any managed resource change whose actions contain "delete" (deletes,
 *   replacements, and unrecognized lists with a delete in them), whose type is in
 *   `options.protectedTypes` and whose address isn't in `options.allowDelete`. The message says
 *   whether it's a delete or a replacement.
 *
 * Docs: https://developer.hashicorp.com/terraform/internals/json-format
 *       https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/s3_bucket_public_access_block
 */
import { todo } from '../../todo.ts';
import type { Plan } from './plan.ts';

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
  /** Addresses whose deletion this change approves, e.g. from a PR label. */
  readonly allowDelete: readonly string[];
  /** Ports that may be open to the internet over TCP. */
  readonly publicPorts: readonly number[];
}

export function checkPlan(plan: Plan, options: PolicyOptions): readonly Finding[] {
  return todo('3.2', 'checkPlan', plan, options);
}
