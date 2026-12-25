# Roadmap: Backend, Cloud and AI Engineering

**Goal:** take an application from an empty repository to a monitored, secure, automatically deployed production system on your own, and explain every decision in an interview.

**Career path:** Backend Engineer → Backend & Cloud Engineer → AI Systems Engineer.

The program has no dates or weekly hours. Each phase is a list of checkpoints, and you move on when you pass the current one. [README.md](README.md) explains how checkpoints, test-outs and reviews work, and [PROGRESS.md](PROGRESS.md) tracks where you are.

```mermaid
flowchart LR
    P0["Phase 0<br/>Environment"] --> P1["Phase 1<br/>TypeScript, Node internals,<br/>PostgreSQL, Redis<br/>SaaS build"]
    P1 --> P2["Phase 2<br/>Linux, networking, Docker, Nginx<br/>SaaS on AWS + Pipeline 1"]
    P2 --> G{{"Gate G1<br/>start applying"}}
    G --> P3["Phase 3<br/>AWS, CI/CD, Terraform<br/>Deployment platform"]
    P3 --> P4["Phase 4<br/>System design, RabbitMQ<br/>E-commerce"]
    P4 --> P5["Phase 5<br/>Security, testing,<br/>observability, k6"]
    P5 --> P6["Phase 6<br/>LLMs, RAG, agents, MCP<br/>AI assistant"]
    P6 -.-> P7["Phase 7 (optional)<br/>Ride-hailing"]
```

## How your roadmap maps to the phases

Phases follow your six-month execution plan in the same order, with the same content. Months became phases so the pace is set by checkpoints instead of the calendar.

| Your roadmap                                            | Phase   | Portfolio project                                           |
| ------------------------------------------------------- | ------- | ----------------------------------------------------------- |
| Month 1: Node.js internals, PostgreSQL, Redis           | Phase 1 | Project 1: SaaS platform, steps 1–6                         |
| Month 2: Linux, networking, Nginx, Docker               | Phase 2 | Project 1: SaaS deployment (step 7) and Pipeline 1          |
| Month 3: AWS, GitHub Actions, CI/CD, Terraform          | Phase 3 | Project 5: deployment platform, Pipelines 2 and 3           |
| Month 4: System design, RabbitMQ, distributed systems   | Phase 4 | Project 2: event-driven e-commerce                          |
| Month 5: Security, testing, observability, load testing | Phase 5 | Project 2: production hardening                             |
| Month 6: LLMs, RAG, embeddings, AI agents               | Phase 6 | Project 3: AI knowledge assistant                           |
| Optional: real-time systems                             | Phase 7 | Project 4: ride-hailing backend                             |
| Continuous: DSA and system design                       | All     | [interview/](interview/dsa.md) practice in every checkpoint |

Your eight learning stages are covered inside these phases:

| Stage                     | Where it's covered                                    |
| ------------------------- | ----------------------------------------------------- |
| 1. Advanced Backend       | 1.1–1.3 (TypeScript, event loop, streams, profiling)  |
| 2. Database Engineering   | 1.5, 1.7, 1.8 (PostgreSQL), 1.9 (Redis)               |
| 3. Linux & Networking     | 2.1, 2.2, 2.4                                         |
| 4. Cloud & Deployment     | 2.6, 3.1, 3.5                                         |
| 5. Docker & CI/CD         | 1.4 (CI), 2.3, 2.7, 3.3–3.5                           |
| 6. System Design          | Phase 4, plus one design question in every checkpoint |
| 7. Production Engineering | Phase 5, with testing from 1.1 and security from 1.6  |
| 8. AI Engineering         | Phase 6                                               |

## Changes from your roadmap

All four changes aim to get you interviewing sooner without cutting depth.

1. **The interview gate (G1) comes after Phase 2 instead of Phase 3.** CI (lint, typecheck, tests on every push) starts at checkpoint 1.4. Pipeline 1 closes Phase 2. You start applying with one deployed project that has CI/CD, and Phase 3 upgrades the same app to Docker/ECR and ECS while you interview.
2. **A TypeScript checkpoint (1.1) opens Phase 1.** All code is TypeScript in strict mode.
3. **Stripe billing (1.11) comes after background jobs (1.10)**, so webhooks and invoice emails can go through the queue.
4. **Interview practice is built into every checkpoint** (one DSA set and one system design question) instead of running as a separate track.

## Phase 0: Setup

| ID  | Checkpoint  | What you do                                                                      |
| --- | ----------- | -------------------------------------------------------------------------------- |
| 0.1 | Environment | Node 24, Git and GitHub over SSH, editor, `npm run doctor` (Docker comes at 1.4) |

