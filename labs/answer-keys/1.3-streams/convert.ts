/** Reference solution for lab 1.3, exercise 3. */
import { createReadStream, createWriteStream } from 'node:fs';
import { rm } from 'node:fs/promises';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { csvSerializer } from './csv.ts';
import { ndjsonParser } from './ndjson.ts';

export async function convertFile(
  inputPath: string,
  outputPath: string,
  columns: readonly string[],
): Promise<{ rows: number }> {
  let rows = 0;
  const countRows = new Transform({
    objectMode: true,
    transform(row: unknown, _encoding, callback) {
      rows += 1;
      callback(null, row);
    },
  });

  try {
    await pipeline(
      createReadStream(inputPath),
      ndjsonParser(),
      countRows,
      csvSerializer(columns),
      createWriteStream(outputPath),
    );
    return { rows };
  } catch (error) {
    // pipeline has already destroyed every stream, so the file handle is closed.
    await rm(outputPath, { force: true });
    throw error;
  }
}
