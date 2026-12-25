/** Reference solution for lab 1.3, exercise 1. */
import { Transform } from 'node:stream';
import { StringDecoder } from 'node:string_decoder';

export interface NdjsonOptions {
  readonly maxLineLength?: number;
}

export function ndjsonParser(options: NdjsonOptions = {}): Transform {
  const maxLineLength = options.maxLineLength ?? 1_048_576;
  // StringDecoder keeps incomplete multi-byte characters until the rest of their bytes arrive.
  const decoder = new StringDecoder('utf8');
  let buffered = '';
  let lineNumber = 0;

  function parseLine(stream: Transform, rawLine: string): void {
    lineNumber += 1;
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
    if (line.trim() === '') return;
    try {
      stream.push(JSON.parse(line));
    } catch (cause) {
      throw new Error(`Invalid JSON on line ${lineNumber}`, { cause });
    }
  }

  return new Transform({
    readableObjectMode: true,
    transform(chunk: Buffer, _encoding, callback) {
      try {
        buffered += decoder.write(chunk);
        let newline = buffered.indexOf('\n');
        while (newline !== -1) {
          parseLine(this, buffered.slice(0, newline));
          buffered = buffered.slice(newline + 1);
          newline = buffered.indexOf('\n');
        }
        if (buffered.length > maxLineLength) {
          throw new Error(`Line ${lineNumber + 1} is too long (more than ${maxLineLength} characters)`);
        }
        callback();
      } catch (error) {
        callback(error as Error);
      }
    },
    flush(callback) {
      try {
        buffered += decoder.end();
        if (buffered !== '') parseLine(this, buffered);
        callback();
      } catch (error) {
        callback(error as Error);
      }
    },
  });
}
