/** Reference solution for lab 3.6, exercise 2. */
import type { DeploymentRecord } from '../../exercises/3.6-platform/records.ts';

export interface DatabaseState {
  readonly schemaVersion: number;
  readonly lastContractVersion: number | null;
}

export interface RollbackInput {
  readonly history: readonly DeploymentRecord[];
  readonly database: DatabaseState;
  readonly availableDigests: ReadonlySet<string>;
  readonly requestedId?: string | undefined;
}

export type RefusalReason =
  | 'deployment-in-progress'
  | 'no-current-release'
  | 'not-found'
  | 'not-a-release'
  | 'not-successful'
  | 'already-current'
  | 'rolled-back'
  | 'same-image'
  | 'schema-incompatible'
  | 'schema-not-applied'
  | 'image-missing'
  | 'no-candidate';

export interface Skipped {
  readonly id: string;
  readonly reason: RefusalReason;
}

export type RollbackDecision =
  | {
      readonly ok: true;
      readonly target: DeploymentRecord;
      readonly currentReleaseId: string;
      readonly skipped: readonly Skipped[];
    }
  | {
      readonly ok: false;
      readonly reason: RefusalReason;
      readonly message: string;
      readonly skipped: readonly Skipped[];
    };

type CheckReason = Exclude<
  RefusalReason,
  'deployment-in-progress' | 'no-current-release' | 'not-found' | 'not-a-release' | 'no-candidate'
>;

const EXPLANATIONS: Readonly<Record<CheckReason, string>> = {
  'not-successful': 'it never finished successfully',
  'already-current': 'it is the release serving now',
  'rolled-back': 'it was rolled back before',
  'same-image': 'it runs the same image as the current release, so nothing would change',
  'schema-incompatible': 'a contract migration since it was built removed something its code needs',
  'schema-not-applied':
    'its migrations are not in the database (was the database restored from an older backup?)',
  'image-missing': 'its image is no longer in ECR (check the lifecycle policy)',
};

const finished = (record: DeploymentRecord): number =>
  record.finishedAt === null ? Number.NEGATIVE_INFINITY : Date.parse(record.finishedAt);

const refuse = (
  reason: RefusalReason,
  message: string,
  skipped: readonly Skipped[] = [],
): RollbackDecision => ({
  ok: false,
  reason,
  message,
  skipped,
});

export function chooseRollbackTarget(input: RollbackInput): RollbackDecision {
  const { history, database, availableDigests } = input;

  const running = history.find((record) => record.status === 'in_progress');
  if (running !== undefined) {
    return refuse(
      'deployment-in-progress',
      `${running.kind} ${running.id} is still in progress; wait for it to finish.`,
    );
  }

  // "Current" is whatever served last: a deploy, or a rollback that redeployed an older release.
  const current = history
    .filter((record) => record.status === 'succeeded')
    .reduce<DeploymentRecord | undefined>(
      (latest, record) => (latest === undefined || finished(record) > finished(latest) ? record : latest),
      undefined,
    );
  if (current === undefined)
    return refuse('no-current-release', 'No deployment has succeeded yet, so there is nothing to roll back.');

  const currentReleaseId = current.rollback?.to ?? current.id;
  const currentRelease = history.find((record) => record.id === currentReleaseId) ?? current;
  const rolledBack = new Set(
    history.flatMap((record) => (record.rollback === null ? [] : [record.rollback.from])),
  );

  // The checks in the documented order; the first failure is the reason.
  const problemWith = (release: DeploymentRecord): CheckReason | null => {
    if (release.status !== 'succeeded') return 'not-successful';
    if (release.id === currentReleaseId) return 'already-current';
    if (rolledBack.has(release.id)) return 'rolled-back';
    if (release.imageDigest === current.imageDigest) return 'same-image';
    if (database.lastContractVersion !== null && release.schemaVersion < database.lastContractVersion) {
      return 'schema-incompatible';
    }
    if (release.schemaVersion > database.schemaVersion) return 'schema-not-applied';
    if (!availableDigests.has(release.imageDigest)) return 'image-missing';
    return null;
  };

  if (input.requestedId !== undefined) {
    const requested = history.find((record) => record.id === input.requestedId);
    if (requested === undefined)
      return refuse('not-found', `There is no deployment ${input.requestedId} in the history.`);
    if (requested.kind === 'rollback') {
      const restored = requested.rollback?.to ?? '?';
      return refuse(
        'not-a-release',
        `${requested.id} is a rollback; target the release it redeployed (${restored}).`,
      );
    }
    const problem = problemWith(requested);
    if (problem !== null)
      return refuse(problem, `Can't roll back to ${requested.id}: ${EXPLANATIONS[problem]}.`);
    return { ok: true, target: requested, currentReleaseId, skipped: [] };
  }

  const candidates = history
    .filter((record) => record.kind === 'deploy' && finished(record) < finished(currentRelease))
    .sort((a, b) => finished(b) - finished(a));
  const skipped: Skipped[] = [];
  for (const candidate of candidates) {
    const problem = problemWith(candidate);
    if (problem === null) return { ok: true, target: candidate, currentReleaseId, skipped };
    skipped.push({ id: candidate.id, reason: problem });
  }
  const tried = skipped.map(({ id, reason }) => `${id} (${reason})`).join(', ');
  return refuse(
    'no-candidate',
    `No release before ${currentReleaseId} can be redeployed safely${tried === '' ? '' : `: ${tried}`}. Roll forward with a fix.`,
    skipped,
  );
}
