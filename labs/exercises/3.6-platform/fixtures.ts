/**
 * Provided test helpers (not an exercise); don't change it.
 *
 * Builders for deployment records, so a test only spells out the fields it is about. Defaults:
 * service `saas-api` in `production`, status succeeded, six minutes per deploy, commits two hours
 * before the deploy starts, schema version 1, and an image digest derived from the record ID (or
 * from `image`, to give two records the same image).
 */
import { createHash } from 'node:crypto';
import type { DeploymentRecord } from './records.ts';

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

const hash = (algorithm: 'sha1' | 'sha256', text: string) => createHash(algorithm).update(text).digest('hex');

/** Adds milliseconds to an ISO timestamp. */
export const plus = (iso: string, ms: number): string => new Date(Date.parse(iso) + ms).toISOString();

/** A realistic digest for an image label. */
export const digestOf = (image: string): string => `sha256:${hash('sha256', `image ${image}`)}`;

export interface DeployFields {
  readonly startedAt: string;
  readonly status?: DeploymentRecord['status'];
  /** Default: six minutes after startedAt, or null while in progress. */
  readonly finishedAt?: string | null;
  /** Default: two hours before startedAt. */
  readonly commitTime?: string;
  readonly schemaVersion?: number;
  /** Label for the image digest. Default: the record ID. */
  readonly image?: string;
}

function base(id: string, fields: DeployFields, image: string): DeploymentRecord {
  const status = fields.status ?? 'succeeded';
  return {
    id,
    service: 'saas-api',
    environment: 'production',
    kind: 'deploy',
    status,
    imageDigest: digestOf(image),
    commitSha: hash('sha1', `commit ${image}`),
    commitTime: fields.commitTime ?? plus(fields.startedAt, -2 * HOUR),
    schemaVersion: fields.schemaVersion ?? 1,
    taskDefinitionArn: `arn:aws:ecs:eu-west-1:123456789012:task-definition/saas-api:${id.split('-')[0] ?? '1'}`,
    actor: 'octocat',
    startedAt: fields.startedAt,
    finishedAt:
      fields.finishedAt !== undefined
        ? fields.finishedAt
        : status === 'in_progress'
          ? null
          : plus(fields.startedAt, 6 * MINUTE),
    rollback: null,
    reason: status === 'failed' ? 'deployment circuit breaker: tasks failed health checks' : null,
    workflowRunUrl: `https://github.com/octo-org/saas-platform/actions/runs/${id.replace('-', '/attempts/')}`,
  };
}

/** A deploy record. */
export function deployRecord(id: string, fields: DeployFields): DeploymentRecord {
  return base(id, fields, fields.image ?? id);
}

export interface RollbackFields {
  /** The release that was live. */
  readonly from: DeploymentRecord;
  /** The earlier release to redeploy; the rollback carries its image, commit and schema version. */
  readonly to: DeploymentRecord;
  readonly startedAt: string;
  readonly status?: DeploymentRecord['status'];
  readonly finishedAt?: string | null;
}

/** A rollback record that redeploys `to` in place of `from`. */
export function rollbackRecord(id: string, fields: RollbackFields): DeploymentRecord {
  const record = base(id, fields, 'unused');
  return {
    ...record,
    kind: 'rollback',
    imageDigest: fields.to.imageDigest,
    commitSha: fields.to.commitSha,
    commitTime: fields.to.commitTime,
    schemaVersion: fields.to.schemaVersion,
    taskDefinitionArn: fields.to.taskDefinitionArn,
    rollback: { from: fields.from.id, to: fields.to.id },
    reason: `rollback of ${fields.from.id}: 5xx alarm`,
  };
}
