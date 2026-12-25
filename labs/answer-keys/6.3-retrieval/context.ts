/** Reference solution for lab 6.3, exercise 4. */
import { countTokens } from '../../exercises/6.3-retrieval/text.ts';

export interface RetrievedChunk {
  readonly chunkId: string;
  readonly documentId: string;
  readonly title: string;
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

export interface Source extends RetrievedChunk {
  /** The number the model cites. */
  readonly marker: number;
}

export interface SkippedChunk {
  readonly chunkId: string;
  readonly reason: 'covered' | 'budget';
}

export interface BuiltContext {
  readonly text: string;
  readonly tokens: number;
  readonly sources: readonly Source[];
  readonly skipped: readonly SkippedChunk[];
}

export interface CitationReport {
  readonly ok: boolean;
  readonly answer: string;
  readonly cited: readonly Source[];
  readonly unknown: readonly number[];
  readonly unused: readonly Source[];
}

/** Cuts the chunk to the range and trims whitespace; undefined if nothing is left. */
function cut(chunk: RetrievedChunk, start: number, end: number): RetrievedChunk | undefined {
  const text = chunk.text.slice(start - chunk.start, end - chunk.start);
  const trimmedStart = start + (text.length - text.trimStart().length);
  const trimmed = text.trim();
  if (trimmed === '') return undefined;
  return { ...chunk, text: trimmed, start: trimmedStart, end: trimmedStart + trimmed.length };
}

/** What `chunk` adds to a source of the same document; undefined if that's nothing. */
function withoutCovered(chunk: RetrievedChunk, source: Source): RetrievedChunk | undefined {
  if (source.end <= chunk.start || source.start >= chunk.end) return chunk;
  const coversStart = source.start <= chunk.start;
  const coversEnd = source.end >= chunk.end;
  if (coversStart && coversEnd) return undefined;
  if (coversStart) return cut(chunk, source.end, chunk.end);
  if (coversEnd) return cut(chunk, chunk.start, source.start);
  return chunk;
}

export function buildContext(
  chunks: readonly RetrievedChunk[],
  { maxTokens }: { readonly maxTokens: number },
): BuiltContext {
  if (!Number.isInteger(maxTokens) || maxTokens < 1) {
    throw new RangeError(`maxTokens must be an integer >= 1, got ${maxTokens}`);
  }
  const sources: Source[] = [];
  const skipped: SkippedChunk[] = [];
  const blocks: string[] = [];
  let tokens = 0;

  for (const chunk of chunks) {
    let rest: RetrievedChunk | undefined = chunk;
    for (const source of sources) {
      if (rest !== undefined && source.documentId === chunk.documentId) rest = withoutCovered(rest, source);
    }
    if (rest === undefined) {
      skipped.push({ chunkId: chunk.chunkId, reason: 'covered' });
      continue;
    }
    const marker = sources.length + 1;
    const block = `[${marker}] ${rest.title}\n${rest.text}`;
    const cost = countTokens(block);
    if (tokens + cost > maxTokens) {
      skipped.push({ chunkId: chunk.chunkId, reason: 'budget' });
      continue;
    }
    tokens += cost;
    blocks.push(block);
    sources.push({ ...rest, marker });
  }
  return { text: blocks.join('\n\n'), tokens, sources, skipped };
}

export function checkCitations(answer: string, sources: readonly Source[]): CitationReport {
  const byMarker = new Map(sources.map((source) => [source.marker, source]));
  const cited = new Set<Source>();
  const unknown = new Set<number>();

  const cleaned = answer.replace(/([ \t]*)\[(\d+(?:, *\d+)*)\]/g, (match, spaces: string, list: string) => {
    const known: number[] = [];
    let removed = false;
    for (const marker of list.split(',').map(Number)) {
      const source = byMarker.get(marker);
      if (source === undefined) {
        unknown.add(marker);
        removed = true;
      } else {
        cited.add(source);
        known.push(marker);
      }
    }
    if (!removed) return match;
    return known.length === 0 ? '' : `${spaces}[${known.join(', ')}]`;
  });

  return {
    ok: cited.size > 0 && unknown.size === 0,
    answer: cleaned,
    cited: [...cited],
    unknown: [...unknown],
    unused: sources.filter((source) => !cited.has(source)),
  };
}
