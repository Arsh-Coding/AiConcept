import { Readable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { ndjsonParser, type NdjsonOptions } from '#impl/1.3-streams/ndjson.ts';

async function parse(chunks: readonly (string | Buffer)[], options?: NdjsonOptions): Promise<unknown[]> {
  return Readable.from(chunks).pipe(ndjsonParser(options)).toArray();
}

describe('ndjsonParser', () => {
  it('parses one value per line', async () => {
    await expect(parse(['{"a":1}\n{"a":2}\n[3]\n"four"\n'])).resolves.toEqual([
      { a: 1 },
      { a: 2 },
      [3],
      'four',
    ]);
  });

  it('joins lines that are split across chunks', async () => {
    await expect(parse(['{"a"', ':1}\n{"b":', '2}', '\n'])).resolves.toEqual([{ a: 1 }, { b: 2 }]);
  });

  it('decodes multi-byte characters split across Buffer chunks', async () => {
    const bytes = Buffer.from('{"name":"José","city":"São Paulo"}\n');
    const splitInsideE = bytes.indexOf(Buffer.from('é')) + 1; // between the two bytes of "é"
    await expect(parse([bytes.subarray(0, splitInsideE), bytes.subarray(splitInsideE)])).resolves.toEqual([
      { name: 'José', city: 'São Paulo' },
    ]);
  });

  it('accepts CRLF line endings and skips blank lines', async () => {
    await expect(parse(['{"a":1}\r\n\r\n   \r\n{"a":2}\r\n'])).resolves.toEqual([{ a: 1 }, { a: 2 }]);
  });

  it('parses a final line without a trailing newline', async () => {
    await expect(parse(['{"a":1}\n{"a":2}'])).resolves.toEqual([{ a: 1 }, { a: 2 }]);
  });

  it('reports invalid JSON with its line number, counting blank lines', async () => {
    await expect(parse(['{"a":1}\n\n{"a":\n'])).rejects.toThrow(/line 3\b/);
  });

  it('fails as soon as a line is too long, before its newline arrives', async () => {
    const endless = Readable.from(
      (function* () {
        for (let i = 0; i < 1_000; i += 1) yield 'x'.repeat(100); // no newline, ever
      })(),
    );
    await expect(endless.pipe(ndjsonParser({ maxLineLength: 1_000 })).toArray()).rejects.toThrow(/too long/);
  });

  it('accepts lines up to the limit', async () => {
    const line = JSON.stringify({ data: 'y'.repeat(80) }); // 91 characters
    await expect(parse([`${line}\n`], { maxLineLength: line.length })).resolves.toHaveLength(1);
  });
});
