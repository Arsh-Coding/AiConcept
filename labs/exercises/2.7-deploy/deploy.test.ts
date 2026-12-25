import { describe, expect, it } from 'vitest';
import { deploy, type DeployPorts, type DeployResult } from '#impl/2.7-deploy/deploy.ts';
import type { HealthOutcome } from '#impl/2.7-deploy/wait-for-healthy.ts';

const healthy: HealthOutcome = { outcome: 'healthy', attempts: 3, elapsedMs: 2_000 };
const timedOut: HealthOutcome = {
  outcome: 'timeout',
  attempts: 30,
  elapsedMs: 30_000,
  lastError: 'HTTP 503',
};
const wrongVersion: HealthOutcome = {
  outcome: 'wrong-version',
  attempts: 30,
  elapsedMs: 30_000,
  lastCommit: '0b9a8c7d6e5f4a3b2c1d0e9f8a7b6c5d4e3f2a1b',
};

type FailingStep = 'extract' | 'install' | 'migrate' | 'releaseLock';

interface ServerSetup {
  readonly lock?: boolean | Error;
  /** Where `current` points before the deploy. Default 'old'; null means a first deploy. */
  readonly current?: string | null;
  /** Error messages for steps that fail. */
  readonly failing?: Partial<Record<FailingStep, string>>;
  /** Releases that switchTo can't switch to. */
  readonly switchFails?: readonly string[];
  /** Which reload calls fail (1 = the first). */
  readonly reloadFails?: readonly number[];
  /** Health outcome per release (default healthy). */
  readonly health?: Readonly<Record<string, HealthOutcome | Error>>;
}

/** Fake ports that record every call and keep track of where `current` points. */
function fakeServer(setup: ServerSetup = {}) {
  const calls: string[] = [];
  let current = setup.current === undefined ? 'old' : setup.current;
  let reloads = 0;
  const outcome = (message: string | undefined) =>
    message === undefined ? Promise.resolve() : Promise.reject(new Error(message));
  const step = (name: FailingStep, release: string) => {
    calls.push(`${name} ${release}`);
    return outcome(setup.failing?.[name]);
  };
  const ports: DeployPorts = {
    acquireLock: () => {
      calls.push('acquireLock');
      const lock = setup.lock ?? true;
      return lock instanceof Error ? Promise.reject(lock) : Promise.resolve(lock);
    },
    releaseLock: () => {
      calls.push('releaseLock');
      return outcome(setup.failing?.releaseLock);
    },
    currentRelease: () => {
      calls.push('currentRelease');
      return Promise.resolve(current);
    },
    extract: (release) => step('extract', release),
    install: (release) => step('install', release),
    migrate: (release) => step('migrate', release),
    switchTo: (release) => {
      calls.push(`switchTo ${release}`);
      if (setup.switchFails?.includes(release) === true) {
        return Promise.reject(new Error(`cannot switch to ${release}`));
      }
      current = release;
      return Promise.resolve();
    },
    reload: () => {
      reloads += 1;
      calls.push('reload');
      return outcome(setup.reloadFails?.includes(reloads) === true ? 'pm2 reload failed' : undefined);
    },
    waitHealthy: (release) => {
      calls.push(`waitHealthy ${release}`);
      const result = setup.health?.[release] ?? healthy;
      return result instanceof Error ? Promise.reject(result) : Promise.resolve(result);
    },
  };
  return {
    ports,
    calls,
    current: () => current,
    switches: () => calls.filter((call) => call.startsWith('switchTo')),
  };
}

/** The step log as readable strings, e.g. "health (failed)". */
const log = (result: DeployResult) =>
  result.steps.map((entry) => `${entry.step}${entry.ok ? '' : ' (failed)'}`);

const UNTIL_HEALTH = ['lock', 'extract', 'install', 'migrate', 'switch', 'reload'];

