import { describe, expect, it } from 'vitest';
import {
  evaluateGate,
  renderReport,
  type EvalRun,
  type GateConfig,
  type MetricRule,
} from '#impl/6.4-evals/gate.ts';

/** The error `fn` throws. Rethrows the stub's "Not implemented yet" so it isn't mistaken for a rejection. */
function thrownBy(fn: () => unknown): Error {
  try {
    fn();
  } catch (error) {
    if (!(error instanceof Error)) throw new Error(`threw a non-Error: ${String(error)}`, { cause: error });
    if (error.message.startsWith('Not implemented yet')) throw error;
    return error;
  }
  throw new Error('expected a RangeError, but nothing was thrown');
}

const rules: MetricRule[] = [
  { metric: 'retrieval.recall@5', direction: 'higher-is-better', maxDrop: 0.02, limit: 0.7 },
  { metric: 'retrieval.ndcg@5', direction: 'higher-is-better', maxDrop: 0.03 },
  { metric: 'answers.citationPrecision', direction: 'higher-is-better', maxDrop: 0.05 },
  { metric: 'answers.missedAbstentionRate', direction: 'lower-is-better', maxDrop: 0.05, limit: 0.1 },
  { metric: 'cost.usdPer100Questions', direction: 'lower-is-better', maxDrop: 0.05 },
];
const config: GateConfig = { minCases: 50, rules };

const baseline: EvalRun = {
  id: 'main-3f9c2e1',
  datasetVersion: 'sha256:aa11',
  cases: 120,
  metrics: {
    'retrieval.recall@5': 0.8,
    'retrieval.ndcg@5': 0.71,
    'answers.citationPrecision': 0.9,
    'answers.missedAbstentionRate': 0.05,
    'cost.usdPer100Questions': 0.42,
  },
};

const run = (metrics: Record<string, number>, overrides: Partial<EvalRun> = {}): EvalRun => ({
  id: 'pr-41-a1b2c3d',
  datasetVersion: 'sha256:aa11',
  cases: 120,
  ...overrides,
  metrics: { ...baseline.metrics, ...metrics },
});

const statusOf = (result: ReturnType<typeof evaluateGate>, metric: string) =>
  result.comparisons.find((comparison) => comparison.metric === metric)?.status;

const without = (metrics: Readonly<Record<string, number>>, ...names: string[]) =>
  Object.fromEntries(Object.entries(metrics).filter(([name]) => !names.includes(name)));

