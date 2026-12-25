# Phase 5: Production hardening

**Goal:** the e-commerce system from Phase 4 is tested by risk, attacked and fixed, observable from an alert down to a span, measured under load, stable when its dependencies fail, and released without downtime. Every claim has a document or a recorded run behind it.

**Resume title when done:** Distributed E-Commerce Order Processing System, now with measured numbers. The bullets may quote `docs/load-test-report.md` and nothing you didn't measure.

Written December 2026. Kiro re-checks versions, prices and service limits at each `/checkpoint-start`.

## Decisions at the start of this phase

- **Where telemetry goes in the cloud.** Local development uses `grafana/otel-lgtm` in Compose, whatever you choose. All three options take OTLP, so the application code is the same and the choice can change later. Decide in the 5.3 ADR; December 2026 prices:
  - [Grafana Cloud](https://grafana.com/pricing/): the free plan includes 10,000 active metric series, 50 GB of logs and 50 GB of traces a month with 14 days of retention, which this project doesn't fill. The Pro plan starts at $19 a month plus usage. It has the same dashboards and query languages as the local stack.
  - [CloudWatch](https://aws.amazon.com/cloudwatch/pricing/): takes logs, metrics and traces on its own [OTLP endpoints](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/CloudWatch-OTLPEndpoint.html), with IAM instead of an API key, next to the alarms you already have from 3.6. Since June 2026, OpenTelemetry metrics cost $0.50 per GB ingested, with 15 months of storage and PromQL queries.
  - Self-hosted Grafana, Tempo, Loki and Prometheus on ECS: no per-GB price, but you run four stateful services, and the system that has to tell you about an outage can go down in it.
- **How long staging stays up.** Load tests, experiments and the rename need it for hours at a time. Staging costs about $72 a month for its tasks alone if it never stops (4.8), so bring it up with `deployctl env up` for a session and take it down after.
- **A budget for load tests.** The generator is one EC2 instance for a few hours. Set the budget alert before 5.4, and stop the instance the same day.

## Checkpoints

| ID  | Checkpoint                                            | Lab                                                          | Hardening build                                                              |
| --- | ----------------------------------------------------- | ------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| 5.1 | [Test strategy](5.1-test-strategy.md)                 | [5.1-testing](../../labs/exercises/5.1-testing/)             | Risk map, message contracts, property and mutation tests, CI tiers           |
| 5.2 | [Security](5.2-security.md)                           | [5.2-security](../../labs/exercises/5.2-security/)           | Threat model, image import, signed webhooks, scanning, security events       |
| 5.3 | [Observability](5.3-observability.md)                 | [5.3-observability](../../labs/exercises/5.3-observability/) | OpenTelemetry in every process, dashboards, SLOs, burn-rate alerts, a drill  |
| 5.4 | [Load testing](5.4-load-testing.md)                   | [5.4-load](../../labs/exercises/5.4-load/)                   | k6 scenarios, runs at 100, 500 and 1,000 VUs, a fixed bottleneck, the report |
| 5.5 | [Resilience and failure injection](5.5-resilience.md) | [5.5-resilience](../../labs/exercises/5.5-resilience/)       | Timeouts, retry budgets, breaker, bulkhead, load shedding, five experiments  |
| 5.6 | [Release workflows](5.6-release-workflows.md)         | [5.6-releases](../../labs/exercises/5.6-releases/)           | Split workflows, migration gate, feature flags, a rename under load          |

The order matters: 5.4 and 5.5 read their results from the dashboards of 5.3, and 5.6 runs the load from 5.4 through its releases.

## The project

- **Code:** `projects/ecommerce`, as it stands after 4.8. Reusable workflows and Terraform modules change in `projects/deploy-platform`.
- **Spec:** [hardening-spec/SPEC.md](hardening-spec/SPEC.md) adds configuration, criteria and required documents per checkpoint on top of the [Phase 4 spec](../phase-4/ecommerce-spec/SPEC.md).
- **Tests:** you write them from the criteria. Drills, experiments and load runs count as evidence when their document names the commit, the commands and the result.
- **Generated for you:** tooling configuration (StrykerJS, the Collector, dashboards' JSON scaffolding), FakePay's signed webhooks, and the k6 project setup. You review it and explain it before you commit it. The threat model, the SLOs, the experiments and the reports are yours, because interviewers ask about those.
- **Decisions:** an ADR in `docs/adr/` for each checkpoint: test strategy, security posture, telemetry destination, capacity, degraded modes, releases and rollback.

## The stack

Everything from [Phase 4](../phase-4/README.md#the-stack) stays. Phase 5 adds:

| Layer                 | Choice                                            | Why                                                                                             |
| --------------------- | ------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Property tests        | fast-check 5                                      | Generates inputs and interleavings nobody would write, and shrinks a failure to a small example |
| Mutation tests        | StrykerJS 10 with the Vitest runner               | Measures whether the tests notice a bug, which coverage can't                                   |
| Security scanning     | npm audit or OSV-Scanner, Trivy, gitleaks, CodeQL | One tool per kind of risk: dependencies, images, secrets, code; all pinned                      |
| Telemetry             | OpenTelemetry SDK for Node, OTLP                  | One instrumentation for any backend, with trace context through HTTP and RabbitMQ               |
| Local telemetry stack | `grafana/otel-lgtm`                               | Collector, Prometheus, Tempo, Loki and Grafana in one development container                     |
| Load generator        | k6 2.x                                            | TypeScript scenarios, open and closed models, thresholds that fail a build                      |
| Fault injection       | Toxiproxy, `docker compose pause`, FakePay faults | Latency, hangs and errors on demand, repeatable in tests                                        |
| Feature flags         | A JSON file and your 5.6 evaluator                | No service to run; the OpenFeature vocabulary keeps a later move to a flag service small        |

## What this phase doesn't cover

Penetration testing by a third party, compliance programs such as PCI DSS and SOC 2, multi-Region failover (a design question in [Q39](../../interview/system-design.md#q39-multi-region-active-active-api)), service meshes, and chaos experiments in production.
