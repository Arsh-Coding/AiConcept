/** Reference solution for lab 6.4, exercise 3. */

export type Direction = 'higher-is-better' | 'lower-is-better';

export interface MetricRule {
  readonly metric: string;
  readonly direction: Direction;
  readonly maxDrop: number;
  readonly limit?: number;
}

export interface GateConfig {
  readonly minCases: number;
  readonly rules: readonly MetricRule[];
}

export interface EvalRun {
  readonly id: string;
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

/** 0.8 - 0.78 is 0.020000000000000018: without a tolerance, a drop of exactly maxDrop fails. */
const EPSILON = 1e-9;

function validate(config: GateConfig): void {
  if (!Number.isInteger(config.minCases) || config.minCases < 1) {
    throw new RangeError(`minCases must be a positive integer, got ${config.minCases}`);
  }
  const seen = new Set<string>();
  for (const rule of config.rules) {
    if (seen.has(rule.metric)) throw new RangeError(`two rules for ${rule.metric}`);
    seen.add(rule.metric);
    if (!Number.isFinite(rule.maxDrop) || rule.maxDrop < 0) {
      throw new RangeError(`maxDrop of ${rule.metric} must be a finite number >= 0`);
    }
    if (rule.limit !== undefined && !Number.isFinite(rule.limit)) {
      throw new RangeError(`limit of ${rule.metric} must be finite`);
    }
  }
}

/** A value that isn't a finite number is treated as absent: NaN would pass every comparison. */
function valueOf(run: EvalRun, metric: string): number | undefined {
  const value = Object.hasOwn(run.metrics, metric) ? run.metrics[metric] : undefined;
  return value !== undefined && Number.isFinite(value) ? value : undefined;
}

function compare(rule: MetricRule, current: EvalRun, baseline: EvalRun): MetricComparison {
  const now = valueOf(current, rule.metric);
  const before = valueOf(baseline, rule.metric);
  const change = now !== undefined && before !== undefined ? now - before : undefined;
  const comparison = { metric: rule.metric, baseline: before, current: now, change, maxDrop: rule.maxDrop };

  if (now === undefined) return { ...comparison, status: 'missing' };
  // The limit needs no baseline, so it's checked before 'new': a brand-new metric can be out of bounds.
  if (rule.limit !== undefined) {
    const outside = rule.direction === 'higher-is-better' ? now < rule.limit : now > rule.limit;
    if (outside) return { ...comparison, status: 'out-of-bounds' };
  }
  if (change === undefined) return { ...comparison, status: 'new' };
  // Positive means better, whatever the direction.
  const gain = rule.direction === 'higher-is-better' ? change : -change;
  if (-gain > rule.maxDrop + EPSILON) return { ...comparison, status: 'regressed' };
  if (gain > rule.maxDrop + EPSILON) return { ...comparison, status: 'improved' };
  return { ...comparison, status: 'pass' };
}

export function evaluateGate(current: EvalRun, baseline: EvalRun, config: GateConfig): GateResult {
  validate(config);
  const comparisons = config.rules.map((rule) => compare(rule, current, baseline));
  const problems: GateProblem[] = [];
  for (const [which, runOf] of [
    ['current', current],
    ['baseline', baseline],
  ] as const) {
    if (runOf.cases < config.minCases) {
      problems.push({ kind: 'too-few-cases', run: which, cases: runOf.cases, minCases: config.minCases });
    }
  }
  if (current.datasetVersion !== baseline.datasetVersion) {
    problems.push({
      kind: 'dataset-changed',
      current: current.datasetVersion,
      baseline: baseline.datasetVersion,
    });
  }
  for (const comparison of comparisons) {
    const { status } = comparison;
    if (status === 'missing' || status === 'out-of-bounds' || status === 'regressed') {
      problems.push({ kind: 'metric', metric: comparison.metric, status });
    }
  }
  return { passed: problems.length === 0, current, baseline, comparisons, problems };
}

const number = (value: number | undefined) => (value === undefined ? 'n/a' : value.toFixed(3));
const signed = (value: number | undefined) =>
  value === undefined ? 'n/a' : `${value > 0 ? '+' : ''}${value.toFixed(3)}`;

function describeProblem(problem: GateProblem): string {
  switch (problem.kind) {
    case 'too-few-cases':
      return `- too few cases in the ${problem.run} run: ${problem.cases} (minimum ${problem.minCases})`;
    case 'dataset-changed':
      return `- dataset changed: baseline \`${problem.baseline}\`, current \`${problem.current}\``;
    case 'metric':
      return `- \`${problem.metric}\`: ${problem.status}`;
    default: {
      const unexpected: never = problem;
      throw new Error(`unknown problem ${JSON.stringify(unexpected)}`);
    }
  }
}

export function renderReport(result: GateResult): string {
  const { current, baseline } = result;
  const lines = [
    `## Evaluation gate: ${result.passed ? 'passed' : 'failed'}`,
    '',
    `Run \`${current.id}\` (${current.cases} cases, dataset \`${current.datasetVersion}\`) against baseline ` +
      `\`${baseline.id}\` (${baseline.cases} cases, dataset \`${baseline.datasetVersion}\`).`,
    '',
    '| Metric | Baseline | Current | Change | Max drop | Status |',
    '| --- | ---: | ---: | ---: | ---: | --- |',
    ...result.comparisons.map(
      (row) =>
        `| ${row.metric} | ${number(row.baseline)} | ${number(row.current)} | ${signed(row.change)} | ` +
        `${number(row.maxDrop)} | ${row.status} |`,
    ),
  ];
  if (result.problems.length > 0) lines.push('', '### Problems', '', ...result.problems.map(describeProblem));
  const improved = result.comparisons.filter((row) => row.status === 'improved');
  if (improved.length > 0) {
    // A tolerance-based gate lets quality slide back to the old baseline; ratchet it instead.
    const names = improved.map((row) => `\`${row.metric}\``).join(', ');
    lines.push('', `Improved beyond the tolerance: ${names}. Update the baseline to keep the gain.`);
  }
  return `${lines.join('\n')}\n`;
}
