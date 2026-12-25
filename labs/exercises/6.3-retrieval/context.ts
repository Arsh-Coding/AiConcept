/**
 * Exercise 4 (checkpoint 6.3): the numbered context the model sees, and the citations it returns.
 *
 * The model can only cite what you number, and it sometimes cites a number that doesn't exist, or
 * copies "[12]" out of a document. The context is also the biggest part of the bill, and
 * neighboring chunks repeat text (6.2's overlap), so you'd pay for the same sentence twice. This
 * exercise builds the context within a token budget and checks every citation before a user can
 * click it.
 *
 * TODO: implement both functions. The tests check:
 *
 * `buildContext(chunks, { maxTokens })`, with chunks in rank order (best first):
 * - Takes chunks in that order. First remove text that an earlier source of the same document
 *   already shows (compare start and end offsets; `text` is always the document's text from
 *   `start` to `end`), one earlier source after the other:
 *   - completely covered: skip the chunk with reason 'covered';
 *   - covered at its beginning, or at its end: cut that part off;
 *   - covered only in the middle, or not at all: leave it as it is.
 *   After a cut, also drop whitespace at the ends of the text and move start and end to match. If
 *   nothing is left, skip it as 'covered'.
 * - Each source is written as `[n] title`, a newline, and its text. Sources are separated by an
 *   empty line and numbered from 1 in the order they were added.
 * - A source whose block would push the total over maxTokens (countTokens from ./text.ts) is
 *   skipped with reason 'budget'; go on with the next chunk, which may be smaller.
 * - Returns the text ('' without sources), its tokens, the sources with their final text and
 *   offsets, and the skipped chunks in order. maxTokens must be an integer >= 1 (RangeError).
 *
 * `checkCitations(answer, sources)`:
 * - A marker is `[n]` or a list `[n, m]` of decimal integers with optional spaces after the
 *   commas, the same rule as in lab 6.4.
 * - `cited`: the sources the answer cites, unique, in order of first appearance. `unknown`: the
 *   numbers no source has, unique, in order of first appearance. `unused`: sources never cited.
 * - `answer`: the text without unknown numbers. `[1, 9]` becomes `[1]`; a marker with only unknown
 *   numbers is removed together with the spaces before it. Text without unknown numbers is
 *   returned unchanged.
 * - `ok`: at least one source is cited and nothing is unknown.
 *
 * Docs: https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/String/replace
 */
import { todo } from '../../todo.ts';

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

export function buildContext(
  chunks: readonly RetrievedChunk[],
  options: { readonly maxTokens: number },
): BuiltContext {
  return todo('6.3', 'buildContext', chunks, options);
}

export function checkCitations(answer: string, sources: readonly Source[]): CitationReport {
  return todo('6.3', 'checkCitations', answer, sources);
}
