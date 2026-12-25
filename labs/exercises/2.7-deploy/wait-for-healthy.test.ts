import { describe, expect, it } from 'vitest';
import {
  waitForHealthy,
  type HealthCheckOptions,
  type ProbeResponse,
} from '#impl/2.7-deploy/wait-for-healthy.ts';
import { createFakeClock, type FakeClock } from './fake-clock.ts';

const NEW = '4f1c2e9a7b3d5f60718293a4b5c6d7e8f9012345';
const OLD = '0b9a8c7d6e5f4a3b2c1d0e9f8a7b6c5d4e3f2a1b';

const options: HealthCheckOptions = {
  expectedCommit: NEW,
  timeoutMs: 30_000,
  attemptTimeoutMs: 2_000,
  intervalMs: 1_000,
  requiredSuccesses: 3,
};

const good: ProbeResponse = { status: 200, body: { version: '1.4.0', commit: NEW } };
const old: ProbeResponse = { status: 200, body: { version: '1.3.2', commit: OLD } };
const unavailable: ProbeResponse = { status: 503, body: { type: '/problems/internal-error' } };

type Step = ProbeResponse | Error | 'hang';

/** A probe that plays `steps` in order (the last one repeats) and records each call. */
function scriptedProbe(clock: FakeClock, steps: readonly Step[]) {
  const calls: { readonly at: number; readonly signal: AbortSignal }[] = [];
  const probe = (signal: AbortSignal): Promise<ProbeResponse> => {
    calls.push({ at: clock.now(), signal });
    const step = steps[Math.min(calls.length, steps.length) - 1] ?? good;
    if (step === 'hang') return new Promise<never>(() => undefined);
    if (step instanceof Error) return Promise.reject(step);
    return Promise.resolve(step);
  };
  return { probe, calls };
}

function check(steps: readonly Step[], overrides: Partial<HealthCheckOptions> = {}) {
  const clock = createFakeClock(1_000_000);
  const { probe, calls } = scriptedProbe(clock, steps);
  const result = clock.run(
    waitForHealthy({ ...options, ...overrides }, { probe, now: clock.now, sleep: clock.sleep }),
  );
  const startedAt = () => calls.map((call) => call.at - 1_000_000);
  return { result, calls, startedAt };
}

describe('1. waitForHealthy', () => {
  it('reports healthy after the required consecutive successes, spaced by the interval', async () => {
    const { result, startedAt } = check([good]);
    await expect(result).resolves.toEqual({ outcome: 'healthy', attempts: 3, elapsedMs: 2_000 });
    expect(startedAt()).toEqual([0, 1_000, 2_000]);
  });

  it('starts the streak again after a failure', async () => {
    const { result } = check([good, good, unavailable, good]);
    await expect(result).resolves.toEqual({ outcome: 'healthy', attempts: 6, elapsedMs: 5_000 });
  });

  it('keeps polling while the old release still answers', async () => {
    const { result } = check([old, old, good]);
    await expect(result).resolves.toEqual({ outcome: 'healthy', attempts: 5, elapsedMs: 4_000 });
  });

  it('reports wrong-version when the old release still answers at the deadline', async () => {
    const { result, startedAt } = check([old]);
    await expect(result).resolves.toEqual({
      outcome: 'wrong-version',
      attempts: 30,
      elapsedMs: 30_000,
      lastCommit: OLD,
    });
    expect(Math.max(...startedAt())).toBeLessThan(30_000);
  });

  it('times out with the last error when the release never becomes healthy', async () => {
    const { result } = check([unavailable]);
    await expect(result).resolves.toMatchObject({
      outcome: 'timeout',
      attempts: 30,
      elapsedMs: 30_000,
      lastError: expect.stringContaining('503') as unknown,
    });
  });

  it('aborts a probe that hangs and counts it as a failure', async () => {
    const { result, calls, startedAt } = check(['hang', good]);
    await expect(result).resolves.toEqual({ outcome: 'healthy', attempts: 4, elapsedMs: 5_000 });
    expect(calls[0]?.signal.aborted, 'the hung probe was aborted').toBe(true);
    expect(calls.slice(1).map((call) => call.signal.aborted)).toEqual([false, false, false]);
    expect(startedAt()).toEqual([0, 3_000, 4_000, 5_000]);
  });

  it('treats network errors and invalid bodies as failures', async () => {
    const { result } = check([
      new Error('connect ECONNREFUSED 127.0.0.1:3000'),
      { status: 200, body: 'not json' },
      { status: 200, body: { version: '1.4.0' } },
      { status: 200, body: null },
      good,
    ]);
    await expect(result).resolves.toEqual({ outcome: 'healthy', attempts: 7, elapsedMs: 6_000 });
  });

  it("reports a network error's message when it is the last failure", async () => {
    const { result } = check([new Error('connect ECONNREFUSED 127.0.0.1:3000')]);
    await expect(result).resolves.toMatchObject({
      outcome: 'timeout',
      lastError: expect.stringContaining('ECONNREFUSED') as unknown,
    });
  });

  it('never runs past the overall deadline, even with long attempt timeouts', async () => {
    const { result, startedAt } = check(['hang'], {
      timeoutMs: 5_000,
      attemptTimeoutMs: 4_000,
      intervalMs: 500,
    });
    await expect(result).resolves.toMatchObject({ outcome: 'timeout', attempts: 2, elapsedMs: 5_000 });
    expect(startedAt()).toEqual([0, 4_500]);
  });

  it('reports timeout, not healthy, when the deadline cuts a streak short', async () => {
    const { result } = check([unavailable, good], { timeoutMs: 2_500 });
    await expect(result).resolves.toMatchObject({ outcome: 'timeout', attempts: 3, elapsedMs: 2_500 });
  });

  it('returns on the first good probe when one success is enough', async () => {
    const { result } = check([good], { requiredSuccesses: 1 });
    await expect(result).resolves.toEqual({ outcome: 'healthy', attempts: 1, elapsedMs: 0 });
  });
});
