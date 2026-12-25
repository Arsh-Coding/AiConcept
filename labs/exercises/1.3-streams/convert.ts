/**
 * Exercise 3 (checkpoint 1.3): connect streams with `pipeline` and clean up on failure.
 *
 * TODO: convert an NDJSON file to CSV with your parser and serializer, using `pipeline` from
 * `node:stream/promises`. It must:
 * - Resolve with the number of data rows written.
 * - On any failure (missing input file, invalid JSON, a bad row), reject with the original error
 *   and leave NO output file behind. A half-written export is worse than none.
 *
 * Why `pipeline` and not `.pipe()`: `.pipe()` doesn't forward errors or destroy the other streams,
 * so a failure in the middle leaks file handles and leaves the destination open.
 */
import { todo } from '../../todo.ts';

export function convertFile(
  inputPath: string,
  outputPath: string,
  columns: readonly string[],
): Promise<{ rows: number }> {
  return todo('1.3', 'convertFile', inputPath, outputPath, columns);
}