## Phase 1: Node.js internals, PostgreSQL, Redis and the SaaS platform

You build Project 1 (Multi-Tenant SaaS Subscription & Billing Platform) steps 1–6 as an API, running locally with PostgreSQL, Redis and Mailpit in Docker. Details: [curriculum/phase-1/README.md](curriculum/phase-1/README.md).

| ID   | Checkpoint                      | What you build                                                                                     |
| ---- | ------------------------------- | -------------------------------------------------------------------------------------------------- |
| 1.1  | TypeScript strict               | Lab: exhaustive unions, generics, branded IDs, Zod config, `unknown` errors                        |
| 1.2  | Event loop and concurrency      | Lab: callback ordering, blocking detection, worker thread pool                                     |
| 1.3  | Streams and profiling           | Lab: transform streams, backpressure, memory-leak hunt, CPU profile                                |
| 1.4  | SaaS skeleton + CI              | Express 5 app, config, logging, errors, health and readiness, graceful shutdown, GitHub Actions CI |
| 1.5  | PostgreSQL + data layer         | Lab: SQL. Build: your schema design, migrations, registration                                      |
| 1.6  | Authentication                  | Login, refresh-token rotation with reuse detection, logout, password reset                         |
| 1.7  | Multi-tenancy and roles (RBAC)  | Organizations, invitations, roles, tenant context, row-level security                              |
| 1.8  | Transactions, locking, indexing | Lab: races, locks, EXPLAIN. Build: seat limits under concurrency, audit log with keyset pagination |
| 1.9  | Redis caching and rate limiting | Lab: rate limiters in Lua, cache stampede. Build: login throttling, plan-based limits              |
| 1.10 | Background jobs                 | BullMQ worker process, email queue, retries, expiry reminders                                      |
| 1.11 | Stripe billing                  | Checkout, signed webhooks, duplicate-safe processing, upgrades, cancellations, invoices            |
| 1.12 | Capstone                        | OpenAPI docs, README with architecture diagram, ADRs, security self-review, mock interview         |

**Decisions at the start:** none. The stack is fixed in [curriculum/phase-1/README.md](curriculum/phase-1/README.md). Docker Desktop gets installed at 1.4, when the SaaS project first needs it.

## Phase 2: Linux, networking, Docker, Nginx and the SaaS app on AWS

| ID  | Checkpoint                  | What you build                                                                       |
| --- | --------------------------- | ------------------------------------------------------------------------------------ |
| 2.1 | Linux in WSL2               | Shell, permissions, processes, systemd, logs, SSH keys                               |
| 2.2 | Networking                  | TCP, DNS, TLS, HTTP/1.1 vs HTTP/2, debugging with curl, dig, ss, tcpdump             |
| 2.3 | Production Docker images    | Multi-stage Dockerfile, non-root user, small image, full-stack Compose               |
| 2.4 | Nginx reverse proxy and TLS | Reverse proxy, TLS, proxy headers, timeouts, rate limiting at the edge               |
| 2.5 | Thin Next.js UI             | Login, org switcher, members, billing pages (generated for you; you review it)       |
| 2.6 | Manual AWS deploy           | EC2, RDS PostgreSQL, ElastiCache, a domain, HTTPS, PM2, and a written runbook        |
| 2.7 | Pipeline 1                  | GitHub Actions deploys to EC2 over SSH with PM2, health check and automatic rollback |

**Decisions at the start:**

- Create the AWS account now, not earlier. The Free plan gives new accounts up to $200 in credits but closes after 6 months or when the credits run out, unless you upgrade.
- Set budget alerts, pick a region, buy a domain, and decide whether resources stay running or get torn down after each session.

## Gate G1: Start applying

| ID  | Checkpoint     | Criteria                                                                                                   |
| --- | -------------- | ---------------------------------------------------------------------------------------------------------- |
| G1  | Start applying | SaaS live on HTTPS with CI/CD; README, diagram, ADRs and a 3-minute demo video; full mock interview passed |

You start applying when all of these are true:

- The SaaS platform is live on HTTPS and deploys automatically through Pipeline 1.
- The repo has a README, an architecture diagram, ADRs and a 3-minute demo video.
- You passed a full mock interview (project deep dive, one system design question, one coding problem).
- Your resume and GitHub show only work you built and measured.

Keep interviewing while you continue with Phase 3.

## Phase 3: AWS depth, CI/CD and Terraform

You build Project 5 (Automated Application Deployment Platform) around the SaaS app.

