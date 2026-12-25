/** Reference solution for lab 6.2, exercise 3. */
import { createHash } from 'node:crypto';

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
  return chunk.headingPath.length === 0 ? chunk.text : `${chunk.headingPath.join(' > ')}\n\n${chunk.text}`;
}

export function chunkIdFor(
  documentId: string,
  input: string,
  config: EmbeddingConfig,
  occurrence: number,
): string {
  const bytes = createHash('sha256')
    .update(JSON.stringify([documentId, config.model, config.dimensions, input, occurrence]), 'utf8')
    .digest()
    .subarray(0, 16);
  bytes.writeUInt8((bytes.readUInt8(6) & 0x0f) | 0x80, 6);
  bytes.writeUInt8((bytes.readUInt8(8) & 0x3f) | 0x80, 8);
  return bytes.toString('hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
}

export function planReindex(
  documentId: string,
  chunks: readonly NewChunk[],
  stored: readonly StoredChunk[],
  config: EmbeddingConfig,
): ReindexPlan {
  const storedById = new Map(stored.map((chunk) => [chunk.chunkId, chunk]));
  const occurrences = new Map<string, number>();
  const wanted = new Set<string>();
  const embed: ChunkToEmbed[] = [];
  const updateMetadata: StoredChunk[] = [];
  let unchanged = 0;

  for (const chunk of [...chunks].sort((a, b) => a.index - b.index)) {
    const { index, start, end } = chunk;
    const input = embeddingInput(chunk);
    const occurrence = occurrences.get(input) ?? 0;
    occurrences.set(input, occurrence + 1);
    const chunkId = chunkIdFor(documentId, input, config, occurrence);
    wanted.add(chunkId);

    const existing = storedById.get(chunkId);
    if (existing === undefined) {
      embed.push({ chunkId, index, start, end, input });
    } else if (existing.index !== index || existing.start !== start || existing.end !== end) {
      updateMetadata.push({ chunkId, index, start, end });
    } else {
      unchanged += 1;
    }
  }

  return {
    embed,
    updateMetadata,
    unchanged,
    remove: stored.map((chunk) => chunk.chunkId).filter((chunkId) => !wanted.has(chunkId)),
  };
}