describe('3. evaluateGate', () => {
  it('passes when every metric is within its tolerance, including a drop of exactly maxDrop', () => {
    // 0.8 - 0.78 is 0.020000000000000018 in floating point.
    const result = evaluateGate(
      run({ 'retrieval.recall@5': 0.78, 'answers.missedAbstentionRate': 0.08 }),
      baseline,
      config,
    );
    expect(result.passed).toBe(true);
    expect(result.problems).toEqual([]);
    expect(result.comparisons.map((comparison) => comparison.status)).toEqual([
      'pass',
      'pass',
      'pass',
      'pass',
      'pass',
    ]);
    expect(result.comparisons[0]).toMatchObject({
      metric: 'retrieval.recall@5',
      baseline: 0.8,
      current: 0.78,
      maxDrop: 0.02,
    });
    expect(result.comparisons[0]?.change).toBeCloseTo(-0.02);
  });

  it('fails a higher-is-better metric that dropped by more than maxDrop', () => {
    const result = evaluateGate(run({ 'retrieval.recall@5': 0.75 }), baseline, config);
    expect(result.passed).toBe(false);
    expect(statusOf(result, 'retrieval.recall@5')).toBe('regressed');
    expect(result.problems).toEqual([{ kind: 'metric', metric: 'retrieval.recall@5', status: 'regressed' }]);
  });

  it('fails a lower-is-better metric that rose by more than maxDrop, and passes one that fell', () => {
    const worse = evaluateGate(run({ 'cost.usdPer100Questions': 0.5 }), baseline, config);
    expect(statusOf(worse, 'cost.usdPer100Questions')).toBe('regressed');
    expect(worse.passed).toBe(false);
    const cheaper = evaluateGate(run({ 'cost.usdPer100Questions': 0.4 }), baseline, config);
    expect(statusOf(cheaper, 'cost.usdPer100Questions')).toBe('pass');
  });

  it('marks a metric that improved by more than maxDrop, and still passes', () => {
    const result = evaluateGate(
      run({ 'retrieval.ndcg@5': 0.8, 'cost.usdPer100Questions': 0.3 }),
      baseline,
      config,
    );
    expect(result.passed).toBe(true);
    expect(statusOf(result, 'retrieval.ndcg@5')).toBe('improved');
    expect(statusOf(result, 'cost.usdPer100Questions')).toBe('improved');
  });

  it('fails a metric past its absolute limit even when the change is within tolerance', () => {
    const drifted = { ...baseline, metrics: { ...baseline.metrics, 'retrieval.recall@5': 0.71 } };
    const result = evaluateGate(run({ 'retrieval.recall@5': 0.695 }), drifted, config);
    expect(statusOf(result, 'retrieval.recall@5')).toBe('out-of-bounds');
    expect(result.problems).toEqual([
      { kind: 'metric', metric: 'retrieval.recall@5', status: 'out-of-bounds' },
    ]);
    const tooManyMissed = evaluateGate(run({ 'answers.missedAbstentionRate': 0.11 }), baseline, config);
    expect(statusOf(tooManyMissed, 'answers.missedAbstentionRate')).toBe('out-of-bounds');
  });

  it('treats an absent or non-finite current value as missing, so a NaN cannot pass', () => {
    const metrics = {
      ...without(baseline.metrics, 'retrieval.ndcg@5'),
      'answers.citationPrecision': Number.NaN,
    };
    const result = evaluateGate({ ...run({}), metrics }, baseline, config);
    expect(result.passed).toBe(false);
    expect(result.comparisons[1]).toMatchObject({
      metric: 'retrieval.ndcg@5',
      current: undefined,
      change: undefined,
    });
    expect(result.problems).toEqual([
      { kind: 'metric', metric: 'retrieval.ndcg@5', status: 'missing' },
      { kind: 'metric', metric: 'answers.citationPrecision', status: 'missing' },
    ]);
  });

  it('reports a metric the baseline does not have yet as new, but still applies its limit', () => {
    const metrics = without(baseline.metrics, 'answers.citationPrecision', 'answers.missedAbstentionRate');
    const older = { ...baseline, metrics };
    const result = evaluateGate(run({ 'answers.missedAbstentionRate': 0.2 }), older, config);
    expect(result.comparisons[2]).toMatchObject({ status: 'new', baseline: undefined, change: undefined });
    expect(statusOf(result, 'answers.missedAbstentionRate')).toBe('out-of-bounds');
    expect(result.problems).toEqual([
      { kind: 'metric', metric: 'answers.missedAbstentionRate', status: 'out-of-bounds' },
    ]);
  });

  it('fails when either run has too few cases, and still compares the metrics', () => {
    const result = evaluateGate(
      run({ 'retrieval.recall@5': 0.75 }, { cases: 12 }),
      { ...baseline, cases: 30 },
      config,
    );
    expect(result.passed).toBe(false);
    expect(result.problems).toEqual([
      { kind: 'too-few-cases', run: 'current', cases: 12, minCases: 50 },
      { kind: 'too-few-cases', run: 'baseline', cases: 30, minCases: 50 },
      { kind: 'metric', metric: 'retrieval.recall@5', status: 'regressed' },
    ]);
    expect(result.comparisons).toHaveLength(5);
  });

  it('fails when the two runs used different datasets', () => {
    const result = evaluateGate(run({}, { datasetVersion: 'sha256:bb22' }), baseline, config);
    expect(result.passed).toBe(false);
    expect(result.problems).toEqual([
      { kind: 'dataset-changed', current: 'sha256:bb22', baseline: 'sha256:aa11' },
    ]);
  });

  it('rejects an invalid config', () => {
    const current = run({});
    for (const minCases of [0, 1.5, Number.NaN]) {
      expect(thrownBy(() => evaluateGate(current, baseline, { minCases, rules }))).toBeInstanceOf(RangeError);
    }
    const bad: MetricRule[][] = [
      [{ metric: 'x', direction: 'higher-is-better', maxDrop: -0.01 }],
      [{ metric: 'x', direction: 'higher-is-better', maxDrop: Number.NaN }],
      [{ metric: 'x', direction: 'higher-is-better', maxDrop: 0.01, limit: Number.POSITIVE_INFINITY }],
      [
        { metric: 'x', direction: 'higher-is-better', maxDrop: 0.01 },
        { metric: 'x', direction: 'lower-is-better', maxDrop: 0.01 },
      ],
    ];
    for (const badRules of bad) {
      expect(
        thrownBy(() => evaluateGate(current, baseline, { minCases: 1, rules: badRules })),
      ).toBeInstanceOf(RangeError);
    }
  });
});

