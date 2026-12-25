import { describe, expect, it } from 'vitest';
import {
  chooseRollbackTarget,
  type DatabaseState,
  type RollbackDecision,
  type RollbackInput,
} from '#impl/3.6-platform/rollback-target.ts';
import { deployRecord, rollbackRecord } from './fixtures.ts';
import type { DeploymentRecord } from './records.ts';

const day = (n: number) => `2030-01-${String(n).padStart(2, '0')}T09:00:00.000Z`;
const release = (id: string, n: number, fields: Partial<Parameters<typeof deployRecord>[1]> = {}) =>
  deployRecord(id, { startedAt: day(n), ...fields });

const r1 = release('101-1', 1, { schemaVersion: 10 });
const r2 = release('102-1', 2, { schemaVersion: 11 });
const r3 = release('103-1', 3, { schemaVersion: 11 });
const r4 = release('104-1', 4, { schemaVersion: 12 });

const DB: DatabaseState = { schemaVersion: 12, lastContractVersion: null };

function decide(history: readonly DeploymentRecord[], extra: Partial<RollbackInput> = {}): RollbackDecision {
  return chooseRollbackTarget({
    history,
    database: DB,
    availableDigests: new Set(history.map((record) => record.imageDigest)),
    ...extra,
  });
}

/** The chosen target's ID, or the refusal reason in brackets. */
function outcome(decision: RollbackDecision): string {
  return decision.ok ? decision.target.id : `[${decision.reason}]`;
}

