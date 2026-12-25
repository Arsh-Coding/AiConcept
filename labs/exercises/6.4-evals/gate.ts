/**
 * Exercise 3 (checkpoint 6.4): the CI gate that fails a pull request when quality drops.
 *
 * Every pull request runs the cheap evals and compares the numbers with a committed baseline.
 * Eval metrics are noisy, so the gate allows a small drop per metric; it must still catch a
 * real regression, a metric that silently disappeared, a run on too few cases to mean anything,
 * and a comparison between two different datasets. The report goes into the pull request as a
 * comment, so reviewers see what moved without opening the CI logs.
 *
 * TODO: implement `evaluateGate` and `renderReport`. The tests check:
 * - Validation (RangeError): `minCases` must be a positive integer; every rule's `maxDrop` must
 *   be a finite number >= 0; `limit`, when set, must be finite; two rules for one metric.
 * - One comparison per rule, in rule order. `change` is current - baseline when both exist.
 *   A value that isn't a finite number counts as absent: NaN compares false with everything, so
 *   a NaN recall would otherwise pass every check. The status is the first that applies:
 *   1. 'missing': the current run has no value.
 *   2. 'out-of-bounds': `limit` is set and the current value is on the wrong side of it
 *      (below it for higher-is-better, above it for lower-is-better). This catches slow
 *      drift: ten pull requests that each drop recall by 0.019 all pass a 0.02 tolerance.
 *   3. 'new': the baseline has no value (nothing to compare with yet).
 *   4. 'regressed': worse than the baseline by more than `maxDrop`. "Worse" is lower for
 *      higher-is-better metrics and higher for lower-is-better ones. A change exactly equal to
 *      maxDrop passes, even when floating-point subtraction gives 0.020000000000000018 for
 *      0.8 - 0.78: compare with a tolerance of 1e-9.
 *   5. 'improved': better than the baseline by more than `maxDrop` (time to update it).
 *   6. 'pass'.
 * - `problems`, in this order: 'too-few-cases' for the current run, then for the baseline (fewer
 *   than `minCases` cases); 'dataset-changed' when the dataset versions differ; then one 'metric'
 *   problem per comparison with status 'missing', 'out-of-bounds' or 'regressed'.
 *   `passed` is true when there are no problems. Comparisons are computed either way.
 * - `renderReport(result)`: Markdown, lines joined with '\n', ending with '\n':
 *   1. `## Evaluation gate: passed` or `## Evaluation gate: failed`, then an empty line.
 *   2. `Run \`<id>\` (<cases> cases, dataset \`<version>\`) against baseline \`<id>\` (<cases>
 *      cases, dataset \`<version>\`).` on one line, then an empty line.
 *   3. The table: `| Metric | Baseline | Current | Change | Max drop | Status |`, then
 *      `| --- | ---: | ---: | ---: | ---: | --- |`, then one row per comparison, e.g.
 *      `| retrieval.recall@5 | 0.840 | 0.790 | -0.050 | 0.020 | regressed |`. Numbers have three
 *      decimals; a positive change gets a `+`; absent values are `n/a`.
 *   4. When there are problems: an empty line, `### Problems`, an empty line, and one bullet per
 *      problem: `- too few cases in the current run: 12 (minimum 50)` (or `baseline run`),
 *      `- dataset changed: baseline \`<version>\`, current \`<version>\``,
 *      `- \`<metric>\`: <status>`.
 *   5. When any comparison is 'improved': an empty line and
 *      `Improved beyond the tolerance: \`<metric>\`, \`<metric>\`. Update the baseline to keep the gain.`
 *
 * Docs: https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-commands#adding-a-job-summary,
 * https://cli.github.com/manual/gh_pr_comment
 */
import { todo } from '../../todo.ts';

export type Direction = 'higher-is-better' | 'lower-is-better';

export interface MetricRule {
  readonly metric: string;
  readonly direction: Direction;
  /** How much worse than the baseline the metric may get, in its own units (0.02 = two points). */
  readonly maxDrop: number;
  /** Absolute bound: higher-is-better metrics must stay >= limit, lower-is-better ones <= limit. */
  readonly limit?: number;
}

export interface GateConfig {
  readonly minCases: number;
  readonly rules: readonly MetricRule[];
}

export interface EvalRun {
  /** The commit SHA or run ID the numbers come from. */
  readonly id: string;
  /** A hash of the dataset file: numbers from two different datasets can't be compared. */
  readonly datasetVersion: string;
  readonly cases: number;
  readonly metrics: Readonly<Record<string, number>>;
}

export type MetricStatus = 'pass' | 'improved' | 'regressed' | 'out-of-bounds' | 'missing' | 'new';

export interface MetricComparison {
  readonly metric: string;
  readonly baseline: number | undefined;
  readonly current: number | undefined;
  readonly change: number | undefined;
  readonly maxDrop: number;
  readonly status: MetricStatus;
}

export type GateProblem =
  | {
      readonly kind: 'too-few-cases';
      readonly run: 'current' | 'baseline';
      readonly cases: number;
      readonly minCases: number;
    }
  | { readonly kind: 'dataset-changed'; readonly current: string; readonly baseline: string }
  | {
      readonly kind: 'metric';
      readonly metric: string;
      readonly status: 'missing' | 'out-of-bounds' | 'regressed';
    };

export interface GateResult {
  readonly passed: boolean;
  readonly current: EvalRun;
  readonly baseline: EvalRun;
  readonly comparisons: readonly MetricComparison[];
  readonly problems: readonly GateProblem[];
}

export function evaluateGate(current: EvalRun, baseline: EvalRun, config: GateConfig): GateResult {
  return todo('6.4', 'evaluateGate', current, baseline, config);
}

export function renderReport(result: GateResult): string {
  return todo('6.4', 'renderReport', result);
}
