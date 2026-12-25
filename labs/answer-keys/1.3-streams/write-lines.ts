/** Reference solution for lab 1.3, exercise 4. */
import { once } from 'node:events';
import type { Writable } from 'node:stream';
import { finished } from 'node:stream/promises';

export async function writeLines(
  stream: Writable,
  lines: Iterable<string> | AsyncIterable<string>,
): Promise<void> {
  // finished() listens for 'error' during the whole operation. Without a listener, an 'error'
  // event that happens while we aren't waiting for 'drain' would crash the process.
  const done = finished(stream);
  done.catch(() => undefined); // handled below; this stops an early rejection counting as unhandled

  for await (const line of lines) {
    if (stream.destroyed) break;
    if (!stream.write(`${line}\n`)) {
      // Rejects if the stream errors while we wait, or if it fails in some other way meanwhile.
      await Promise.race([once(stream, 'drain'), done]);
    }
  }

  if (!stream.destroyed) stream.end();
  await done;
}
