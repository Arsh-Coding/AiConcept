import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { chunkText, type TextChunk } from '#impl/6.2-chunking/chunker.ts';
import { countTokens } from './tokens.ts';

const texts = (chunks: readonly TextChunk[]): string[] => chunks.map((chunk) => chunk.text);

/** Checks the promises every result has to keep, whatever the input. */
function checkInvariants(input: string, chunks: readonly TextChunk[], maxTokens: number): void {
  const covered = new Set<number>();
  chunks.forEach((chunk, position) => {
    expect(chunk.index).toBe(position);
    expect(chunk.text).toBe(input.slice(chunk.start, chunk.end));
    expect(chunk.text).toBe(chunk.text.trim());
    expect(chunk.text).not.toBe('');
    expect(chunk.tokens).toBe(countTokens(chunk.text));
    expect(chunk.tokens).toBeLessThanOrEqual(maxTokens);
    for (let offset = chunk.start; offset < chunk.end; offset += 1) covered.add(offset);
  });
  const missed = [...input.matchAll(/\S/g)].filter((match) => !covered.has(match.index));
  expect(missed.map((match) => match.index)).toEqual([]);
}

describe('1. chunkText', () => {
  it('returns text that fits as one chunk, with its offsets', () => {
    expect(chunkText('\n  Reset your password.  \n', { maxTokens: 10, overlapTokens: 0 })).toEqual([
      { index: 0, text: 'Reset your password.', start: 3, end: 23, tokens: 5 },
    ]);
  });

  it('returns nothing for empty or blank text', () => {
    expect(chunkText('', { maxTokens: 10, overlapTokens: 2 })).toEqual([]);
    expect(chunkText(' \n\n\t ', { maxTokens: 10, overlapTokens: 2 })).toEqual([]);
  });

  it('cuts between paragraphs and lets small ones share a chunk', () => {
    const input = 'one two three\n\nfour five\n\nsix seven eight nine';
    expect(texts(chunkText(input, { maxTokens: 5, overlapTokens: 0 }))).toEqual([
      'one two three\n\nfour five',
      'six seven eight nine',
    ]);
  });

  it('cuts a big paragraph at lines first, then at sentences', () => {
    const lines = 'alpha beta gamma\ndelta one. two three four\nfive';
    expect(texts(chunkText(lines, { maxTokens: 6, overlapTokens: 0 }))).toEqual([
      'alpha beta gamma',
      'delta one. two three four',
      'five',
    ]);
    const sentences = 'We ship daily. Rollbacks take one minute. Ask before Friday.';
    expect(texts(chunkText(sentences, { maxTokens: 8, overlapTokens: 0 }))).toEqual([
      'We ship daily.',
      'Rollbacks take one minute.',
      'Ask before Friday.',
    ]);
  });

  it('fills a chunk with the first sentences of a paragraph that is too big', () => {
    const input = 'Intro line.\n\nFirst point here. Second point here. Third point here.';
    expect(texts(chunkText(input, { maxTokens: 8, overlapTokens: 0 }))).toEqual([
      'Intro line.\n\nFirst point here.',
      'Second point here. Third point here.',
    ]);
  });

  it('cuts inside a word only when the word alone is over the budget', () => {
    const input = `go ${'x'.repeat(40)} stop`;
    // 6 characters per token, so 3 tokens hold 18 of the 40 characters.
    expect(texts(chunkText(input, { maxTokens: 3, overlapTokens: 0 }))).toEqual([
      `go ${'x'.repeat(12)}`,
      'x'.repeat(18),
      `${'x'.repeat(10)} stop`,
    ]);
  });

  it('never cuts an emoji in half', () => {
    const input = '🚀'.repeat(7);
    const chunks = chunkText(input, { maxTokens: 3, overlapTokens: 0 });
    expect(texts(chunks)).toEqual(['🚀🚀🚀', '🚀🚀🚀', '🚀']);
    expect(chunks[1]?.start).toBe(6);
  });

  it('repeats the end of the previous chunk, from the start of a word', () => {
    const input = 'one two three four five six seven eight nine ten';
    expect(texts(chunkText(input, { maxTokens: 5, overlapTokens: 2 }))).toEqual([
      'one two three four five',
      'four five six seven eight',
      'seven eight nine ten',
    ]);
    expect(
      texts(chunkText('one internationalization two three', { maxTokens: 6, overlapTokens: 3 })),
    ).toEqual(['one internationalization two', 'two three']);
  });

  it('shortens the overlap when the next piece needs the room', () => {
    const input = 'one two three four\n\nfive six seven eight';
    // Budget 5, next paragraph 4: only one of the two allowed overlap tokens fits.
    expect(texts(chunkText(input, { maxTokens: 5, overlapTokens: 2 }))).toEqual([
      'one two three four',
      'four\n\nfive six seven eight',
    ]);
    // Budget 4: no room at all.
    expect(texts(chunkText(input, { maxTokens: 4, overlapTokens: 2 }))).toEqual([
      'one two three four',
      'five six seven eight',
    ]);
  });

  it('gives exact offsets when the same sentence appears twice', () => {
    const input = 'Same text here.\n\nSame text here.\n\nSame text here.';
    const chunks = chunkText(input, { maxTokens: 4, overlapTokens: 0 });
    expect(chunks.map((chunk) => chunk.start)).toEqual([0, 17, 34]);
  });

  it.each([
    [{ maxTokens: 0, overlapTokens: 0 }],
    [{ maxTokens: 2.5, overlapTokens: 0 }],
    [{ maxTokens: Number.NaN, overlapTokens: 0 }],
    [{ maxTokens: 10, overlapTokens: -1 }],
    [{ maxTokens: 10, overlapTokens: 10 }],
    [{ maxTokens: 10, overlapTokens: 1.5 }],
  ])('rejects the options %j', (options) => {
    let thrown: unknown;
    try {
      chunkText('some text', options);
    } catch (error) {
      if (error instanceof Error && error.message.startsWith('Not implemented yet')) throw error;
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(RangeError);
  });

  it('keeps every promise on random text', async () => {
    const word = fc.stringMatching(/^[a-z]{1,30}$/);
    const between = fc.constantFrom(' ', ' ', ' ', '. ', '\n', '\n\n', '  \n', ', ', ' 🚀 ', '\r\n\r\n');
    const document = fc
      .array(fc.tuple(word, between), { maxLength: 60 })
      .map((parts) => parts.map(([text, separator]) => text + separator).join(''));
    const options = fc
      .integer({ min: 1, max: 20 })
      .chain((maxTokens) =>
        fc.record({ maxTokens: fc.constant(maxTokens), overlapTokens: fc.nat({ max: maxTokens - 1 }) }),
      );
    // Outside the property first: fast-check would wrap the "Not implemented yet" error.
    chunkText('warm up', { maxTokens: 5, overlapTokens: 0 });
    await fc.assert(
      fc.property(document, options, (input, chosen) => {
        const chunks = chunkText(input, chosen);
        checkInvariants(input, chunks, chosen.maxTokens);
        chunks.slice(1).forEach((chunk, position) => {
          const previous = chunks[position];
          if (previous === undefined) return;
          expect(chunk.start).toBeGreaterThan(previous.start);
          expect(chunk.end).toBeGreaterThan(previous.end);
          expect(countTokens(input.slice(chunk.start, previous.end))).toBeLessThanOrEqual(
            chosen.overlapTokens,
          );
        });
      }),
      { numRuns: 300 },
    );
  });
});