describe('3. deploy', () => {
  it('runs every step in order and reports the release it replaced', async () => {
    const server = fakeServer();
    const result = await deploy('new', server.ports);
    expect(result).toMatchObject({ status: 'deployed', release: 'new', previous: 'old' });
    expect(log(result)).toEqual([...UNTIL_HEALTH, 'health', 'unlock']);
    expect(server.calls.filter((call) => call !== 'currentRelease')).toEqual([
      'acquireLock',
      'extract new',
      'install new',
      'migrate new',
      'switchTo new',
      'reload',
      'waitHealthy new',
      'releaseLock',
    ]);
    expect(server.calls.indexOf('currentRelease')).toBeLessThan(server.calls.indexOf('switchTo new'));
    expect(server.current()).toBe('new');
  });

  it('reports previous: null on a first deploy', async () => {
    await expect(deploy('new', fakeServer({ current: null }).ports)).resolves.toMatchObject({
      status: 'deployed',
      previous: null,
    });
  });

  it('refuses to deploy while another deploy holds the lock', async () => {
    const server = fakeServer({ lock: false });
    const result = await deploy('new', server.ports);
    expect(result.status).toBe('locked');
    expect(log(result)).toEqual(['lock (failed)']);
    expect(server.calls, 'nothing else runs, and the lock is not ours to release').toEqual(['acquireLock']);
  });

  it('fails at lock without unlocking when taking the lock throws', async () => {
    const server = fakeServer({ lock: new Error('flock: Permission denied') });
    const result = await deploy('new', server.ports);
    expect(result).toMatchObject({ status: 'failed', failedStep: 'lock' });
    expect(server.calls).toEqual(['acquireLock']);
  });

  it.each(['extract', 'install', 'migrate'] as const)(
    'stops at a failed %s and leaves current untouched',
    async (step) => {
      const server = fakeServer({ failing: { [step]: `${step} exploded` } });
      const result = await deploy('new', server.ports);
      expect(result).toMatchObject({
        status: 'failed',
        failedStep: step,
        error: expect.stringContaining(`${step} exploded`) as unknown,
      });
      expect(server.current()).toBe('old');
      expect(server.switches()).toEqual([]);
      expect(server.calls).not.toContain('reload');
      expect(log(result).slice(-2)).toEqual([`${step} (failed)`, 'unlock']);
      expect(result.steps.find((entry) => !entry.ok)?.detail).toContain(`${step} exploded`);
      expect(server.calls.at(-1)).toBe('releaseLock');
    },
  );

  it('fails without reloading when the switch itself fails', async () => {
    const server = fakeServer({ switchFails: ['new'] });
    const result = await deploy('new', server.ports);
    expect(result).toMatchObject({ status: 'failed', failedStep: 'switch' });
    expect(server.current()).toBe('old');
    expect(server.calls).not.toContain('reload');
    expect(server.calls.at(-1)).toBe('releaseLock');
  });

  it.each([
    ['times out', timedOut, 'timeout'],
    ['reports the old commit', wrongVersion, 'wrong-version'],
    ['throws', new Error('probe crashed'), 'probe crashed'],
  ] as const)('rolls back when the health check %s', async (_case, outcome, expected) => {
    const server = fakeServer({ health: { new: outcome } });
    const result = await deploy('new', server.ports);
    expect(result).toMatchObject({
      status: 'rolled-back',
      failedStep: 'health',
      restored: 'old',
      error: expect.stringContaining(expected) as unknown,
    });
    expect(log(result)).toEqual([
      ...UNTIL_HEALTH,
      'health (failed)',
      'rollback-switch',
      'rollback-reload',
      'rollback-health',
      'unlock',
    ]);
    expect(server.switches()).toEqual(['switchTo new', 'switchTo old']);
    expect(server.calls.filter((call) => call === 'reload')).toHaveLength(2);
    expect(server.calls).toContain('waitHealthy old');
    expect(server.current()).toBe('old');
  });

  it('rolls back when the reload fails after the switch', async () => {
    const server = fakeServer({ reloadFails: [1] });
    const result = await deploy('new', server.ports);
    expect(result).toMatchObject({ status: 'rolled-back', failedStep: 'reload', restored: 'old' });
    expect(log(result)).toEqual([
      'lock',
      'extract',
      'install',
      'migrate',
      'switch',
      'reload (failed)',
      'rollback-switch',
      'rollback-reload',
      'rollback-health',
      'unlock',
    ]);
    expect(server.calls).not.toContain('waitHealthy new');
    expect(server.current()).toBe('old');
  });

  it('reports rollback-failed when the previous release does not come back healthy', async () => {
    const server = fakeServer({ health: { new: timedOut, old: timedOut } });
    const result = await deploy('new', server.ports);
    expect(result).toMatchObject({ status: 'rollback-failed', failedStep: 'health' });
    expect(log(result).slice(-3)).toEqual(['rollback-reload', 'rollback-health (failed)', 'unlock']);
  });

  it('reports rollback-failed when switching back fails, and still unlocks', async () => {
    const server = fakeServer({ health: { new: timedOut }, switchFails: ['old'] });
    const result = await deploy('new', server.ports);
    expect(result).toMatchObject({ status: 'rollback-failed', failedStep: 'health' });
    expect(log(result).slice(-2)).toEqual(['rollback-switch (failed)', 'unlock']);
    expect(server.calls.filter((call) => call === 'reload')).toHaveLength(1);
  });

  it('reports rollback-failed on a first deploy that fails after the switch', async () => {
    const server = fakeServer({ current: null, health: { new: timedOut } });
    const result = await deploy('new', server.ports);
    expect(result).toMatchObject({ status: 'rollback-failed', failedStep: 'health' });
    expect(log(result)).toEqual([...UNTIL_HEALTH, 'health (failed)', 'rollback-switch (failed)', 'unlock']);
    expect(result.steps.find((entry) => entry.step === 'rollback-switch')?.detail).toContain(
      'no previous release',
    );
    expect(server.switches()).toEqual(['switchTo new']);
  });

  it('logs a failed unlock without changing the result', async () => {
    const server = fakeServer({ failing: { releaseLock: 'lock file vanished' } });
    const result = await deploy('new', server.ports);
    expect(result.status).toBe('deployed');
    expect(log(result).at(-1)).toBe('unlock (failed)');
  });
});
