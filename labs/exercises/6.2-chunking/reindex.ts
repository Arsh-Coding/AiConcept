/**
 * Exercise 3 (checkpoint 6.2): plan a re-ingestion so only what changed is embedded.
 *
 * A user uploads version 2 of a 300-page manual with one paragraph changed. Deleting all its
 * vectors and embedding everything again costs money, spends rate limit, and leaves the document
 * unsearchable in between. If a chunk's ID is derived from its content, the plan is a set
 * difference, and a job that crashed halfway can run again without duplicates: the same chunk
 * always lands on the same point in the vector store.
 *
 * TODO: implement the three functions. The tests check:
 * - `embeddingInput(chunk)`: the text to embed: the heading path joined with ' > ', an empty line,
 *   then the chunk's text; only the text when the path is empty.
 * - `chunkIdFor(documentId, input, config, occurrence)`: a UUID that depends on all of them.
 *   Take the SHA-256 of `JSON.stringify([documentId, config.model, config.dimensions, input,
 *   occurrence])` in UTF-8, keep its first 16 bytes, set the version (high 4 bits of byte 6) to 8
 *   and the variant (high 2 bits of byte 8) to binary 10, and format it as lowercase
 *   8-4-4-4-12 hex. (Qdrant accepts only unsigned integers and UUIDs as point IDs; version 8 is
 *   the UUID version for custom content.)
 * - `planReindex(documentId, chunks, stored, config)` compares the document's new chunks with what
 *   the database has for it. `occurrence` is 0 for the first chunk with a given input, 1 for the
 *   second, and so on, so a sentence that appears twice keeps two chunks.
 *   - `embed`: chunks whose ID isn't stored, in document order, each with its ID and input.
 *   - `updateMetadata`: stored chunks whose index, start or end changed (text inserted above them
 *     moved them): new metadata, no new embedding. In document order.
 *   - `unchanged`: how many chunks are stored and identical.
 *   - `remove`: stored IDs that no new chunk has, in the order of `stored`.
 *   Applying a plan and planning again gives nothing to do. A different model or dimension count
 *   changes every ID, so everything is embedded again and the old chunks are removed.
 *
 * Docs: https://www.rfc-editor.org/rfc/rfc9562#name-uuid-version-8,
 * https://qdrant.tech/documentation/concepts/points/#point-ids,
 * https://nodejs.org/api/crypto.html#cryptohashalgorithm-data-options
 */
import { todo } from '../../todo.ts';

export interface EmbeddingConfig {
  /** Embedding model ID, e.g. 'text-embedding-3-small'. */
  readonly model: string;
  readonly dimensions: number;
}

export interface NewChunk {
  readonly index: number;
  readonly text: string;
  readonly headingPath: readonly string[];
  readonly start: number;
  readonly end: number;
}

/** What the database holds for a chunk that's already embedded. */
export interface StoredChunk {
  readonly chunkId: string;
  readonly index: number;
  readonly start: number;
  readonly end: number;
}

export interface ChunkToEmbed extends StoredChunk {
  /** The exact text to send to the embedding model. */
  readonly input: string;
}

export interface ReindexPlan {
  readonly embed: readonly ChunkToEmbed[];
  readonly updateMetadata: readonly StoredChunk[];
  readonly unchanged: number;
  readonly remove: readonly string[];
}

export function embeddingInput(chunk: Pick<NewChunk, 'text' | 'headingPath'>): string {
  return todo('6.2', 'embeddingInput', chunk);
}

export function chunkIdFor(
  documentId: string,
  input: string,
  config: EmbeddingConfig,
  occurrence: number,
): string {
  return todo('6.2', 'chunkIdFor', documentId, input, config, occurrence);
}

export function planReindex(
  documentId: string,
  chunks: readonly NewChunk[],
  stored: readonly StoredChunk[],
  config: EmbeddingConfig,
): ReindexPlan {
  return todo('6.2', 'planReindex', documentId, chunks, stored, config);
}
