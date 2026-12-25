/** Reference solution for lab 6.3, exercise 1. */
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

function magnitude(vector: readonly number[]): number {
  const length = Math.hypot(...vector);
  if (!Number.isFinite(length) || length === 0) {
    throw new RangeError('A vector needs finite numbers that are not all zero');
  }
  return length;
}

const normalize = (vector: readonly number[]): readonly number[] => {
  const length = magnitude(vector);
  return vector.map((value) => value / length);
};

const dot = (a: readonly number[], b: readonly number[]): number =>
  a.reduce((sum, value, index) => sum + value * (b[index] ?? 0), 0);

const clamp = (score: number): number => Math.min(1, Math.max(-1, score));

export function cosineSimilarity(a: readonly number[], b: readonly number[]): number {
  if (a.length !== b.length) throw new RangeError(`Vectors have ${a.length} and ${b.length} dimensions`);
  return clamp(dot(normalize(a), normalize(b)));
}

function matches(payload: ChunkPayload, filter: SearchFilter): boolean {
  return (
    payload.tenantId === filter.tenantId &&
    (filter.collectionIds?.includes(payload.collectionId) ?? true) &&
    (filter.documentIds?.includes(payload.documentId) ?? true)
  );
}

/** `dimensions` is the length of every vector in the index. */
export function createVectorIndex(dimensions: number): VectorIndex {
  /** Vectors are stored with length 1, so the dot product is the cosine similarity. */
  const points = new Map<string, { unit: readonly number[]; payload: ChunkPayload }>();
  const toUnit = (vector: readonly number[]): readonly number[] => {
    if (vector.length !== dimensions) {
      throw new RangeError(`Expected ${dimensions} dimensions, got ${vector.length}`);
    }
    return normalize(vector);
  };

  return {
    get size() {
      return points.size;
    },
    upsert(added) {
      const checked = added.map((point) => ({ ...point, unit: toUnit(point.vector) }));
      for (const { id, unit, payload } of checked) points.set(id, { unit, payload: { ...payload } });
    },
    remove(ids) {
      for (const id of ids) points.delete(id);
    },
    search(query, { filter, limit, minScore = -1 }) {
      if (filter.tenantId === '') throw new Error('A search needs a tenant');
      if (!Number.isInteger(limit) || limit < 1) throw new RangeError(`limit must be >= 1, got ${limit}`);
      const unit = toUnit(query);
      return [...points]
        .filter(([, point]) => matches(point.payload, filter))
        .map(([id, point]) => ({ id, score: clamp(dot(unit, point.unit)) }))
        .filter((result) => result.score >= minScore)
        .sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1))
        .slice(0, limit);
    },
  };
}
