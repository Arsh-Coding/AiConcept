/** Reference solution for lab 3.2, exercise 1. */
import type { Plan, ResourceChange } from '../../exercises/3.2-terraform/plan.ts';

export type ChangeKind = 'create' | 'update' | 'replace' | 'delete' | 'forget' | 'unknown' | 'read' | 'no-op';

export interface PlanSummary {
  readonly counts: Readonly<Record<ChangeKind, number>>;
  readonly replaced: readonly string[];
  readonly deleted: readonly string[];
  readonly imported: readonly string[];
  readonly unrecognized: readonly string[];
  readonly markdown: string;
}

/** Table order: what a reviewer must read first comes first. */
const TABLE_ORDER: readonly ChangeKind[] = [
  'create',
  'update',
  'replace',
  'delete',
  'forget',
  'unknown',
  'read',
  'no-op',
];

export function classify(actions: readonly string[]): ChangeKind {
  switch (actions.join(',')) {
    case 'no-op':
      return 'no-op';
    case 'create':
      return 'create';
    case 'read':
      return 'read';
    case 'update':
      return 'update';
    case 'delete':
      return 'delete';
    // Both orders are replacements; ["create","delete"] comes from create_before_destroy.
    case 'delete,create':
    case 'create,delete':
      return 'replace';
    case 'forget':
      return 'forget';
    default:
      // Never guess: a new action list could mean anything, so a human has to look.
      return 'unknown';
  }
}

const label = (change: ResourceChange): string =>
  change.deposed === undefined ? change.address : `${change.address} (deposed ${change.deposed})`;

export function summarizePlan(plan: Plan): PlanSummary {
  const counts: Record<ChangeKind, number> = {
    create: 0,
    update: 0,
    replace: 0,
    delete: 0,
    forget: 0,
    unknown: 0,
    read: 0,
    'no-op': 0,
  };
  const replaced: string[] = [];
  const deleted: string[] = [];
  const imported: string[] = [];
  const unrecognized: string[] = [];
  const unrecognizedBullets: string[] = [];

  for (const change of plan.resource_changes) {
    const kind = classify(change.change.actions);
    counts[kind] += 1;
    if (kind === 'replace') replaced.push(label(change));
    if (kind === 'delete') deleted.push(label(change));
    if (kind === 'unknown') {
      unrecognized.push(label(change));
      unrecognizedBullets.push(`- \`${label(change)}\`: ${JSON.stringify(change.change.actions)}`);
    }
    if (change.change.importing !== undefined) imported.push(label(change));
  }

  // Terraform-style totals: a replacement both adds one object and destroys one.
  const add = counts.create + counts.replace;
  const destroy = counts.delete + counts.replace;
  const nothing = add + counts.update + destroy + imported.length + counts.forget + counts.unknown === 0;
  const heading = nothing
    ? '### Terraform plan: no changes'
    : `### Terraform plan: ${imported.length > 0 ? `${imported.length} to import, ` : ''}` +
      `${add} to add, ${counts.update} to change, ${destroy} to destroy` +
      (counts.forget > 0 ? `, ${counts.forget} to forget` : '');

  const lines = [heading];
  if (plan.resource_changes.length > 0) {
    lines.push('', '| Change | Count |', '| --- | --- |');
    for (const kind of TABLE_ORDER) if (counts[kind] > 0) lines.push(`| ${kind} | ${counts[kind]} |`);
  }
  const section = (title: string, bullets: readonly string[]) => {
    if (bullets.length > 0) lines.push('', title, ...bullets);
  };
  const asBullets = (labels: readonly string[]) => labels.map((text) => `- \`${text}\``);
  section('**Replaced:**', asBullets(replaced));
  section('**Deleted:**', asBullets(deleted));
  section('**Imported:**', asBullets(imported));
  section('**Unrecognized actions, review by hand:**', unrecognizedBullets);

  return { counts, replaced, deleted, imported, unrecognized, markdown: `${lines.join('\n')}\n` };
}
