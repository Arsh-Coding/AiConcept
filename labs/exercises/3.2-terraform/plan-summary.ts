/**
 * Exercise 1 (checkpoint 3.2): summarize a Terraform plan for a pull request comment.
 *
 * Reviewers approve infrastructure changes from the plan, and the dangerous lines are easy to
 * miss in 400 lines of output: a `-/+` that replaces the database, a delete of a bucket that a
 * refactor orphaned. A short summary that puts replacements and deletions first is the first
 * thing a CI plan job should post.
 *
 * TODO: implement `classify` and `summarizePlan` for plans from `terraform show -json`
 * (validated by the provided ./plan.ts):
 * - `classify(actions)`: ['no-op'] → 'no-op', ['create'] → 'create', ['read'] → 'read',
 *   ['update'] → 'update', ['delete'] → 'delete', ['delete', 'create'] or ['create', 'delete']
 *   → 'replace', ['forget'] → 'forget'. Any other list is 'unknown': Terraform adds actions over
 *   time, and a summary must never guess.
 * - `summarizePlan(plan)`:
 *   - `counts`: how many entries of `resource_changes` fall in each kind (all eight keys).
 *   - `replaced`, `deleted`, `imported` (`change.importing` is present) and `unrecognized`
 *     (kind 'unknown'): labels in plan order. A label is the address, plus
 *     ` (deposed <key>)` for a deposed object, e.g. `aws_instance.web (deposed 1d3f6e4a)`.
 *   - `markdown`, lines joined with '\n' and ending with '\n':
 *     1. The heading
 *        `### Terraform plan: [I to import, ]A to add, C to change, D to destroy[, F to forget]`,
 *        where I = imported, A = create + replace, C = update, D = delete + replace (a
 *        replacement destroys one object and creates another) and F = forget. The bracketed
 *        parts appear only when I or F is above zero. When I, A, C, D and F are all zero and
 *        nothing is unrecognized, the heading is `### Terraform plan: no changes`.
 *     2. When the plan has any resource changes: an empty line, then a table with the header
 *        `| Change | Count |`, the separator `| --- | --- |`, and a row `| <kind> | <n> |` for
 *        each kind with a count above zero, in the order create, update, replace, delete,
 *        forget, unknown, read, no-op.
 *     3. For each non-empty list, in the order replaced, deleted, imported, unrecognized: an
 *        empty line, a title (`**Replaced:**`, `**Deleted:**`, `**Imported:**`,
 *        `**Unrecognized actions, review by hand:**`) and one bullet per label in backticks:
 *        "- `aws_db_instance.main`". Unrecognized bullets add the actions as JSON after the
 *        label: "- `aws_x.y`: ["create","forget"]".
 *
 * Docs: https://developer.hashicorp.com/terraform/internals/json-format#change-representation
 */
import { todo } from '../../todo.ts';
import type { Plan } from './plan.ts';

export type ChangeKind = 'create' | 'update' | 'replace' | 'delete' | 'forget' | 'unknown' | 'read' | 'no-op';

export interface PlanSummary {
  readonly counts: Readonly<Record<ChangeKind, number>>;
  readonly replaced: readonly string[];
  readonly deleted: readonly string[];
  readonly imported: readonly string[];
  readonly unrecognized: readonly string[];
  readonly markdown: string;
}

export function classify(actions: readonly string[]): ChangeKind {
  return todo('3.2', 'classify', actions);
}

export function summarizePlan(plan: Plan): PlanSummary {
  return todo('3.2', 'summarizePlan', plan);
}
