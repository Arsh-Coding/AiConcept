/**
 * Provided test helper: builds small plans in the `terraform show -json` shape, so a test can
 * show one edge case without a full fixture. Don't change it.
 */
import type { ConfigResource, ModuleConfig, Plan, ResourceChange } from './plan.ts';

export interface ChangeOptions {
  readonly before?: unknown;
  readonly afterUnknown?: unknown;
  readonly deposed?: string;
  readonly actionReason?: string;
  readonly importId?: string;
}

interface ParsedAddress {
  readonly moduleAddress: string | undefined;
  readonly mode: 'managed' | 'data';
  readonly type: string;
  readonly name: string;
  readonly index: string | number | undefined;
}

const MODULE_STEP = /^module\.[A-Za-z0-9_-]+(\[[^\]]+\])?\./;
const RESOURCE = /^([A-Za-z0-9_]+)\.([A-Za-z0-9_-]+)(?:\[(.+)\])?$/;

/** Splits `module.storage.aws_s3_bucket.this["logos"]` into its parts. */
export function parseAddress(address: string): ParsedAddress {
  let rest = address;
  let moduleAddress = '';
  for (let step = MODULE_STEP.exec(rest); step !== null; step = MODULE_STEP.exec(rest)) {
    moduleAddress += step[0];
    rest = rest.slice(step[0].length);
  }
  const mode = rest.startsWith('data.') ? 'data' : 'managed';
  if (mode === 'data') rest = rest.slice('data.'.length);
  const match = RESOURCE.exec(rest);
  if (match === null) throw new Error(`Unsupported address in test: ${address}`);
  const [, type = '', name = '', rawIndex] = match;
  const index =
    rawIndex === undefined
      ? undefined
      : rawIndex.startsWith('"')
        ? String(JSON.parse(rawIndex))
        : Number(rawIndex);
  return {
    moduleAddress: moduleAddress === '' ? undefined : moduleAddress.slice(0, -1),
    mode,
    type,
    name,
    index,
  };
}

/** One entry of `resource_changes`. `after` is ignored (null) for pure deletes and forgets. */
export function change(
  address: string,
  actions: readonly string[],
  after: unknown,
  options: ChangeOptions = {},
): ResourceChange {
  const parsed = parseAddress(address);
  const removes = !actions.includes('create') && (actions.includes('delete') || actions.includes('forget'));
  return {
    address,
    ...(parsed.moduleAddress === undefined ? {} : { module_address: parsed.moduleAddress }),
    mode: parsed.mode,
    type: parsed.type,
    name: parsed.name,
    ...(parsed.index === undefined ? {} : { index: parsed.index }),
    ...(options.deposed === undefined ? {} : { deposed: options.deposed }),
    provider_name: 'registry.terraform.io/hashicorp/aws',
    change: {
      actions,
      before: options.before ?? null,
      after: removes ? null : after,
      after_unknown: removes ? {} : (options.afterUnknown ?? {}),
      before_sensitive: {},
      after_sensitive: {},
      ...(options.importId === undefined ? {} : { importing: { id: options.importId } }),
    },
    ...(options.actionReason === undefined ? {} : { action_reason: options.actionReason }),
  };
}

/** A configuration resource; `expressions` maps argument names to `{ references }` or `{ constant_value }`. */
export function configResource(
  address: string,
  expressions: Readonly<Record<string, unknown>> = {},
): ConfigResource {
  const parsed = parseAddress(address);
  return { address, mode: parsed.mode, type: parsed.type, name: parsed.name, expressions };
}

/** An expression that refers to `target` the way Terraform lists it: the attribute, then the object. */
export const refersTo = (target: string, attribute = 'id') => ({
  references: [`${target}.${attribute}`, target],
});

export function planOf(
  changes: readonly ResourceChange[],
  rootModule: ModuleConfig = { resources: [] },
): Plan {
  return {
    format_version: '1.2',
    terraform_version: '1.17.3',
    resource_changes: changes,
    configuration: { root_module: rootModule },
    applyable: true,
    errored: false,
  };
}