describe('3. renderReport', () => {
  const reportRules: MetricRule[] = rules.slice(0, 4);

  it('renders the heading, the runs, one row per metric, the problems and the improvements', () => {
    const older: EvalRun = {
      ...baseline,
      metrics: { 'retrieval.recall@5': 0.84, 'retrieval.ndcg@5': 0.71, 'answers.citationPrecision': 0.9 },
    };
    const current: EvalRun = {
      id: 'pr-41-a1b2c3d',
      datasetVersion: 'sha256:aa11',
      cases: 40,
      metrics: {
        'retrieval.recall@5': 0.79,
        'retrieval.ndcg@5': 0.8,
        'answers.citationPrecision': Number.NaN,
        'answers.missedAbstentionRate': 0.04,
      },
    };
    const report = renderReport(evaluateGate(current, older, { minCases: 50, rules: reportRules }));
    expect(report).toBe(
      [
        '## Evaluation gate: failed',
        '',
        'Run `pr-41-a1b2c3d` (40 cases, dataset `sha256:aa11`) against baseline `main-3f9c2e1` (120 cases, dataset `sha256:aa11`).',
        '',
        '| Metric | Baseline | Current | Change | Max drop | Status |',
        '| --- | ---: | ---: | ---: | ---: | --- |',
        '| retrieval.recall@5 | 0.840 | 0.790 | -0.050 | 0.020 | regressed |',
        '| retrieval.ndcg@5 | 0.710 | 0.800 | +0.090 | 0.030 | improved |',
        '| answers.citationPrecision | 0.900 | n/a | n/a | 0.050 | missing |',
        '| answers.missedAbstentionRate | n/a | 0.040 | n/a | 0.050 | new |',
        '',
        '### Problems',
        '',
        '- too few cases in the current run: 40 (minimum 50)',
        '- `retrieval.recall@5`: regressed',
        '- `answers.citationPrecision`: missing',
        '',
        'Improved beyond the tolerance: `retrieval.ndcg@5`. Update the baseline to keep the gain.',
        '',
      ].join('\n'),
    );
  });

  it('ends after the table when the gate passes with nothing improved', () => {
    const report = renderReport(evaluateGate(run({}), baseline, { minCases: 50, rules: reportRules }));
    const lines = report.split('\n');
    expect(lines[0]).toBe('## Evaluation gate: passed');
    expect(report).not.toContain('### Problems');
    expect(report).not.toContain('Improved beyond');
    expect(lines.at(-2)).toBe('| answers.missedAbstentionRate | 0.050 | 0.050 | 0.000 | 0.050 | pass |');
    expect(lines.at(-1)).toBe('');
  });

  it('names the baseline run and the dataset versions in their problems', () => {
    const report = renderReport(
      evaluateGate(run({}, { datasetVersion: 'sha256:bb22' }), { ...baseline, cases: 30 }, config),
    );
    const lines = report.split('\n');
    expect(lines).toContain('- too few cases in the baseline run: 30 (minimum 50)');
    expect(lines).toContain('- dataset changed: baseline `sha256:aa11`, current `sha256:bb22`');
    expect(lines.indexOf('- too few cases in the baseline run: 30 (minimum 50)')).toBeLessThan(
      lines.indexOf('- dataset changed: baseline `sha256:aa11`, current `sha256:bb22`'),
    );
  });
});
