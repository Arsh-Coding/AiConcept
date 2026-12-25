import { describe, expect, it } from 'vitest';
import {
  abstentionStats,
  checkCitations,
  parseCitations,
  summarizeAnswers,
  type AnswerCase,
} from '#impl/6.4-evals/answer-checks.ts';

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

describe('2. parseCitations', () => {
  it('reads single markers and lists, unique, in order of first appearance', () => {
    const answer = 'Qdrant listens on 6333 [2]. Restart it [1, 3] and check the logs [2][4,5].';
    expect(parseCitations(answer)).toEqual([2, 1, 3, 4, 5]);
  });

  it('ignores brackets that are not citation markers', () => {
    expect(parseCitations('See [a], [1-3], [] and (1). Arrays look like [x, y].')).toEqual([]);
    expect(parseCitations('No citations here.')).toEqual([]);
  });

  it('reads multi-digit numbers and zero', () => {
    expect(parseCitations('Old [0] and new [12].')).toEqual([0, 12]);
  });
});

describe('2. checkCitations', () => {
  const sources = ['c-port', 'c-auth', 'c-blog'];

  it('separates invalid markers and measures precision and recall of the valid ones', () => {
    const check = checkCitations('Port 6333 [1]. Keys rotate monthly [3]. See [7].', sources, [
      'c-port',
      'c-tls',
    ]);
    expect(check.markers).toEqual([1, 3, 7]);
    expect(check.invalid).toEqual([7]);
    expect(check.cited).toEqual(['c-port', 'c-blog']);
    expect(check.precision).toBeCloseTo(1 / 2);
    expect(check.recall).toBeCloseTo(1 / 2);
  });

  it('treats marker 0 as invalid, since markers start at 1', () => {
    const check = checkCitations('Wrong [0].', sources, ['c-port']);
    expect(check.invalid).toEqual([0]);
    expect(check.cited).toEqual([]);
  });

  it('counts a chunk once when two markers point at it', () => {
    const check = checkCitations('A [1]. B [2].', ['c-port', 'c-port'], ['c-port']);
    expect(check.cited).toEqual(['c-port']);
    expect(check.precision).toBe(1);
    expect(check.recall).toBe(1);
  });

  it('leaves precision undefined when nothing valid is cited, and recall undefined with no supporting chunk', () => {
    const uncited = checkCitations('Port 6333.', sources, ['c-port']);
    expect(uncited.precision).toBeUndefined();
    expect(uncited.recall).toBe(0);
    const unsupported = checkCitations('Port 6333 [1].', sources, []);
    expect(unsupported.precision).toBe(0);
    expect(unsupported.recall).toBeUndefined();
  });
});

describe('2. abstentionStats', () => {
  it('counts the four outcomes and the rates', () => {
    const stats = abstentionStats([
      { shouldAbstain: true, abstained: true },
      { shouldAbstain: true, abstained: false },
      { shouldAbstain: false, abstained: true },
      { shouldAbstain: false, abstained: false },
      { shouldAbstain: false, abstained: false },
    ]);
    expect(stats).toEqual({
      cases: 5,
      correctAbstentions: 1,
      missedAbstentions: 1,
      falseAbstentions: 1,
      answered: 2,
      accuracy: 3 / 5,
      missedAbstentionRate: 1 / 2,
      falseAbstentionRate: 1 / 3,
    });
  });

  it('leaves a rate undefined when its denominator is zero', () => {
    const answerable = abstentionStats([{ shouldAbstain: false, abstained: false }]);
    expect(answerable.missedAbstentionRate).toBeUndefined();
    expect(answerable.falseAbstentionRate).toBe(0);
    const empty = abstentionStats([]);
    expect(empty.accuracy).toBeUndefined();
    expect(empty.missedAbstentionRate).toBeUndefined();
    expect(empty.falseAbstentionRate).toBeUndefined();
  });
});

describe('2. summarizeAnswers', () => {
  const base = { sources: ['c-port', 'c-auth', 'c-blog'], abstained: false, shouldAbstain: false };
  const cases: AnswerCase[] = [
    { ...base, id: 'q1', supporting: ['c-port'], answer: 'Port 6333 [1].' },
    { ...base, id: 'q2', supporting: ['c-auth', 'c-port'], answer: 'Use an API key [2] [3].' },
    { ...base, id: 'q3', supporting: ['c-auth'], answer: 'Use an API key [9].' },
    { ...base, id: 'q4', supporting: ['c-port'], answer: 'It listens on 6333.' },
    { ...base, id: 'q5', supporting: ['c-port'], answer: "I don't know.", abstained: true },
    { ...base, id: 'q6', supporting: [], shouldAbstain: true, answer: "I don't know.", abstained: true },
    { ...base, id: 'q7', supporting: [], shouldAbstain: true, answer: 'It is sunny [3].' },
  ];

  it('summarizes citations over the answered cases and abstention over all of them', () => {
    const summary = summarizeAnswers(cases);
    expect(summary.cases).toBe(7);
    // Answered: q1, q2, q3, q4, q7. q3 cites a marker that doesn't exist.
    expect(summary.citationValidity).toBeCloseTo(4 / 5);
    // Should answer and answered: q1, q2, q3, q4. Only q1 and q2 cite something valid.
    expect(summary.citationPrecision).toBeCloseTo((1 + 1 / 2) / 2);
    expect(summary.citationRecall).toBeCloseTo((1 + 1 / 2 + 0 + 0) / 4);
    // q3 and q4 cite nothing valid.
    expect(summary.uncited).toBe(2);
    expect(summary.abstention).toMatchObject({
      correctAbstentions: 1,
      missedAbstentions: 1,
      falseAbstentions: 1,
      answered: 4,
    });
  });

  it('does not let uncited answers raise citation precision', () => {
    const citing = summarizeAnswers(cases.filter((item) => item.id === 'q2'));
    const plusUncited = summarizeAnswers(cases.filter((item) => item.id === 'q2' || item.id === 'q4'));
    expect(plusUncited.citationPrecision).toBe(citing.citationPrecision);
    expect(plusUncited.uncited).toBe(citing.uncited + 1);
  });

  it('leaves the citation numbers undefined when nothing was answered', () => {
    const summary = summarizeAnswers(cases.filter((item) => item.abstained));
    expect(summary.citationValidity).toBeUndefined();
    expect(summary.citationPrecision).toBeUndefined();
    expect(summary.citationRecall).toBeUndefined();
    expect(summary.uncited).toBe(0);
  });

  it('refuses datasets with duplicate IDs or contradictory cases', () => {
    const first = cases[0];
    if (first === undefined) throw new Error('fixture');
    expect(thrownBy(() => summarizeAnswers([first, first]))).toBeInstanceOf(RangeError);
    expect(thrownBy(() => summarizeAnswers([{ ...first, supporting: [] }]))).toBeInstanceOf(RangeError);
    expect(thrownBy(() => summarizeAnswers([{ ...first, shouldAbstain: true }]))).toBeInstanceOf(RangeError);
  });
});
