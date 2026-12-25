/**
 * Exercise 3 (checkpoint 6.3): pick chunks that are relevant and different from each other.
 *
 * Company documents repeat themselves: the same paragraph in the handbook, the wiki and last
 * year's handbook. The five nearest chunks can then be five copies of one passage, and the second
 * half of the answer never reaches the model. Maximal marginal relevance (MMR) picks one chunk at
 * a time and subtracts how similar a candidate is to what's already picked.
 *
 * TODO: implement `selectDiverse`. The tests check:
 * - The first pick is the candidate with the highest cosine similarity to the query (use your
 *   `cosineSimilarity` from exercise 1).
 * - Every next pick is the remaining candidate with the highest
 *     lambda * similarity(query, candidate) - (1 - lambda) * max similarity(candidate, picked)
 *   where the max is over all candidates picked so far.
 * - Equal scores: the candidate that comes first in `candidates` wins.
 * - Returns the picked IDs in the order they were picked: `limit` of them, or all if there are
 *   fewer. lambda 1 is plain relevance order.
 * - `limit` must be an integer >= 1 and `lambda` a number from 0 to 1, otherwise RangeError.
 *
 * Docs: https://www.cs.cmu.edu/~jgc/publication/The_Use_MMR_Diversity_Based_LTMIR_1998.pdf,
 * https://qdrant.tech/documentation/concepts/hybrid-queries/#maximal-marginal-relevance-mmr
 */
import { todo } from '../../todo.ts';

export interface Candidate {
  readonly id: string;
  readonly vector: readonly number[];
}

export interface DiversityOptions {
  readonly limit: number;
  /** 1: only relevance. 0: only difference from what's picked. 0.5 to 0.8 is a usual start. */
  readonly lambda: number;
}

export function selectDiverse(
  query: readonly number[],
  candidates: readonly Candidate[],
  options: DiversityOptions,
): readonly string[] {
  return todo('6.3', 'selectDiverse', query, candidates, options);
}