| ID  | Checkpoint               | What you build                                                                             |
| --- | ------------------------ | ------------------------------------------------------------------------------------------ |
| 3.1 | IAM, VPC and S3          | Least-privilege IAM, VPC subnets and routing, NAT costs, S3 for uploads and backups        |
| 3.2 | Terraform                | The Phase 2 setup rebuilt as code, with remote state                                       |
| 3.3 | CI depth and OIDC        | Caching, matrix builds, environments, GitHub-to-AWS login with OIDC instead of stored keys |
| 3.4 | Pipeline 2: Docker + ECR | Build, scan with Trivy, push to ECR, deploy the image to EC2                               |
| 3.5 | Pipeline 3: ECS Fargate  | ECS service behind an ALB, rolling deploys, rollback, Secrets Manager, CloudWatch logs     |
| 3.6 | Deployment platform      | Deployment history, one-click rollback, alarms, teardown and rebuild in one command        |

**Decisions at the start:** a monthly AWS budget for ECS, ALB and RDS. A NAT gateway alone costs about $33/month even when idle, so the design avoids it or tears it down.

## Phase 4: System design and the event-driven e-commerce system

You build Project 2 (Distributed E-Commerce Order Processing System).

| ID  | Checkpoint                                    | What you build                                                         |
| --- | --------------------------------------------- | ---------------------------------------------------------------------- |
| 4.1 | System design method                          | Requirements, estimates, APIs, data model, trade-offs, written designs |
| 4.2 | Modular monolith and schema                   | Products, inventory, carts, orders, payments; foreign keys and indexes |
| 4.3 | Synchronous order flow                        | The full order flow in one service, with failure handling at each step |
| 4.4 | RabbitMQ                                      | Exchanges, routing keys, acknowledgments, dead-letter queues, retries  |
| 4.5 | Transactional outbox and idempotent consumers | Outbox relay, consumers that handle duplicates, exponential backoff    |
| 4.6 | Saga and order state machine                  | Orchestrated saga with compensation, eventual consistency              |
| 4.7 | Redis cache, carts and locks                  | Product cache, cart storage, rate limiting, distributed locks          |
| 4.8 | Service extraction and ECS deploy             | Extract services along proven boundaries, staging and production       |

**Decisions at the start:** where RabbitMQ runs (Amazon MQ or self-hosted) and what that costs.

## Phase 5: Production hardening

You harden Project 2.

| ID  | Checkpoint                       | What you build                                                                |
| --- | -------------------------------- | ----------------------------------------------------------------------------- |
| 5.1 | Test strategy                    | Test pyramid, contract tests, test data, coverage that means something        |
| 5.2 | Security                         | OWASP Top 10, PortSwigger labs, a threat model, dependency and image scanning |
| 5.3 | Observability                    | OpenTelemetry traces, metrics and logs; dashboards and alerts                 |
| 5.4 | Load testing                     | k6 at 100, 500 and 1,000 virtual users; honest results and fixes              |
| 5.5 | Resilience and failure injection | Timeouts, retries, circuit breakers, killing dependencies on purpose          |
| 5.6 | Release workflows                | Separate workflows for tests, builds, migrations, deploys and rollback        |

**Decisions at the start:** where telemetry goes (CloudWatch, Grafana Cloud free tier, or self-hosted).

## Phase 6: AI engineering and the knowledge assistant

You build Project 3 (AI-Powered Enterprise Knowledge Management & RAG Platform).

| ID  | Checkpoint                  | What you build                                                                                 |
| --- | --------------------------- | ---------------------------------------------------------------------------------------------- |
| 6.1 | LLM fundamentals            | Tokens, context windows, sampling, structured output; one layer over OpenAI, Gemini and Ollama |
| 6.2 | Document ingestion          | Upload, extraction, chunking, embeddings into Qdrant, filtered per tenant                      |
| 6.3 | RAG with citations          | Retrieval, reranking, prompt construction, answers with source citations                       |
| 6.4 | Evaluations in CI           | Retrieval and answer-quality evals that run on every pull request                              |
| 6.5 | Agents and MCP              | Tool calling, an agent loop with limits, and an MCP server for your tools                      |
| 6.6 | AI security and cost limits | Prompt-injection defenses, data protection, token budgets per tenant                           |
| 6.7 | Deploy and monitor          | ECS deploy with token, latency, retrieval-quality and cost monitoring                          |

**Decisions at the start:** model providers and a monthly API budget. Model APIs change fastest, so this phase starts with fresh research.

## Phase 7 (optional): Real-time ride-hailing backend

You build Project 4 (Scalable Real-Time Ride-Hailing & Driver Matching System) from scratch. Don't reuse your employer's code or confidential information.

