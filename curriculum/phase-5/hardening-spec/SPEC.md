# E-commerce production hardening: specification

Phase 5 takes the shop from Phase 4 (Project 2) and proves it can be trusted: tested by risk, attacked on purpose, observable, measured under load, stable when a dependency fails, and released without downtime. No new shop features arrive, apart from two that exist to be secured (image import and FakePay webhooks). This spec is the contract you write tests from. It builds on the [e-commerce spec](../../phase-4/ecommerce-spec/SPEC.md): modules, services, events, commands, queues, order states, FakePay tokens and configuration keep their names, and every criterion from 4.2–4.8 still holds.

## Contents

- [Conventions](#conventions)
- [Configuration](#configuration)
- [5.1 Tests](#51-tests)
- [5.2 Security](#52-security)
- [5.3 Observability](#53-observability)
- [5.4 Load testing](#54-load-testing)
- [5.5 Resilience](#55-resilience)
- [5.6 Releases](#56-releases)

## Conventions

The [SaaS conventions](../../phase-1/saas-spec/SPEC.md#conventions) and the differences in the [e-commerce spec](../../phase-4/ecommerce-spec/SPEC.md) apply. In addition:

- **Code** stays in `projects/ecommerce`. Changes to reusable workflows and Terraform modules go to `projects/deploy-platform`.
- **Drills and experiments** are criteria too. Their evidence is a document in `docs/` with the date, the commit, the commands and the result.
- **Numbers** in documents come from a run you can point to. Write "not measured" where there is none.
- **Safety.** Load, attacks and injected failures run only against your own local or staging environment.

## Configuration

These variables are added to the ones in the e-commerce spec, validated with Zod at startup by the services that use them.

| Variable                      | From | Purpose                                                                            | Local value (`.env.example`) |
| ----------------------------- | ---- | ---------------------------------------------------------------------------------- | ---------------------------- |
| `IMAGE_DIR`                   | 5.2  | Directory for imported product images                                              | `./data/images`              |
| `IMAGE_MAX_BYTES`             | 5.2  | Largest image the import accepts, default `5000000`                                | `5000000`                    |
| `FAKEPAY_WEBHOOK_SECRETS`     | 5.2  | Comma-separated HMAC secrets, newest first; two during a rotation                  | `whsec_local`                |
| `WEBHOOK_TOLERANCE_SECONDS`   | 5.2  | Accepted clock difference of a signed webhook, default `300`                       | `300`                        |
| `OTEL_SERVICE_NAME`           | 5.3  | `shop-api`, `shop-worker`, `shop-relay`, `shop-payments` or `shop-notifications`   | per process                  |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | 5.3  | OTLP over HTTP endpoint; telemetry is off when it's missing                        | `http://localhost:4318`      |
| `OTEL_TRACES_SAMPLER`         | 5.3  | Sampler of the OpenTelemetry SDK                                                   | `parentbased_traceidratio`   |
| `OTEL_TRACES_SAMPLER_ARG`     | 5.3  | Share of new traces to keep                                                        | `1.0`                        |
| `REQUEST_DEADLINE_MS`         | 5.5  | Budget of one HTTP request in the API, default `10000`                             | `10000`                      |
| `DB_CONNECT_TIMEOUT_MS`       | 5.5  | Wait for a pool connection, default `2000`                                         | `2000`                       |
| `DB_STATEMENT_TIMEOUT_MS`     | 5.5  | PostgreSQL `statement_timeout` of runtime connections, default `5000`              | `5000`                       |
| `REDIS_COMMAND_TIMEOUT_MS`    | 5.5  | ioredis `commandTimeout`, default `200`                                            | `200`                        |
| `FAKEPAY_MAX_ATTEMPTS`        | 5.5  | Attempts per FakePay call, the first one included, default `3`                     | `3`                          |
| `FAKEPAY_RETRY_BUDGET`        | 5.5  | Retries allowed per 100 calls over 60 seconds, default `10`                        | `10`                         |
| `FAKEPAY_MAX_CONCURRENT`      | 5.5  | FakePay calls running at once per process, default `20`                            | `20`                         |
| `FAKEPAY_MAX_QUEUE`           | 5.5  | FakePay calls waiting per process, default `10`                                    | `10`                         |
| `FAKEPAY_BREAKER_OPEN_MS`     | 5.5  | How long the breaker stays open before a trial call, default `10000`               | `10000`                      |
| `MAX_IN_FLIGHT_REQUESTS`      | 5.5  | Requests the API works on at once before it sheds load, default `200`              | `200`                        |
| `FLAGS_FILE`                  | 5.6  | Path of the flag file; without it every flag evaluates to the code's default value | `./flags.json`               |
| `FLAGS_REFRESH_SECONDS`       | 5.6  | How often the flag file is read again, default `30`                                | `30`                         |

`PAYMENT_TIMEOUT_MS` (from 4.3) stays the timeout of one FakePay attempt.

## 5.1 Tests

- **Risk map.** `docs/testing.md` lists every row of `docs/failure-points.md` plus the failures 4.4–4.8 added (lost publish, duplicate delivery, poison message, stale event, stuck saga, stale cache, one service deployed alone), each with the tier and the name of the test that catches it. A row without a test says why.
- **Producer contracts.** Given any event or command a service writes to its outbox in a test, when `verifyProducer` checks it, then it matches its schema in `packages/contracts`. Given a payload with a missing or mistyped field, then the test fails and names the path.
- **Consumer contracts.** Given every example of every message type a service consumes, also with an unknown field added at every level, then the consumer handles it without an error.
- **Compatibility gate.** Given a pull request that changes a contract, when CI compares it with `main`, then an added optional field passes, and a removed, renamed, retyped or newly required field in the same `version` fails and names the direction that breaks.
- **Properties.** Money: `allocate` always sums to the original amount, and formatting then parsing returns the same amount. Orders: for any delivery order, duplicates and cancels, a finished order never holds stock and a charge at the same time unless it's `confirmed`, and terminal states never change. A failure prints its seed.
- **Mutation score.** StrykerJS runs on `src/modules/orders/**`. The score before and after your additions is in `docs/testing.md`, and every surviving mutant is killed or justified. The nightly job fails below the threshold you chose.
- **Isolation.** Given the suite runs with files in parallel and in random order, then it passes. No test depends on data another test created.
- **No sleeps.** Given any test of a consumer, then it waits for an outcome with a deadline. A lint rule or a script fails CI on a fixed sleep in a test.
- **Flake hunt.** A nightly workflow runs the suite 20 times and once shuffled. A test that failed once is quarantined with an issue, an owner and a deadline.
- **Tiers.** Push: lint, types, unit and contract tests in under 3 minutes. Pull request: integration tests with containers. Merge: image, staging, smoke test. Nightly: mutation tests, flake hunt, long property runs. The measured durations are in `docs/testing.md`.

Artifacts: `docs/testing.md`; ADR on the test strategy.

## 5.2 Security

Two features arrive here because they are worth attacking:

| Endpoint                         | Who     | Request                                                  | Success                                             | Failures                                                                                    |
| -------------------------------- | ------- | -------------------------------------------------------- | --------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `POST /admin/products/:id/image` | Admin   | `{ "url": string }`                                      | `200 { product }` with `imageUrl: "/images/<name>"` | `400 image-url-not-allowed`, `422 image-invalid`, `502 image-fetch-failed`, `404`, `403`    |
| `GET /images/:name`              | Public  |                                                          | `200` with the image and `X-Content-Type-Options`   | `404`                                                                                       |
| `POST /webhooks/fakepay`         | FakePay | Raw JSON body, `FakePay-Signature: t=<seconds>,v1=<hex>` | `204`                                               | `400 invalid-signature` for a missing, malformed, expired or wrong signature, or a bad body |

- **BOLA.** Given customers A and B, when B calls any order or cart route with A's IDs, then the response is `404` with the same body as for an unknown ID, and an `authz_fail` event is logged.
- **BFLA.** Given a customer token, when it calls every route under `/admin/` and `/payments/`, then each answers `403`. The test lists the routes from the router, so a new admin route is covered without a new test.
- **Mass assignment.** Given `POST /orders` with extra fields such as `totalMinor`, `status`, `customerId` or `unitPriceMinor`, then they change nothing: the total comes from the catalog.
- **Bad quantities.** Given quantities of 0, -1, 1.5, 100, `"1"` and 1e309, then each is `400 validation-error`, and the database constraint rejects them too when a test writes directly.
- **Last unit.** Given 1 unit in stock and 20 customers ordering it in parallel, then exactly one order is `confirmed`, 19 are `rejected`, and stock never goes below zero.
- **Rate limits.** Given 11 orders in a minute from one customer, then the eleventh is `429`, also when the requests carry different `X-Forwarded-For` values.
- **SSRF.** Given an image URL with a private, loopback, link-local or metadata address in any notation, a scheme other than `https`, a port other than 443, credentials in the URL, or a host name that resolves to such an address, then the answer is `400 image-url-not-allowed`, no connection is opened, and an `ssrf_blocked` event is logged. The connection goes to the address that was checked. Redirects are followed at most 3 times, each hop checked like the first URL.
- **Image limits.** Given a body larger than `IMAGE_MAX_BYTES`, a response that takes more than 10 seconds, or bytes that aren't PNG, JPEG or WebP (checked by content, not by the header), then nothing is stored.
- **Path traversal.** Given `GET /images/` followed by `..%2f..%2f.env`, `..%252f.env`, `%00`, backslashes or a drive letter, then the answer is `404` and no file outside `IMAGE_DIR` is read.
- **Webhook signatures.** Given a webhook signed with any of the current secrets within `WEBHOOK_TOLERANCE_SECONDS`, then it's accepted. Given a changed byte, an old timestamp, or no signature, then `400`. Given the same signed request twice, then the second is `204` and does nothing.
- **Webhooks are hints.** Given a correctly signed webhook that claims an authorization succeeded, when FakePay's lookup says otherwise, then the order doesn't move.
- **Security events.** Every event has `event`, `userId`, `ip`, `target`, `outcome` and `requestId`: `authn_login_success`, `authn_login_fail`, `authz_fail`, `input_validation_fail`, `rate_limited`, `webhook_signature_fail`, `ssrf_blocked`, `admin_change`. Given any test, then no log line contains a password, token, cookie, card token or webhook secret.
- **Alert.** Given 10 `authz_fail` events from one user within 5 minutes, or one `webhook_signature_fail`, then an alert reaches you.
- **Scanning.** CI fails on a dependency or image finding at or above the gate, on a secret in the diff, and on an unpinned action. Exceptions have a reason and an expiry date, and an expired exception fails CI. FakePay's `POST /faults` isn't reachable in staging or production.

Artifacts: `docs/threat-model.md` (Mermaid data flow diagram with trust boundaries, STRIDE table, ranked threats with an issue for each mitigation); `docs/security/portswigger.md`; ADR on the security posture.

## 5.3 Observability

- **One trace per order.** Given an order placed with `tok_approve`, then one trace contains the `POST /orders` server span, the outbox publish, each command and event as a PRODUCER and a CONSUMER span, the FakePay calls, and the email. Its processes are `shop-api`, `shop-relay`, `shop-worker`, `shop-payments` and `shop-notifications`.
- **Outbox context.** Every `outbox` row stores the `traceparent` of the context that wrote it, and the relay's PRODUCER span has it as its parent. Given a row without one, then it's published in a new trace.
- **Bad input.** Given a malformed, all-zero or 10 kB `traceparent` on a request or a message, then it's processed normally in a new trace.
- **Retries stay in the trace.** Given a message that is retried twice, then its three processing spans share a trace, and the failed ones have status ERROR and `error.type`.
- **Logs join traces.** Given any log line written while a request or message is handled, then it has `trace_id`, `span_id`, and `requestId` or `correlationId`.
- **Request metrics.** `http.server.request.duration` is a histogram in seconds with `http.route`, `http.request.method` and `http.response.status_code`, and has a bucket bound at 0.3 s. Unknown paths share one label value.
- **Order-flow metrics.**

  | Metric                         | Type      | Labels                               |
  | ------------------------------ | --------- | ------------------------------------ |
  | `shop.orders.finished`         | Counter   | `status`, `cancellation_reason`      |
  | `shop.order.duration`          | Histogram | `status` (from placed to final)      |
  | `shop.orders.open`             | Gauge     | `status` (non-final orders)          |
  | `shop.outbox.oldest_age`       | Gauge     | `service`                            |
  | `shop.queue.messages`          | Gauge     | `queue`, `state` (`ready`/`unacked`) |
  | `shop.consumer.outcomes`       | Counter   | `queue`, `outcome`                   |
  | `shop.fakepay.client.duration` | Histogram | `operation`, `outcome`               |

- **Bounded labels.** Given a test run with 100 customers and orders, then no label value contains an ID, an email, a path with an ID or an error message.
- **Telemetry never hurts.** Given the OTLP endpoint is down or hangs, then requests succeed with normal latency and shutdown still finishes within `SHUTDOWN_TIMEOUT_MS`. Given `SIGTERM`, then the finished spans are flushed.
- **No secrets in telemetry.** Spans and labels hold no request bodies, tokens, emails or SQL parameter values.
- **SLOs,** each over 30 days:

  | SLO                | Good event ÷ valid event                                                                  | Objective |
  | ------------------ | ----------------------------------------------------------------------------------------- | --------- |
  | Availability       | Responses without a `5xx` ÷ all requests except `/healthz` and `/readyz`                  | 99.9%     |
  | Latency            | Requests answered within 300 ms ÷ all successful requests                                 | 95%       |
  | Orders that finish | Orders in `confirmed`, `rejected` or `cancelled` within 60 s of being placed ÷ all orders | 99%       |

- **Alerts.** The page and ticket rules of the SRE workbook apply to the availability and order SLOs, with a minimum number of requests. DLQ messages, `stuck` orders and an outbox older than 5 minutes open a ticket. Every alert links to a runbook entry.
- **Incident drill.** Given FakePay slowed with `FAKEPAY_SLOW_MS`, then an alert fires, and the runbook records the path from the alert to the slow span with the time of each step.

Artifacts: dashboards and alert rules in `observability/`; the drill in `docs/runbook.md`; ADR on the telemetry destination.

## 5.4 Load testing

- **Scenarios.** `load/browse.ts`, `load/checkout.ts` and `load/mixed.ts` (90% browse, 8% cart, 2% checkout, with think time) are type-checked in CI. `checkout.ts` polls each order until it's final and records the time in its own Trend.
- **Data.** `npm run load:seed` creates 10,000 products and 1,000 customers with tokens. Given `NODE_ENV=production`, then it exits non-zero and writes nothing. Running it twice changes nothing.
- **Fresh requests.** Every order uses a new `Idempotency-Key`, and no customer exceeds `ORDER_RATE_LIMIT_PER_MINUTE`. A run with `429` responses is a failed measurement.
- **Thresholds.** Per scenario tag: `http_req_failed` below 1%, p95 below 300 ms for browse, `dropped_iterations` equal to 0. k6 exits non-zero when one fails.
- **Runs.** At 100, 500 and 1,000 VUs (or the arrival rates they produce): 2 minutes of warm-up left out, 10 minutes measured, three times, from a machine that isn't the system under test and stays below 80% CPU.
- **Backlog.** After each run the report states how long the queues and the outbox took to drain, and that every accepted order reached a final state.
- **Bottleneck.** The first bottleneck is named with its evidence, fixed with one change, and measured again with the same test.
- **Smoke.** `npm run load:smoke` runs `mixed.ts` for 30 seconds with thresholds and passes on a local stack.

Artifacts: `docs/load-test-report.md` (environment, versions, data, scenario mix, results per run with p50, p95, p99, error rate and throughput, server-side evidence, before and after, caveats, prediction against result); ADR on capacity and targets.

## 5.5 Resilience

- **Every call has a timeout.** Given a dependency that accepts connections and never answers (PostgreSQL, Valkey, RabbitMQ, FakePay, SMTP), then each call fails within its configured time, and the pool connection or slot is free again. `docs/timeouts.md` lists every call.
- **Request deadline.** Given `REQUEST_DEADLINE_MS` has passed, then the API answers `503 deadline-exceeded` and starts no further call for that request. Given the client disconnects, then running calls are aborted.
- **Retries.** Given FakePay answers `503` twice and then succeeds, then the payment succeeds with one charge, under one idempotency key. Given `402`, then there is one call. Given `Retry-After: 2`, then the next attempt waits at least 2 seconds.
- **Retry budget.** Given FakePay fails every call for 5 minutes, then the calls it receives stay below 1.2 times the original calls.
- **Breaker.** Given at least half of the last 20 FakePay calls failed or timed out (with at least 10 calls seen), then the breaker opens, calls fail at once, and a `breaker_opened` event is logged. After `FAKEPAY_BREAKER_OPEN_MS`, 3 successful trial calls close it. Declines don't count as failures.
- **Waiting commands.** Given the breaker is open, then payments stops consuming `payments.commands`, no command reaches the DLQ because of the outage, and `POST /orders` still answers `202`. Given FakePay is back, then every waiting order finishes, and none is charged twice.
- **Expired commands.** Every `payments.authorize` command carries `expiresAt`, the expiry of its reservations. Given a command handled after that moment, then payments looks its idempotency key up: an existing authorization is reported, and otherwise it answers `payment.failed` with reason `timeout` without a new charge.
- **Bulkhead.** Given FakePay takes 4 seconds per call and 100 commands arrive, then at most `FAKEPAY_MAX_CONCURRENT` calls run at once per process, and the payments service still answers `GET /payments/orders/:orderId` within its normal time.
- **Load shedding.** Given more than `MAX_IN_FLIGHT_REQUESTS` requests in progress, then further ones get `503 overloaded` with `Retry-After` in under 50 ms, `/healthz` and `/readyz` still answer, and throughput of accepted requests stays at its level before the overload.
- **Dependency restarts.** Given PostgreSQL or RabbitMQ restarts, then every process reconnects without being restarted, readiness fails meanwhile, liveness doesn't, and no accepted order is lost.
- **Experiments.** `docs/resilience-experiments.md` covers at least: kill PostgreSQL, kill RabbitMQ, kill the payments service, 2 seconds of latency on FakePay, pause Valkey. Each has the steady state as a number, the hypothesis, the blast radius, the abort condition, the observation, and the fix with its test.

Artifacts: `docs/timeouts.md`; `docs/resilience-experiments.md`; ADR on degraded modes.

## 5.6 Releases

- **Separate workflows.** `ci.yml`, `build.yml`, `migrate.yml`, `deploy.yml` and `rollback.yml` run on their own, and each job has only the permissions it needs. Given a broken build on `main`, then `rollback.yml` still works.
- **One digest.** Given a release, then staging and production run the same `sha256` digest, and production waits for an approval after staging's smoke test passed.
- **Migrations once.** Given two `migrate.yml` runs at the same moment, then one applies the migrations and the other waits and finds nothing to do. Given a migration fails, then no service is deployed.
- **Migration gate.** `npm run migrations:lint` fails CI on any finding of your lab's `lintMigration` in a changed migration, unless the exceptions file has it with a reason. Migrations in `migrations/non-transactional/` hold one statement each and are linted with `transactional: false`.
- **Compatible with both neighbors.** Given the schema after any migration, then the previous release's integration tests pass against it. CI checks this by running the tests of the last released commit on the new schema.
- **Flags.** `flags.json` is validated with Zod and read again every `FLAGS_REFRESH_SECONDS`. Given an invalid file, then the last good version stays in use and an error is logged. Given no file at startup, then the service starts and every flag returns the code's default. Given a flag switched off, then every task follows within `FLAGS_REFRESH_SECONDS` plus 5 seconds.
- **Stable rollouts.** Given a rollout raised from 5% to 25%, then every customer who had the feature keeps it.
- **Flag debt.** Every flag has `owner`, `kind` (`release`, `ops`, `experiment` or `permission`) and, for release flags, `expiresOn`. Given a release flag past that date, then CI fails.
- **Rename without downtime.** `orders.total_minor` becomes `orders.total_amount_minor` across three releases and a final contract migration, while `load/mixed.ts` runs. Every k6 run ends with zero failed requests, one rollback from release 2 to release 1 included, and the API's `totalMinor` never changes.
- **Rollback.** Given the previous release's digest, then `rollback.yml` brings it back without running migrations, and the runbook states how long it took.

Artifacts: `docs/runbook.md` sections on releasing, both kinds of rollback and failed migrations; the k6 summaries of the rename; ADR on releases and rollback.
