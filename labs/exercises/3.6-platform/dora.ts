/**
 * Exercise 1 (checkpoint 3.6): DORA software delivery metrics from deployment records.
 *
 * DORA's guide (dora.dev, updated January 2026) uses five metrics: deployment frequency, change
 * lead time and failed deployment recovery time measure throughput; change fail rate and
 * deployment rework rate measure instability. Your workflows write a record for every deploy
 * and rollback, so the platform can compute all five instead of guessing. The definitions below
 * are this platform's; every team has to make the same choices and write them down.
 *
 * TODO: `doraMetrics(records, window)` for the records of one service and environment.
 * - The window is [from, to) on `finishedAt`. Throw a RangeError unless both are valid ISO
 *   timestamps and `from` is before `to`. Records still in progress don't count anywhere.
 * - Deployments: `kind: 'deploy'` records, succeeded or failed, that finished in the window.
 *   Rollbacks aren't deployments here: counting them would make a bad week look productive.
 *   `deploymentsPerDay` = deployments / window length in days.
 * - Change lead time, over succeeded deployments: finishedAt − commitTime, as the median and the
 *   90th percentile by nearest rank (sort ascending, take the value at rank ceil(p × n), so the
 *   median of [1, 2, 3, 4] is 2). null when there are none. DORA measures every commit; using the
 *   deployed commit makes batched changes look faster than they were.
 * - Change failures: failed deployments, plus succeeded deployments that some rollback record
 *   (with any status, finished at any time, even after the window) names in `rollback.from`.
 *   `changeFailRate` = change failures / deployments, or null without deployments.
 * - Failed deployment recovery time, per change failure: a failed deployment recovered when its
 *   own run ended (the pipeline put the previous release back), so it's finishedAt − startedAt.
 *   A rolled-back deployment recovered when the earliest succeeded rollback naming it finished,
 *   so it's that rollback's finishedAt − the deployment's finishedAt. Median and p90 as above,
 *   null when nothing recovered; rolled-back deployments without a succeeded rollback yet count
 *   as `unrecoveredFailures`.
 * - Deployment rework rate: rollback records, succeeded or failed, that finished in the window,
 *   divided by those rollbacks plus the deployments. null when both are 0.
 *
 * Docs: https://dora.dev/guides/dora-metrics/
 */
import { todo } from '../../todo.ts';
import type { DeploymentRecord } from './records.ts';

export interface DoraWindow {
  /** ISO timestamp, inclusive. */
  readonly from: string;
  /** ISO timestamp, exclusive. */
  readonly to: string;
}

export interface DurationStats {
  readonly medianMs: number;
  readonly p90Ms: number;
}

export interface DoraMetrics {
  readonly deployments: number;
  readonly deploymentsPerDay: number;
  readonly changeLeadTime: DurationStats | null;
  readonly changeFailRate: number | null;
  readonly failedDeploymentRecoveryTime: DurationStats | null;
  readonly unrecoveredFailures: number;
  readonly reworkRate: number | null;
}

export function doraMetrics(records: readonly DeploymentRecord[], window: DoraWindow): DoraMetrics {
  return todo('3.6', 'doraMetrics', records, window);
}
