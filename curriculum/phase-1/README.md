# Phase 1: Node.js internals, PostgreSQL, Redis and the SaaS platform

**Goal:** a multi-tenant SaaS API (Project 1, steps 1–6 of your roadmap) that you designed and can defend line by line: authentication with token rotation, organizations with roles and database-enforced tenant isolation, plan limits that hold under concurrency, rate limiting, background jobs and Stripe billing. It runs locally with Docker and has CI from the first commit.

**Resume title when done:** Multi-Tenant SaaS Subscription & Billing Platform. Phase 2 deploys it.

## Checkpoints

| ID   | Checkpoint                                                      | Lab                                                        | SaaS build                                                  |
| ---- | --------------------------------------------------------------- | ---------------------------------------------------------- | ----------------------------------------------------------- |
| 1.1  | [TypeScript strict](1.1-typescript-strict.md)                   | [1.1-typescript](../../labs/exercises/1.1-typescript/)     |                                                             |
| 1.2  | [Event loop and concurrency](1.2-event-loop.md)                 | [1.2-event-loop](../../labs/exercises/1.2-event-loop/)     |                                                             |
| 1.3  | [Streams and profiling](1.3-streams-profiling.md)               | [1.3-streams](../../labs/exercises/1.3-streams/)           |                                                             |
| 1.4  | [SaaS skeleton + CI](1.4-saas-skeleton-ci.md)                   |                                                            | App skeleton, config, logging, errors, health, shutdown, CI |
| 1.5  | [PostgreSQL + data layer](1.5-postgresql.md)                    | [1.5-sql](../../labs/exercises/1.5-sql/)                   | Schema, migrations, registration                            |
| 1.6  | [Authentication](1.6-authentication.md)                         |                                                            | Login, refresh rotation, logout, password reset             |
| 1.7  | [Multi-tenancy and roles (RBAC)](1.7-multi-tenancy-rbac.md)     |                                                            | Orgs, invitations, roles, projects, row-level security      |
| 1.8  | [Transactions, locking, indexing](1.8-transactions-indexing.md) | [1.8-transactions](../../labs/exercises/1.8-transactions/) | Plan limits under concurrency, audit log, pagination        |
| 1.9  | [Redis caching and rate limiting](1.9-redis.md)                 | [1.9-redis](../../labs/exercises/1.9-redis/)               | Login throttling, plan-based rate limits, caching           |
| 1.10 | [Background jobs](1.10-background-jobs.md)                      |                                                            | Worker process, email queue, retries, scheduled jobs        |
| 1.11 | [Stripe billing](1.11-stripe-billing.md)                        |                                                            | Checkout, webhooks, plan changes, invoices, CSV export      |
| 1.12 | [Capstone](1.12-capstone.md)                                    |                                                            | OpenAPI, README, ADRs, security review, mock interview      |

## The project

- **Code:** [projects/saas-platform/](../../projects/saas-platform/README.md), its own Git repository. You push it to GitHub in 1.4.
- **Spec:** [saas-spec/SPEC.md](saas-spec/SPEC.md) defines the API contract, the roles and permissions, and the acceptance criteria for every checkpoint. The data model is yours to design.
- **Acceptance tests:** for 1.4–1.8 they're provided. `npm run acceptance <id>` (from the workspace root, or Kiro's `/checkpoint-start`) copies a checkpoint's suite into the project. The tests are black-box: they call your HTTP API and check the database without assuming your table names. From 1.9 on, you write the tests yourself from the spec's criteria, and Kiro reviews them for missed cases.
- **Decisions:** record each significant choice as an ADR in `docs/adr/` (template included). Interviewers love "why did you choose X over Y?", and ADRs are how you remember.

## The stack

These are fixed so you can focus on the engineering. Each one has a reason you should be able to repeat in an interview.

| Layer         | Choice                                   | Why                                                                              |
| ------------- | ---------------------------------------- | -------------------------------------------------------------------------------- |
| Runtime       | Node.js 24 (LTS, 24.12 or newer)         | Runs `.ts` directly, so there's no build step in Phase 1                         |
| Language      | TypeScript, strict; `tsc` 7 for checks   | Types catch tenant and auth bugs before production                               |
| HTTP          | Express 5                                | What most Node job posts list; v5 forwards async errors to the error handler     |
| Validation    | Zod 4                                    | One schema gives runtime validation and the TypeScript type                      |
| Database      | PostgreSQL 18                            | The newest major version Amazon RDS offers, so local matches production          |
| Data access   | Kysely on `pg`                           | Type-safe queries that read like SQL, so your SQL skills carry over (ADR in 1.5) |
| Redis         | Valkey 8 (Redis-compatible), `ioredis`   | The engine Amazon ElastiCache offers; same commands and clients as Redis         |
| Jobs          | BullMQ                                   | Retries, backoff, scheduling and rate limits on top of Redis                     |
| Logging       | pino, pino-http                          | Fast structured JSON logs with request IDs                                       |
| Auth          | jose (JWT), Argon2id (`@node-rs/argon2`) | Standards-based tokens; the password hash OWASP recommends                       |
| Payments      | Stripe (sandbox), Stripe CLI             | You've integrated payments before; this time with webhooks done properly         |
| Email (local) | Mailpit                                  | Catches outgoing email at http://localhost:8025                                  |
| Tests         | Vitest, Supertest, Testcontainers        | Integration tests against real PostgreSQL and Redis in throwaway containers      |
| CI            | GitHub Actions                           | Lint, typecheck and tests on every push from 1.4                                 |

A note on Redis: Valkey is the open-source fork of Redis 7.2 that AWS runs in ElastiCache. Commands, Lua scripting, ioredis and BullMQ work the same, so on your resume and in interviews it's "Redis".

## What Phase 1 doesn't cover

Docker images, Nginx, AWS and the frontend come in Phase 2. Phase 1 runs the API with `node` on your machine and only the databases in Docker.
