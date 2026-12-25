/**
 * Exercise 2 (checkpoint 6.2): chunk Markdown by its structure.
 *
 * "Run it with --force" is useless in a search result if nobody knows which command it's about.
 * In Markdown the headings say so: a chunk that carries `['Deploys', 'Rolling back']` can be
 * embedded with that context, filtered by section and cited as "Deploys > Rolling back". The
 * structure also says where to cut: a chunk that mixes two chapters gets an embedding that
 * matches neither, and half a code block can't be copied.
 *
 * TODO: implement `chunkMarkdown`. The tests check:
 * - Options are validated as in exercise 1. Every chunk has exact offsets, no whitespace at
 *   either end, a correct `tokens` within maxTokens, and an `index` that counts from 0.
 * - Blocks: a heading is one line with 0-3 spaces, 1-6 '#', then a space and its text (closing
 *   '#'s are not part of the text): `## Setup ##` is 'Setup', `#hashtag` isn't a heading. A
 *   fenced code block runs from a line that starts with ``` or ~~~ (0-3 spaces before, 3 or more
 *   characters) to a line with only the same character, at least as many times, or to the end of
 *   the document. Blank lines and '#' lines inside it are code. Anything else is prose: lines up
 *   to a blank line, a heading or a fence. Line endings are LF or CRLF.
 * - Sections: a heading of level 1 or 2 starts a new chunk, except a level 2 heading right after
 *   its level 1 heading, with no text between them: those two stay together. Within a section,
 *   consecutive blocks share a chunk while they fit, deeper headings included, with no overlap
 *   between them.
 * - A heading is never the last block of a chunk when a block follows it in the same section: it
 *   goes with that block to the next chunk. One exception: when a code block fits maxTokens alone
 *   but not together with the headings before it, the headings are a chunk of their own and the
 *   code block starts the next one.
 * - A code block that fits maxTokens is never split. A block that doesn't fit is split with
 *   exercise 1's `chunkText` (same options), together with the headings before it, and shares no
 *   chunk with other blocks. (Split code at least breaks at blank lines and line ends first.)
 * - `headingPath`: the headings in effect at the chunk's first character that isn't part of a
 *   heading, outermost first (for a chunk with only headings: after the last one). A heading
 *   replaces the ones of the same or a deeper level; skipped levels are fine (level 1 then 3
 *   gives a path of two). Text before the first heading has [].
 *
 * Docs: https://spec.commonmark.org/0.31.2/#atx-headings,
 * https://spec.commonmark.org/0.31.2/#fenced-code-blocks
 */
import { todo } from '../../todo.ts';
import type { ChunkOptions, TextChunk } from './chunker.ts';

export interface MarkdownChunk extends TextChunk {
  readonly headingPath: readonly string[];
}

export function chunkMarkdown(markdown: string, options: ChunkOptions): readonly MarkdownChunk[] {
  return todo('6.2', 'chunkMarkdown', markdown, options);
}