| ID  | Checkpoint                    | What you build                                                            |
| --- | ----------------------------- | ------------------------------------------------------------------------- |
| 7.1 | Ride lifecycle and data model | Ride state machine, fares, drivers and passengers                         |
| 7.2 | Live location and matching    | Location updates, Redis GEO, matching engine                              |
| 7.3 | Real-time at scale            | Socket.io across several instances, horizontal scaling, graceful shutdown |
| 7.4 | Scheduled rides and payments  | Job scheduling, idempotent payments, notifications                        |
| 7.5 | Deploy and load test          | ECS deploy, monitoring, k6 tests of location updates and matching         |

**Decisions at the start:** whether to do this phase at all. It helps most if you target companies building real-time systems.

## CI/CD pipelines

You build your three pipelines in sequence and skip Kubernetes until all three work.

| Pipeline                                     | Checkpoint | Project             |
| -------------------------------------------- | ---------- | ------------------- |
| CI: lint, typecheck, tests on every push     | 1.4        | SaaS platform       |
| Pipeline 1: SSH deploy to EC2 with PM2       | 2.7        | SaaS platform       |
| Pipeline 2: Docker, Trivy, ECR, EC2          | 3.4        | Deployment platform |
| Pipeline 3: ECS Fargate behind an ALB        | 3.5        | Deployment platform |
| Staging and production, migrations, rollback | 4.8, 5.6   | E-commerce          |

## Production checklist

Each item from your checklist first appears here. Later projects reuse what fits their architecture.

| Category            | Implementation             | First appears                        |
| ------------------- | -------------------------- | ------------------------------------ |
| Architecture        | Modular architecture       | 1.4                                  |
| Code quality        | ESLint + Prettier          | 1.1                                  |
| Validation          | Zod                        | 1.1                                  |
| Authentication      | JWT + refresh tokens       | 1.6                                  |
| Authorization       | RBAC                       | 1.7                                  |
| Database            | PostgreSQL                 | 1.5                                  |
| Caching             | Redis                      | 1.9                                  |
| API documentation   | OpenAPI (Swagger)          | 1.12                                 |
| Unit testing        | Vitest                     | 1.1                                  |
| Integration testing | Supertest + Testcontainers | 1.4                                  |
| Load testing        | k6                         | 5.4                                  |
| Containerization    | Docker                     | 2.3                                  |
| Reverse proxy       | Nginx                      | 2.4                                  |
| CI/CD               | GitHub Actions             | 1.4 (CI), 2.7 (CD)                   |
| Cloud               | AWS                        | 2.6                                  |
| Container registry  | ECR                        | 3.4                                  |
| Deployment          | ECS                        | 3.5                                  |
| Monitoring          | CloudWatch                 | 2.6                                  |
| Observability       | OpenTelemetry              | 5.3                                  |
| Security            | OWASP + Trivy              | 1.12 (self-review), 3.4 (Trivy), 5.2 |
| Infrastructure      | Terraform                  | 3.2                                  |

Later: SonarQube and Kubernetes, after Pipeline 3 works.

## Resume rules

- A bullet goes on your resume only after you built it and, for performance claims, measured it. The bullet formats in your roadmap are targets, not claims.
- Each checkpoint review tells you which bullet you have now earned.
- Describe the engineering ("implemented refresh-token rotation with reuse detection"), not the stack list ("used Node.js and PostgreSQL").

## Resources

Lessons link to the official docs for each topic. These are the resources from your roadmap:

| Area          | Resource                                                                    |
| ------------- | --------------------------------------------------------------------------- |
| Backend       | [Node.js documentation](https://nodejs.org/docs/latest/api/)                |
| System design | [System Design Primer](https://github.com/donnemartin/system-design-primer) |
| Database      | [PostgreSQL documentation](https://www.postgresql.org/docs/)                |
| Redis         | [Redis University](https://university.redis.io/)                            |
| Linux         | [Linux Journey](https://linuxjourney.com/)                                  |
| Nginx         | [Nginx documentation](https://nginx.org/en/docs/)                           |
| AWS           | [AWS Skill Builder](https://skillbuilder.aws/)                              |
| Docker        | [Docker documentation](https://docs.docker.com/)                            |
| CI/CD         | [GitHub Actions documentation](https://docs.github.com/en/actions)          |
| Terraform     | [Terraform tutorials](https://developer.hashicorp.com/terraform/tutorials)  |
| Security      | [PortSwigger Web Security Academy](https://portswigger.net/web-security)    |
| Monitoring    | [OpenTelemetry documentation](https://opentelemetry.io/docs/)               |
| Load testing  | [Grafana k6 documentation](https://grafana.com/docs/k6/latest/)             |
