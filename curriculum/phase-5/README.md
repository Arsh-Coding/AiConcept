# Phase 5: Production hardening

**Status:** outline. Kiro details each checkpoint when you reach this phase.

**Goal:** the e-commerce system is tested, secured, observable and measured under load, and you can show the numbers.

**Project:** Project 2, hardened.

## Decisions at the start of this phase

- Where telemetry goes: CloudWatch, Grafana Cloud's free tier, or a self-hosted stack.

## Checkpoints

### 5.1 Test strategy

- The test pyramid for a distributed system: unit, integration, contract and end-to-end tests.
- Test data, flaky tests and how to remove them, coverage that means something.
- Exit sketch: explain which tests would catch each failure from 4.3.

### 5.2 Security

- OWASP Top 10 and the OWASP API Security Top 10, applied to your system.
- PortSwigger Web Security Academy labs for the topics you find weakest.
- A threat model, dependency scanning, image scanning, secrets handling.
- Exit sketch: walk through your threat model and the fixes it produced.

### 5.3 Observability

- OpenTelemetry traces across services and the broker, metrics, structured logs.
- Dashboards for the order flow, alerts on symptoms users would notice.
- Exit sketch: find a slow order from an alert to the span that caused it.

### 5.4 Load testing

- k6 scenarios at 100, 500 and 1,000 virtual users.
- Average and p95 latency, error rate, throughput, database load.
- Fix the first bottleneck, measure again, and write up the results honestly.
- Exit sketch: a short report with before and after numbers. These numbers are what your resume may claim.

### 5.5 Resilience and failure injection

- Timeouts, retries with budgets, circuit breakers, bulkheads.
- Kill PostgreSQL, RabbitMQ or a service on purpose and watch what happens.
- Exit sketch: each failure degrades the system in the way you predicted.

### 5.6 Release workflows

- Separate workflows for tests, image builds, database migrations, deploys and rollback.
- Backward-compatible migrations (expand and contract), feature flags.
- Exit sketch: ship a schema change with zero downtime.
