/**
 * Exercise 3 (checkpoint 2.7): the deploy script's control flow, with rollback.
 *
 * The pipeline uploads a release and runs one script on the server. The script decides what
 * happens when a step fails, and the rule is about the symlink switch: before it, the old release
 * is still live, so a failure just stops; after it, users are on the new release, so a failure
 * must switch back, reload and prove the old release serves again. Migrations aren't undone by a
 * rollback, which is why they must be backward compatible (the old code runs on the new schema).
 *
 * TODO: implement `deploy(release, ports)`. Log each step below once, in order, in `steps` as
 * `{ step, ok }`, with `detail` holding the error message (or health outcome) of a failed step.
 * 1. `lock`: `ports.acquireLock()`. False means another deploy runs: return `locked` and do nothing
 *    else (not even unlock: the lock isn't yours). If it rejects, return `failed` at `lock`.
 * 2. `extract`, `install`, `migrate`: call the port of the same name with the release. If one
 *    fails, stop and return `failed` (current was never touched).
 * 3. `switch`: remember `ports.currentRelease()` (null on a first deploy), then
 *    `ports.switchTo(release)`. A failure here is `failed` too: the switch is atomic, so either it
 *    happened or it didn't, and the port only rejects if it didn't.
 * 4. `reload`, then `health`: `ports.waitHealthy(release)` must return outcome `healthy`.
 *    Anything else (or a rejection) fails the step with `detail` like "timeout: HTTP 503" or
 *    "wrong-version: <commit>".
 * 5. A failure in step 4 rolls back: `rollback-switch` (switchTo(previous)), `rollback-reload` and
 *    `rollback-health` (waitHealthy(previous)). All three succeed: `rolled-back` with `restored`.
 *    No previous release, or any rollback step fails: `rollback-failed` (a human has to act). On a
 *    first deploy log `rollback-switch` as failed with detail "no previous release".
 * 6. `unlock`: once the lock was acquired, always release it at the end, whatever happened, and
 *    log it as the last step. A failing unlock is logged but doesn't change the result.
 * `failedStep` is the first step that failed, `error` its detail.
 *
 * Docs: https://man7.org/linux/man-pages/man1/flock.1.html
 *       https://pm2.keymetrics.io/docs/usage/cluster-mode/
 */
import { todo } from '../../todo.ts';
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

/** What the script can do on the server. The real ones run tar, npm, pm2 and your lab code. */
export interface DeployPorts {
  /** Takes the deploy lock (flock on /srv/saas/.deploy.lock); false if someone holds it. */
  acquireLock(): Promise<boolean>;
  releaseLock(): Promise<void>;
  /** The release `current` points to, or null before the first deploy. */
  currentRelease(): Promise<string | null>;
  /** Unpacks the uploaded tarball into releases/<release>. */
  extract(release: string): Promise<void>;
  /** `npm ci --omit=dev` inside the release. */
  install(release: string): Promise<void>;
  /** `npm run db:migrate` from the release. */
  migrate(release: string): Promise<void>;
  /** switchCurrent from exercise 2b. */
  switchTo(release: string): Promise<void>;
  /** `pm2 reload ecosystem.config.cjs --update-env` (the API, worker and UI). */
  reload(): Promise<void>;
  /** waitForHealthy from exercise 1, expecting this release's commit. */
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

export function deploy(release: string, ports: DeployPorts): Promise<DeployResult> {
  return todo('2.7', 'deploy', release, ports);
}
