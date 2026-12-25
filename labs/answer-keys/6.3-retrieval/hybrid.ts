/** Reference solution for lab 6.3, exercise 2. */
import { tokenize } from '../../exercises/6.3-retrieval/text.ts';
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

function assertLimit(limit: number): void {
  if (!Number.isInteger(limit) || limit < 1) throw new RangeError(`limit must be >= 1, got ${limit}`);
}

/** Best first, ties by ID. */
function ranked(scores: ReadonlyMap<string, number>, limit: number): readonly ScoredId[] {
  return [...scores]
    .map(([id, score]) => ({ id, score }))
    .sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1))
    .slice(0, limit);
}

/** Pass the chunks of one tenant only: the term statistics come from these documents. */
export function createBm25(
  documents: readonly TextDocument[],
  params: Bm25Params = { k1: 1.2, b: 0.75 },
): Bm25Index {
  const { k1, b } = params;
  const lengths = new Map<string, number>();
  /** term → document ID → how often the term occurs in it. */
  const postings = new Map<string, Map<string, number>>();
  let totalLength = 0;

  for (const { id, text } of documents) {
    if (lengths.has(id)) throw new Error(`Duplicate document ID: ${id}`);
    const terms = tokenize(text);
    lengths.set(id, terms.length);
    totalLength += terms.length;
    for (const term of terms) {
      const frequencies = postings.get(term) ?? new Map<string, number>();
      frequencies.set(id, (frequencies.get(id) ?? 0) + 1);
      postings.set(term, frequencies);
    }
  }
  const averageLength = totalLength / Math.max(1, documents.length);

  return {
    search(query, limit) {
      assertLimit(limit);
      const scores = new Map<string, number>();
      for (const term of new Set(tokenize(query))) {
        const frequencies = postings.get(term);
        if (frequencies === undefined) continue;
        const idf = Math.log(1 + (documents.length - frequencies.size + 0.5) / (frequencies.size + 0.5));
        for (const [id, tf] of frequencies) {
          const norm = k1 * (1 - b + (b * (lengths.get(id) ?? 0)) / averageLength);
          scores.set(id, (scores.get(id) ?? 0) + (idf * tf * (k1 + 1)) / (tf + norm));
        }
      }
      return ranked(scores, limit);
    },
  };
}

export function reciprocalRankFusion(
  rankings: readonly (readonly string[])[],
  options: FusionOptions = {},
): readonly ScoredId[] {
  const { k = 60, limit } = options;
  if (limit !== undefined) assertLimit(limit);
  const scores = new Map<string, number>();
  for (const ranking of rankings) {
    const seen = new Set<string>();
    ranking.forEach((id, position) => {
      if (seen.has(id)) return;
      seen.add(id);
      scores.set(id, (scores.get(id) ?? 0) + 1 / (k + position + 1));
    });
  }
  return ranked(scores, limit ?? scores.size);
}
