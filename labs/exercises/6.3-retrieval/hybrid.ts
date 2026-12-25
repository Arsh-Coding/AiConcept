/**
 * Exercise 2 (checkpoint 6.3): keyword search with BM25, and fusing two rankings.
 *
 * Embeddings find "how do I undo a release" for "rolling back a deploy". They're weak at exact
 * strings: ask for error ERR_4012 and you get chunks about errors in general. BM25 finds the exact
 * word and misses the paraphrase. Running both and fusing the rankings covers both kinds of
 * question. Their scores can't be added (cosine is at most 1, BM25 has no upper bound), so
 * reciprocal rank fusion uses only the positions.
 *
 * TODO: implement `createBm25` and `reciprocalRankFusion`. The tests check:
 * - createBm25(documents, params): duplicate IDs throw an Error. Split texts and queries with
 *   `tokenize` from ./text.ts.
 * - search(query, limit): for each distinct query term t, a document d scores
 *     idf(t) * tf * (k1 + 1) / (tf + k1 * (1 - b + b * length(d) / averageLength))
 *   where tf is how often t occurs in d, lengths are in tokens, and
 *     idf(t) = ln(1 + (N - n + 0.5) / (n + 0.5))
 *   with N documents of which n contain t. A document's score is the sum over the terms. Defaults:
 *   k1 = 1.2 and b = 0.75.
 * - Results: { id, score }, best first, equal scores by ID (ascending), at most `limit` (an
 *   integer >= 1, otherwise RangeError). Documents without any query term are left out. An empty
 *   query or an empty corpus gives [].
 * - reciprocalRankFusion(rankings, options): each ranking is a list of IDs, best first. An ID
 *   scores 1 / (k + rank) in each ranking that has it (ranks start at 1, k defaults to 60), and
 *   its scores are added. If a ranking repeats an ID, only the first position counts, and the
 *   repeat still takes up its rank. Results as above; `limit` is optional here (all IDs).
 *
 * Docs: https://plg.uwaterloo.ca/~gvcormac/cormacksigir09-rrf.pdf,
 * https://qdrant.tech/documentation/concepts/hybrid-queries/,
 * https://nlp.stanford.edu/IR-book/html/htmledition/okapi-bm25-a-non-binary-model-1.html
 */
import { todo } from '../../todo.ts';
import type { ScoredId } from './vector-index.ts';

export interface TextDocument {
  readonly id: string;
  readonly text: string;
}

export interface Bm25Params {
  /** How quickly repeated occurrences of a term stop adding score. */
  readonly k1: number;
  /** How much long documents are penalized: 0 not at all, 1 fully. */
  readonly b: number;
}

export interface Bm25Index {
  search(query: string, limit: number): readonly ScoredId[];
}

export interface FusionOptions {
  readonly k?: number;
  readonly limit?: number;
}

/** Pass the chunks of one tenant only: the term statistics come from these documents. */
export function createBm25(documents: readonly TextDocument[], params?: Bm25Params): Bm25Index {
  return todo('6.3', 'createBm25', documents, params);
}

export function reciprocalRankFusion(
  rankings: readonly (readonly string[])[],
  options?: FusionOptions,
): readonly ScoredId[] {
  return todo('6.3', 'reciprocalRankFusion', rankings, options);
}
