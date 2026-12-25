import { Readable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { csvSerializer } from '#impl/1.3-streams/csv.ts';

async function toCsv(rows: readonly unknown[], columns: readonly string[]): Promise<string> {
  const chunks = await Readable.from(rows).pipe(csvSerializer(columns)).toArray();
  return chunks.map(String).join('');
}

describe('csvSerializer', () => {
  it('writes a header and one line per row in column order', async () => {
    const csv = await toCsv(
      [
        { id: 1, name: 'Acme', plan: 'pro' },
        { plan: 'free', id: 2, name: 'Globex', ignored: true },
      ],
      ['id', 'name', 'plan'],
    );
    expect(csv).toBe('id,name,plan\r\n1,Acme,pro\r\n2,Globex,free\r\n');
  });

  it('writes only the header when there are no rows', async () => {
    await expect(toCsv([], ['id', 'name'])).resolves.toBe('id,name\r\n');
  });

  it('quotes fields with commas, quotes and line breaks', async () => {
    const csv = await toCsv(
      [{ a: 'one, two', b: 'say "hi"', c: 'line\nbreak', d: 'carriage\rreturn' }],
      ['a', 'b', 'c', 'd'],
    );
    expect(csv).toBe('a,b,c,d\r\n"one, two","say ""hi""","line\nbreak","carriage\rreturn"\r\n');
  });

  it('writes empty fields for null and undefined, and JSON for objects', async () => {
    const csv = await toCsv(
      [{ a: null, b: undefined, c: false, d: { x: 1, y: 'z' }, e: 0 }],
      ['a', 'b', 'c', 'd', 'e'],
    );
    expect(csv).toBe('a,b,c,d,e\r\n,,false,"{""x"":1,""y"":""z""}",0\r\n');
  });

  it('neutralizes spreadsheet formulas in string values but not in numbers', async () => {
    const csv = await toCsv(
      [{ a: '=HYPERLINK("http://evil.example")', b: '+1', c: '-cmd', d: '@SUM(A1)', e: -5, f: 'safe' }],
      ['a', 'b', 'c', 'd', 'e', 'f'],
    );
    expect(csv).toBe(`a,b,c,d,e,f\r\n"'=HYPERLINK(""http://evil.example"")",'+1,'-cmd,'@SUM(A1),-5,safe\r\n`);
  });

  it.each([
    ['an array', [[1, 2]]],
    ['a number', [42]],
    ['a string after a valid row', [{ a: 1 }, 'just text']],
  ])('rejects %s as a row', async (_label, rows) => {
    await expect(toCsv(rows, ['a'])).rejects.toThrow(/row \d+/);
  });
});
