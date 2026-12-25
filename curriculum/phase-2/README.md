# Phase 2: Linux, networking, Docker, Nginx and the SaaS app on AWS

**Goal:** the SaaS platform from Phase 1 runs on AWS over HTTPS behind Nginx, with a thin web UI, and deploys itself on every push to `main` through Pipeline 1. On the way you learn the Linux, networking, Docker and Nginx underneath it well enough to debug it when it breaks. The phase ends at [Gate G1](#gate-g1-start-applying), when you start applying.

**Resume title when done:** Multi-Tenant SaaS Subscription & Billing Platform, deployed on AWS with CI/CD.

Written December 2026. Kiro re-checks versions, prices and service limits at each `/checkpoint-start`.

## Decisions at the start of this phase

- **Ubuntu version (2.1).** Ubuntu LTS on WSL 2: 26.04 if `wsl --list --online` offers it and the tools used later support it, otherwise 24.04. Make it the default distribution (`wsl --set-default <name>`), because Docker Desktop's `docker-desktop` can be the default. EC2 runs the same version in 2.6, so WSL is a rehearsal for the server.
- **When to create the AWS account (2.6), and how.** Not earlier: the Free plan's 6 months and the credits' expiry both count from sign-up. Use "Sign up for AWS (advanced)", because the newer sign-up path picks the Region for you and manages IAM itself. December 2026: $100 in credits at sign-up plus up to $100 for guided activities.
- **Free or Paid plan.** The Free plan never charges you but closes the account after 6 months or when the credits run out. Enabling IAM Identity Center creates an AWS Organization, which moves the account to the Paid plan (the credits still apply), and Phase 3 runs past 6 months anyway. Set budget alerts before creating anything.
- **One Region** for everything, chosen by latency to your users, service availability and price.
- **A domain** from a registrar (AWS credits don't cover Route 53 registration), with the API on `api.<domain>` and the UI on `app.<domain>`: two origins of one site, which the cookie and CORS design in 2.5 relies on.
- **x86-64 instances.** EC2 runs `t3.small` rather than Graviton, because AWS lists the CloudWatch agent as supported on Ubuntu 26.04 and 24.04 only for x86-64 (December 2026). Revisit when that changes.
- **Running or torn down.** Everything running nonstop costs about $44 a month in us-east-1 (2.6 has the table), and RDS and ElastiCache bill by the hour. Decide whether to tear down between sessions (final snapshot, then rebuild from the runbook) or keep it running; from 2.7 on it should stay up while you apply.

## Checkpoints

| ID  | Checkpoint                                       | Lab                                                    | SaaS build                                                    |
| --- | ------------------------------------------------ | ------------------------------------------------------ | ------------------------------------------------------------- |
| 2.1 | [Linux in WSL2](2.1-linux-wsl2.md)               | [2.1-linux](../../labs/exercises/2.1-linux/)           | `saas` user, systemd units for API and worker, logs, SSH      |
| 2.2 | [Networking](2.2-networking.md)                  | [2.2-networking](../../labs/exercises/2.2-networking/) | Traces of your local API in the lab notes                     |
| 2.3 | [Production Docker images](2.3-docker-images.md) | [2.3-docker](../../labs/exercises/2.3-docker/)         | One image for API, worker and migrations; full-stack Compose  |
| 2.4 | [Nginx reverse proxy and TLS](2.4-nginx-tls.md)  | [2.4-proxy](../../labs/exercises/2.4-proxy/)           | Nginx with local TLS, trusted proxy headers, edge rate limits |
| 2.5 | [Thin Next.js UI](2.5-nextjs-ui.md)              | [2.5-browser](../../labs/exercises/2.5-browser/)       | Generated UI, CORS with credentials, demo script              |
| 2.6 | [Manual AWS deploy](2.6-aws-manual-deploy.md)    |                                                        | EC2, RDS, ElastiCache, HTTPS, PM2, alarms, runbook            |
| 2.7 | [Pipeline 1](2.7-pipeline-1.md)                  | [2.7-deploy](../../labs/exercises/2.7-deploy/)         | `GET /version`, deploy workflow, automatic rollback           |

## The project

- **Code:** [projects/saas-platform/](../../projects/saas-platform/README.md), the same repository as Phase 1. It gains `deploy/` (systemd units, Nginx config, the deploy script), `web/` (the UI) and `docs/runbook.md`.
- **Spec:** [the SaaS spec](../phase-1/saas-spec/SPEC.md) adds [2.3 Container](../phase-1/saas-spec/SPEC.md#23-container), [2.4 Behind a reverse proxy](../phase-1/saas-spec/SPEC.md#24-behind-a-reverse-proxy), [2.5 Browser clients](../phase-1/saas-spec/SPEC.md#25-browser-clients) and [2.7 Release metadata](../phase-1/saas-spec/SPEC.md#27-release-metadata), plus four configuration variables.
- **Tests:** you write them from the Given/When/Then criteria, as since 1.9, and Kiro reviews your test list first. Operational checks (a shutdown drill, a timed restore, a failed deploy that rolls back) are recorded in the repo's docs.
- **Who writes what:** the Dockerfile, Nginx config, systemd units, PM2 ecosystem file, deploy workflow and deploy script are what this phase teaches, so you write them. Kiro generates the UI at `/checkpoint-start 2.5` and tooling such as test helper changes (tutor rule 4), and you explain generated code before you commit it.
- **Decisions:** ADRs in `docs/adr/` for the base image, edge vs. app limits, browser authentication, hosting and deployment strategy, each with the alternatives you rejected.

## The stack

These are added to the Phase 1 stack. Each has a reason you should be able to repeat in an interview.

| Layer         | Choice                                         | Why                                                                                 |
| ------------- | ---------------------------------------------- | ----------------------------------------------------------------------------------- |
| OS            | Ubuntu LTS: WSL 2 locally, EC2 in AWS          | Same distribution and version in both places, so the laptop rehearses the server    |
| Services      | systemd (2.1), PM2 7 on EC2 (2.6)              | systemd is how Linux runs services; PM2 adds Node cluster mode and graceful reloads |
| Containers    | Docker, Compose                                | One image runs the API, the worker and migrations; Phase 3 deploys that image       |
| Reverse proxy | Nginx                                          | TLS, timeouts, body limits and rate limits before a request reaches Node            |
| TLS           | Let's Encrypt with Certbot; mkcert locally     | Free, automated certificates, and real HTTPS on localhost for cookies and HSTS      |
| Frontend      | Next.js 16 App Router (generated)              | What many product teams use, generated so your time goes to the backend             |
| Compute       | EC2 `t3.small`                                 | The simplest production setup, and the one that shows what ECS automates later      |
| Database      | Amazon RDS for PostgreSQL 18                   | Backups, point-in-time restore and patching managed; same major version as local    |
| Redis         | Amazon ElastiCache for Valkey 8, node-based    | Same engine as local, and node-based so BullMQ can have `noeviction`                |
| Monitoring    | CloudWatch agent, alarms, SNS email            | Memory, disk and log metrics that EC2 doesn't report by itself                      |
| Delivery      | GitHub Actions over SSH, actions pinned by SHA | The smallest pipeline that deploys, proves the version and rolls back               |

## Gate G1: Start applying

Phase 2 ends at [Gate G1](../../ROADMAP.md#gate-g1-start-applying). You start applying when all of these are true:

- The SaaS platform is live on `https://app.<domain>` and `https://api.<domain>`, and the current release came through Pipeline 1: a merge to `main`, no manual steps.
- The repo has a README a reviewer understands in five minutes, an architecture diagram that includes the AWS setup, ADRs indexed in `docs/adr/README.md`, the runbook, and a 3-minute demo video linked from the README (script from 2.5).
- You passed a full mock interview with Kiro: a 30-minute project deep dive, a 20-minute system design question and a 20-minute coding problem.
- Your resume and GitHub show only what you built and, for performance claims, measured. Phase 2 adds deployment bullets: automated deploys with health-checked rollback, the AWS setup, the runbook drills.

Then keep interviewing while Phase 3 moves the same app to images, ECR and ECS.

## What this phase doesn't cover

Terraform, IAM beyond one instance role and one admin, VPC design with NAT, containers in production, GitHub-to-AWS login with OIDC and multi-instance deploys come in Phase 3. Load testing, OpenTelemetry, threat modeling and image scanning in depth come in Phase 5. Kubernetes waits until all three pipelines work.
