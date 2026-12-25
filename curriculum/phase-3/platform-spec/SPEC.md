# Deployment Platform: specification

Project 5 is the platform that builds, scans, deploys, records and rolls back the SaaS app from Phases 1 and 2. It lives in its own repository, `projects/deploy-platform`: Terraform under `infra/`, reusable GitHub Actions workflows under `.github/workflows/`, and the `deployctl` command under `cli/`. This spec is the contract for your tests and drills. It defines **behavior**: module boundaries, table keys and the code inside `deployctl` are yours to design and record in ADRs. A few criteria change the SaaS app (3.1 and 3.5); those tests go in the SaaS repository.

Sections are tagged with the checkpoint that introduces them. You write the tests from the Given/When/Then criteria, as since 1.9. Criteria about real AWS behavior (a drill, a denied role, a rejected upload) are proven by a recorded run linked from `docs/runbook.md` instead of a unit test.

## Contents

- [Conventions](#conventions)
- [Configuration](#configuration)
- [Reusable workflows](#reusable-workflows)
- [Deployment records](#deployment-records)
- [deployctl commands](#deployctl-commands)
- [3.1 Network, IAM and storage](#31-network-iam-and-storage)
- [3.2 Infrastructure as code](#32-infrastructure-as-code)
- [3.3 CI and OIDC](#33-ci-and-oidc)
- [3.4 Image pipeline](#34-image-pipeline)
- [3.5 ECS deployment](#35-ecs-deployment)
- [3.6 Deployment platform](#36-deployment-platform)
- [Security requirements](#security-requirements)

## Conventions

The [SaaS conventions](../../phase-1/saas-spec/SPEC.md#conventions) apply to the SaaS app and to `deployctl` (JSON with `camelCase`, ISO 8601 UTC timestamps with milliseconds, time from an injected clock, Zod at every trust boundary). Differences and additions:

- **Deployment IDs** are `<run_id>-<run_attempt>` of the GitHub Actions run that performs the deploy or rollback (for example `14093361234-1`), not UUIDs. The ID is known before anything is written and stays the same when a step retries, which makes writes idempotent.
- **One Region and one environment.** Everything runs in `AWS_REGION`, in the environment `production`. Resource names start with the project and environment (`saas-production-api`), and the AWS provider's `default_tags` give every resource `Project`, `Environment` and `ManagedBy = terraform`.
- **Images by digest.** After the build, an image is always passed as `<repository URI>@sha256:<64 hex>`. Tags are full 40-character commit SHAs and never move.
- **Pinned code.** Every `uses:` is pinned to a full commit SHA with the version in a comment, including the platform's reusable workflows when the SaaS repo calls them.
- **No long-lived AWS keys.** GitHub uses OIDC roles; EC2 and ECS use instance, execution and task roles; you use IAM Identity Center profiles.
- **`deployctl` output and exit codes.** Human-readable text by default, one JSON document with `--json`. Exit codes: `0` success, `1` the check or operation failed, `2` usage or input error (bad flags, invalid file), `3` refused on purpose (an unsafe rollback, a missing confirmation, a held lock).

## Configuration

### SaaS app additions

Added to the [SaaS configuration](../../phase-1/saas-spec/SPEC.md#configuration) and validated the same way.

| Variable                | From | Purpose                                                                                  | Local value (`.env.example`)                |
| ----------------------- | ---- | ---------------------------------------------------------------------------------------- | ------------------------------------------- |
| `AWS_REGION`            | 3.1  | Region for the AWS SDK (S3)                                                              | your Region                                 |
| `LOGO_BUCKET`           | 3.1  | Private S3 bucket for org logos                                                          | a dev bucket name; tests use a fake storage |
| `LOGO_URL_TTL_SECONDS`  | 3.1  | Lifetime of the presigned logo URLs in org responses, 60–900, default `900`              | `900`                                       |
| `KEEP_ALIVE_TIMEOUT_MS` | 3.5  | `server.keepAliveTimeout`; must exceed the load balancer's idle timeout, default `65000` | `65000`                                     |
| `HEADERS_TIMEOUT_MS`    | 3.5  | `server.headersTimeout`, default `60000`; at most Node's `requestTimeout` (300000)       | `60000`                                     |

On ECS (3.5), `HOST` is `0.0.0.0` because the ALB connects to the task's own address, and `TRUST_PROXY` is the VPC's CIDR, the only place ALB connections come from. On the 3.4 host, the container's port is published on `127.0.0.1` only, so Nginx remains the only client.

### Platform (`deployctl` and workflows)

| Variable               | From | Purpose                                                                           | Local value                           |
| ---------------------- | ---- | --------------------------------------------------------------------------------- | ------------------------------------- |
| `AWS_REGION`           | 3.2  | Region for Terraform and every `deployctl` call                                   | your Region                           |
| `BACKUP_BUCKET`        | 3.1  | S3 bucket for the nightly `pg_dump` files, read by the backup job on the host     | not used locally                      |
| `AWS_PROFILE`          | 3.2  | Your IAM Identity Center profile for local runs; workflows use OIDC roles instead | the profile from `aws configure sso`  |
| `ECR_REPOSITORY`       | 3.4  | Repository name for the SaaS image                                                | `saas`                                |
| `ECS_CLUSTER`          | 3.5  | Cluster that `deployctl status` reads                                             | `saas-production`                     |
| `DEPLOY_SERVICE`       | 3.6  | Default `--service` for `deployctl`                                               | `saas-api`                            |
| `DEPLOY_ENVIRONMENT`   | 3.6  | Default `--environment`                                                           | `production`                          |
| `DEPLOY_HISTORY_TABLE` | 3.6  | DynamoDB table with the deployment records                                        | `deploy-platform-production-history`  |
| `GITHUB_REPOSITORY`    | 3.6  | `owner/repo` whose `rollback.yml` `deployctl rollback` dispatches                 | `<you>/saas-platform`                 |
| `GITHUB_TOKEN`         | 3.6  | Fine-grained token with Actions write on that repository only, for the dispatch   | from `gh auth token`; never committed |

Workflows read account-specific values (account ID, role ARNs, cluster names) from GitHub repository or environment **variables**, not secrets: none of them is secret, and variables show up in logs where you need them.

## Reusable workflows

All live in the platform repository and run on `workflow_call`. None takes secrets: AWS access comes from the role named in `role-to-assume`, so the caller job must grant `id-token: write` and `contents: read`, and each job inside reduces its own `permissions` to what it uses.

| Workflow          | From | Inputs (type, default)                                                                                                                                                                                                                                                                                                                                                          | Outputs                                                                              |
| ----------------- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `terraform.yml`   | 3.2  | `working-directory` (string, `infra/envs/production`), `mode` (string: `check`, `plan` or `apply`), `aws-region` (string), `role-to-assume` (string, empty for `check`), `terraform-version` (string)                                                                                                                                                                           | `has-changes` (string `true`/`false`)                                                |
| `node-ci.yml`     | 3.3  | `node-version-file` (string, `.node-version`), `working-directory` (string, `.`), `needs-docker` (boolean, `true`)                                                                                                                                                                                                                                                              | none                                                                                 |
| `build-image.yml` | 3.4  | `ecr-repository` (string), `aws-region` (string), `role-to-assume` (string, the `image-publisher` role), `context` (string, `.`), `dockerfile` (string, `Dockerfile`), `trivy-version` (string), `trivy-sha256` (string), `fail-on` (string, `HIGH,CRITICAL`), `ignore-unfixed` (boolean, `false`), `ignore-file` (string, `.trivyignore.yaml`)                                 | `image-ref` (`<uri>@sha256:...`), `digest`, `tag` (the commit SHA), `schema-version` |
| `deploy-ec2.yml`  | 3.4  | `image-ref` (string), `commit` (string), `aws-region` (string), `role-to-assume` (string, the `deployer` role), `instance-id` (string), `document-name` (string, `saas-deploy`), `version-url` (string), `timeout-minutes` (number, `10`)                                                                                                                                       | `result` (`deployed`, `rolled-back` or `failed`), `command-id`                       |
| `deploy-ecs.yml`  | 3.5  | `image-ref` (string), `commit` (string), `schema-version` (number), `aws-region` (string), `role-to-assume` (string), `cluster` (string), `services` (string, comma-separated, the API first), `container-name` (string, `app`), `migrate-command` (string, `npm run db:migrate`), `version-url` (string), `history-table` (string, from 3.6), `timeout-minutes` (number, `20`) | `result` (`deployed` or `failed`), `deployment-id` (from 3.6)                        |
| `rollback.yml`    | 3.6  | `to` (string, a deployment ID, or empty for the previous safe release), `reason` (string), `aws-region` (string), `role-to-assume` (string), `cluster` (string), `services` (string), `version-url` (string), `history-table` (string)                                                                                                                                          | `result` (`rolled-back`, `refused` or `failed`), `deployment-id`, `target-id`        |

- **Callers.** The SaaS repository's `deploy.yml` (on push to `main`) calls `node-ci.yml`, then `build-image.yml`, then `deploy-ec2.yml` (3.4) or `deploy-ecs.yml` (from 3.5) with `environment: production` on the deploy job. Its `rollback.yml` runs on `workflow_dispatch` with the inputs `to` and `reason` and calls the platform's `rollback.yml`.
- **Terraform modes.** `check` runs `terraform fmt -check`, `terraform validate` (after `terraform init -backend=false`) and tflint without AWS access, which is all CI does until 3.3 adds the roles. `plan` runs as `terraform-plan` on pull requests and comments the `deployctl plan-report` output. `apply` runs as `terraform-apply` after merge, in the `production` environment.
- **Concurrency.** Every deploy and rollback of one service and environment shares one concurrency group with `cancel-in-progress: false`.
- **Job summaries.** Every workflow writes what it did to `$GITHUB_STEP_SUMMARY`: the plan summary, the gate's findings, the digest, the deployment ID and result.

## Deployment records

One record per deploy or rollback attempt, written to `DEPLOY_HISTORY_TABLE` by the deploy and rollback workflows through `deployctl record`. The lab's [records.ts](../../../labs/exercises/3.6-platform/records.ts) is this schema in Zod, and `deployctl` validates every record it reads with it.

| Field               | Type                                   | Meaning                                                                             |
| ------------------- | -------------------------------------- | ----------------------------------------------------------------------------------- |
| `id`                | string `<run_id>-<run_attempt>`        | The workflow run attempt that performed it                                          |
| `service`           | string                                 | `saas-api`; a record covers the API and the worker deployed together                |
| `environment`       | string                                 | `production`                                                                        |
| `kind`              | `deploy` or `rollback`                 |                                                                                     |
| `status`            | `in_progress`, `succeeded` or `failed` | Changes once, from `in_progress` to a final value                                   |
| `imageDigest`       | `sha256:<64 hex>`                      | What ran (for a rollback, the image it redeployed)                                  |
| `commitSha`         | 40 hex characters                      | The commit the image was built from                                                 |
| `commitTime`        | timestamp                              | Committer time of `commitSha`, the start of the change lead time                    |
| `schemaVersion`     | integer                                | The newest migration in this release; the code needs the schema at least this far   |
| `taskDefinitionArn` | string or `null`                       | The revision deployed; `null` for the EC2 deploys of 3.4                            |
| `actor`             | string                                 | GitHub login that triggered the run                                                 |
| `startedAt`         | timestamp                              |                                                                                     |
| `finishedAt`        | timestamp or `null`                    | `null` exactly while `status` is `in_progress`                                      |
| `rollback`          | `{ "from": id, "to": id }` or `null`   | Rollbacks only: the release that was live, and the earlier deploy record redeployed |
| `reason`            | string or `null`                       | Why a deploy failed, or why a rollback happened                                     |
| `workflowRunUrl`    | URL                                    | The run, for the audit trail                                                        |

- **Idempotent start.** The first write uses a condition that the record doesn't exist yet; when it fails because the record exists, the writer treats the start as done.
- **One finish.** Finishing uses a condition that the status is still `in_progress`, so a record finishes once and finished records never change.
- **The lock.** One lock item per service and environment holds the deployment ID and an `expiresAt`. Taking it is a conditional write that succeeds only when the item is missing or expired; releasing it is a conditional delete by the holder. DynamoDB's TTL deletes expired items only eventually (it can take days), so the condition, not TTL, decides.
- **The database's schema.** One item per service and environment holds `schemaVersion` (the newest migration applied) and `lastContractVersion` (the newest applied migration that dropped or renamed something; contract migrations have `contract` in their file name). The deploy workflow updates it after migrations succeed; rollbacks never change it; restoring a database backup means setting it with `deployctl record schema`.
- **Reads.** Records of one service and environment come back newest first by `startedAt`, in pages. How the keys achieve that is your ADR.

Example:

```json
{
  "id": "14093361234-1",
  "service": "saas-api",
  "environment": "production",
  "kind": "deploy",
  "status": "succeeded",
  "imageDigest": "sha256:4c1f7a3f9a8ad06e3b5f0e1a6f3a2a7e9d4c0b8a1f2e3d4c5b6a7980e1f2a3b4",
  "commitSha": "3f9c2e1d4b5a69788766554433221100ffeeddcc",
  "commitTime": "2030-01-15T08:41:07.000Z",
  "schemaVersion": 12,
  "taskDefinitionArn": "arn:aws:ecs:us-east-1:123456789012:task-definition/saas-production-api:42",
  "actor": "octocat",
  "startedAt": "2030-01-15T09:02:11.204Z",
  "finishedAt": "2030-01-15T09:09:40.883Z",
  "rollback": null,
  "reason": null,
  "workflowRunUrl": "https://github.com/octocat/saas-platform/actions/runs/14093361234/attempts/1"
}
```

## deployctl commands

Global flags: `--service` (default `DEPLOY_SERVICE`), `--environment` (default `DEPLOY_ENVIRONMENT`), `--json`. Exit codes as in [Conventions](#conventions).

| Command                                                                      | From | Contract                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ---------------------------------------------------------------------------- | ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `plan-report <plan.json> [--allow-delete address...]`                        | 3.2  | Runs the lab 3.2 summary and policy on `terraform show -json` output of a saved plan; prints the Markdown summary for the pull request comment, then every finding. The required tags are `Project`, `Environment` and `ManagedBy`, the public ports are 80 and 443, and the protected types include `aws_db_instance` and `aws_s3_bucket`; `--allow-delete` approves a delete of the listed addresses. `0` no violations (warnings allowed), `1` any violation, `2` invalid plan JSON |
| `scan-gate <report.json> [--ignore-file f] [--fail-on s] [--ignore-unfixed]` | 3.4  | Runs the lab 3.4 gate on a Trivy SchemaVersion 2 report with the rules from the ignore file; prints every bucket and every ignore problem. `0` passed, `1` blocking findings, `2` invalid report or ignore file                                                                                                                                                                                                                                                                        |
| `check-pins <workflow files...>`                                             | 3.4  | Runs the lab 3.4 pin checker; prints `file:line problem uses`. `1` if any error, `0` with warnings only                                                                                                                                                                                                                                                                                                                                                                                |
| `check-timeouts <config.json>`                                               | 3.5  | Runs the lab 3.5 timeout checker; prints each problem with its explanation and the derived timings. `1` if any error                                                                                                                                                                                                                                                                                                                                                                   |
| `record start\|finish\|schema ...`                                           | 3.6  | Writes records, the lock and the schema item as in [Deployment records](#deployment-records); used by workflows and the runbook                                                                                                                                                                                                                                                                                                                                                        |
| `history [--limit n] [--cursor c]`                                           | 3.6  | Newest first; `--limit` 1–100, default 20; prints ID, kind, status, short digest, short commit, actor, start and duration, and a cursor for the next page                                                                                                                                                                                                                                                                                                                              |
| `status`                                                                     | 3.6  | The current release from the history, the task definition and image ECS is running, rollout state, running vs. desired tasks, and target health; reports drift when ECS runs something no record mentions                                                                                                                                                                                                                                                                              |
| `metrics [--days n]`                                                         | 3.6  | The lab 3.6 DORA metrics over the last `n` days (default 30), with the definitions printed under the numbers                                                                                                                                                                                                                                                                                                                                                                           |
| `rollback [--to id] --reason text [--yes]`                                   | 3.6  | Runs the lab 3.6 target choice locally, prints the target and anything skipped, asks for confirmation unless `--yes`, dispatches `rollback.yml` and prints the run URL. `3` if refused, with the reason                                                                                                                                                                                                                                                                                |
| `env up` / `env down --confirm <environment>`                                | 3.6  | Wraps Terraform for `infra/envs/<environment>`; `env down` refuses without the exact confirmation or while the database's deletion protection is on, and takes the RDS final snapshot; `env up` restores from the newest snapshot if there is one; both print the elapsed time                                                                                                                                                                                                         |

## 3.1 Network, IAM and storage

- **Least-privilege instance role.** Given the EC2 instance role, its policies allow only: the CloudWatch agent's logs and metrics, `AmazonSSMManagedInstanceCore`, `s3:PutObject` and `s3:GetObject` on `<LOGO_BUCKET>/orgs/*`, and `s3:PutObject` on `<BACKUP_BUCKET>/pg/*`, with no `*` actions, and `aws accessanalyzer validate-policy` reports no security warnings for them. A policy generated by IAM Access Analyzer from 30 days of CloudTrail adds nothing the role lacks, and every permission the generated policy lacks has a recorded reason (S3 object calls are data events, which it doesn't see).
- **Credentials.** Given the instance, IMDSv2 is required (`HttpTokens=required`), and no AWS access keys exist in files, environment variables or the AMI.
- **Logo upload request.** Given an owner or admin of an org, when they call `POST /orgs/:orgId/logo-upload` with `{ "contentType": "image/png" }` or `"image/jpeg"`, then the response is `200 { "url", "fields", "key", "expiresAt" }`: a presigned POST for exactly that `key`, which starts with `orgs/<orgId>/logo/`, with conditions on `Content-Type` equal to the requested type and `content-length-range` from 1 to 1,048,576 bytes, expiring 5 minutes after the clock's current time (`expiresAt`). A member gets `403 forbidden`, an outsider `404 not-found`, any other content type `400 validation-error`.
- **S3 enforces the policy.** Given that presigned POST, an upload of a 1.5 MB file, of another content type, or to another key is rejected by S3 (a recorded drill with `curl`). The bucket's CORS rule allows browser uploads only from `https://app.<domain>`.
- **Confirming the logo.** Given an uploaded object, when an owner or admin calls `PUT /orgs/:orgId/logo` with `{ "key" }`, then the API checks with `HeadObject` that the object exists under that org's prefix, has an allowed content type and is at most 1,048,576 bytes, stores the key and returns `200 { "org" }`. A key outside the org's prefix, a missing object or a wrong type or size is `400 invalid-logo`, and nothing is stored.
- **Reading the logo.** Given an org with a logo, `GET /orgs/:orgId` and `GET /orgs` include `logoUrl`, a presigned GET valid for `LOGO_URL_TTL_SECONDS`; without a logo, `logoUrl` is `null`. The bucket has all four Block Public Access settings on, so the object's plain URL returns `403`.
- **Nightly backups.** Given the backup job (a systemd timer on the host at 03:00 UTC), when it runs, then `pg_dump --format=custom` of the database lands in the backup bucket at `pg/<YYYY-MM-DD>.dump`, encrypted at rest, with versioning on. The job publishes a metric only after a successful upload, and an alarm that treats missing data as breaching emails you when a day passes without one, so a failed run and a run that never started both reach you. A lifecycle rule moves backups to a colder storage class and later expires them, with both ages recorded in the ADR. The instance role can't delete backups.
- **Restore drill.** Given last night's dump, restoring it into a scratch database with `pg_restore` works, and the runbook records the steps and the time.
- **Network.** Given the network diagram, RDS and ElastiCache sit in subnets whose route tables have no route to the internet gateway, the compute layer in public subnets, S3 traffic goes through a gateway endpoint, and there is no NAT gateway.
- **Artifacts:** the network diagram in `docs/network.md`, and an ADR on the network design and the NAT decision with its monthly cost and the backup lifecycle ages.

## 3.2 Infrastructure as code

- **From an empty account.** Given an account with only the bootstrap stack applied, when `terraform apply` runs in `infra/envs/production`, then the Phase 2 environment exists and serves `GET /version` over HTTPS, without console steps other than those the runbook lists (such as registering the domain).
- **Remote state.** Given the backend, state is in the bootstrap S3 bucket with `use_lockfile = true`; the bucket is versioned, encrypted, has Block Public Access on, and only the Terraform roles and your admin access can read it. There is no DynamoDB lock table.
- **Locking.** Given an apply in progress, a second `terraform apply` on the same state fails to acquire the lock instead of running (a recorded drill).
- **Pinned versions.** Given the repository, `required_version` allows only Terraform 1.11 or newer, the AWS provider has a major-version constraint, and `.terraform.lock.hcl` is committed with hashes for every platform CI runs on.
- **Adopted, not recreated.** Given the 3.1 buckets, the 3.1 instance role and the Route 53 hosted zone, `import` blocks bring them under Terraform, and the plan that adopts them shows imports with no create, replace or delete for those objects. The buckets and the hosted zone live in a root configuration that the rebuild drill doesn't destroy.
- **No secrets in state.** Given the applied environment, `terraform state pull` contains no database password: RDS manages it in Secrets Manager (`manage_master_user_password`), or a write-only argument sets it.
- **No drift after apply.** Given a successful apply, a `terraform plan` right after it shows no changes.
- **Destroy and recreate.** Given the environment, `terraform destroy` followed by `terraform apply` recreates it; the RDS final-snapshot behavior is chosen and recorded, and both durations are in the runbook.
- **Protected resources.** Given the RDS instance and the state bucket, a change that would delete either fails until someone removes the protection on purpose: at plan time with `prevent_destroy`, and with deletion protection in the plan report and again at apply time.
- **Modules.** Given the layout in the [phase README](../README.md#the-project), each module has typed variables with validation where values are constrained, and outputs for what other modules use.
- **Checks in CI.** Given a pull request that changes `infra/`, `terraform.yml` in `check` mode runs `fmt -check`, `validate` and tflint, and fails on any finding.
- **Plan report.** Given a pull request that changes `infra/`, the plan job posts the `deployctl plan-report` output as a PR comment and fails when the lab 3.2 policy finds a violation; values unknown at plan time appear as warnings. Until 3.3 the plan runs locally and the summary is pasted. Two drill pull requests, one opening port 22 to `0.0.0.0/0` and one flipping the database's `storage_encrypted`, both fail, and the comment names the rule.
- **Tags.** Every taggable resource carries `Project`, `Environment` and `ManagedBy` through the provider's `default_tags`.
- **Artifacts:** ADRs on the state backend and on the module layout.

## 3.3 CI and OIDC

- **Identity provider.** Given Terraform, the account has an OIDC provider for `https://token.actions.githubusercontent.com` with audience `sts.amazonaws.com`.
- **Roles and trust.** Given the roles `terraform-plan`, `terraform-apply` and `deployer` (and `image-publisher` from 3.4), each trust policy requires `token.actions.githubusercontent.com:aud` equal to `sts.amazonaws.com` and an exact `sub` (`StringEquals`) in the format your repository uses. Repositories created after July 15, 2026 use the immutable format, for example `repo:<owner>@<owner_id>/deploy-platform@<repo_id>:pull_request` for `terraform-plan` and `repo:<owner>@<owner_id>/<repo>@<repo_id>:environment:production` for `terraform-apply` and `deployer`. Each role's maximum session is 1 hour, and `deployer` also requires `job_workflow_ref` to name one of the platform's deploy or rollback workflows at a ref you review.
- **Denied elsewhere.** Given a workflow in a fork, in another repository, or in a job without the `production` environment, assuming `terraform-apply` or `deployer` fails with `AccessDenied` (a recorded run). So does assuming a test role whose trust policy uses the classic `sub` format from a repository that has the immutable one.
- **No stored keys.** Given both repositories, no secret holds AWS credentials, and the IAM credential report shows no active access keys.
- **Least-privilege tokens.** Every workflow sets `permissions: contents: read` at the top, only jobs that assume a role add `id-token: write`, and only the plan job adds `pull-requests: write`.
- **Pinned and updated.** Every `uses:` is pinned to a full SHA with a version comment, the repository setting that requires SHA pinning is on, and Dependabot proposes updates for `github-actions`.
- **Environment protection.** Given the `production` environment in both repositories, deployments need a required reviewer and come only from `main`, and admins can't bypass the rules. A job on another branch that names the environment fails (a recorded run).
- **No script injection.** Given any workflow, no `run:` step contains `${{ github.event.* }}` or `${{ inputs.* }}` directly; such values reach scripts through `env:`. A pull request titled `"; curl https://example.com` runs nothing (a recorded run).
- **Reusable CI.** Given the SaaS repository, its CI calls the platform's `node-ci.yml`, and dependency installs hit the npm cache keyed by the lockfile on the second run (the timings are recorded).
- **Artifacts:** an ADR on the CI/CD trust model (who can assume which role from where, and why).

## 3.4 Image pipeline

- **Build once.** Given a push to `main` in the SaaS repository, `build-image.yml` builds one image, scans it, and pushes it as `<ECR_REPOSITORY>:<commit SHA>`; its `image-ref` and `digest` outputs name exactly that image, and every later step uses the digest.
- **Immutable tags.** Given a tag that already exists in ECR, pushing it again fails with `ImageTagAlreadyExistsException`.
- **The gate blocks.** Given a scan with a finding whose severity is in `fail-on`, that has a fix (or `ignore-unfixed` is off) and that no usable exception covers, the workflow fails before anything is pushed, the job summary lists the blocking findings, and no new tag appears in ECR.
- **Exceptions.** Given `.trivyignore.yaml`, an entry applies only with a non-empty `statement` and an `expired_at` that hasn't passed; an expired entry makes its finding block again and the summary names the entry; an entry that matches nothing is reported as unused.
- **Verified scanner.** Given the build job, Trivy is installed at the version in `trivy-version`, and a download whose SHA-256 differs from `trivy-sha256` fails the job before Trivy runs. No `aquasecurity/trivy-action` or `setup-trivy` step is used.
- **Credentials apart from the scanner.** Given the workflow, the job that runs Trivy has no `id-token: write`. The job that pushes loads the scanned image and checks that its layers equal `Metadata.DiffIDs` in the report before pushing.
- **SBOM.** Given a pushed image, a CycloneDX SBOM for it is attached to the run as an artifact.
- **Pins checked.** Given a workflow with a `uses:` reference that isn't a full SHA, `deployctl check-pins` fails CI in either repository.
- **Lifecycle.** Given the ECR lifecycle policy, untagged images expire after 1 day and commit-tagged images beyond the newest 30 (or your recorded number) expire; `deployctl status` warns when the image of any of the last 10 succeeded records is gone.
- **Deploy by digest over SSM.** Given an `image-ref`, `deploy-ec2.yml` sends the `saas-deploy` document to the instance; the host pulls exactly that digest, runs migrations in a one-off container, restarts the API and worker containers, and the job succeeds only after `/version` reports the commit several times in a row.
- **Automatic rollback on the host.** Given a deploy whose `/version` never reports the new commit, the host starts the previous digest again, `/version` reports the previous commit, and the job fails with `result` `rolled-back`.
- **Narrow command.** Given the `saas-deploy` document, its `ImageDigest` parameter accepts only `^sha256:[a-f0-9]{64}$` and reaches the script as an environment variable; the `deployer` role may send only this document, to this instance. The instance role gains pull access to the SaaS repository only, plus `ecr:GetAuthorizationToken`, which can't be scoped to a repository.
- **No SSH.** Given the instance's security group, no rule allows port 22; a Session Manager session works and appears in the session history. The host never builds code: no Git checkout and no `npm ci` happen on it.
- **Artifacts:** an ADR on image promotion and the vulnerability policy, the lab's `NOTES.md` filled from your image, and the failing-scan, expired-exception and broken-image drills linked in the runbook.

## 3.5 ECS deployment

SaaS app:

- **Keep-alive.** Given `KEEP_ALIVE_TIMEOUT_MS` and `HEADERS_TIMEOUT_MS`, when the server starts, `server.keepAliveTimeout` and `server.headersTimeout` equal them; a `HEADERS_TIMEOUT_MS` above 300000 stops the process at startup.
- **Container health check.** Given the image, its health check command exits 0 when `GET /healthz` answers 200 within 2 seconds and non-zero otherwise, using only Node (the image has no curl).
- **Shutdown inside the stop timeout.** Given `SHUTDOWN_TIMEOUT_MS` (1.4) and the task's `stopTimeout`, the shutdown timeout is at least 5 seconds below the stop timeout, so the process exits 0 before ECS would send SIGKILL.

Platform:

- **Load balancer.** Given the ALB, port 443 serves the ACM certificate for `api.<domain>`, validated through Route 53, and port 80 answers `301` to HTTPS. The target group has type `ip`, checks `/healthz` for `200`, and its deregistration delay is at least your longest request (recorded) and below the 300 s default.
- **Task networking.** Given the services, tasks run in public subnets with public IPs, and their security group allows only the container port from the ALB's security group.
- **Task definitions.** Given the API and worker task definitions, the image is a digest; logs go to a log group with a retention of 30 days or less; database and Redis URLs, the JWT secret and the Stripe keys come from Secrets Manager through `secrets` and never appear in `environment`; `stopTimeout` is at most 120; `readonlyRootFilesystem` is on unless the ADR explains why a service needs ECS Exec instead.
- **Roles.** Given the execution role, it can pull from the SaaS repository, write to the two log groups and read exactly the secrets the task definitions list; given the task role, it has only what the app calls (S3 for logos).
- **Deployment settings.** Given the services, deployments are rolling with the circuit breaker on and `rollback: true`, the ALB 5xx alarm is a deployment alarm with rollback, `healthCheckGracePeriodSeconds` covers the measured startup time, and `minimumHealthyPercent` and `maximumPercent` are recorded with their reasons.
- **Timeout chain.** Given your production values, `deployctl check-timeouts` reports no problems; its output is in `docs/`.
- **Terraform and deploys don't fight.** Given a deploy or a scale-out, a `terraform plan` afterwards shows no change to the services' task definition or desired count.
- **Deploy.** Given an `image-ref`, `deploy-ecs.yml` registers new task definition revisions that differ only in the image, runs the migration as a one-off task with the services' network settings and stops with `result` `failed` (no service updated) when it exits non-zero, updates the services, waits until the new deployment's `rolloutState` is `COMPLETED` (a single stable deployment is not enough), and succeeds only when `/version` reports the commit.
- **Failure drill.** Given an image whose `/healthz` returns 500, no new task becomes healthy, the circuit breaker fails the deployment and rolls back, the old tasks keep serving, the workflow ends `failed`, and the ALB's `HTTPCode_Target_5XX_Count` and `HTTPCode_ELB_5XX_Count` show no errors from the old tasks during the drill.
- **Shutdown drill.** Given a steady stream of requests (20 per second is enough), a deploy completes with no non-2xx responses. With `KEEP_ALIVE_TIMEOUT_MS=5000` the same drill shows 502s, which you record before setting it back.
- **Auto scaling.** Given the API service, target tracking on CPU or `ALBRequestCountPerTarget` keeps it between a minimum and maximum you record.
- **EC2 retired.** Given the cutover, `api.<domain>` is an alias to the ALB, and after a quiet period the instance and its rules are gone from Terraform.
- **Artifacts:** an ADR on ECS and the health check endpoint, and the lab's `NOTES.md` with the keep-alive table and the drill timeline.

## 3.6 Deployment platform

- **Every run is recorded.** Given any run of `deploy-ecs.yml` or `rollback.yml`, a record with `status` `in_progress` exists before the first change to AWS, and it ends `succeeded` or `failed` with `finishedAt` set, including when a step fails.
- **Retries don't duplicate.** Given the "start" write is retried for the same run attempt (simulate a timeout after the write), exactly one record exists. Given a second "finish" for a finished record, nothing changes and `deployctl record finish` reports that the record was already finished.
- **One at a time.** Given a deploy that holds the lock, a rollback for the same service and environment doesn't touch ECS: it waits for the lock up to a limit or exits `3` with the holder's deployment ID. A lock whose `expiresAt` has passed can be taken even if TTL hasn't deleted it yet.
- **History.** Given 45 records, `deployctl history --limit 20` prints the newest 20 with a cursor; following the cursor twice prints the other 25 with no duplicates or gaps, even when records start in the same millisecond.
- **Status.** Given the history and ECS, `deployctl status` prints the current release (ID, digest, commit, when, by whom) and the task definition ECS runs; when ECS runs a revision no record names, it says so and exits `1`.
- **Metrics.** Given the history of the last 30 days, `deployctl metrics` prints the five values from your lab 3.6 code with the definitions; with no deployments it prints `n/a` instead of dividing by zero.
- **Safe rollback target.** Given `deployctl rollback` without `--to`, the target is the newest earlier release that succeeded, wasn't rolled back, runs a different image, fits the database's schema item and still exists in ECR, as the lab 3.6 rules decide; every skipped release is printed with its reason. Given `--to` an unsafe release, the command exits `3` and dispatches nothing.
- **Rollback workflow.** Given a dispatch, `rollback.yml` validates `to` against `^[0-9]+-[0-9]+$` (or empty) in its first step, passes it to scripts through `env:`, re-runs the target checks on its own, waits for the `production` environment's reviewer, takes the lock, deploys the target's image and task definition settings without running migrations, writes a `rollback` record with `rollback.from` and `rollback.to`, and succeeds only when `/version` reports the target's commit.
- **Alarms.** Given Terraform, CloudWatch alarms cover the ALB 5xx rate (metric math with a minimum request count, M of N datapoints, missing data as not breaching), `HTTPCode_ELB_5XX_Count`, `TargetResponseTime` p99, `UnHealthyHostCount`, and RDS CPU, connections and free storage, all notifying an SNS topic with a confirmed email subscription; the thresholds and their reasons are in an ADR.
- **A bad release that passes health checks.** Given an image whose `/healthz` works but one API route returns 500 for every request, a deploy under steady traffic puts the 5xx alarm in ALARM within your recorded time, ECS rolls the deployment back through the deployment alarm, and the record ends `failed` with the reason.
- **Dashboard.** Given Terraform, a dashboard shows requests, the 5xx rate, latency percentiles, healthy hosts, task CPU and memory, and RDS metrics for the service.
- **Teardown and rebuild.** Given `deployctl env down --confirm production`, the environment is destroyed after a final RDS snapshot, while the state bucket, the hosted zone, the 3.1 buckets, the ECR repository and the deployment history remain in the long-lived root configuration from 3.2. Given `deployctl env up`, the environment comes back from the newest snapshot, the last succeeded release serves again, and `/version` reports its commit. Without the exact confirmation, or while the database's deletion protection is on, `env down` exits `3` and changes nothing. The runbook records the time of a full cycle and every step that needed a person.
- **README and demo.** Given the platform repository, its README explains the project in five minutes with a diagram of the repositories, workflows, roles and AWS resources, and links a recorded demo: a deploy, a failed deploy rolled back automatically, a manual rollback to a chosen release, and a teardown and rebuild.
- **Artifacts:** ADRs on the deployment history store, the rollback policy and the alarm thresholds; the runbook with deploy, rollback, restore from snapshot, rebuild and a game day log; your resume bullets for this project, checked by Kiro against what you built and measured.

## Security requirements

These apply from the checkpoint that introduces each feature.

- No long-lived AWS keys in GitHub, in Terraform files, on hosts or in images; only OIDC, instance, execution and task roles, and your Identity Center sessions.
- Every role lists its actions and resource ARNs; no `"Action": "*"`, and `iam:PassRole` only for the task and execution roles, only to ECS.
- Secrets live in Secrets Manager (or Parameter Store `SecureString`), never in `.tfvars` files, task definition `environment`, logs or job summaries. Where AWS can manage a secret (RDS `manage_master_user_password`), state holds its ARN, not its value.
- Images are pulled by digest, actions by commit SHA, and downloaded tools are checked against a committed checksum or a Sigstore signature.
- Workflow inputs are validated before use and reach scripts only through `env:`.
- Buckets are private with Block Public Access on; S3, RDS, ElastiCache, ECR and DynamoDB are encrypted at rest; traffic uses TLS (ALB HTTPS, RDS with `sslmode=verify-full`, `rediss://` for Valkey).
- CloudTrail records management events, so every deploy, rollback, ECS Exec and Session Manager session can be traced to a person or a workflow run.
