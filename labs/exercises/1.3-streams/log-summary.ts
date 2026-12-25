/**
 * Exercise 5 (checkpoint 1.3): summarize a large log file without loading it into memory.
 *
 * Each line of the access log is JSON like:
 *   {"method":"GET","path":"/orgs/42/projects","status":200,"durationMs":37}
 *
 * TODO: read the file line by line (`node:readline` with `for await`, or your ndjsonParser) and
 * return the summary below. Keep memory proportional to what the summary needs, not to the file
 * size: don't read the whole file into a string.
 * - `requests`: valid lines.
 * - `invalidLines`: lines that aren't valid JSON objects, whose `status` isn't an integer from
 *   200 to 599, or whose `durationMs` isn't a non-negative number. Skip them; don't fail.
 *   Blank lines are ignored entirely.
 * - `byStatusClass`: counts for '2xx', '3xx', '4xx' and '5xx' (all four keys always present).
 * - `p95DurationMs`: the nearest-rank 95th percentile of durationMs: sort the durations, then take
 *   the value at 1-based position ceil(0.95 * N). 0 when there are no requests.
 * - `slowestPath`: the `path` of the request with the largest durationMs (the first one wins a tie),
 *   or null when there are no requests.
 */
import { todo } from '../../todo.ts';

export interface LogSummary {
  readonly requests: number;
  readonly invalidLines: number;
  readonly byStatusClass: Readonly<Record<'2xx' | '3xx' | '4xx' | '5xx', number>>;
  readonly p95DurationMs: number;
  readonly slowestPath: string | null;
}

export function summarizeLog(path: string): Promise<LogSummary> {
  return todo('1.3', 'summarizeLog', path);
}
