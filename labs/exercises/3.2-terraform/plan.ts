/**
 * Provided code: the parts of `terraform show -json <planfile>` that the exercises read, as
 * TypeScript types and a Zod schema. Don't change it.
 *
 * Real plans carry more (prior_state, planned_values, variables, relevant_attributes, checks)
 * and list every attribute of every resource. Unknown properties pass through untouched, as
 * Terraform's docs ask consumers to ignore fields they don't recognize, and a plan whose
 * format_version major isn't 1 is rejected.
 *
 * Docs: https://developer.hashicorp.com/terraform/internals/json-format
 */
import { readFileSync } from 'node:fs';
import { z } from 'zod';

export interface Change {
  /**
   * ["no-op"], ["create"], ["read"], ["update"], ["delete"], ["delete", "create"] (replace,
   * destroying first), ["create", "delete"] (replace with create_before_destroy) or ["forget"]
   * (a `removed` block with `destroy = false`). Terraform adds values over time.
   */
  readonly actions: readonly string[];
  /** The object before the change; null when it's being created. */
  readonly before: unknown;
  /** The object after the change; null when it's being deleted. Values unknown until apply are left out. */
  readonly after: unknown;
  /**
   * Same shape as `after`, with `true` where a value is unknown until apply. `true` can also
   * stand for a whole object or list ("ingress": true); known values are absent (or `false` in lists).
   */
  readonly after_unknown?: unknown;
  readonly before_sensitive?: unknown;
  readonly after_sensitive?: unknown;
  /** Attribute paths that forced a replacement, e.g. [["storage_encrypted"]]. */
  readonly replace_paths?: readonly (readonly (string | number)[])[] | undefined;
  /** Present when an `import` block brings an existing object under management. */
  readonly importing?: Readonly<Record<string, unknown>> | undefined;
}

export interface ResourceChange {
  /** Absolute address: `module.storage.aws_s3_bucket.logos`, `aws_subnet.private[0]`. */
  readonly address: string;
  /** Set when a `moved` block changed the address. */
  readonly previous_address?: string | undefined;
  /** The module part of `address` (`module.storage`); absent in the root module. */
  readonly module_address?: string | undefined;
  /** 'managed' for resources, 'data' for data sources. */
  readonly mode: string;
  readonly type: string;
  readonly name: string;
  /** count index or for_each key; absent for single instances. */
  readonly index?: string | number | undefined;
  /** Set when the change applies to a deposed object left behind by create_before_destroy. */
  readonly deposed?: string | undefined;
  readonly provider_name: string;
  readonly change: Change;
  /** e.g. replace_because_cannot_update, delete_because_no_resource_config. A display hint. */
  readonly action_reason?: string | undefined;
}

/** An unevaluated expression in the configuration. */
export interface Expression {
  readonly constant_value?: unknown;
  /** Every object the expression refers to: "aws_s3_bucket.logos.id", then "aws_s3_bucket.logos". */
  readonly references?: readonly string[] | undefined;
}

export interface ConfigResource {
  /** Relative to its module: `aws_s3_bucket.logos`, `data.aws_iam_policy_document.x`. */
  readonly address: string;
  readonly mode: string;
  readonly type: string;
  readonly name: string;
  /** Argument name → Expression (nested blocks hold objects or arrays of them). */
  readonly expressions?: Readonly<Record<string, unknown>> | undefined;
}

export interface ModuleConfig {
  readonly resources?: readonly ConfigResource[] | undefined;
  /** Module call name (`module "storage"` → "storage") → the called module's configuration. */
  readonly module_calls?: Readonly<Record<string, ModuleCall>> | undefined;
}

export interface ModuleCall {
  readonly source?: string | undefined;
  readonly module: ModuleConfig;
}

export interface Plan {
  readonly format_version: string;
  readonly terraform_version: string;
  /** Every resource instance in the configuration and state, including no-op ones. */
  readonly resource_changes: readonly ResourceChange[];
  readonly configuration: { readonly root_module: ModuleConfig };
  readonly applyable?: boolean | undefined;
  readonly errored?: boolean | undefined;
}

const changeSchema = z.looseObject({
  actions: z.array(z.string()).min(1),
  before: z.unknown(),
  after: z.unknown(),
  after_unknown: z.unknown(),
  before_sensitive: z.unknown(),
  after_sensitive: z.unknown(),
  replace_paths: z.array(z.array(z.union([z.string(), z.number()]))).optional(),
  importing: z.record(z.string(), z.unknown()).optional(),
});

const resourceChangeSchema = z.looseObject({
  address: z.string(),
  previous_address: z.string().optional(),
  module_address: z.string().optional(),
  mode: z.string(),
  type: z.string(),
  name: z.string(),
  index: z.union([z.string(), z.number()]).optional(),
  deposed: z.string().optional(),
  provider_name: z.string(),
  change: changeSchema,
  action_reason: z.string().optional(),
});

const configResourceSchema = z.looseObject({
  address: z.string(),
  mode: z.string(),
  type: z.string(),
  name: z.string(),
  expressions: z.record(z.string(), z.unknown()).optional(),
});

const moduleConfigSchema: z.ZodType<ModuleConfig> = z.lazy(() =>
  z.looseObject({
    resources: z.array(configResourceSchema).optional(),
    module_calls: z
      .record(z.string(), z.looseObject({ source: z.string().optional(), module: moduleConfigSchema }))
      .optional(),
  }),
);

const planSchema = z.looseObject({
  format_version: z.string().regex(/^1\.\d+$/, 'Only plan format_version 1.x is supported'),
  terraform_version: z.string(),
  resource_changes: z.array(resourceChangeSchema).default([]),
  configuration: z.looseObject({ root_module: moduleConfigSchema }),
  applyable: z.boolean().optional(),
  errored: z.boolean().optional(),
});

/** Validates parsed JSON from `terraform show -json`. Throws a ZodError with the offending path. */
export function parsePlan(json: unknown): Plan {
  return planSchema.parse(json);
}

/** Reads and validates `fixtures/<name>.json`. */
export function loadFixture(name: string): Plan {
  const text = readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), 'utf8');
  return parsePlan(JSON.parse(text));
}

/** Reads a nested value from parsed JSON: `valueAt(after, ['ingress', 0, 'cidr_blocks'])`. */
export function valueAt(value: unknown, path: readonly (string | number)[]): unknown {
  let current = value;
  for (const step of path) {
    if (current === null || typeof current !== 'object') return undefined;
    current = (current as Readonly<Record<string, unknown>>)[String(step)];
  }
  return current;
}
