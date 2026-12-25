import { Writable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { writeLines } from '#impl/1.3-streams/write-lines.ts';

/** A slow destination with a small buffer that records writes made while it needed to drain. */
function slowSink(options: { failOnChunk?: number } = {}) {
  const received: string[] = [];
  let chunks = 0;
  let writesWhileFull = 0;

  const sink = new Writable({
    highWaterMark: 64,
    write(chunk: Buffer, _encoding, callback) {
      chunks += 1;
      if (chunks === options.failOnChunk) {
        callback(new Error('disk full'));
        return;
      }
      received.push(chunk.toString());
      setImmediate(callback); // a slow consumer: one chunk per event-loop turn
    },
  });

  // eslint-disable-next-line @typescript-eslint/unbound-method -- re-applied with the right `this` below
  const originalWrite = sink.write;
  sink.write = function (this: Writable, ...args: unknown[]): boolean {
    if (this.writableNeedDrain) writesWhileFull += 1;
    return Reflect.apply(originalWrite, this, args) as boolean;
  };

  return { sink, received, writesWhileFull: () => writesWhileFull };
}

const lines = Array.from({ length: 1_000 }, (_, i) => `line ${i} of the export`);

describe('writeLines', () => {
  it('writes every line in order and finishes the stream', async () => {
    const { sink, received } = slowSink();
    await writeLines(sink, lines);
    expect(received.join('')).toBe(lines.map((line) => `${line}\n`).join(''));
    expect(sink.writableFinished).toBe(true);
  });

  it('waits for drain instead of overfilling the buffer', async () => {
    const { sink, writesWhileFull } = slowSink();
    await writeLines(sink, lines);
    expect(writesWhileFull(), 'write() was called while the stream was waiting to drain').toBe(0);
  });

  it('accepts an async iterable', async () => {
    const { sink, received, writesWhileFull } = slowSink();
    async function* generate() {
      for (const line of lines.slice(0, 200)) {
        await Promise.resolve();
        yield line;
      }
    }
    await writeLines(sink, generate());
    expect(received.join('').split('\n').filter(Boolean)).toEqual(lines.slice(0, 200));
    expect(writesWhileFull()).toBe(0);
  });

  it('rejects with the stream error instead of hanging', async () => {
    const { sink } = slowSink({ failOnChunk: 10 });
    await expect(writeLines(sink, lines)).rejects.toThrow('disk full');
  });
});
