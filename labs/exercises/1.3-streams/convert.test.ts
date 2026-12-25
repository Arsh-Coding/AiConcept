import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { convertFile } from '#impl/1.3-streams/convert.ts';

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'lab-1.3-'));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('convertFile', () => {
  it('converts NDJSON to CSV and counts rows', async () => {
    const input = path.join(dir, 'orgs.ndjson');
    const output = path.join(dir, 'orgs.csv');
    await writeFile(input, '{"id":1,"name":"Acme"}\n\n{"id":2,"name":"Globex, Inc."}\n');

    await expect(convertFile(input, output, ['id', 'name'])).resolves.toEqual({ rows: 2 });
    await expect(readFile(output, 'utf8')).resolves.toBe('id,name\r\n1,Acme\r\n2,"Globex, Inc."\r\n');
  });

  it('rejects and leaves no output file when a line is invalid', async () => {
    const input = path.join(dir, 'broken.ndjson');
    const output = path.join(dir, 'broken.csv');
    // Enough valid rows first that some CSV has likely been written before the failure.
    await writeFile(input, `${'{"id":1}\n'.repeat(5_000)}{"id":\n`);

    await expect(convertFile(input, output, ['id'])).rejects.toThrow(/line 5001/);
    expect(existsSync(output)).toBe(false);
  });

  it('rejects with ENOENT and leaves no output file when the input is missing', async () => {
    const output = path.join(dir, 'missing.csv');
    await expect(convertFile(path.join(dir, 'nope.ndjson'), output, ['id'])).rejects.toMatchObject({
      code: 'ENOENT',
    });
    expect(existsSync(output)).toBe(false);
  });

  it('rejects when a row is not an object', async () => {
    const input = path.join(dir, 'numbers.ndjson');
    const output = path.join(dir, 'numbers.csv');
    await writeFile(input, '{"id":1}\n42\n');
    await expect(convertFile(input, output, ['id'])).rejects.toThrow(/row 2/);
    expect(existsSync(output)).toBe(false);
  });
});
