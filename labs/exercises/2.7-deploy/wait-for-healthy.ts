/**
 * Exercise 1 (checkpoint 2.7): prove the new release is the one answering.
 *
 * After `pm2 reload`, "the process is up" proves little: old workers can still be serving, the new
 * ones can crash a few seconds after starting, and a hung request can stall a naive check forever.
 * A deploy gate polls `GET /version` until the expected commit answers several times in a row,
 * with a timeout per attempt and an overall deadline, and then says clearly why it gave up.
 *
 * TODO: implement `waitForHealthy(options, ports)`:
 * - Time comes from `ports.now()` and waiting from `ports.sleep(ms)`. Never use setTimeout.
 * - The deadline is `timeoutMs` after the call. A probe starts only before the deadline.
 * - Each probe gets `min(attemptTimeoutMs, time left)`. If `ports.probe(signal)` hasn't settled by
 *   then, abort its signal and count a failure. Race the probe against `ports.sleep()`; the sleep
 *   can't be cancelled, so the loser of the race is simply ignored.
 * - A probe succeeds when it resolves with status 200 and a body like
 *   `{ "version": "1.4.0", "commit": "<sha>" }` whose `commit` equals `expectedCommit`.
 *   Anything else is a failure: another status, a rejected probe (network error), a body without a
 *   string `commit`, or a different commit (the old release is still answering).
 * - `requiredSuccesses` successes in a row make the release healthy. A failure resets the count.
 * - Between probes (after a success too), sleep `intervalMs`, but never past the deadline.
 * - Results (`attempts` = probes started, `elapsedMs` = time since the call):
 *   - `healthy` as soon as the streak is complete.
 *   - `wrong-version` at the deadline if the last probe answered 200 with another commit, with that
 *     commit in `lastCommit`. During a reload this is normal for a few seconds, so keep polling.
 *   - `timeout` at the deadline otherwise, with `lastError` describing the last failure
 *     (for example "HTTP 503", the error's message, or "probe timed out after 2000 ms").
 *
 * Docs: https://nodejs.org/api/globals.html#class-abortcontroller
 */
import { todo } from '../../todo.ts';

export interface HealthCheckOptions {
  /** The commit the new release must report in `GET /version`. */
  readonly expectedCommit: string;
  /** Overall deadline, from the moment waitForHealthy is called. */
  readonly timeoutMs: number;
  /** Longest wait for one probe. */
  readonly attemptTimeoutMs: number;
  /** Pause between probes. */
  readonly intervalMs: number;
  /** Consecutive good probes needed. */
  readonly requiredSuccesses: number;
}

export interface ProbeResponse {
  readonly status: number;
  /** The parsed JSON body, not validated. */
  readonly body: unknown;
}

export interface HealthCheckPorts {
  /** One `GET /version` against the new release. Rejects on network errors; stops when aborted. */
  readonly probe: (signal: AbortSignal) => Promise<ProbeResponse>;
  readonly now: () => number;
  readonly sleep: (ms: number) => Promise<void>;
}

export type HealthOutcome =
  | { readonly outcome: 'healthy'; readonly attempts: number; readonly elapsedMs: number }
  | {
      readonly outcome: 'wrong-version';
      readonly attempts: number;
      readonly elapsedMs: number;
      readonly lastCommit: string;
    }
  | {
      readonly outcome: 'timeout';
      readonly attempts: number;
      readonly elapsedMs: number;
      readonly lastError: string;
    };

export function waitForHealthy(options: HealthCheckOptions, ports: HealthCheckPorts): Promise<HealthOutcome> {
  return todo('2.7', 'waitForHealthy', options, ports);
}
