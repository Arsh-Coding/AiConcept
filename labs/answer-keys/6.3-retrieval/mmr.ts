/** Reference solution for lab 6.3, exercise 3. */
import { cosineSimilarity } from './vector-index.ts';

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
  { limit, lambda }: DiversityOptions,
): readonly string[] {
  if (!Number.isInteger(limit) || limit < 1) throw new RangeError(`limit must be >= 1, got ${limit}`);
  if (!(lambda >= 0 && lambda <= 1)) throw new RangeError(`lambda must be from 0 to 1, got ${lambda}`);

  // `redundancy` is the highest similarity to a picked chunk; it only needs the newest pick.
  let remaining = candidates.map((candidate) => ({
    ...candidate,
    relevance: cosineSimilarity(query, candidate.vector),
    redundancy: -Infinity,
  }));
  const picked: string[] = [];
  while (picked.length < limit) {
    const score = (candidate: (typeof remaining)[number]): number =>
      picked.length === 0
        ? candidate.relevance
        : lambda * candidate.relevance - (1 - lambda) * candidate.redundancy;
    const [first, ...others] = remaining;
    if (first === undefined) break;
    const best = others.reduce((top, candidate) => (score(candidate) > score(top) ? candidate : top), first);
    picked.push(best.id);
    remaining = remaining
      .filter((candidate) => candidate !== best)
      .map((candidate) => ({
        ...candidate,
        redundancy: Math.max(candidate.redundancy, cosineSimilarity(candidate.vector, best.vector)),
      }));
  }
  return picked;
}
