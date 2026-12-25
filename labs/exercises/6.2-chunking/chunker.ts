/**
 * Exercise 1 (checkpoint 6.2): split text into chunks that fit a token budget.
 *
 * A retriever returns chunks, so a chunk is the smallest thing your assistant can find and cite.
 * Cutting every N characters is easy and splits sentences in half, which hurts the embedding and
 * makes the citation unreadable. Recursive splitting cuts at the largest boundary that works:
 * paragraphs first, then lines, sentences and words. The offsets into the original text are what
 * lets the UI highlight the cited passage, so they have to be exact.
 *
 * TODO: implement `chunkText`. The tests check:
 * - `maxTokens` must be an integer >= 1 and `overlapTokens` an integer from 0 to maxTokens - 1;
 *   anything else throws a RangeError. Count tokens with `countTokens` from ./tokens.ts.
 * - Every chunk: `text === input.slice(start, end)`; no whitespace at either end; `tokens` is
 *   countTokens(text) and at most maxTokens; `index` counts from 0. Text that is empty or only
 *   whitespace gives []. Every non-whitespace character of the input is in at least one chunk.
 * - Pieces: text that fits the budget is one piece. Otherwise split it at every occurrence of the
 *   first separator in SEPARATORS that it contains (the separator stays with the piece before
 *   it), and do the same with each piece that's still too big, using the remaining separators.
 *   Ignore whitespace at both ends of a piece, and pieces that are only whitespace.
 *   The last separator, '', means "between any two characters"; a character is a whole code
 *   point, so an emoji is never cut in half.
 * - Merging: walk the pieces in order and add each one to the current chunk while the text from
 *   the chunk's start to the piece's end still fits. Otherwise the current chunk is finished and
 *   the piece starts the next one. (Small paragraphs therefore share a chunk, and a chunk can end
 *   with the first sentences of a paragraph that was too big.)
 * - Overlap: a chunk after the first starts earlier than its first new piece, repeating the end of
 *   the previous chunk. It starts at the earliest start of a word that's after the previous
 *   chunk's start, where (a) the repeated text, up to the previous chunk's end, has at most
 *   overlapTokens tokens, and (b) the repeated text plus the new piece still fits maxTokens. If no
 *   word qualifies, there's no overlap. A word starts at a non-whitespace character that follows
 *   whitespace.
 *
 * Docs: https://docs.langchain.com/oss/javascript/integrations/splitters/recursive_text_splitter,
 * https://www.unicode.org/reports/tr18/#General_Category_Property
 */
import { todo } from '../../todo.ts';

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

export function chunkText(text: string, options: ChunkOptions): readonly TextChunk[] {
  return todo('6.2', 'chunkText', text, options);
}
