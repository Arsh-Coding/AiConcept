/** Reference solution for lab 6.2, exercise 2. */
import { countTokens } from '../../exercises/6.2-chunking/tokens.ts';
import { assertChunkOptions, chunkText, type ChunkOptions, type TextChunk } from './chunker.ts';

export interface MarkdownChunk extends TextChunk {
  readonly headingPath: readonly string[];
}

interface Heading {
  readonly start: number;
  readonly level: number;
  readonly title: string;
}

interface Block {
  readonly kind: 'heading' | 'code' | 'prose';
  readonly start: number;
  readonly end: number;
  readonly heading?: Heading;
}

/** Headings of level 1 and 2 always start a new chunk. */
const SECTION_LEVEL = 2;
const HEADING = /^ {0,3}(#{1,6})[ \t]+(.*)$/;
const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;

function parseHeading(line: string, start: number): Heading | undefined {
  const match = HEADING.exec(line);
  const [, marks, rest] = match ?? [];
  if (marks === undefined || rest === undefined) return undefined;
  const title = rest.replace(/(^|[ \t]+)#+[ \t]*$/, '').trim();
  return title === '' ? undefined : { start, level: marks.length, title };
}

function openingFence(line: string): string | undefined {
  const [, marks, info] = FENCE.exec(line) ?? [];
  if (marks === undefined) return undefined;
  return marks.startsWith('`') && info?.includes('`') === true ? undefined : marks;
}

function closesFence(line: string, fence: string): boolean {
  const marks = line.trim();
  return (
    /^ {0,3}\S/.test(line) && marks.length >= fence.length && marks === fence.charAt(0).repeat(marks.length)
  );
}

function parseBlocks(markdown: string): Block[] {
  const blocks: Block[] = [];
  let open: { kind: 'code' | 'prose'; start: number; end: number; fence: string } | undefined;
  const close = (): void => {
    if (open !== undefined) blocks.push({ kind: open.kind, start: open.start, end: open.end });
    open = undefined;
  };

  let start = 0;
  while (start < markdown.length) {
    const newline = markdown.indexOf('\n', start);
    const next = newline === -1 ? markdown.length : newline + 1;
    const line = markdown.slice(start, next).trimEnd();
    const end = start + line.length;

    if (open?.kind === 'code') {
      if (line !== '') open.end = end;
      if (closesFence(line, open.fence)) close();
    } else {
      const heading = parseHeading(line, start);
      const fence = openingFence(line);
      if (line === '') {
        close();
      } else if (heading !== undefined) {
        close();
        blocks.push({ kind: 'heading', start, end, heading });
      } else if (fence !== undefined) {
        close();
        open = { kind: 'code', start, end, fence };
      } else if (open === undefined) {
        open = { kind: 'prose', start, end, fence: '' };
      } else {
        open.end = end;
      }
    }
    start = next;
  }
  close();
  return blocks;
}

function headingPathAt(headings: readonly Heading[], offset: number): readonly string[] {
  const path: Heading[] = [];
  for (const heading of headings) {
    if (heading.start > offset) break;
    while ((path.at(-1)?.level ?? 0) >= heading.level) path.pop();
    path.push(heading);
  }
  return path.map((heading) => heading.title);
}

/** The chunk's first character outside a heading, or its end if it holds only headings. */
function contentOffset(blocks: readonly Block[], start: number, end: number): number {
  const content = blocks.find((block) => block.kind !== 'heading' && block.end > start);
  return Math.min(end, Math.max(start, content?.start ?? end));
}

export function chunkMarkdown(markdown: string, options: ChunkOptions): readonly MarkdownChunk[] {
  assertChunkOptions(options);
  const blocks = parseBlocks(markdown);
  const headings = blocks.flatMap((block) => (block.heading === undefined ? [] : [block.heading]));
  const fits = (start: number, end: number): boolean =>
    countTokens(markdown.slice(start, end)) <= options.maxTokens;

  const ranges: { start: number; end: number }[] = [];
  let current: { start: number; end: number } | undefined;
  /** Headings that wait for the block after them, and the deepest level among them. */
  let waiting: { start: number; end: number; level: number } | undefined;

  const flush = (): void => {
    if (current !== undefined) ranges.push(current);
    current = undefined;
  };
  const split = (start: number, end: number): void => {
    flush();
    for (const part of chunkText(markdown.slice(start, end), options)) {
      ranges.push({ start: start + part.start, end: start + part.end });
    }
  };
  const add = (start: number, end: number): void => {
    if (!fits(start, end)) {
      split(start, end);
    } else if (current !== undefined && fits(current.start, end)) {
      current.end = end;
    } else {
      flush();
      current = { start, end };
    }
  };
  const addWaiting = (): void => {
    if (waiting !== undefined) add(waiting.start, waiting.end);
    waiting = undefined;
  };

  for (const block of blocks) {
    if (block.heading !== undefined) {
      const { level } = block.heading;
      if (level <= SECTION_LEVEL && (waiting === undefined || waiting.level >= level)) {
        addWaiting();
        flush();
      }
      waiting = {
        start: waiting?.start ?? block.start,
        end: block.end,
        level: Math.max(waiting?.level ?? 0, level),
      };
      continue;
    }
    if (
      waiting !== undefined &&
      block.kind === 'code' &&
      fits(block.start, block.end) &&
      !fits(waiting.start, block.end)
    ) {
      flush();
      addWaiting();
      flush();
    }
    const start = waiting?.start ?? block.start;
    waiting = undefined;
    add(start, block.end);
  }
  addWaiting();
  flush();

  return ranges.map((range, index) => {
    // Indented blocks: the chunk starts at the first character that isn't a space.
    const raw = markdown.slice(range.start, range.end);
    const start = range.start + (raw.length - raw.trimStart().length);
    const text = markdown.slice(start, range.end);
    return {
      index,
      text,
      start,
      end: range.end,
      tokens: countTokens(text),
      headingPath: headingPathAt(headings, contentOffset(blocks, start, range.end)),
    };
  });
}
