import { describe, expect, it } from 'vitest';
import { doraMetrics, type DoraWindow } from '#impl/3.6-platform/dora.ts';
import { deployRecord, HOUR, MINUTE, plus, rollbackRecord } from './fixtures.ts';
import { type DeploymentRecord, deploymentRecordSchema } from './records.ts';

const WEEK: DoraWindow = { from: '2030-01-01T00:00:00.000Z', to: '2030-01-08T00:00:00.000Z' };
const MONTH: DoraWindow = { from: '2030-01-01T00:00:00.000Z', to: '2030-01-31T00:00:00.000Z' };

/** A succeeded deploy that finished at `finishedAt`, `lead` after its commit. */
function shipped(id: string, finishedAt: string, lead: number): DeploymentRecord {
  return deployRecord(id, {
    startedAt: plus(finishedAt, -6 * MINUTE),
    finishedAt,
    commitTime: plus(finishedAt, -lead),
  });
}

/** True when doraMetrics throws a RangeError. Other errors (like "Not implemented yet") propagate. */
function rejectsWindow(window: DoraWindow): boolean {
  try {
    doraMetrics([], window);
  } catch (error) {
    if (error instanceof RangeError) return true;
    throw error;
  }
  return false;
}

describe('1. DORA metrics', () => {
  it('counts deployments that finished in [from, to) and their lead times', () => {
    const records = [
      shipped('1001-1', '2029-12-31T23:59:00.000Z', 5 * HOUR), // before the window
      shipped('1002-1', '2030-01-01T00:00:00.000Z', 2 * HOUR), // exactly at `from`: included
      shipped('1003-1', '2030-01-02T10:00:00.000Z', 10 * HOUR),
      shipped('1004-1', '2030-01-03T10:00:00.000Z', 1 * HOUR),
      shipped('1005-1', '2030-01-04T10:00:00.000Z', 4 * HOUR),
      shipped('1006-1', '2030-01-05T10:00:00.000Z', 3 * HOUR),
      shipped('1007-1', '2030-01-08T00:00:00.000Z', 9 * HOUR), // exactly at `to`: excluded
    ];
    const metrics = doraMetrics(records, WEEK);
    expect(metrics.deployments).toBe(5);
    expect(metrics.deploymentsPerDay).toBeCloseTo(5 / 7, 10);
    // Lead times 1, 2, 3, 4, 10 hours: median at rank 3, p90 at rank 5.
    expect(metrics.changeLeadTime).toEqual({ medianMs: 3 * HOUR, p90Ms: 10 * HOUR });
    expect(metrics.changeFailRate).toBe(0);
    expect(metrics.failedDeploymentRecoveryTime).toBeNull();
    expect(metrics.reworkRate).toBe(0);
  });

  it('uses the nearest rank, never an interpolated value', () => {
    const records = [1, 2, 3, 4].map((hours, index) =>
      shipped(`${2001 + index}-1`, `2030-01-0${index + 2}T12:00:00.000Z`, hours * HOUR),
    );
    expect(doraMetrics(records, WEEK).changeLeadTime).toEqual({ medianMs: 2 * HOUR, p90Ms: 4 * HOUR });
  });

  describe('failures, recovery and rework', () => {
    const d1 = deployRecord('3001-1', { startedAt: '2030-01-02T09:00:00.000Z' });
    const d2 = deployRecord('3002-1', {
      startedAt: '2030-01-05T10:00:00.000Z',
      finishedAt: '2030-01-05T10:20:00.000Z',
      status: 'failed',
    });
    const d3 = deployRecord('3003-1', { startedAt: '2030-01-10T12:00:00.000Z' }); // finishes 12:06
    const rb1 = rollbackRecord('3004-1', { from: d3, to: d1, startedAt: '2030-01-10T12:30:00.000Z' }); // 12:36
    const d4 = deployRecord('3005-1', { startedAt: '2030-01-15T13:54:00.000Z' }); // finishes 14:00
    const rb2 = rollbackRecord('3006-1', {
      from: d4,
      to: d3,
      startedAt: '2030-01-15T14:50:00.000Z',
      status: 'failed',
    });
    const rb3 = rollbackRecord('3007-1', { from: d4, to: d1, startedAt: '2030-01-15T15:34:00.000Z' }); // 15:40
    const d5 = deployRecord('3008-1', { startedAt: '2030-01-20T09:00:00.000Z' });
    const rb4 = rollbackRecord('3009-1', {
      from: d5,
      to: d1,
      startedAt: '2030-01-20T10:00:00.000Z',
      status: 'in_progress',
    });
    const d6 = deployRecord('3010-1', { startedAt: '2030-01-25T09:00:00.000Z' });
    const d7 = deployRecord('3011-1', { startedAt: '2030-01-30T23:00:00.000Z' }); // finishes 23:06
    const rb5 = rollbackRecord('3012-1', { from: d7, to: d6, startedAt: '2030-01-31T00:54:00.000Z' }); // after the window
    const history = [d1, d2, d3, rb1, d4, rb2, rb3, d5, rb4, d6, d7, rb5];

    it('counts failed and rolled-back deployments as change failures', () => {
      const metrics = doraMetrics(history, MONTH);
      expect(metrics.deployments).toBe(7);
      // d2 failed; d3, d4, d5 and d7 were rolled back (d7 only after the window ended).
      expect(metrics.changeFailRate).toBeCloseTo(5 / 7, 10);
    });

    it('measures recovery from the failure to the earliest succeeded rollback', () => {
      const metrics = doraMetrics(history, MONTH);
      // d2: 20 min (its own run); d3: 30 min; d4: 100 min (rb2 failed, rb3 worked); d7: 114 min.
      expect(metrics.failedDeploymentRecoveryTime).toEqual({ medianMs: 30 * MINUTE, p90Ms: 114 * MINUTE });
      // d5's rollback is still running.
      expect(metrics.unrecoveredFailures).toBe(1);
    });

    it('counts finished rollbacks in the window as rework, not as deployments', () => {
      const metrics = doraMetrics(history, MONTH);
      // rb1, rb2 and rb3 finished in the window; rb4 is in progress and rb5 is after it.
      expect(metrics.reworkRate).toBeCloseTo(3 / 10, 10);
    });

    it('measures lead time over succeeded deployments only', () => {
      // Every succeeded deploy here finished 2 h 6 min after its commit; failed d2 doesn't count.
      expect(doraMetrics(history, MONTH).changeLeadTime).toEqual({
        medianMs: 126 * MINUTE,
        p90Ms: 126 * MINUTE,
      });
    });
  });

  it('ignores records that are still in progress', () => {
    const running = deployRecord('4001-1', { startedAt: '2030-01-03T09:00:00.000Z', status: 'in_progress' });
    const done = deployRecord('4002-1', { startedAt: '2030-01-02T09:00:00.000Z' });
    expect(doraMetrics([running, done], WEEK).deployments).toBe(1);
  });

  it('handles a window with only failed deployments', () => {
    const failed = deployRecord('5001-1', { startedAt: '2030-01-03T09:00:00.000Z', status: 'failed' });
    const metrics = doraMetrics([failed], WEEK);
    expect(metrics).toMatchObject({
      deployments: 1,
      changeLeadTime: null,
      changeFailRate: 1,
      unrecoveredFailures: 0,
    });
    expect(metrics.failedDeploymentRecoveryTime).toEqual({ medianMs: 6 * MINUTE, p90Ms: 6 * MINUTE });
  });

  it('returns zeros and nulls for an empty window', () => {
    expect(doraMetrics([], WEEK)).toEqual({
      deployments: 0,
      deploymentsPerDay: 0,
      changeLeadTime: null,
      changeFailRate: null,
      failedDeploymentRecoveryTime: null,
      unrecoveredFailures: 0,
      reworkRate: null,
    });
  });

  it.each([
    ['an empty window', { from: WEEK.from, to: WEEK.from }],
    ['a reversed window', { from: WEEK.to, to: WEEK.from }],
    ['an invalid timestamp', { from: 'last monday', to: WEEK.to }],
  ])('rejects %s', (_label, window) => {
    expect(rejectsWindow(window)).toBe(true);
  });

  it('builds fixtures that match the record schema (provided code)', () => {
    const deploy = deployRecord('6001-1', { startedAt: '2030-01-03T09:00:00.000Z' });
    const rollback = rollbackRecord('6002-1', {
      from: deploy,
      to: deploy,
      startedAt: '2030-01-03T10:00:00.000Z',
    });
    const running = deployRecord('6003-1', { startedAt: '2030-01-03T11:00:00.000Z', status: 'in_progress' });
    for (const record of [deploy, rollback, running])
      expect(deploymentRecordSchema.parse(record)).toEqual(record);
  });
});