describe('2. rollback target', () => {
  describe('automatic choice', () => {
    it('picks the release before the current one', () => {
      const decision = decide([r1, r2, r3, r4]);
      expect(decision).toEqual({ ok: true, target: r3, currentReleaseId: r4.id, skipped: [] });
    });

    it('works whatever order the history comes in', () => {
      expect(outcome(decide([r4, r2, r1, r3]))).toBe(r3.id);
    });

    it('treats the last succeeded record as current, so a failed deploy changes nothing', () => {
      const failed = release('105-1', 5, { status: 'failed' });
      const decision = decide([r1, r2, r3, r4, failed]);
      expect(decision.ok && decision.currentReleaseId).toBe(r4.id);
      expect(outcome(decision)).toBe(r3.id);
    });

    it('starts from the release a rollback redeployed', () => {
      const back = rollbackRecord('105-1', { from: r4, to: r3, startedAt: day(5) });
      const decision = decide([r1, r2, r3, r4, back]);
      expect(decision.ok && decision.currentReleaseId).toBe(r3.id);
      expect(outcome(decision)).toBe(r2.id);
    });

    it('skips releases that were rolled back before', () => {
      const back = rollbackRecord('104-1', { from: r3, to: r2, startedAt: day(4) });
      const r5 = release('105-1', 5, { schemaVersion: 12 });
      const decision = decide([r1, r2, r3, back, r5]);
      expect(decision).toMatchObject({
        ok: true,
        target: r2,
        skipped: [{ id: r3.id, reason: 'rolled-back' }],
      });
    });

    it('skips failed releases', () => {
      const failed = release('103-1', 3, { status: 'failed' });
      const decision = decide([r1, r2, failed, r4]);
      expect(decision).toMatchObject({
        ok: true,
        target: r2,
        skipped: [{ id: failed.id, reason: 'not-successful' }],
      });
    });

    it('skips a release that runs the same image as the current one', () => {
      const sameImage = release('103-1', 3, { image: 'build-77', schemaVersion: 11 });
      const current = release('104-1', 4, { image: 'build-77', schemaVersion: 12 });
      const decision = decide([r1, r2, sameImage, current]);
      expect(decision).toMatchObject({ target: r2, skipped: [{ id: sameImage.id, reason: 'same-image' }] });
    });

    it('skips releases whose image the lifecycle policy expired', () => {
      const decision = decide([r1, r2, r3, r4], {
        availableDigests: new Set([r1, r2, r4].map((r) => r.imageDigest)),
      });
      expect(decision).toMatchObject({
        ok: true,
        target: r2,
        skipped: [{ id: r3.id, reason: 'image-missing' }],
      });
    });

    it('refuses releases older than the last contract migration', () => {
      // Migration 11 dropped a column that r1's code (built at version 10) still reads.
      const decision = decide([r1, r2, r3, r4], {
        database: { schemaVersion: 12, lastContractVersion: 11 },
        availableDigests: new Set([r1, r2, r4].map((r) => r.imageDigest)),
      });
      expect(decision).toMatchObject({
        ok: true,
        target: r2,
        skipped: [{ id: r3.id, reason: 'image-missing' }],
      });

      const onlyOld = decide([r1, r4], { database: { schemaVersion: 12, lastContractVersion: 11 } });
      expect(onlyOld).toMatchObject({
        ok: false,
        reason: 'no-candidate',
        skipped: [{ id: r1.id, reason: 'schema-incompatible' }],
      });
    });

    it('refuses releases whose migrations the database no longer has', () => {
      // The database was restored from a backup taken at version 10.
      const decision = decide([r1, r2, r3, r4], {
        database: { schemaVersion: 10, lastContractVersion: null },
      });
      expect(decision).toMatchObject({
        ok: true,
        target: r1,
        skipped: [
          { id: r3.id, reason: 'schema-not-applied' },
          { id: r2.id, reason: 'schema-not-applied' },
        ],
      });
    });

    it('reports every release it tried when none is safe, with a message', () => {
      const decision = decide([r1, r2, r3, r4], { availableDigests: new Set([r4.imageDigest]) });
      expect(decision).toMatchObject({
        ok: false,
        reason: 'no-candidate',
        skipped: [
          { id: r3.id, reason: 'image-missing' },
          { id: r2.id, reason: 'image-missing' },
          { id: r1.id, reason: 'image-missing' },
        ],
      });
      expect(decision.ok ? '' : decision.message).toMatch(/\S/);
    });

    it('has nothing to offer for the first release', () => {
      expect(decide([r1])).toMatchObject({ ok: false, reason: 'no-candidate', skipped: [] });
    });
  });

  describe('requested target', () => {
    const history = [r1, r2, r3, r4];
    const requested = (id: string, extra: Partial<RollbackInput> = {}) =>
      decide(history, { requestedId: id, ...extra });

    it('accepts a valid earlier release', () => {
      expect(requested(r2.id)).toEqual({ ok: true, target: r2, currentReleaseId: r4.id, skipped: [] });
    });

    it('accepts a newer release that was never rolled back (rolling forward again)', () => {
      const back = rollbackRecord('105-1', { from: r4, to: r2, startedAt: day(5) });
      // r3 was replaced by r4, not rolled back, so it may come back.
      expect(outcome(decide([...history, back], { requestedId: r3.id }))).toBe(r3.id);
      expect(outcome(decide([...history, back], { requestedId: r4.id }))).toBe('[rolled-back]');
    });

    it.each<[string, string, Partial<RollbackInput>]>([
      ['999-1', '[not-found]', {}],
      [r4.id, '[already-current]', {}],
      [r1.id, '[schema-incompatible]', { database: { schemaVersion: 12, lastContractVersion: 11 } }],
      [r3.id, '[schema-not-applied]', { database: { schemaVersion: 10, lastContractVersion: null } }],
      [r2.id, '[image-missing]', { availableDigests: new Set([r4.imageDigest]) }],
    ])('refuses %s with %s', (id, expected, extra) => {
      const decision = requested(id, extra);
      expect(outcome(decision)).toBe(expected);
      expect(decision.ok ? '' : decision.message).toContain(id);
    });

    it('refuses a failed or rolled-back release', () => {
      const failed = release('105-1', 5, { status: 'failed' });
      const back = rollbackRecord('106-1', { from: r4, to: r3, startedAt: day(6) });
      const withBoth = [...history, failed, back];
      expect(outcome(decide(withBoth, { requestedId: failed.id }))).toBe('[not-successful]');
      expect(outcome(decide(withBoth, { requestedId: r4.id }))).toBe('[rolled-back]');
    });

    it('refuses a rollback record and points at the release it redeployed', () => {
      const back = rollbackRecord('105-1', { from: r4, to: r3, startedAt: day(5) });
      const decision = decide([...history, back], { requestedId: back.id });
      expect(outcome(decision)).toBe('[not-a-release]');
      expect(decision.ok ? '' : decision.message).toContain(r3.id);
    });

    it('checks in the documented order', () => {
      // r4 is current, rolled back to r3 and would also be "same image"; already-current wins
      // over everything after it, and not-successful wins over already-current.
      const sameImage = release('105-1', 5, { image: r3.id, status: 'failed' });
      expect(outcome(decide([...history, sameImage], { requestedId: sameImage.id }))).toBe(
        '[not-successful]',
      );
      expect(
        outcome(
          decide(history, { requestedId: r4.id, database: { schemaVersion: 1, lastContractVersion: 99 } }),
        ),
      ).toBe('[already-current]');
    });
  });

  describe('refusals before choosing', () => {
    it('refuses while a deployment is in progress, even with a requested target', () => {
      const running = release('105-1', 5, { status: 'in_progress' });
      expect(outcome(decide([r1, r2, r3, r4, running]))).toBe('[deployment-in-progress]');
      expect(outcome(decide([r1, r2, r3, r4, running], { requestedId: r2.id }))).toBe(
        '[deployment-in-progress]',
      );
    });

    it('refuses when nothing ever succeeded', () => {
      expect(outcome(decide([]))).toBe('[no-current-release]');
      expect(outcome(decide([release('101-1', 1, { status: 'failed' })]))).toBe('[no-current-release]');
    });
  });

  it('never picks the image the service is already running', () => {
    // Over many histories where images repeat (build-0, build-1, build-2, build-0, ...) and every
    // fourth deploy fails, the target is a succeeded release with a different image.
    for (let size = 2; size <= 9; size += 1) {
      const history = Array.from({ length: size }, (_, i) =>
        release(`${200 + i}-1`, i + 1, {
          image: `build-${String(i % 3)}`,
          status: i % 4 === 3 ? 'failed' : 'succeeded',
        }),
      );
      const current = history.filter((record) => record.status === 'succeeded').at(-1);
      const decision = decide(history);
      if (decision.ok) {
        expect(decision.target.status, `history of ${size}`).toBe('succeeded');
        expect(decision.target.imageDigest, `history of ${size}`).not.toBe(current?.imageDigest);
      } else {
        expect(decision.reason, `history of ${size}`).toBe('no-candidate');
      }
    }
  });
});
