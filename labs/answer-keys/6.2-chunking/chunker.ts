/** Reference solution for lab 6.2, exercise 1. */
import { countTokens } from '../../exercises/6.2-chunking/tokens.ts';

export const SEPARATORS = ['\n\n', '\n', '. ', ' ', ''] as const;

export interface ChunkOptions {
  readonly maxTokens: number;
  readonly overlapTokens: number;
}

export interface TextChunk {
  readonly index: number;
  readonly text: string;
  /** Offset of the first character in the original text (UTF-16 units, as in String.slice). */
  readonly start: number;
  /** Offset after the last character. */
  readonly end: number;
  readonly tokens: number;
}

interface Range {
  readonly start: number;
  readonly end: number;
}

export function assertChunkOptions({ maxTokens, overlapTokens }: ChunkOptions): void {
  if (!Number.isInteger(maxTokens) || maxTokens < 1) {
    throw new RangeError(`maxTokens must be an integer >= 1, got ${maxTokens}`);
  }
  if (!Number.isInteger(overlapTokens) || overlapTokens < 0 || overlapTokens >= maxTokens) {
    throw new RangeError(`overlapTokens must be an integer from 0 to maxTokens - 1, got ${overlapTokens}`);
  }
}

/** The range without whitespace at its ends, or undefined if nothing is left. */
function trimRange(text: string, { start, end }: Range): Range | undefined {
  const slice = text.slice(start, end);
  const trimmedStart = start + (slice.length - slice.trimStart().length);
  const trimmedEnd = end - (slice.length - slice.trimEnd().length);
  return trimmedStart < trimmedEnd ? { start: trimmedStart, end: trimmedEnd } : undefined;
}

/** Splits a range after every occurrence of the separator ('' splits between code points). */
function splitRange(text: string, { start, end }: Range, separator: string): Range[] {
  const parts: Range[] = [];
  if (separator === '') {
    let at = start;
    for (const character of text.slice(start, end)) {
      parts.push({ start: at, end: at + character.length });
      at += character.length;
    }
    return parts;
  }
  let from = start;
  for (;;) {
    const found = text.indexOf(separator, from);
    if (found === -1 || found + separator.length >= end) break;
    parts.push({ start: from, end: found + separator.length });
    from = found + separator.length;
  }
  parts.push({ start: from, end });
  return parts;
}

function toPieces(
  text: string,
  range: Range,
  separators: readonly string[],
  maxTokens: number,
  pieces: Range[],
): void {
  const trimmed = trimRange(text, range);
  if (trimmed === undefined) return;
  const slice = text.slice(trimmed.start, trimmed.end);
  const used = separators.findIndex((separator) => slice.includes(separator));
  const separator = separators[used];
  if (separator === undefined || countTokens(slice) <= maxTokens) {
    pieces.push(trimmed);
    return;
  }
  for (const part of splitRange(text, trimmed, separator)) {
    toPieces(text, part, separators.slice(used + 1), maxTokens, pieces);
  }
}

/** Where the next chunk starts: the earliest word of the previous chunk that both budgets allow. */
function overlapStart(text: string, previous: Range, next: Range, options: ChunkOptions): number {
  let best = next.start;
  if (options.overlapTokens === 0) return best;
  for (let at = previous.end - 1; at > previous.start; at -= 1) {
    if (/\s/.test(text.charAt(at)) || !/\s/.test(text.charAt(at - 1))) continue;
    if (countTokens(text.slice(at, previous.end)) > options.overlapTokens) break;
    if (countTokens(text.slice(at, next.end)) > options.maxTokens) break;
    best = at;
  }
  return best;
}

export function chunkText(text: string, options: ChunkOptions): readonly TextChunk[] {
  assertChunkOptions(options);
  const pieces: Range[] = [];
  toPieces(text, { start: 0, end: text.length }, SEPARATORS, options.maxTokens, pieces);

  const ranges: Range[] = [];
  let current: Range | undefined;
  for (const piece of pieces) {
    if (current === undefined) {
      current = piece;
    } else if (countTokens(text.slice(current.start, piece.end)) <= options.maxTokens) {
      current = { start: current.start, end: piece.end };
    } else {
      ranges.push(current);
      current = { start: overlapStart(text, current, piece, options), end: piece.end };
    }
  }
  if (current !== undefined) ranges.push(current);

  return ranges.map(({ start, end }, index) => {
    const slice = text.slice(start, end);
    return { index, text: slice, start, end, tokens: countTokens(slice) };
  });
}
