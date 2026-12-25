/** Reference solution for lab 3.6, exercise 1. */
import type { DeploymentRecord } from '../../exercises/3.6-platform/records.ts';

export interface DoraWindow {
  readonly from: string;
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

const DAY_MS = 86_400_000;

function instant(iso: string, name: string): number {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) throw new RangeError(`${name} is not a valid timestamp: ${iso}`);
  return ms;
}

/** Nearest-rank percentile: no interpolation, so the answer is always a value that happened. */
function nearestRank(sorted: readonly number[], percent: number): number {
  const value = sorted[Math.max(0, Math.ceil((percent / 100) * sorted.length) - 1)];
  if (value === undefined) throw new RangeError('no values');
  return value;
}

function stats(durations: readonly number[]): DurationStats | null {
  if (durations.length === 0) return null;
  const sorted = [...durations].sort((a, b) => a - b);
  return { medianMs: nearestRank(sorted, 50), p90Ms: nearestRank(sorted, 90) };
}

const finishedMs = (record: DeploymentRecord): number | null =>
  record.finishedAt === null ? null : Date.parse(record.finishedAt);

export function doraMetrics(records: readonly DeploymentRecord[], window: DoraWindow): DoraMetrics {
  const from = instant(window.from, 'window.from');
  const to = instant(window.to, 'window.to');
  if (from >= to) throw new RangeError('window.from must be before window.to');

  const inWindow = (record: DeploymentRecord): boolean => {
    const finished = finishedMs(record);
    return record.status !== 'in_progress' && finished !== null && finished >= from && finished < to;
  };

  const deployments = records.filter((record) => record.kind === 'deploy' && inWindow(record));
  const succeeded = deployments.filter((record) => record.status === 'succeeded');
  const rollbacks = records.filter((record) => record.kind === 'rollback');

  // Classified with every rollback we know of: a deploy on the last day of the window that was
  // rolled back the next morning still failed.
  const rollbacksOf = (deployment: DeploymentRecord) =>
    rollbacks.filter((rollback) => rollback.rollback?.from === deployment.id);
  const rolledBack = succeeded.filter((deployment) => rollbacksOf(deployment).length > 0);
  const failed = deployments.filter((record) => record.status === 'failed');

  const recoveries: number[] = failed.map(
    (record) => (finishedMs(record) ?? 0) - Date.parse(record.startedAt),
  );
  let unrecoveredFailures = 0;
  for (const deployment of rolledBack) {
    const restoredAt = rollbacksOf(deployment)
      .filter((rollback) => rollback.status === 'succeeded')
      .map((rollback) => finishedMs(rollback) ?? Number.POSITIVE_INFINITY)
      .reduce((earliest, time) => Math.min(earliest, time), Number.POSITIVE_INFINITY);
    if (restoredAt === Number.POSITIVE_INFINITY) unrecoveredFailures += 1;
    else recoveries.push(restoredAt - (finishedMs(deployment) ?? 0));
  }

  const reworks = rollbacks.filter(inWindow).length;
  const changeFailures = failed.length + rolledBack.length;

  return {
    deployments: deployments.length,
    deploymentsPerDay: deployments.length / ((to - from) / DAY_MS),
    changeLeadTime: stats(
      succeeded.map((record) => (finishedMs(record) ?? 0) - Date.parse(record.commitTime)),
    ),
    changeFailRate: deployments.length === 0 ? null : changeFailures / deployments.length,
    failedDeploymentRecoveryTime: stats(recoveries),
    unrecoveredFailures,
    reworkRate: deployments.length + reworks === 0 ? null : reworks / (deployments.length + reworks),
  };
}
