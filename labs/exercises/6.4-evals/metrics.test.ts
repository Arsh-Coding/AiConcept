import { describe, expect, it } from 'vitest';
import {
  ndcgAtK,
  precisionAtK,
  recallAtK,
  reciprocalRank,
  summarizeRetrieval,
  type Judgments,
  type RetrievalCase,
} from '#impl/6.4-evals/metrics.ts';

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

// Three chunks matter for this question: c-port has the answer, c-auth is needed context,
// c-intro is related. The retriever found two of them.
const judgments: Judgments = { 'c-port': 3, 'c-auth': 2, 'c-intro': 1, 'c-blog': 0 };
const retrieved = ['c-auth', 'c-blog', 'c-port', 'c-faq'];

describe('1. recall@k and precision@k', () => {
  it('counts relevant chunks in the top k against all relevant chunks', () => {
    expect(recallAtK(retrieved, judgments, 1)).toBeCloseTo(1 / 3);
    expect(recallAtK(retrieved, judgments, 3)).toBeCloseTo(2 / 3);
    expect(recallAtK(retrieved, judgments, 10)).toBeCloseTo(2 / 3);
  });

  it('divides precision by k, so returning fewer results does not raise it', () => {
    expect(precisionAtK(retrieved, judgments, 1)).toBeCloseTo(1);
    expect(precisionAtK(retrieved, judgments, 3)).toBeCloseTo(2 / 3);
    expect(precisionAtK(retrieved, judgments, 4)).toBeCloseTo(2 / 4);
    expect(precisionAtK(['c-port'], judgments, 5)).toBeCloseTo(1 / 5);
  });

  it('treats grade 0 and unjudged chunks as not relevant', () => {
    expect(precisionAtK(['c-blog', 'c-unknown'], judgments, 2)).toBe(0);
    expect(recallAtK(['c-blog', 'c-unknown'], judgments, 2)).toBe(0);
  });

  it('gives no extra credit for a chunk returned twice, and the duplicate keeps its slot', () => {
    const twice = ['c-port', 'c-port', 'c-auth'];
    expect(recallAtK(twice, judgments, 2)).toBeCloseTo(1 / 3);
    expect(precisionAtK(twice, judgments, 2)).toBeCloseTo(1 / 2);
    expect(precisionAtK(twice, judgments, 3)).toBeCloseTo(2 / 3);
  });
});

describe('1. reciprocal rank', () => {
  it('is 1 / the rank of the first relevant chunk within the top k', () => {
    expect(reciprocalRank(['c-blog', 'c-faq', 'c-intro'], judgments, 3)).toBeCloseTo(1 / 3);
    expect(reciprocalRank(['c-port'], judgments, 1)).toBe(1);
    expect(reciprocalRank(retrieved, judgments, 4)).toBe(1);
  });

  it('is 0 when no relevant chunk is in the top k', () => {
    expect(reciprocalRank(['c-blog', 'c-faq', 'c-intro'], judgments, 2)).toBe(0);
    expect(reciprocalRank([], judgments, 5)).toBe(0);
  });
});

describe('1. nDCG@k with graded relevance', () => {
  it('is 1 for the ideal ranking', () => {
    expect(ndcgAtK(['c-port', 'c-auth', 'c-intro'], judgments, 3)).toBeCloseTo(1);
  });

  it('uses gain 2^grade - 1 and discount log2(rank + 1)', () => {
    // DCG = 3/1 + 0/log2(3) + 7/2 = 6.5; IDCG = 7/1 + 3/log2(3) + 1/2 = 9.3928
    expect(ndcgAtK(['c-auth', 'c-blog', 'c-port'], judgments, 3)).toBeCloseTo(0.692_02, 4);
  });

  it('rewards putting the best chunk first, which recall cannot see', () => {
    const worstFirst = ['c-intro', 'c-auth', 'c-port'];
    expect(recallAtK(worstFirst, judgments, 3)).toBeCloseTo(1);
    expect(ndcgAtK(worstFirst, judgments, 3)).toBeCloseTo(0.680_61, 4);
  });

  it('computes IDCG from every judged chunk, including ones the retriever never returned', () => {
    // c-port (grade 3) was never retrieved: IDCG@2 = 7/1 + 3/log2(3), DCG@2 = 3/1 + 1/log2(3)
    expect(ndcgAtK(['c-auth', 'c-intro'], judgments, 2)).toBeCloseTo(0.408_3, 4);
  });

  it('gives a repeated chunk no gain the second time', () => {
    const graded: Judgments = { a: 3, b: 2 };
    expect(ndcgAtK(['a', 'a', 'b'], graded, 3)).toBeCloseTo(0.955_83, 4);
  });
});

