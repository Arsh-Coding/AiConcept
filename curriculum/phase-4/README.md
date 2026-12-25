# Phase 4: System design and the event-driven e-commerce system

**Goal:** a designed, defended order processing system (Project 2) in which inventory, payments and notifications react to orders through RabbitMQ and stay correct when any step fails, times out or runs twice: no oversold stock, no double charges, no lost events. It starts as one modular service and ends as three services on ECS.

**Resume title when done:** Distributed E-Commerce Order Processing System. Phase 5 hardens it.

Written December 2026. Kiro re-checks versions, prices and service limits at each `/checkpoint-start`.

## Decisions at the start of this phase

- **Where RabbitMQ runs in the cloud, and what it costs.** Write the choice in the 4.4 ADR; it gets deployed in 4.8. December 2026 prices in us-east-1:
  - [Amazon MQ for RabbitMQ](https://aws.amazon.com/amazon-mq/pricing/): RabbitMQ 4.x runs only on `mq.m7g` instances. A single-instance `mq.m7g.medium` broker is $0.1367 per hour (about $100 a month), a three-node cluster $0.41 per hour (about $299 a month), plus $0.10 per GB-month of storage. The $0.027-per-hour `mq.t3.micro` only runs RabbitMQ 3.13. AWS patches and backs it up; connections are TLS only, RabbitMQ 4 brokers publish no per-queue CloudWatch metrics (use the management API), and plugins are limited to [AWS's list](https://docs.aws.amazon.com/amazon-mq/latest/developer-guide/rabbitmq-basic-elements-plugins.html), which has no delayed-message plugin.
  - Self-hosted on EC2: a `t4g.small` (2 vCPU, 2 GiB) is $0.0168 per hour (about $12 a month) plus gp3 storage at $0.08 per GB-month. You own upgrades, backups, TLS and monitoring, and one node has no replication.
  - On ECS, the broker would need storage that outlives its tasks and a stable node name (RabbitMQ keeps its data under the node name); the program doesn't set that up.
- **RabbitMQ version.** The program pins 4.2 (`rabbitmq:4.2-management-alpine`), which every Amazon MQ RabbitMQ 4 broker supports. As of December 2026, Amazon MQ offers 4.2 and 4.3 and recommends 4.3, 4.2's community support ended on July 31, 2026, and 4.4 is the newest open-source release ([release information](https://www.rabbitmq.com/release-information)). The lab passes on 4.2, 4.3 and 4.4; the one behavior difference it touches (4.3 stops counting `nack` requeues toward the delivery limit) is in lesson 4.4. At `/checkpoint-start 4.4`, pick the newest version your cloud choice supports and pin it in Compose and the lab (`RABBITMQ_IMAGE=... npm run lab 4.4`).
- **Whether AWS SQS is an optional extension.** SQS has no broker to run and costs $0.40 per million standard requests after 1 million free each month (December 2026, [pricing](https://aws.amazon.com/sqs/pricing/)), but it has no exchanges (SNS topics with filter policies do the routing), uses visibility timeouts instead of acks, and delays messages by at most 15 minutes. It fits as a 4.8 stretch: a second adapter behind the same publisher and consumer interfaces.

## Checkpoints

| ID  | Checkpoint                                                                 | Lab                                                    | E-commerce build                                                             |
| --- | -------------------------------------------------------------------------- | ------------------------------------------------------ | ---------------------------------------------------------------------------- |
| 4.1 | [System design method](4.1-system-design-method.md)                        |                                                        | `docs/design.md`, reviewed like an interview                                 |
| 4.2 | [Modular monolith and schema](4.2-modular-monolith.md)                     | [4.2-modules](../../labs/exercises/4.2-modules/)       | Skeleton, modules, constrained schema, catalog, stock, carts, boundary check |
| 4.3 | [Synchronous order flow](4.3-sync-order-flow.md)                           | [4.3-order-flow](../../labs/exercises/4.3-order-flow/) | FakePay, idempotent `POST /orders`, failure matrix                           |
| 4.4 | [RabbitMQ](4.4-rabbitmq.md)                                                | [4.4-rabbitmq](../../labs/exercises/4.4-rabbitmq/)     | Topology, email consumer, retries, dead-letter tooling                       |
| 4.5 | [Transactional outbox and idempotent consumers](4.5-outbox-idempotency.md) | [4.5-outbox](../../labs/exercises/4.5-outbox/)         | Outbox, relay process, idempotent consumers, chaos drill                     |
| 4.6 | [Saga and order state machine](4.6-saga-state-machine.md)                  | [4.6-saga](../../labs/exercises/4.6-saga/)             | Asynchronous orders, orchestrated saga with compensations                    |
| 4.7 | [Redis cache, carts and locks](4.7-redis-cache-locks.md)                   | [4.7-locks](../../labs/exercises/4.7-locks/)           | Product cache, carts in Redis, rate limits, fenced lock                      |
| 4.8 | [Service extraction and ECS deploy](4.8-service-extraction.md)             |                                                        | Payments and notifications services, staging and production on ECS           |

## The project

- **Code:** `projects/ecommerce`, its own Git repository. You create it in 4.1 with only `docs/design.md`; the skeleton arrives in 4.2.
- **Spec:** [ecommerce-spec/SPEC.md](ecommerce-spec/SPEC.md) defines the conventions, configuration, module ownership, FakePay, message names and the Given/When/Then criteria for 4.2–4.8. Phase 5 adds `curriculum/phase-5/hardening-spec/SPEC.md` on top of it.
- **Tests:** you write them from the criteria, as you have since 1.9. Write the test list first and have Kiro review it for missed cases.
- **Generated for you:** the skeleton at `/checkpoint-start 4.2` (a repeat of 1.4: config, deps, app, server, logging, errors, health, shutdown, CI, test harness), the identity module (a repeat of 1.6), FakePay at 4.3 (a test double), and test harness changes such as RabbitMQ and Valkey containers. You review generated code and explain it before you commit it.
- **Decisions:** an ADR in `docs/adr/` for each checkpoint's main choice. Phase 4's ADRs are the material for "why RabbitMQ?", "why a saga?" and "why not microservices from day one?".

## The stack

Everything from the [Phase 1 stack](../phase-1/README.md#the-stack) stays (Node 24, TypeScript, Express 5, Zod, PostgreSQL 18 with Kysely, Valkey with ioredis, pino, Vitest, Testcontainers, GitHub Actions). Phase 4 adds:

| Layer                 | Choice                                         | Why                                                                                                                                                  |
| --------------------- | ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Message broker        | RabbitMQ 4.2, quorum queues, management plugin | Exchanges route by key, consumers ack each message, TTL and dead-letter exchanges give retries; quorum queues replicate with Raft; Amazon MQ runs it |
| AMQP client           | amqplib 2.x                                    | The common Node client: confirm channels, manual acks, and opt-in connection recovery through `connect` options                                      |
| Payment provider      | FakePay, inside the repo                       | Declines, slow calls, errors and lost responses on demand, the same way every test run                                                               |
| Diagrams              | Mermaid                                        | Sequence and ER diagrams that render on GitHub                                                                                                       |
| Event contracts (4.8) | Zod schemas in `packages/contracts`            | One schema validates producers and consumers and gives both the TypeScript types                                                                     |
| Cloud (4.8)           | ECS Fargate through the Phase 3 platform       | Staging and production reuse Project 5's Terraform modules and pipelines                                                                             |

## What this phase doesn't cover

Kafka and log-based streaming (RabbitMQ streams appear only as a contrast), Kubernetes, real payment providers (Project 1 has Stripe), shipping, tax, search and a storefront UI: the API is exercised through tests and HTTP calls. Security testing, load tests, tracing and failure injection on this system are Phase 5.
