/** Reference solution for lab 2.7, exercise 1. */

export interface HealthCheckOptions {
  readonly expectedCommit: string;
  readonly timeoutMs: number;
  readonly attemptTimeoutMs: number;
  readonly intervalMs: number;
  readonly requiredSuccesses: number;
}

export interface ProbeResponse {
  readonly status: number;
  readonly body: unknown;
}

export interface HealthCheckPorts {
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

type Probe =
  | { readonly kind: 'good' }
  | { readonly kind: 'wrong-version'; readonly commit: string }
  | { readonly kind: 'failed'; readonly error: string };

const TIMED_OUT = Symbol('timed out');

function classify(response: ProbeResponse, expectedCommit: string): Probe {
  if (response.status !== 200) return { kind: 'failed', error: `HTTP ${response.status}` };
  const { body } = response;
  if (typeof body !== 'object' || body === null || !('commit' in body) || typeof body.commit !== 'string') {
    return { kind: 'failed', error: 'GET /version answered 200 without a commit' };
  }
  return body.commit === expectedCommit ? { kind: 'good' } : { kind: 'wrong-version', commit: body.commit };
}

export async function waitForHealthy(
  options: HealthCheckOptions,
  ports: HealthCheckPorts,
): Promise<HealthOutcome> {
  const startedAt = ports.now();
  const deadline = startedAt + options.timeoutMs;
  let attempts = 0;
  let streak = 0;
  let last: Probe = { kind: 'failed', error: 'no probe ran before the deadline' };

  async function probeOnce(budgetMs: number): Promise<Probe> {
    const controller = new AbortController();
    try {
      // The sleep can't be cancelled; if the probe wins, the sleep's result is ignored.
      const winner = await Promise.race([
        ports.probe(controller.signal),
        ports.sleep(budgetMs).then((): typeof TIMED_OUT => TIMED_OUT),
      ]);
      if (winner === TIMED_OUT) {
        controller.abort(); // stop the hung request instead of leaking it
        return { kind: 'failed', error: `probe timed out after ${budgetMs} ms` };
      }
      return classify(winner, options.expectedCommit);
    } catch (error) {
      return { kind: 'failed', error: error instanceof Error ? error.message : String(error) };
    }
  }

  while (ports.now() < deadline) {
    attempts += 1;
    last = await probeOnce(Math.min(options.attemptTimeoutMs, deadline - ports.now()));
    streak = last.kind === 'good' ? streak + 1 : 0;
    if (streak >= options.requiredSuccesses) {
      return { outcome: 'healthy', attempts, elapsedMs: ports.now() - startedAt };
    }
    if (ports.now() >= deadline) break;
    await ports.sleep(Math.min(options.intervalMs, deadline - ports.now()));
  }

  const elapsedMs = ports.now() - startedAt;
  switch (last.kind) {
    case 'wrong-version':
      return { outcome: 'wrong-version', attempts, elapsedMs, lastCommit: last.commit };
    case 'failed':
      return { outcome: 'timeout', attempts, elapsedMs, lastError: last.error };
    case 'good':
      return {
        outcome: 'timeout',
        attempts,
        elapsedMs,
        lastError: `deadline reached after ${streak} of ${options.requiredSuccesses} consecutive successes`,
      };
    default: {
      const unreachable: never = last;
      return unreachable;
    }
  }
}
