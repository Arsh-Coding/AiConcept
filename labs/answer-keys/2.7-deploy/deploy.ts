/** Reference solution for lab 2.7, exercise 3. */
import type { HealthOutcome } from './wait-for-healthy.ts';

export type DeployStepName =
  | 'lock'
  | 'extract'
  | 'install'
  | 'migrate'
  | 'switch'
  | 'reload'
  | 'health'
  | 'rollback-switch'
  | 'rollback-reload'
  | 'rollback-health'
  | 'unlock';

export interface DeployStep {
  readonly step: DeployStepName;
  readonly ok: boolean;
  readonly detail?: string;
}

export interface DeployPorts {
  acquireLock(): Promise<boolean>;
  releaseLock(): Promise<void>;
  currentRelease(): Promise<string | null>;
  extract(release: string): Promise<void>;
  install(release: string): Promise<void>;
  migrate(release: string): Promise<void>;
  switchTo(release: string): Promise<void>;
  reload(): Promise<void>;
  waitHealthy(release: string): Promise<HealthOutcome>;
}

export type DeployResult =
  | {
      readonly status: 'deployed';
      readonly release: string;
      readonly previous: string | null;
      readonly steps: readonly DeployStep[];
    }
  | { readonly status: 'locked'; readonly steps: readonly DeployStep[] }
  | {
      readonly status: 'failed' | 'rollback-failed';
      readonly failedStep: DeployStepName;
      readonly error: string;
      readonly steps: readonly DeployStep[];
    }
  | {
      readonly status: 'rolled-back';
      readonly failedStep: DeployStepName;
      readonly error: string;
      readonly restored: string;
      readonly steps: readonly DeployStep[];
    };

interface Failure {
  readonly step: DeployStepName;
  readonly detail: string;
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Null when healthy, otherwise why not. */
function healthProblem(outcome: HealthOutcome): string | null {
  switch (outcome.outcome) {
    case 'healthy':
      return null;
    case 'wrong-version':
      return `wrong-version: ${outcome.lastCommit} is still answering`;
    case 'timeout':
      return `timeout: ${outcome.lastError}`;
    default: {
      const unreachable: never = outcome;
      return unreachable;
    }
  }
}

export async function deploy(release: string, ports: DeployPorts): Promise<DeployResult> {
  const steps: DeployStep[] = [];

  const fail = (step: DeployStepName, detail: string): Failure => {
    steps.push({ step, ok: false, detail });
    return { step, detail };
  };

  /** Runs one step and logs it. Returns its failure, or null when it succeeded. */
  async function run(step: DeployStepName, action: () => Promise<void>): Promise<Failure | null> {
    try {
      await action();
      steps.push({ step, ok: true });
      return null;
    } catch (error) {
      return fail(step, message(error));
    }
  }

  const checkHealth = (step: 'health' | 'rollback-health', target: string) =>
    run(step, async () => {
      const problem = healthProblem(await ports.waitHealthy(target));
      if (problem !== null) throw new Error(problem);
    });

  async function rollBack(cause: Failure, previous: string | null): Promise<DeployResult> {
    const stuck: DeployResult = {
      status: 'rollback-failed',
      failedStep: cause.step,
      error: cause.detail,
      steps,
    };
    if (previous === null) {
      fail('rollback-switch', 'no previous release to restore');
      return stuck;
    }
    // Each step runs only if the one before it succeeded.
    const failed =
      (await run('rollback-switch', () => ports.switchTo(previous))) ??
      (await run('rollback-reload', () => ports.reload())) ??
      (await checkHealth('rollback-health', previous));
    if (failed !== null) return stuck;
    return { status: 'rolled-back', failedStep: cause.step, error: cause.detail, restored: previous, steps };
  }

  async function deployLocked(): Promise<DeployResult> {
    // Before the switch the old release is still live, so a failure just stops.
    for (const [step, action] of [
      ['extract', () => ports.extract(release)],
      ['install', () => ports.install(release)],
      ['migrate', () => ports.migrate(release)],
    ] as const) {
      const failed = await run(step, action);
      if (failed !== null) return { status: 'failed', failedStep: failed.step, error: failed.detail, steps };
    }

    let previous: string | null;
    try {
      previous = await ports.currentRelease();
      await ports.switchTo(release); // atomic: if it rejects, current still points at `previous`
      steps.push({ step: 'switch', ok: true });
    } catch (error) {
      const failed = fail('switch', message(error));
      return { status: 'failed', failedStep: failed.step, error: failed.detail, steps };
    }

    // After the switch users are on the new release, so a failure must bring the old one back.
    const failed = (await run('reload', () => ports.reload())) ?? (await checkHealth('health', release));
    if (failed === null) return { status: 'deployed', release, previous, steps };
    return rollBack(failed, previous);
  }

  let acquired: boolean;
  try {
    acquired = await ports.acquireLock();
  } catch (error) {
    const failed = fail('lock', message(error));
    return { status: 'failed', failedStep: failed.step, error: failed.detail, steps };
  }
  if (!acquired) {
    fail('lock', 'another deploy holds the lock');
    return { status: 'locked', steps };
  }
  steps.push({ step: 'lock', ok: true });

  try {
    return await deployLocked();
  } finally {
    // A lock we took is always released. A failed release is logged; the result stays.
    try {
      await ports.releaseLock();
      steps.push({ step: 'unlock', ok: true });
    } catch (error) {
      steps.push({ step: 'unlock', ok: false, detail: message(error) });
    }
  }
}
