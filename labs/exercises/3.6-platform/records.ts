/**
 * Provided code (not an exercise): the deployment record from the platform spec
 * (curriculum/phase-3/platform-spec/SPEC.md, "Deployment records"). The deploy and rollback
 * workflows write one per run; `deployctl` reads them back from DynamoDB, which is a trust
 * boundary, so it validates them with this schema. Both exercises take these records as input.
 * Don't change it.
 */
import { z } from 'zod';

const timestamp = z.iso.datetime();

export const deploymentRecordSchema = z
  .object({
    /** `<run id>-<run attempt>` of the GitHub Actions run, so a retried write is idempotent. */
    id: z.string().regex(/^[1-9][0-9]*-[1-9][0-9]*$/),
    service: z.string().min(1),
    environment: z.string().min(1),
    kind: z.enum(['deploy', 'rollback']),
    status: z.enum(['in_progress', 'succeeded', 'failed']),
    imageDigest: z.string().regex(/^sha256:[a-f0-9]{64}$/),
    commitSha: z.string().regex(/^[a-f0-9]{40}$/),
    /** Committer time of `commitSha`, the start of the change lead time. */
    commitTime: timestamp,
    /** The newest migration in this release; the code expects the schema at least this far. */
    schemaVersion: z.number().int().nonnegative(),
    /** null for the EC2 deploys of 3.4. */
    taskDefinitionArn: z.string().nullable(),
    /** GitHub login that triggered the run. */
    actor: z.string().min(1),
    startedAt: timestamp,
    finishedAt: timestamp.nullable(),
    /** Rollbacks only: the release that was live (`from`) and the earlier release redeployed (`to`). */
    rollback: z.object({ from: z.string(), to: z.string() }).nullable(),
    /** Why a deploy failed or a rollback happened. */
    reason: z.string().nullable(),
    workflowRunUrl: z.url(),
  })
  .refine((record) => (record.status === 'in_progress') === (record.finishedAt === null), {
    error: 'finishedAt is null exactly while the deployment is in progress',
  })
  .refine((record) => (record.kind === 'rollback') === (record.rollback !== null), {
    error: 'rollback is set exactly on rollback records',
  });

export type DeploymentRecord = Readonly<z.infer<typeof deploymentRecordSchema>>;
