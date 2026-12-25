import { createWriteStream } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { summarizeLog } from '#impl/1.3-streams/log-summary.ts';

const LINES = 100_000;

/** Deterministic log entry i: durations cycle 0..999 ms, statuses follow fixed rules. */
function entry(i: number) {
  const status = i % 20 === 0 ? 503 : i % 10 === 0 ? 404 : i % 7 === 0 ? 302 : 200;
  return { method: 'GET', path: `/orgs/${i % 50}/projects`, status, durationMs: i % 1_000 };
}

let dir: string;
let logFile: string;

beforeAll(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'lab-1.3-log-'));
  logFile = path.join(dir, 'access.log');
  const lines = (function* () {
    for (let i = 1; i <= LINES; i += 1) {
      yield `${JSON.stringify(entry(i))}\n`;
      if (i === 500) yield 'not json\n';
      if (i === 600) yield '{"status":"200","durationMs":5}\n'; // status is a string
      if (i === 700) yield '\n';
    }
  })();
  await pipeline(Readable.from(lines), createWriteStream(logFile));
});

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('summarizeLog', () => {
  it('summarizes a 100,000-line log', async () => {
    const statuses = Array.from({ length: LINES }, (_, i) => entry(i + 1).status);
    const count = (predicate: (status: number) => boolean) => statuses.filter(predicate).length;

    await expect(summarizeLog(logFile)).resolves.toEqual({
      requests: LINES,
      invalidLines: 2,
      byStatusClass: {
        '2xx': count((s) => s < 300),
        '3xx': count((s) => s >= 300 && s < 400),
        '4xx': count((s) => s >= 400 && s < 500),
        '5xx': count((s) => s >= 500),
      },
      // 100 copies of each duration 0..999; position ceil(0.95 * 100000) = 95000 holds 949.
      p95DurationMs: 949,
      // The first entry with the maximum duration (999 ms) is i = 999.
      slowestPath: entry(999).path,
    });
  });

  it('handles an empty file', async () => {
    const empty = path.join(dir, 'empty.log');
    await writeFile(empty, '');
    await expect(summarizeLog(empty)).resolves.toEqual({
      requests: 0,
      invalidLines: 0,
      byStatusClass: { '2xx': 0, '3xx': 0, '4xx': 0, '5xx': 0 },
      p95DurationMs: 0,
      slowestPath: null,
    });
  });

  it('rejects when the file does not exist', async () => {
    await expect(summarizeLog(path.join(dir, 'missing.log'))).rejects.toMatchObject({ code: 'ENOENT' });
  });
});