describe('1. inputs the metrics refuse to score', () => {
  it('returns undefined for every metric when the question has no relevant chunk', () => {
    for (const none of [{}, { 'c-blog': 0 }] satisfies Judgments[]) {
      expect(recallAtK(retrieved, none, 3)).toBeUndefined();
      expect(precisionAtK(retrieved, none, 3)).toBeUndefined();
      expect(reciprocalRank(retrieved, none, 3)).toBeUndefined();
      expect(ndcgAtK(retrieved, none, 3)).toBeUndefined();
    }
  });

  it('throws a RangeError for a k that is not a positive integer', () => {
    for (const k of [0, -1, 2.5, Number.NaN]) {
      expect(thrownBy(() => recallAtK(retrieved, judgments, k))).toBeInstanceOf(RangeError);
      expect(thrownBy(() => ndcgAtK(retrieved, judgments, k))).toBeInstanceOf(RangeError);
    }
  });

  it('throws a RangeError for a grade that is negative or not finite', () => {
    for (const grade of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
      const bad: Judgments = { 'c-port': grade };
      expect(thrownBy(() => ndcgAtK(retrieved, bad, 3))).toBeInstanceOf(RangeError);
      expect(thrownBy(() => precisionAtK(retrieved, bad, 3))).toBeInstanceOf(RangeError);
    }
  });
});

describe('1. summarizeRetrieval', () => {
  const cases: RetrievalCase[] = [
    { id: 'q-port', retrieved: ['c-port', 'c-blog'], judgments: { 'c-port': 3 } },
    { id: 'q-auth', retrieved: ['c-blog', 'c-auth'], judgments: { 'c-auth': 2, 'c-intro': 1 } },
    { id: 'q-weather', retrieved: ['c-blog', 'c-faq'], judgments: {} },
  ];

  it('averages over the cases with a relevant chunk and reports the skipped ones', () => {
    const summary = summarizeRetrieval(cases, 2);
    expect(summary).toMatchObject({ k: 2, cases: 3, scored: 2, skipped: 1 });
    expect(summary.recall).toBeCloseTo((1 + 1 / 2) / 2);
    expect(summary.precision).toBeCloseTo((1 / 2 + 1 / 2) / 2);
    expect(summary.mrr).toBeCloseTo((1 + 1 / 2) / 2);
    const ndcgAuth = 3 / Math.log2(3) / (3 + 1 / Math.log2(3));
    expect(summary.ndcg).toBeCloseTo((1 + ndcgAuth) / 2);
  });

  it('refuses duplicate case IDs, which would count one case twice', () => {
    const duplicated = [...cases, { id: 'q-port', retrieved: ['c-blog'], judgments: { 'c-port': 3 } }];
    expect(thrownBy(() => summarizeRetrieval(duplicated, 2))).toBeInstanceOf(RangeError);
  });

  it('refuses a run where no case can be scored', () => {
    const unanswerable = cases.filter((item) => item.id === 'q-weather');
    expect(thrownBy(() => summarizeRetrieval(unanswerable, 2))).toBeInstanceOf(RangeError);
    expect(thrownBy(() => summarizeRetrieval([], 2))).toBeInstanceOf(RangeError);
  });
});
