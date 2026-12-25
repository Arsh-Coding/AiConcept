/**
 * Exercise 1 (checkpoint 6.3): a small vector index with filters that hold.
 *
 * Dense retrieval compares the question's embedding with every chunk's embedding and returns the
 * nearest ones. In a multi-tenant app the filter matters more than the math. If you take the top
 * 10 of all tenants and then throw away the other tenants' chunks, a user can get 2 results, or
 * none, although their own documents have the answer. Filtering first fixes that, and a filter
 * that treats "no allowed collections" as "no filter" leaks data. Qdrant does this at scale with
 * an approximate index; this exact version shows what it has to get right.
 *
 * TODO: implement `cosineSimilarity` and `createVectorIndex`. The tests check:
 * - cosineSimilarity(a, b): dot(a, b) / (|a| * |b|), kept within -1 to 1 (rounding can give
 *   1.0000000000000002). Throws a RangeError if the lengths differ, or if a vector is empty, is
 *   all zeros or contains a number that isn't finite.
 * - upsert(points): adds points, or replaces the ones whose ID exists. A vector with the wrong
 *   length, all zeros or a non-finite number throws a RangeError, and then none of the points in
 *   the call is stored. Later changes to the caller's array don't change the index.
 * - remove(ids): deletes points; unknown IDs are ignored. `size` is the number of points.
 * - search(query, options): the best `limit` points among those that match the filter, as
 *   { id, score } with the cosine similarity, best first; equal scores are ordered by ID
 *   (ascending, compared with <). The filter decides before ranking, so other tenants' points
 *   never take a place in the result.
 * - Filter: `tenantId` must match and must not be empty (an empty one throws an Error).
 *   `collectionIds` and `documentIds`: undefined means "any"; a list means "one of these", so an
 *   empty list matches nothing.
 * - `limit` must be an integer >= 1 (RangeError). `minScore`: leave out points that score lower.
 *
 * Docs: https://qdrant.tech/documentation/concepts/filtering/,
 * https://qdrant.tech/documentation/concepts/search/#metrics
 */
import { todo } from '../../todo.ts';

export interface ChunkPayload {
  readonly tenantId: string;
  readonly collectionId: string;
  readonly documentId: string;
}

export interface VectorPoint {
  readonly id: string;
  readonly vector: readonly number[];
  readonly payload: ChunkPayload;
}

export interface SearchFilter {
  /** From the signed-in user, never from the request body. */
  readonly tenantId: string;
  /** The collections the user's role can read. */
  readonly collectionIds?: readonly string[];
  readonly documentIds?: readonly string[];
}

export interface SearchOptions {
  readonly filter: SearchFilter;
  readonly limit: number;
  readonly minScore?: number;
}

export interface ScoredId {
  readonly id: string;
  readonly score: number;
}

export interface VectorIndex {
  readonly size: number;
  upsert(points: readonly VectorPoint[]): void;
  remove(ids: readonly string[]): void;
  search(query: readonly number[], options: SearchOptions): readonly ScoredId[];
}

export function cosineSimilarity(a: readonly number[], b: readonly number[]): number {
  return todo('6.3', 'cosineSimilarity', a, b);
}

/** `dimensions` is the length of every vector in the index. */
export function createVectorIndex(dimensions: number): VectorIndex {
  return todo('6.3', 'createVectorIndex', dimensions);
}
