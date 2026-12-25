/**
 * Exercise 4 (checkpoint 1.3): backpressure by hand.
 *
 * `writable.write()` returns false when the stream's buffer is full. Code that keeps writing
 * anyway buffers everything in memory, which is how a fast producer and a slow consumer (a slow
 * client, a slow disk) run a server out of memory.
 *
 * TODO: write each line followed by `\n` to `stream`. Don't use `pipeline` or `.pipe()` here;
 * the point is to see the mechanism. It must:
 * - Never call `write()` while the stream is waiting to drain: when `write()` returns false,
 *   wait for the 'drain' event before writing more.
 * - Accept both normal and async iterables.
 * - Call `end()` and resolve once the stream has finished.
 * - Reject with the stream's error if it fails, instead of hanging or crashing the process.
 *   (An 'error' event with no listener attached crashes Node.)
 */
import type { Writable } from 'node:stream';
import { todo } from '../../todo.ts';

export function writeLines(stream: Writable, lines: Iterable<string> | AsyncIterable<string>): Promise<void> {
  return todo('1.3', 'writeLines', stream, lines);
}
