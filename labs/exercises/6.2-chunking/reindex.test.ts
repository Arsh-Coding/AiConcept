import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  chunkIdFor,
  embeddingInput,
  planReindex,
  type EmbeddingConfig,
  type NewChunk,
  type ReindexPlan,
  type StoredChunk,
} from '#impl/6.2-chunking/reindex.ts';

const config: EmbeddingConfig = { model: 'text-embedding-3-small', dimensions: 512 };
const DOC = 'doc-1';

/** Chunks as a chunker would produce them for paragraphs joined with an empty line. */
function chunksOf(paragraphs: readonly string[], headingPath: readonly string[] = []): NewChunk[] {
  let start = 0;
  return paragraphs.map((text, index) => {
    const chunk = { index, text, headingPath, start, end: start + text.length };
    start = chunk.end + 2;
    return chunk;
  });
}

/** What the database holds after the plan ran. */
function apply(stored: readonly StoredChunk[], plan: ReindexPlan): StoredChunk[] {
  const removed = new Set(plan.remove);
  const rows = new Map(stored.filter((row) => !removed.has(row.chunkId)).map((row) => [row.chunkId, row]));
  for (const { chunkId, index, start, end } of [...plan.embed, ...plan.updateMetadata]) {
    rows.set(chunkId, { chunkId, index, start, end });
  }
  return [...rows.values()].sort((a, b) => a.index - b.index);
}

const ingest = (paragraphs: readonly string[]): StoredChunk[] =>
  apply([], planReindex(DOC, chunksOf(paragraphs), [], config));

describe('3. embeddingInput', () => {
  it('puts the heading path above the text', () => {
    expect(embeddingInput({ text: 'Run it with --force.', headingPath: ['Deploys', 'Rolling back'] })).toBe(
      'Deploys > Rolling back\n\nRun it with --force.',
    );
    expect(embeddingInput({ text: 'Plain.', headingPath: [] })).toBe('Plain.');
  });
});

describe('3. chunkIdFor', () => {
  it('is the documented version 8 UUID', () => {
    expect(chunkIdFor(DOC, 'Hello, wörld 🚀', config, 0)).toBe('eb1fc147-e556-8398-9b1f-7f80d89875bd');
  });

  it('changes with every input', () => {
    const ids = [
      chunkIdFor(DOC, 'a', config, 0),
      chunkIdFor('doc-2', 'a', config, 0),
      chunkIdFor(DOC, 'b', config, 0),
      chunkIdFor(DOC, 'a', { ...config, model: 'nomic-embed-text' }, 0),
      chunkIdFor(DOC, 'a', { ...config, dimensions: 1536 }, 0),
      chunkIdFor(DOC, 'a', config, 1),
    ];
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) {
      expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    }
  });
});

