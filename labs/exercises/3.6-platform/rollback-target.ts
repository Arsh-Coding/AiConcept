/**
 * Exercise 2 (checkpoint 3.6): choose what `deployctl rollback` redeploys.
 *
 * A rollback redeploys an earlier immutable image. It never runs migrations backwards, so the
 * database keeps whatever schema the newer releases created. That's why "the previous release"
 * isn't always a safe target: it may have failed, it may already have been rolled back once, its
 * image may have been expired by the ECR lifecycle policy, or a contract migration may have
 * removed a column its code still reads.
 *
 * TODO: `chooseRollbackTarget(input)` for the history of one service and environment (records in
 * any order):
 * 1. If any record is in progress, refuse with 'deployment-in-progress': a rollback must not race
 *    a deploy.
 * 2. The current record is the succeeded record (deploy or rollback) with the latest finishedAt;
 *    none: 'no-current-release'. The current release is that record, or, for a rollback record,
 *    the deploy record it redeployed (`rollback.to`).
 * 3. A deploy record R is a valid target when these checks pass, in this order (the first failure
 *    is its reason):
 *    'not-successful' (R didn't succeed), 'already-current' (R is the current release),
 *    'rolled-back' (some rollback record names R in `rollback.from`), 'same-image' (R has the
 *    current record's image digest), 'schema-incompatible' (a contract migration was applied after
 *    R was built: R.schemaVersion < database.lastContractVersion), 'schema-not-applied'
 *    (R.schemaVersion > database.schemaVersion, as after restoring an older backup), and
 *    'image-missing' (R's digest isn't in `availableDigests`).
 * 4. With `requestedId`: 'not-found' if no record has that ID, 'not-a-release' if it's a rollback
 *    record (target the release it redeployed instead), otherwise the checks above. The target
 *    may be newer than the current release (rolling forward again is allowed). `skipped` is empty.
 * 5. Without it: try the deploy records that finished before the current release, newest first.
 *    The first valid one is the target; every one tried before it goes into `skipped` with its
 *    reason. If none is valid: 'no-candidate', with all of them in `skipped`.
 * A refusal's `message` says what was refused and why, in words a person on call can act on.
 *
 * Docs: https://docs.aws.amazon.com/AmazonECR/latest/userguide/LifecyclePolicies.html,
 * https://docs.aws.amazon.com/AmazonECS/latest/developerguide/deployment-circuit-breaker.html
 */
import { todo } from '../../todo.ts';
import type { DeploymentRecord } from './records.ts';

export interface DatabaseState {
  /** The newest migration applied to the database. */
  readonly schemaVersion: number;
  /** The newest applied migration that removed or renamed something (contract step), if any. */
  readonly lastContractVersion: number | null;
}

export interface RollbackInput {
  readonly history: readonly DeploymentRecord[];
  readonly database: DatabaseState;
  /** Digests still stored in ECR. */
  readonly availableDigests: ReadonlySet<string>;
  /** `deployctl rollback --to <id>`; omitted to pick the previous valid release. */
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

export function chooseRollbackTarget(input: RollbackInput): RollbackDecision {
  return todo('3.6', 'chooseRollbackTarget', input);
}
