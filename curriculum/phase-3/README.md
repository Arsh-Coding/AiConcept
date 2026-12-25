# Phase 3: AWS depth, CI/CD and Terraform

**Goal:** the SaaS platform from Phases 1 and 2 ships as a container image through Pipelines 2 and 3, on infrastructure defined in Terraform, with GitHub logging in to AWS through OIDC, every deploy recorded, one-click rollback, alarms, and a teardown and rebuild you have timed. You keep interviewing during this phase.

**Resume title when done:** Automated Application Deployment Platform (Project 5), built around the SaaS platform.

Written December 2026. Kiro re-checks versions, prices and service limits at each `/checkpoint-start`.

## Decisions at the start of this phase

- **A monthly AWS budget.** Left running, the Phase 3 target costs about $85 a month in us-east-1 (December 2026): the ALB about $24 with its two public IPv4 addresses, an API task (0.5 vCPU, 1 GB) and a worker task (0.25 vCPU, 0.5 GB) on Fargate about $34 with their public IPs, RDS and ElastiCache about $23 as in 2.6, and a few dollars for logs, secrets, alarms, ECR and DynamoDB. The EC2 host from Phase 2 adds about $20 until 3.5 retires it. Set budget alerts above that before 3.2 creates anything ([Fargate](https://aws.amazon.com/fargate/pricing/), [ELB](https://aws.amazon.com/elasticloadbalancing/pricing/), [VPC](https://aws.amazon.com/vpc/pricing/) pricing).
- **No NAT gateway.** One costs $0.045 an hour (about $33 a month) even when idle, plus $0.045 per GB processed. Tasks run in public subnets with public IPs and security groups that accept traffic only from the load balancer; the data stores stay in private subnets. 3.1 teaches the trade-off and you record it in an ADR.
- **Where Terraform state lives.** An S3 bucket created by a small bootstrap stack, versioned, encrypted and private, with `use_lockfile = true` for locking (Terraform 1.11 or newer; December 2026 the current release is 1.17). DynamoDB state locking is deprecated, so there is no lock table.
- **x86-64 first.** The image is built for `linux/amd64`, because the 2.6 host is x86-64 and the same image runs there in 3.4. Graviton on Fargate is about 20% cheaper per vCPU-hour and becomes an option once 3.4's build is multi-platform.
- **Running or torn down.** From 3.2 until 3.6 gives you `deployctl env down` and `env up`, tear down with `terraform destroy` after a final RDS snapshot, or keep the environment up while you apply and demo.

## Checkpoints

| ID  | Checkpoint                                        | Lab                                                        | Platform build                                                                  |
| --- | ------------------------------------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------- |
| 3.1 | [IAM, VPC and S3](3.1-iam-vpc-s3.md)              | [3.1-aws](../../labs/exercises/3.1-aws/)                   | Least-privilege instance role, network design, logo uploads, nightly backups    |
| 3.2 | [Terraform](3.2-terraform.md)                     | [3.2-terraform](../../labs/exercises/3.2-terraform/)       | The Phase 2 environment as code, remote state, plan summaries and policy checks |
| 3.3 | [CI depth and OIDC](3.3-ci-oidc.md)               | [3.3-oidc](../../labs/exercises/3.3-oidc/)                 | OIDC roles, no stored AWS keys, reusable CI, protected `production`             |
| 3.4 | [Pipeline 2: Docker + ECR](3.4-pipeline-2-ecr.md) | [3.4-supply-chain](../../labs/exercises/3.4-supply-chain/) | Image build with a Trivy gate, immutable ECR, deploy by digest through SSM      |
| 3.5 | [Pipeline 3: ECS Fargate](3.5-pipeline-3-ecs.md)  | [3.5-ecs](../../labs/exercises/3.5-ecs/)                   | ALB, ECS services with circuit breaker and rollback, secrets, logs, drills      |
| 3.6 | [Deployment platform](3.6-deployment-platform.md) | [3.6-platform](../../labs/exercises/3.6-platform/)         | Deployment history, `deployctl`, one-click rollback, alarms, rebuild            |

## The project

- **Code:** `projects/deploy-platform`, a new Git repository you create in 3.1 and push to GitHub. `infra/` holds Terraform: `bootstrap/` with the state bucket and what a rebuild must keep (the hosted zone and the 3.1 buckets, later the ECR repository and the deployment history, unless your 3.2 ADR puts them in another long-lived root configuration), `envs/production` with everything 3.6 tears down and rebuilds, and the modules, which arrive with the checkpoints: `network`, `security`, `database`, `cache` and `alarms` in 3.2, `github-oidc` in 3.3, `ecr` in 3.4, `alb` and `ecs-service` in 3.5, `deploy-history` in 3.6. `iam/` keeps the policies you write by hand in 3.1 until 3.2 brings them into Terraform. `.github/workflows/` holds the reusable workflows (`terraform.yml`, `node-ci.yml`, `build-image.yml`, `deploy-ec2.yml`, `deploy-ecs.yml`, `rollback.yml`), `cli/` the `deployctl` command (TypeScript on Node 24 with the AWS SDK for JavaScript v3), and `docs/` the ADRs, runbook and diagrams. The SaaS repository keeps the app and calls the reusable workflows, pinned by commit SHA.
- **Spec:** [platform-spec/SPEC.md](platform-spec/SPEC.md) has the criteria for every checkpoint as Given/When/Then, the inputs and outputs of each reusable workflow, the deployment record schema and the `deployctl` command contract. A few criteria change the SaaS app itself (logo uploads in 3.1, server timeouts in 3.5); those tests go in the SaaS repo.
- **Tests:** you write them from the criteria, as since 1.9, and Kiro reviews your test list first. `deployctl` gets unit tests with Vitest, with AWS clients behind interfaces you can fake and DynamoDB Local in Testcontainers for the history store. Terraform is checked with `terraform fmt` and `validate`, tflint, `terraform test` and your 3.2 plan report. Workflows are proven by recorded runs: each drill in the spec links its run in the runbook.
- **Who writes what:** Terraform, the workflows and the `deployctl` commands are what this phase teaches, so you write them. The repository's skeleton (README, ADR template, and the `cli/` package with lint, typecheck, tests and CI) is a repeat of 1.4, so Kiro generates it at `/checkpoint-start 3.1` and you explain it before committing (tutor rule 3).
- **Decisions:** ADRs in `docs/adr/` for the network and NAT (3.1), the state backend and module layout (3.2), the CI/CD trust model (3.3), image promotion and vulnerability policy (3.4), ECS and the health check endpoint (3.5), the deployment history store, rollback policy and alarm thresholds (3.6).

## The stack

These are added to the Phase 1 and 2 stack. Each has a reason you should be able to repeat in an interview.

| Layer          | Choice                                                     | Why                                                                                     |
| -------------- | ---------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Infrastructure | Terraform 1.17 with the AWS provider 6                     | The IaC tool job posts ask for most; S3 state locks without a DynamoDB table since 1.11 |
| CI/CD          | GitHub Actions reusable workflows, OIDC to AWS             | One pipeline definition shared by every repo, and no AWS keys stored in GitHub          |
| Images         | Docker Buildx, Amazon ECR with immutable tags              | Build once, deploy the same digest everywhere, keep every release addressable           |
| Scanning       | Trivy, pinned and checksum-verified; ECR basic scanning    | Covers OS and npm packages and writes SBOMs; ECR's basic scan sees OS packages only     |
| Remote access  | SSM Run Command and Session Manager                        | Deploys and shells without port 22, with every command logged                           |
| Compute        | ECS on Fargate, x86-64                                     | No servers to patch; rolling deploys with a circuit breaker and automatic rollback      |
| Load balancing | Application Load Balancer with an ACM certificate          | Managed TLS, health checks and connection draining during deploys                       |
| Secrets        | Secrets Manager; Parameter Store for plain settings        | Injected when a task starts, auditable, rotatable without rebuilding images             |
| Monitoring     | CloudWatch logs, metrics, alarms and dashboards, SNS email | ECS and ALB already publish there, and deployment alarms can roll a release back        |
| Deploy history | DynamoDB on demand                                         | Conditional writes make retries safe, and a few hundred records cost cents              |
| Platform CLI   | `deployctl`: TypeScript on Node 24, AWS SDK v3             | Same language and tooling as the app, with one small client per AWS service             |

## What this phase doesn't cover

Kubernetes waits until all three pipelines work. A staging environment and per-service pipelines come in 4.8, OpenTelemetry in 5.3, load tests in 5.4, and feature flags and expand-and-contract migrations in 5.6. Multi-account setups (AWS Organizations, SCPs) and multi-Region failover are discussed in 3.1 and in system design practice, not built.