describe('3. planReindex', () => {
  it('embeds everything the first time, in document order', () => {
    const plan = planReindex(DOC, chunksOf(['one', 'two'], ['Guide']), [], config);
    expect(plan).toEqual({
      embed: [
        {
          chunkId: chunkIdFor(DOC, 'Guide\n\none', config, 0),
          index: 0,
          start: 0,
          end: 3,
          input: 'Guide\n\none',
        },
        {
          chunkId: chunkIdFor(DOC, 'Guide\n\ntwo', config, 0),
          index: 1,
          start: 5,
          end: 8,
          input: 'Guide\n\ntwo',
        },
      ],
      updateMetadata: [],
      unchanged: 0,
      remove: [],
    });
  });

  it('has nothing to do when the document did not change', () => {
    const paragraphs = ['one', 'two', 'three'];
    expect(planReindex(DOC, chunksOf(paragraphs), ingest(paragraphs), config)).toEqual({
      embed: [],
      updateMetadata: [],
      unchanged: 3,
      remove: [],
    });
  });

  it('embeds only the changed paragraph and removes its old version', () => {
    const stored = ingest(['one', 'two', 'three']);
    const plan = planReindex(DOC, chunksOf(['one', 'TWO', 'three']), stored, config);
    expect(plan.embed.map((chunk) => chunk.input)).toEqual(['TWO']);
    expect(plan.remove).toEqual([stored[1]?.chunkId]);
    expect(plan.unchanged).toBe(2);
    expect(plan.updateMetadata).toEqual([]);
  });

  it('moves chunks below an insertion without embedding them again', () => {
    const stored = ingest(['one', 'two', 'three']);
    const plan = planReindex(DOC, chunksOf(['zero', 'one', 'two', 'three']), stored, config);
    expect(plan.embed.map((chunk) => chunk.input)).toEqual(['zero']);
    expect(plan.updateMetadata).toEqual([
      { chunkId: stored[0]?.chunkId, index: 1, start: 6, end: 9 },
      { chunkId: stored[1]?.chunkId, index: 2, start: 11, end: 14 },
      { chunkId: stored[2]?.chunkId, index: 3, start: 16, end: 21 },
    ]);
    expect(plan.remove).toEqual([]);
  });

  it('embeds a chunk again when only its heading changed', () => {
    const stored = apply([], planReindex(DOC, chunksOf(['one'], ['Setup']), [], config));
    const plan = planReindex(DOC, chunksOf(['one'], ['Install']), stored, config);
    expect(plan.embed.map((chunk) => chunk.input)).toEqual(['Install\n\none']);
    expect(plan.remove).toEqual([stored[0]?.chunkId]);
  });

  it('keeps one chunk per copy of a repeated paragraph', () => {
    const stored = ingest(['Back to top', 'one', 'Back to top']);
    expect(new Set(stored.map((chunk) => chunk.chunkId)).size).toBe(3);
    const plan = planReindex(DOC, chunksOf(['Back to top', 'one']), stored, config);
    expect(plan).toEqual({ embed: [], updateMetadata: [], unchanged: 2, remove: [stored[2]?.chunkId] });
  });

  it('finishes a job that crashed after some chunks were stored', () => {
    const paragraphs = ['one', 'two', 'three', 'four'];
    const partly = ingest(paragraphs).slice(0, 2);
    const plan = planReindex(DOC, chunksOf(paragraphs), partly, config);
    expect(plan.embed.map((chunk) => chunk.input)).toEqual(['three', 'four']);
    expect(plan.unchanged).toBe(2);
  });

  it('replaces everything when the embedding model or its dimensions change', () => {
    const paragraphs = ['one', 'two'];
    const stored = ingest(paragraphs);
    for (const changed of [
      { ...config, model: 'text-embedding-3-large' },
      { ...config, dimensions: 1536 },
    ]) {
      const plan = planReindex(DOC, chunksOf(paragraphs), stored, changed);
      expect(plan.embed).toHaveLength(2);
      expect(plan.remove).toEqual(stored.map((chunk) => chunk.chunkId));
    }
  });

  it('removes everything when the new version is empty', () => {
    const stored = ingest(['one', 'two']);
    expect(planReindex(DOC, [], stored, config)).toEqual({
      embed: [],
      updateMetadata: [],
      unchanged: 0,
      remove: stored.map((chunk) => chunk.chunkId),
    });
  });

  it('always reaches the new version, and then has nothing left to do', async () => {
    // Few distinct paragraphs, so copies and moves are common.
    const version = fc.array(fc.constantFrom('a', 'b', 'c', 'dd', 'ee', 'fff'), { maxLength: 12 });
    // Outside the property first: fast-check would wrap the "Not implemented yet" error.
    ingest(['warm up']);
    await fc.assert(
      fc.property(version, version, (before, after) => {
        const stored = ingest(before);
        const plan = planReindex(DOC, chunksOf(after), stored, config);
        const result = apply(stored, plan);
        expect(result.map(({ start, end }) => [start, end])).toEqual(
          chunksOf(after).map(({ start, end }) => [start, end]),
        );
        expect(planReindex(DOC, chunksOf(after), result, config)).toEqual({
          embed: [],
          updateMetadata: [],
          unchanged: after.length,
          remove: [],
        });
        const kept = after.filter((text) => before.includes(text)).length;
        expect(plan.embed.length).toBeGreaterThanOrEqual(after.length - kept);
      }),
    );
  });
});
