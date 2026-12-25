/**
 * Exercise 1 (checkpoint 6.4): retrieval metrics for the eval set.
 *
 * "Did this change make retrieval worse?" needs numbers you can compare between runs. Each eval
 * case grades the chunks a good answer needs (3: the answer is in it, 2: needed context, 1:
 * related), and the run records what the retriever returned, best first. These functions turn
 * that into recall@k, precision@k, reciprocal rank and nDCG@k: the numbers the CI gate
 * (exercise 3) compares with the baseline.
 *
 * TODO: implement the four per-query metrics and `summarizeRetrieval`. The tests check:
 * - `retrieved` is ranked, best first. Only the first occurrence of an ID counts: a retriever
 *   that returns the same chunk twice gets no extra credit, and the duplicate still takes its
 *   slot in the top k.
 * - `judgments` maps IDs to grades. A grade above 0 means relevant; IDs not in it have grade 0.
 *   A grade that isn't a finite number >= 0 throws a RangeError.
 * - `k` must be a positive integer, otherwise throw a RangeError.
 * - Every per-query metric returns `undefined` when the query has no relevant ID (a question the
 *   assistant should refuse): there is nothing to find, so any number would be noise.
 * - recallAtK: relevant IDs in the top k / all relevant IDs.
 * - precisionAtK: relevant IDs in the top k / k. Returning fewer than k results doesn't raise it.
 * - reciprocalRank: 1 / rank of the first relevant ID within the top k (ranks start at 1), or 0
 *   when none is in the top k. Its mean over queries is MRR.
 * - ndcgAtK: DCG@k / IDCG@k, with gain 2^grade - 1 at each rank and discount log2(rank + 1).
 *   IDCG@k is the DCG of the ideal top k: all judged IDs sorted by grade, best first, including
 *   relevant IDs the retriever never returned.
 * - summarizeRetrieval(cases, k): the means of the four metrics over the cases that have a
 *   relevant ID (`scored`), plus `cases` (all of them) and `skipped` (the others). Throws a
 *   RangeError for duplicate case IDs (a duplicated case silently counts twice) and when no case
 *   can be scored.
 *
 * Docs: https://nlp.stanford.edu/IR-book/html/htmledition/evaluation-of-ranked-retrieval-results-1.html,
 * https://en.wikipedia.org/wiki/Discounted_cumulative_gain
 */
import { todo } from '../../todo.ts';

/** Chunk ID → relevance grade (0 = not relevant). */
export type Judgments = Readonly<Record<string, number>>;

export interface RetrievalCase {
  readonly id: string;
  /** What the retriever returned for the case's question, best first. */
  readonly retrieved: readonly string[];
  readonly judgments: Judgments;
}

export interface RetrievalSummary {
  readonly k: number;
  readonly cases: number;
  readonly scored: number;
  readonly skipped: number;
  readonly recall: number;
  readonly precision: number;
  readonly mrr: number;
  readonly ndcg: number;
}

export function recallAtK(retrieved: readonly string[], judgments: Judgments, k: number): number | undefined {
  return todo('6.4', 'recallAtK', retrieved, judgments, k);
}

export function precisionAtK(
  retrieved: readonly string[],
  judgments: Judgments,
  k: number,
): number | undefined {
  return todo('6.4', 'precisionAtK', retrieved, judgments, k);
}

export function reciprocalRank(
  retrieved: readonly string[],
  judgments: Judgments,
  k: number,
): number | undefined {
  return todo('6.4', 'reciprocalRank', retrieved, judgments, k);
}

export function ndcgAtK(retrieved: readonly string[], judgments: Judgments, k: number): number | undefined {
  return todo('6.4', 'ndcgAtK', retrieved, judgments, k);
}

export function summarizeRetrieval(cases: readonly RetrievalCase[], k: number): RetrievalSummary {
  return todo('6.4', 'summarizeRetrieval', cases, k);
}
