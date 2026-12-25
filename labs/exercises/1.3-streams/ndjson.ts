/**
 * Exercise 1 (checkpoint 1.3): a streaming NDJSON parser.
 *
 * NDJSON (newline-delimited JSON) has one JSON value per line. Exports, logs and bulk APIs use it
 * because you can process it line by line without loading the whole file into memory.
 *
 * TODO: return a Transform stream that takes bytes or strings in and emits parsed JSON values
 * (readable side in object mode). It must:
 * - Handle lines split across chunks, and multi-byte UTF-8 characters split across Buffer chunks
 *   (look at `node:string_decoder`).
 * - Accept `\n` and `\r\n` line endings, skip blank (or whitespace-only) lines, and parse a final
 *   line that has no trailing newline.
 * - Fail with an Error mentioning `line N` (1-based, counting blank lines) for invalid JSON.
 * - Fail with an Error containing "too long" as soon as the current line exceeds
 *   `maxLineLength` characters, even before its newline arrives. A file with no newlines must not
 *   be able to fill your memory.
 *
 * Docs: https://nodejs.org/api/stream.html#implementing-a-transform-stream
 */
import type { Transform } from 'node:stream';
import { todo } from '../../todo.ts';

export interface NdjsonOptions {
  /** Maximum characters in one line. Default: 1_048_576 (1 Mi). */
  readonly maxLineLength?: number;
}

export function ndjsonParser(options: NdjsonOptions = {}): Transform {
  return todo('1.3', 'ndjsonParser', options);
}
