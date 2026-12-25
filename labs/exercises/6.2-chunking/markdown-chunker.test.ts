import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { chunkMarkdown, type MarkdownChunk } from '#impl/6.2-chunking/markdown-chunker.ts';
import { countTokens } from './tokens.ts';

const lines = (...parts: string[]): string => parts.join('\n');
const outline = (chunks: readonly MarkdownChunk[]): [string, string][] =>
  chunks.map((chunk) => [chunk.headingPath.join(' > '), chunk.text]);

const FENCE = '```';

describe('2. chunkMarkdown', () => {
  it('starts a new chunk at every level 1 and level 2 heading, even when everything would fit', () => {
    const input = lines(
      'Read this first.',
      '',
      '# Runbook',
      '',
      'Who to call.',
      '',
      '## Deploys',
      '',
      'Use the pipeline.',
      '',
      '## Backups',
      '',
      'Nightly.',
    );
    expect(outline(chunkMarkdown(input, { maxTokens: 200, overlapTokens: 0 }))).toEqual([
      ['', 'Read this first.'],
      ['Runbook', '# Runbook\n\nWho to call.'],
      ['Runbook > Deploys', '## Deploys\n\nUse the pipeline.'],
      ['Runbook > Backups', '## Backups\n\nNightly.'],
    ]);
  });

  it('keeps a title together with the section heading right after it', () => {
    const input = lines(
      '# Runbook',
      '',
      '## Deploys',
      'Use the pipeline.',
      '',
      '## Empty',
      '',
      '## Last',
      'End.',
    );
    expect(outline(chunkMarkdown(input, { maxTokens: 200, overlapTokens: 0 }))).toEqual([
      ['Runbook > Deploys', '# Runbook\n\n## Deploys\nUse the pipeline.'],
      ['Runbook > Empty', '## Empty'],
      ['Runbook > Last', '## Last\nEnd.'],
    ]);
  });

  it('lets deeper sections share a chunk while they fit', () => {
    const input = lines(
      '## Install',
      '',
      'Pick one.',
      '',
      '### Linux',
      '',
      'Use apt.',
      '',
      '### Windows',
      '',
      'Use winget.',
    );
    expect(outline(chunkMarkdown(input, { maxTokens: 200, overlapTokens: 0 }))).toEqual([['Install', input]]);
    // '## Install' 4 + 'Pick one.' 3 + '### Linux' 4 + 'Use apt.' 3 = 14 tokens.
    expect(outline(chunkMarkdown(input, { maxTokens: 14, overlapTokens: 0 }))).toEqual([
      ['Install', '## Install\n\nPick one.\n\n### Linux\n\nUse apt.'],
      ['Install > Windows', '### Windows\n\nUse winget.'],
    ]);
  });

  it('moves a heading to the next chunk with the text below it', () => {
    const input = lines('## Install', '', 'Pick one.', '', '### Linux', '', 'Use apt.');
    // The heading alone would fit after 'Pick one.' (11 tokens), but not with its text (14).
    expect(outline(chunkMarkdown(input, { maxTokens: 12, overlapTokens: 0 }))).toEqual([
      ['Install', '## Install\n\nPick one.'],
      ['Install > Linux', '### Linux\n\nUse apt.'],
    ]);
  });

  it('replaces headings of the same or a deeper level and accepts skipped levels', () => {
    const input = lines(
      '# A',
      'a',
      '### Deep',
      'b',
      '## B',
      'c',
      '#### Deeper',
      'd',
      '### C #',
      'e',
      '# C#',
      'f',
    );
    const chunks = chunkMarkdown(input, { maxTokens: 7, overlapTokens: 0 });
    expect(outline(chunks)).toEqual([
      ['A', '# A\na'],
      ['A > Deep', '### Deep\nb'],
      ['A > B', '## B\nc'],
      ['A > B > Deeper', '#### Deeper\nd'],
      ['A > B > C', '### C #\ne'],
      ['C#', '# C#\nf'],
    ]);
  });

  it('knows what is a heading and what is not', () => {
    const input = lines('   ## Indented', 'text', '', '#hashtag is text', '', '####### seven is text');
    expect(outline(chunkMarkdown(input, { maxTokens: 100, overlapTokens: 0 }))).toEqual([
      ['Indented', input.trim()],
    ]);
  });

  it('treats comments and blank lines in a code block as code', () => {
    const code = lines(`${FENCE}bash`, '# Not a heading', '', '## Also not', 'npm ci', FENCE);
    const input = lines('## Build', '', code, '', 'Done.');
    expect(outline(chunkMarkdown(input, { maxTokens: 100, overlapTokens: 0 }))).toEqual([['Build', input]]);
  });

  it('closes a fence only with the same character and at least the same length', () => {
    const input = lines(
      '~~~~md',
      FENCE,
      '## Inside',
      FENCE,
      '~~~',
      '## Still inside',
      '~~~~',
      '## Outside',
      'x',
    );
    expect(outline(chunkMarkdown(input, { maxTokens: 100, overlapTokens: 0 }))).toEqual([
      ['', lines('~~~~md', FENCE, '## Inside', FENCE, '~~~', '## Still inside', '~~~~')],
      ['Outside', '## Outside\nx'],
    ]);
  });

  it('runs an unclosed fence to the end of the document', () => {
    const input = lines('Intro.', '', FENCE, 'a', '', '## not a heading');
    expect(outline(chunkMarkdown(input, { maxTokens: 100, overlapTokens: 0 }))).toEqual([['', input]]);
  });

  it('never splits a code block that fits', () => {
    const code = lines(FENCE, 'step one', '', 'step two', FENCE); // 10 tokens
    const input = lines('## Run', '', 'Some words of text here.', '', code, '', 'After.');
    expect(outline(chunkMarkdown(input, { maxTokens: 12, overlapTokens: 0 }))).toEqual([
      ['Run', '## Run\n\nSome words of text here.'],
      ['Run', `${code}\n\nAfter.`],
    ]);
  });

  it('leaves the headings behind when a code block fits only without them', () => {
    const code = lines(FENCE, 'step one', '', 'step two', FENCE);
    const input = lines('## Run', '', '### Now', '', code);
    expect(outline(chunkMarkdown(input, { maxTokens: 11, overlapTokens: 0 }))).toEqual([
      ['Run > Now', '## Run\n\n### Now'],
      ['Run > Now', code],
    ]);
  });

  it('splits a block that is too big, starting with its headings, and shares no chunk with others', () => {
    const input = lines(
      'Hi.',
      '',
      '### Why',
      '',
      'First point here. Second point here. Third point here.',
      '',
      'Bye.',
    );
    expect(outline(chunkMarkdown(input, { maxTokens: 8, overlapTokens: 2 }))).toEqual([
      ['', 'Hi.'],
      ['Why', '### Why\n\nFirst point here.'],
      ['Why', 'here. Second point here.'],
      ['Why', 'here. Third point here.'],
      ['Why', 'Bye.'],
    ]);
  });

  it('keeps offsets exact in a document with CRLF line endings', () => {
    const input = '# Guide\r\n\r\nFirst part.\r\n\r\n## Next\r\n\r\n```\r\ncode\r\n```\r\n';
    const chunks = chunkMarkdown(input, { maxTokens: 50, overlapTokens: 0 });
    expect(chunks.map((chunk) => chunk.headingPath)).toEqual([['Guide'], ['Guide', 'Next']]);
    chunks.forEach((chunk, position) => {
      expect(chunk.index).toBe(position);
      expect(chunk.text).toBe(input.slice(chunk.start, chunk.end));
      expect(chunk.text).toBe(chunk.text.trim());
      expect(chunk.tokens).toBe(countTokens(chunk.text));
    });
    expect(chunks[1]?.text.endsWith('```')).toBe(true);
  });

  it('covers random documents within the budget and never mixes level 1 and 2 sections', async () => {
    const words = fc
      .array(fc.constantFrom('alpha', 'beta', 'deploy', 'rollback.', 'now.'), { minLength: 1, maxLength: 12 })
      .map((parts) => parts.join(' '));
    const block = fc.oneof(
      words,
      fc
        .tuple(fc.integer({ min: 1, max: 4 }), fc.constantFrom('Alpha', 'Beta'))
        .map(([level, title]) => `${'#'.repeat(level)} ${title}`),
      words.map((code) => lines(FENCE, code, '', '# comment', FENCE)),
    );
    const document = fc.array(block, { maxLength: 15 }).map((blocks) => blocks.join('\n\n'));
    // Outside the property first: fast-check would wrap the "Not implemented yet" error.
    chunkMarkdown('# Warm up', { maxTokens: 5, overlapTokens: 0 });
    await fc.assert(
      fc.property(document, fc.integer({ min: 8, max: 40 }), (input, maxTokens) => {
        const chunks = chunkMarkdown(input, { maxTokens, overlapTokens: 0 });
        const covered = new Set<number>();
        chunks.forEach((chunk, position) => {
          expect(chunk.index).toBe(position);
          expect(chunk.text).toBe(input.slice(chunk.start, chunk.end));
          expect(chunk.text).toBe(chunk.text.trim());
          expect(chunk.tokens).toBe(countTokens(chunk.text));
          expect(chunk.tokens).toBeLessThanOrEqual(maxTokens);
          for (let offset = chunk.start; offset < chunk.end; offset += 1) covered.add(offset);
          // After a chunk's first text, no '#' or '##' heading may follow in the same chunk.
          const withoutCode = chunk.text.replaceAll(/^```[^]*?^```$/gm, 'code');
          expect(withoutCode).not.toMatch(/^(?!#)\S[^]*^##? (?!comment)/m);
        });
        expect([...input.matchAll(/\S/g)].every((match) => covered.has(match.index))).toBe(true);
      }),
      { numRuns: 300 },
    );
  });

  it('returns nothing for a blank document and rejects bad options', () => {
    expect(chunkMarkdown('\n\n', { maxTokens: 10, overlapTokens: 0 })).toEqual([]);
    let thrown: unknown;
    try {
      chunkMarkdown('# A', { maxTokens: 10, overlapTokens: 10 });
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(RangeError);
  });
});
