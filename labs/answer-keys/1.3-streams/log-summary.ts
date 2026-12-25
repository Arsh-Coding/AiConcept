/** Reference solution for lab 1.3, exercise 5. */
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';

export interface LogSummary {
  readonly requests: number;
  readonly invalidLines: number;
  readonly byStatusClass: Readonly<Record<'2xx' | '3xx' | '4xx' | '5xx', number>>;
  readonly p95DurationMs: number;
  readonly slowestPath: string | null;
}

interface Entry {
  readonly status: number;
  readonly durationMs: number;
  readonly path: string;
}

function parseEntry(line: string): Entry | undefined {
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch {
    return undefined;
  }
  if (typeof value !== 'object' || value === null) return undefined;
  const { status, durationMs, path } = value as Record<string, unknown>;
  if (typeof status !== 'number' || !Number.isInteger(status) || status < 200 || status > 599)
    return undefined;
  if (typeof durationMs !== 'number' || !Number.isFinite(durationMs) || durationMs < 0) return undefined;
  return { status, durationMs, path: typeof path === 'string' ? path : '' };
}

export async function summarizeLog(path: string): Promise<LogSummary> {
  const byStatusClass = { '2xx': 0, '3xx': 0, '4xx': 0, '5xx': 0 };
  // Exact percentiles need every value. For unbounded data you'd use a histogram or sketch instead.
  const durations: number[] = [];
  let invalidLines = 0;
  let slowest: Entry | undefined;

  // crlfDelay: Infinity treats \r\n as a single line break.
  const lines = createInterface({ input: createReadStream(path), crlfDelay: Infinity });
  for await (const line of lines) {
    if (line.trim() === '') continue;
    const entry = parseEntry(line);
    if (entry === undefined) {
      invalidLines += 1;
      continue;
    }
    durations.push(entry.durationMs);
    const statusClass = `${Math.floor(entry.status / 100)}xx` as keyof typeof byStatusClass;
    byStatusClass[statusClass] += 1;
    if (slowest === undefined || entry.durationMs > slowest.durationMs) slowest = entry;
  }

  durations.sort((a, b) => a - b);
  const rank = Math.ceil(0.95 * durations.length);
  return {
    requests: durations.length,
    invalidLines,
    byStatusClass,
    p95DurationMs: durations.length === 0 ? 0 : (durations[rank - 1] ?? 0),
    slowestPath: slowest?.path ?? null,
  };
}
