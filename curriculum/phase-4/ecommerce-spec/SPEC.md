# E-commerce Order Processing: specification

A single-store B2C shop API (Project 2). Customers browse products, fill a cart and place orders; inventory, payments and notifications react to the order, first inside one request (4.3), then through RabbitMQ (4.4–4.6), then as separate services (4.8). This spec is the contract you write tests from: each section lists Given/When/Then criteria for one checkpoint. It defines **behavior** and the shared names (modules, messages, states) that Phase 5 also uses; table design, module internals and library choices beyond the [fixed stack](../README.md#the-stack) are yours, recorded in ADRs.

## Contents

- [Conventions](#conventions)
- [Configuration](#configuration)
- [Domain](#domain)
- [FakePay](#fakepay)
- [Messages](#messages)
- [4.2 Catalog, inventory and carts](#42-catalog-inventory-and-carts)
- [4.3 Synchronous orders](#43-synchronous-orders)
- [4.4 Messaging](#44-messaging)
- [4.5 Outbox and idempotent consumers](#45-outbox-and-idempotent-consumers)
- [4.6 Saga and order states](#46-saga-and-order-states)
- [4.7 Cache, carts and locks](#47-cache-carts-and-locks)
- [4.8 Services and deployment](#48-services-and-deployment)

## Conventions

The [SaaS conventions](../../phase-1/saas-spec/SPEC.md#conventions) apply: JSON with `camelCase` fields, unknown request fields ignored, UUIDs, ISO 8601 UTC timestamps with milliseconds, time from `deps.clock` (tests start at `2030-01-15T09:00:00.000Z`), problem+json errors with `requestId` (and `errors[]` only on `400 validation-error`), and keyset pagination (`?limit=1–100, default 20&cursor=...` → `{ items, nextCursor }`, `400 invalid-cursor`). Differences:

- **No tenants.** There are no organizations. A customer sees only their own carts and orders; another customer's order is `404 not-found`.
- **Roles.** Every user has a `role` claim in the access token: `customer` (everyone who registers) or `admin` (created by the seed script). Routes under `/admin/` need `admin`: a customer gets `403 forbidden`, a missing or invalid token `401 unauthorized`. Product reads are public.
- **Identity** is a repeat of SaaS 1.6: `POST /auth/register`, `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout` and `GET /me` with the same rules, tokens and cookie. Password reset is optional.
- **Money** fields end in `Minor` and hold integers in minor units (cents), next to a `currency` field. The shop sells in `USD` only. Amounts are never floats or strings.
- **Idempotency keys** (from 4.3): `Idempotency-Key` is 1–255 printable ASCII characters (clients send a UUID v4 per attempt), scoped to the authenticated user.
- **Extension members** in problem bodies carry data the client needs, for example `skus` on `out-of-stock` and `orderId` on `payment-declined`.

## Configuration

Read once at startup and validated with Zod, as in the SaaS app. Add variables in the checkpoint that needs them. From 4.2 the project also reads `NODE_ENV`, `HOST`, `PORT`, `LOG_LEVEL`, `SHUTDOWN_TIMEOUT_MS`, `APP_URL`, `JWT_SECRET`, `SMTP_URL` and `MAIL_FROM`, as in the [SaaS spec](../../phase-1/saas-spec/SPEC.md#configuration).

| Variable                                          | From | Purpose                                                                        | Local value (`.env.example`)                           |
| ------------------------------------------------- | ---- | ------------------------------------------------------------------------------ | ------------------------------------------------------ |
| `DATABASE_URL`                                    | 4.2  | Runtime connection as `shop_app` (from 4.8, one database user per service)     | `postgres://shop_app:shop_app@localhost:5432/shop`     |
| `MIGRATION_DATABASE_URL`                          | 4.2  | Migrations as `shop_owner`                                                     | `postgres://shop_owner:shop_owner@localhost:5432/shop` |
| `FAKEPAY_URL`                                     | 4.3  | FakePay base URL                                                               | `http://localhost:4010`                                |
| `PAYMENT_TIMEOUT_MS`                              | 4.3  | Timeout of each FakePay call, default `3000`                                   | `3000`                                                 |
| `IDEMPOTENCY_KEY_TTL_HOURS`                       | 4.3  | How long a response is kept for replays, default `24`                          | `24`                                                   |
| `RESERVATION_TTL_MINUTES`                         | 4.3  | Lifetime of a stock reservation whose order isn't confirmed, default `15`      | `15`                                                   |
| `RABBITMQ_URL`                                    | 4.4  | Broker connection (`amqps://` on Amazon MQ, which only accepts TLS)            | `amqp://shop:shop@localhost:5672`                      |
| `RABBITMQ_PREFETCH`                               | 4.4  | Unacked messages per consumer, default `10`                                    | `10`                                                   |
| `RETRY_DELAYS_MS`                                 | 4.4  | Comma-separated retry delays, one retry queue each, default `1000,10000,60000` | `1000,10000,60000`                                     |
| `OUTBOX_BATCH_SIZE`                               | 4.5  | Rows the relay claims per transaction, default `100`                           | `100`                                                  |
| `OUTBOX_POLL_INTERVAL_MS`                         | 4.5  | Relay poll interval when there was nothing to publish, default `500`           | `500`                                                  |
| `OUTBOX_BACKOFF_BASE_MS`, `OUTBOX_BACKOFF_MAX_MS` | 4.5  | Full-jitter backoff after a failed publish, defaults `1000` and `60000`        | `1000`, `60000`                                        |
| `OUTBOX_RETENTION_HOURS`                          | 4.5  | Published outbox rows are deleted after this, default `72`                     | `72`                                                   |
| `PROCESSED_MESSAGES_RETENTION_DAYS`               | 4.5  | Consumer deduplication records are kept this long, default `14`                | `14`                                                   |
| `PAYMENT_DEADLINE_MS`                             | 4.6  | How long the saga waits for a payment outcome, default `60000`                 | `60000`                                                |
| `SAGA_STUCK_AFTER_MS`                             | 4.6  | A saga without progress this long goes to the sweeper, default `600000`        | `600000`                                               |
| `COMPENSATION_MAX_ATTEMPTS`                       | 4.6  | Failed compensation attempts before `stuck`, default `5`                       | `5`                                                    |
| `REDIS_URL`                                       | 4.7  | Valkey connection                                                              | `redis://localhost:6379`                               |
| `PRODUCT_CACHE_TTL_SECONDS`                       | 4.7  | Product cache TTL before jitter, default `300`                                 | `300`                                                  |
| `CART_TTL_DAYS`                                   | 4.7  | Sliding cart expiry, default `30`                                              | `30`                                                   |
| `ORDER_RATE_LIMIT_PER_MINUTE`                     | 4.7  | `POST /orders` per customer, default `10`                                      | `10`                                                   |

FakePay reads `PORT` (default `4010`) and `FAKEPAY_SLOW_MS` (delay of `tok_slow`, default `5000`).

## Domain

One store, one currency (`USD`). The modules and what each owns (4.2); no module reads another module's tables.

| Module          | Owns                                                                                                                                                                                   |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `identity`      | Users (`id`, `email`, `name`, `role`), password hashes, refresh-token families. Generated (repeat of 1.6).                                                                             |
| `catalog`       | Products: `id`, `sku`, `name`, `description`, `priceMinor`, `active`, `createdAt`, `updatedAt`.                                                                                        |
| `inventory`     | Stock per SKU: `onHand`, `reserved`, available = `onHand - reserved`. Reservations: `id`, `orderId`, `sku`, `quantity`, `status` (`active`, `released`, `committed`), `expiresAt`.     |
| `cart`          | One cart per customer: lines of `productId` and `quantity`. PostgreSQL in 4.2, Redis from 4.7. Prices are read at checkout, not stored in the cart.                                    |
| `orders`        | Orders: `id`, `customerId`, `status`, `items` (with `unitPriceMinor` snapshots), `totalMinor`, `currency`, `cancellationReason`, `version`, history of status changes. The saga (4.6). |
| `payments`      | Payments: `id`, `orderId`, `amountMinor`, `currency`, `status` (`authorized`, `captured`, `voided`, `refunded`, `failed`), `providerRef`, the FakePay client.                          |
| `notifications` | Emails through Mailpit (`SMTP_URL`), with a record of what was sent.                                                                                                                   |

Processes: `api` (HTTP), `worker` (RabbitMQ consumers, from 4.4), `relay` (outbox, from 4.5). From 4.8, `payments` and `notifications` run as separate services.

## FakePay

A fake payment provider that ships with the project: an Express app in Compose (`fakepay`, port 4010) plus an in-memory version with the same behaviors for tests. Kiro generates it at `/checkpoint-start 4.3`.

The card token chooses what `authorize` does:

| Card token          | Behavior                                                                                                |
| ------------------- | ------------------------------------------------------------------------------------------------------- |
| `tok_approve`       | Authorizes right away                                                                                   |
| `tok_decline`       | Declines with reason `card_declined`                                                                    |
| `tok_slow`          | Authorizes after `FAKEPAY_SLOW_MS`, even if the caller gave up waiting                                  |
| `tok_error`         | Answers `500` and charges nothing                                                                       |
| `tok_lose_response` | Authorizes (the card is charged), then never answers: the client times out although the charge happened |

| Endpoint                           | Request                                                   | Response                                                                                             |
| ---------------------------------- | --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `POST /authorizations`             | `Idempotency-Key`; `{ amountMinor, currency, cardToken }` | `201 { id, status: "authorized", amountMinor }` or `402 { status: "declined", reason }`              |
| `POST /authorizations/:id/capture` | `Idempotency-Key`                                         | `200 { id, status: "captured" }`                                                                     |
| `POST /authorizations/:id/void`    | `Idempotency-Key`                                         | `200 { id, status: "voided" }`                                                                       |
| `POST /authorizations/:id/refunds` | `Idempotency-Key`; `{ amountMinor }`                      | `201 { refundId, status: "refunded" }`                                                               |
| `GET /idempotency-keys/:key`       |                                                           | `200 { status: "processing" }` while running, `200` with the stored response, or `404` if never seen |
| `POST /faults`                     | `{ operation, mode, count }`                              | `204`; the next `count` calls of `operation` fail with `mode` (`error`, `slow`, `lose_response`)     |

Every call except the lookup and `/faults` requires `Idempotency-Key`. A repeated key returns the stored response with `Idempotent-Replayed: true` and never charges twice; the same key with different parameters is `422`; a key whose first request is still running is `409`. The `id` of an authorization is the shop's `providerRef`.

## Messages

From 4.4, modules communicate through RabbitMQ. Every message body is this envelope, as JSON:

```json
{
  "id": "0b1c7a8e-4d2f-4f6a-9c3e-1a2b3c4d5e6f",
  "type": "order.confirmed",
  "occurredAt": "2030-01-15T09:00:00.000Z",
  "version": 1,
  "orderId": "7f9c2e1a-3b4d-4c5e-8f60-718293a4b5c6",
  "correlationId": "req-7Hq2mK9p",
  "causationId": "5e6f7a8b-9c0d-4e1f-a2b3-c4d5e6f7a8b9",
  "data": { "customerId": "3c4d5e6f-7a8b-4c9d-8e0f-1a2b3c4d5e6f", "totalMinor": 3998, "currency": "USD" }
}
```

- `id` is a UUID, unique per message; `version` is the envelope and `data` schema version (`1`).
- `correlationId` is the request ID of the HTTP request that started the flow, so one order's logs can be joined across processes. `causationId` is the ID of the request, event or command that directly caused this message.
- AMQP properties: `messageId` = `id`, `type` = `type`, `contentType: application/json`, `timestamp` = `occurredAt` in seconds, persistent (delivery mode 2), published with `mandatory` on a confirm channel.
- Headers the consumers set: `shop-attempt`, and on dead letters `shop-dead-letter-reason` (`retries-exhausted`, `non-retryable`, `invalid-message`), `shop-error`, `shop-failed-queue`, `shop-failed-at`. Custom headers never start with `x-`, which RabbitMQ treats as its own.

Events (the producer publishes; any module may subscribe):

| Type                           | Producer  | `data`                                                                                        |
| ------------------------------ | --------- | --------------------------------------------------------------------------------------------- |
| `order.placed`                 | orders    | `{ customerId, items: [{ productId, sku, quantity, unitPriceMinor }], totalMinor, currency }` |
| `inventory.reserved`           | inventory | `{ reservations: [{ sku, quantity }], expiresAt }`                                            |
| `inventory.reservation_failed` | inventory | `{ unavailableSkus }`                                                                         |
| `inventory.released`           | inventory | `{ reservations: [{ sku, quantity }] }`                                                       |
| `payment.authorized`           | payments  | `{ paymentId, providerRef, amountMinor, currency }`                                           |
| `payment.failed`               | payments  | `{ paymentId, reason }` with reason `card_declined`, `provider_error` or `timeout`            |
| `payment.captured`             | payments  | `{ paymentId, amountMinor }`                                                                  |
| `payment.voided`               | payments  | `{ paymentId }`                                                                               |
| `order.confirmed`              | orders    | `{ customerId, customerEmail, totalMinor, currency, orderVersion }`                           |
| `order.cancelled`              | orders    | `{ customerId, customerEmail, cancellationReason, orderVersion }`                             |
| `order.rejected`               | orders    | `{ customerId, customerEmail, unavailableSkus, orderVersion }` (4.6)                          |

`customerEmail` is the only personal data in messages; it lets notifications work without reading identity's tables once it's a separate service (4.8).

Topology (declared by every process at startup; one queue per consumer, so a slow or failing consumer never holds up another):

| Name                                                                           | Kind                    | Details                                                                                                                                                |
| ------------------------------------------------------------------------------ | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `shop.events`                                                                  | Topic exchange, durable | Routing key = event type                                                                                                                               |
| `shop.retry`                                                                   | Direct exchange         | Routing key = the retry queue's name                                                                                                                   |
| `shop.dlx`                                                                     | Direct exchange         | Routing key = the failing queue's name                                                                                                                 |
| `shop.commands`                                                                | Direct exchange (4.6)   | Routing key = command name                                                                                                                             |
| `inventory.events`, `payments.events`, `orders.events`, `notifications.events` | Quorum queues           | One per consuming module, bound to `shop.events`; dead-letter to `shop.dlx` with the queue name as key                                                 |
| `inventory.commands`, `payments.commands`                                      | Quorum queues (4.6)     | Bound to `shop.commands` by command name                                                                                                               |
| `<queue>.retry.<delayMs>`                                                      | Quorum queues           | One per delay in `RETRY_DELAYS_MS`, TTL = delay, dead-letter to the default exchange with key `<queue>`, so a retry reaches only the queue that failed |
| `<queue>.dlq`                                                                  | Quorum queues           | Bound to `shop.dlx` with key `<queue>`                                                                                                                 |

| Queue                  | Bindings on `shop.events`                                          | What its consumer does                                                                 |
| ---------------------- | ------------------------------------------------------------------ | -------------------------------------------------------------------------------------- |
| `notifications.events` | `order.confirmed`, `order.cancelled` (4.4), `order.rejected` (4.6) | Sends the customer an email                                                            |
| `orders.events`        | `inventory.*`, `payment.*`                                         | Moves the saga forward (4.6)                                                           |
| `inventory.events`     | `order.cancelled`                                                  | Releases reservations the order still holds, a safety net for lost compensations (4.6) |
| `payments.events`      | `order.cancelled`                                                  | Voids an authorization the order still holds (4.6)                                     |

Commands (4.6) use the same envelope, with `type` set to the command name:

| Command              | Queue                | `data`                                 | Answered by                                            |
| -------------------- | -------------------- | -------------------------------------- | ------------------------------------------------------ |
| `inventory.reserve`  | `inventory.commands` | `{ items: [{ sku, quantity }] }`       | `inventory.reserved` or `inventory.reservation_failed` |
| `inventory.release`  | `inventory.commands` | `{}`                                   | `inventory.released`                                   |
| `inventory.commit`   | `inventory.commands` | `{}`                                   | Nothing (reservations become `committed`)              |
| `payments.authorize` | `payments.commands`  | `{ amountMinor, currency, cardToken }` | `payment.authorized` or `payment.failed`               |
| `payments.capture`   | `payments.commands`  | `{}`                                   | `payment.captured` or `payment.failed`                 |
| `payments.void`      | `payments.commands`  | `{}`                                   | `payment.voided`                                       |

## 4.2 Catalog, inventory and carts

Product object: `{ "id", "sku", "name", "description", "priceMinor", "currency", "active", "createdAt", "updatedAt" }`. `sku`: 3–40 characters of `A–Z`, `0–9` and `-`, unique. `name`: trimmed, 1–200 characters. `description`: up to 2,000 characters or `null`. `priceMinor`: integer from 0 to 10,000,000. Stock object: `{ "sku", "onHand", "reserved", "available" }`.

| Endpoint                        | Who      | Request                                         | Success                                                                                                                       | Failures                                 |
| ------------------------------- | -------- | ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| `GET /products`                 | Public   | `?limit&cursor`                                 | `200 { items: [{ ...product, available }], nextCursor }`, active products sorted by `name`, then `id`                         | `400`                                    |
| `GET /products/:id`             | Public   |                                                 | `200 { product, available }`                                                                                                  | `404` (unknown or inactive)              |
| `POST /admin/products`          | Admin    | `{ sku, name, description?, priceMinor }`       | `201 { product }`, active, with stock `onHand: 0`                                                                             | `409 sku-taken`, `400`, `401`, `403`     |
| `PATCH /admin/products/:id`     | Admin    | `{ name?, description?, priceMinor?, active? }` | `200 { product }`                                                                                                             | `404`, `400`, `401`, `403`               |
| `PUT /admin/stock/:sku`         | Admin    | `{ onHand }` (integer ≥ 0)                      | `200 { stock }`                                                                                                               | `409 stock-below-reserved`, `404`, `400` |
| `GET /admin/stock/:sku`         | Admin    |                                                 | `200 { stock }`                                                                                                               | `404`                                    |
| `GET /cart`                     | Customer |                                                 | `200 { cart: { items: [{ productId, sku, name, unitPriceMinor, quantity, lineTotalMinor, active }], totalMinor, currency } }` | `401`                                    |
| `PUT /cart/items/:productId`    | Customer | `{ quantity }` (integer 1–99)                   | `200 { cart }`; sets the quantity                                                                                             | `404`, `409 product-unavailable`, `400`  |
| `DELETE /cart/items/:productId` | Customer |                                                 | `200 { cart }`, also when the line didn't exist                                                                               | `401`                                    |
| `DELETE /cart`                  | Customer |                                                 | `204`                                                                                                                         | `401`                                    |

Criteria:

- **Money.** Given a product at `priceMinor` 1999 and a cart line of 3, when the customer reads the cart, then `lineTotalMinor` is 5997, `totalMinor` is the sum of the lines, and every amount is an integer.
- **Validation.** Given `priceMinor` 19.99, -1 or `"1999"`, when an admin creates the product, then the response is `400 validation-error` with an entry for `priceMinor`.
- **Unique SKUs.** Given a product with SKU `TEE-M`, when another product is created with `TEE-M` (including two requests at the same moment), then exactly one succeeds and the other gets `409 sku-taken`.
- **Roles.** Given a customer token, when it calls any `/admin/` route, then the response is `403 forbidden`; without a token, `401 unauthorized`; product reads need no token.
- **Inactive products.** Given a product an admin deactivated, then it's missing from `GET /products`, `GET /products/:id` is `404`, adding it to a cart is `409 product-unavailable`, and an existing cart line shows `active: false` and is left out of `totalMinor`.
- **Stock invariants.** Given `onHand` 5 and `reserved` 2, when an admin sets `onHand` to 1, then the response is `409 stock-below-reserved`. Independently of the application, the database rejects any write that makes `reserved` negative, `reserved` larger than `onHand`, a quantity zero or negative, or a price negative (a test runs such an `UPDATE` as `shop_app` and expects a check violation).
- **Carts.** Given quantity 0, 100 or 1.5, then `400 validation-error`. `PUT` sets the quantity of the line (one line per product). One customer never sees another's cart.
- **Pagination.** `GET /products` pages with keyset cursors in a stable order, with no duplicates or gaps across pages.
- **Boundaries.** The boundary check (your lab 4.2 code on the real import graph) runs in CI; it passes on `main` and fails the build when a file imports another module's internals.
- **Seed.** `npm run db:seed` creates the admin user, ten products and their stock with fixed IDs; running it twice changes nothing.

Artifacts: `docs/schema.md` with an ER diagram (Mermaid) and the index for each access pattern; ADR on module boundaries.

## 4.3 Synchronous orders

`POST /orders` (customer) takes `{ "cardToken": string }` and the `Idempotency-Key` header, and checks out the customer's cart in one request. Order object: `{ "id", "status", "items": [{ productId, sku, name, unitPriceMinor, quantity, lineTotalMinor }], "totalMinor", "currency", "cancellationReason", "createdAt", "updatedAt" }`. Statuses in 4.3: `pending`, `confirmed`, `cancelled` (4.6 adds the rest); `cancellationReason` is `null`, `payment_declined` or `payment_timeout` (no successful payment in time, including provider errors).

| Endpoint          | Success                                                                                                       | Failures                                                                                                                                                                                                                                                                                        |
| ----------------- | ------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /orders`    | `201 { order }` with status `confirmed`                                                                       | `400 idempotency-key-required`, `400 validation-error`, `409 cart-empty`, `409 product-unavailable`, `409 out-of-stock` (`skus`), `402 payment-declined` (`orderId`), `502` or `504 payment-unavailable` (`orderId`, `orderStatus`), `409 idempotency-key-in-use`, `422 idempotency-key-reused` |
| `GET /orders`     | `200 { items, nextCursor }`, the caller's orders, newest first (`createdAt` descending, then `id` descending) | `400`                                                                                                                                                                                                                                                                                           |
| `GET /orders/:id` | `200 { order }`                                                                                               | `404` (unknown or another customer's)                                                                                                                                                                                                                                                           |

Criteria:

- **Happy path.** Given a cart with 2 × `TEE-M` at 1999 and 10 on hand, when the customer posts an order with `tok_approve`, then the response is `201` with status `confirmed` and `totalMinor` 3998; stock shows `onHand` 8 and `reserved` 0; the payment is `captured` once; the cart is empty; and one confirmation email is in Mailpit.
- **Price snapshot.** Given that confirmed order, when an admin changes the price of `TEE-M` to 2499, then `GET /orders/:id` still shows `unitPriceMinor` 1999.
- **Replay.** Given a completed request, when the client sends the same key and body again, then it gets the same status and body with `Idempotent-Replayed: true`, and no second order or charge exists.
- **Key misuse.** Given a used key, when it comes with a different body, then `422 idempotency-key-reused`. Given a request still running, when a second one arrives with the same key, then it gets `409 idempotency-key-in-use`. Given no key, then `400 idempotency-key-required` and nothing is created.
- **Key scope and expiry.** Another customer's request with the same key is a separate order. After `IDEMPOTENCY_KEY_TTL_HOURS`, a key is treated as new.
- **Out of stock.** Given 1 on hand and a cart line of 2, then `409 out-of-stock` with `skus: ["TEE-M"]`, and no order, reservation or charge exists.
- **The last unit.** Given 1 on hand and two customers checking it out at the same moment, then exactly one gets `201` and the other `409 out-of-stock`; `reserved` never exceeds `onHand`.
- **Declined.** Given `tok_decline`, then `402 payment-declined` with the `orderId`; the order is `cancelled` with `payment_declined`; the reservation is released; the cart is kept.
- **Provider error.** Given `tok_error`, then the API looks the key up, finds no charge, and answers `502 payment-unavailable` with `orderStatus: "cancelled"` (`payment_timeout`); stock is released.
- **Lost response.** Given `tok_lose_response`, then after the timeout the API looks the key up, finds the authorization, captures it, and answers `201`; the card is charged once.
- **Still unknown.** Given `tok_slow` with `FAKEPAY_SLOW_MS` above `PAYMENT_TIMEOUT_MS`, then the API answers `504 payment-unavailable` with `orderStatus: "pending"` and keeps the reservation. `npm run reconcile` later looks the key up: authorized orders are captured and confirmed (email sent), orders FakePay never charged are cancelled with `payment_timeout` and their stock released.
- **No transaction across the network.** Given a database pool of size 1 and a FakePay call that takes 2 seconds, when `GET /products` is called during the call, then it answers right away.

Artifacts: `docs/failure-points.md` (every step, what can fail, what the customer sees, the state left behind, how it recovers); notes from a load experiment with a slow FakePay; ADR on the synchronous flow and its limits.

## 4.4 Messaging

- **Topology.** Given a fresh broker, when the API or the worker starts, then `shop.events`, `shop.retry` and `shop.dlx`, the four event queues with their retry queues and DLQs, and the `notifications.events` bindings exist as described in [Messages](#messages) (the command exchange and queues come in 4.6); starting again changes nothing. `/readyz` reports `checks.rabbitmq`.
- **Publishing.** Given an order is confirmed or cancelled, then `order.confirmed` or `order.cancelled` is published after the transaction commits, with the envelope and AMQP properties above; the publish waits for the broker's confirm, and an unroutable or refused publish is logged as an error with the message ID. (4.5 closes the gap between the commit and the publish.)
- **Email off the request path.** Given Mailpit is stopped, when a customer places an order, then `POST /orders` still answers in its normal time; the worker's `notifications.events` consumer sends the email once Mailpit is back.
- **Retries.** Given the mail server fails twice and `RETRY_DELAYS_MS=50,100` in the test, then the email is sent on the third attempt, after both delays, and `shop-attempt` was 3 on that delivery.
- **Dead letters.** Given every attempt fails, then the message lands in `notifications.events.dlq` with `shop-dead-letter-reason: retries-exhausted`, the last `shop-error` and the attempt count. `npm run dlq -- list notifications.events` shows it; `npm run dlq -- requeue notifications.events` sends it back to that queue only (through the default exchange), with a fresh attempt count, and it's processed once the mail server works.
- **Invalid messages.** Given a message that isn't a valid envelope, then it goes to the DLQ with `invalid-message` and no handler runs.
- **Crash safety.** Given the worker is killed with `SIGKILL` while handling a message, then the message is delivered again when a worker starts.
- **Shutdown.** Given `SIGTERM`, then the worker stops consuming, finishes the messages in progress, closes its channels and connection, and exits with code 0 within `SHUTDOWN_TIMEOUT_MS`.

Artifacts: ADR on the broker and topology, including where RabbitMQ runs in the cloud and what it costs per month.

## 4.5 Outbox and idempotent consumers

- **Outbox.** Every order status change and its events are written in one transaction: the events go to an `outbox` table (event ID, order ID, type, payload, `created_at`, `published_at`, `attempts`, `next_attempt_at`, `last_error`). Given the transaction fails after the event was written, then neither the change nor the event exists. No module publishes to RabbitMQ directly anymore.
- **Relay.** A `relay` process (`npm run relay`) claims up to `OUTBOX_BATCH_SIZE` due rows with `FOR UPDATE SKIP LOCKED` in `created_at, id` order, publishes each with confirms, and sets `published_at`. It polls every `OUTBOX_POLL_INTERVAL_MS` when it found nothing.
- **Broker outage.** Given RabbitMQ is down, when a customer places an order, then the order succeeds, and its events are published after RabbitMQ is back.
- **Backoff.** Given a publish fails, then the row's `attempts` grows, `last_error` is set, and `next_attempt_at` moves out by full-jitter backoff between 0 and min(`OUTBOX_BACKOFF_MAX_MS`, `OUTBOX_BACKOFF_BASE_MS` × 2^attempts).
- **Several relays.** Given two relays running, then each row is published by one of them in a pass.
- **Crash between publish and commit.** Given the relay dies after publishing and before committing `published_at`, then the row is published again later: a duplicate, never a loss.
- **Idempotent consumers.** Every consumer records `(consumer, message_id)` in a processed-messages table with a unique key, in the same transaction as its database side effect. Given the same message delivered twice, including at the same moment to two instances, then the side effect happens once. For email, where the side effect is outside the database, the consumer sends first and records second, and the ADR says why a rare duplicate email beats a lost one.
- **Stale events.** Consumers don't rely on delivery order. An event about an order that is older than what the consumer already applied (lower `orderVersion`) is acknowledged and ignored.
- **Chaos drill.** `npm run chaos:relay` places a burst of orders while killing and restarting the relay, then checks that every outbox row was published and every consumer applied each event exactly once.
- **Cleanup.** A scheduled job deletes published outbox rows older than `OUTBOX_RETENTION_HOURS` and processed-message records older than `PROCESSED_MESSAGES_RETENTION_DAYS`.

Artifacts: ADR on the relay design (polling vs CDC, batch size, ordering).

## 4.6 Saga and order states

`POST /orders` becomes asynchronous: it validates the cart, creates the order, writes `order.placed` to the outbox, and answers `202 { "order": { "id", "status": "pending" } }` with `Location: /orders/<id>`. `cart-empty` and `product-unavailable` are still answered synchronously; running out of stock now ends in `rejected`. Idempotency works as in 4.3 (a replay returns the same `202`). The order object gains `history: [{ status, at }]`.

| From                                                | Trigger                                                               | To                                                     | Saga action                                                  |
| --------------------------------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------ | ------------------------------------------------------------ |
| (new)                                               | `POST /orders`                                                        | `pending`                                              | Send `inventory.reserve`                                     |
| `pending`                                           | `inventory.reserved`                                                  | `stock_reserved`                                       | Send `payments.authorize`                                    |
| `pending`                                           | `inventory.reservation_failed`                                        | `rejected`                                             | Publish `order.rejected`                                     |
| `stock_reserved`                                    | `payment.authorized`                                                  | `payment_authorized`                                   | Send `payments.capture`                                      |
| `stock_reserved` or `payment_authorized`            | `payment.failed`                                                      | `cancelling` (`payment_declined` or `payment_timeout`) | Send `inventory.release` (and `payments.void` if authorized) |
| `payment_authorized`                                | `payment.captured`                                                    | `confirmed`                                            | Send `inventory.commit`, publish `order.confirmed`           |
| `pending`, `stock_reserved` or `payment_authorized` | `POST /orders/:id/cancel`                                             | `cancelling` (`customer_cancelled`)                    | Release stock and void the payment, as far as they exist     |
| `cancelling`                                        | Every compensation confirmed (`inventory.released`, `payment.voided`) | `cancelled`                                            | Publish `order.cancelled`                                    |
| `cancelling`                                        | A compensation failed `COMPENSATION_MAX_ATTEMPTS` times               | `stuck`                                                | Log an error with the order ID for a human                   |

`confirmed`, `rejected` and `cancelled` are terminal; `stuck` waits for a human. `payment.failed` with reason `card_declined` gives `payment_declined`; `timeout` and `provider_error` give `payment_timeout`.

Criteria:

- **Status polling.** Given an order placed with `tok_approve`, when the client polls `GET /orders/:id`, then the status goes `pending` → `stock_reserved` → `payment_authorized` → `confirmed`, `history` lists each step with its time, and a confirmation email is sent.
- **No stock.** Given 0 available, then the order ends `rejected`, nothing is charged, and the customer gets an email.
- **Payment declined after the reservation.** Given `tok_decline`, then the order ends `cancelled` with `payment_declined`, the reservation is released (available stock is back where it started), and the customer gets an email.
- **Payment outcome unknown.** Given `tok_slow` with `FAKEPAY_SLOW_MS` above `PAYMENT_DEADLINE_MS`, then after the deadline the payments module looks the key up: an authorization found continues the saga; no charge cancels the order with `payment_timeout` and releases stock.
- **Customer cancel.** `POST /orders/:id/cancel` answers `202` with status `cancelling` from `pending`, `stock_reserved` or `payment_authorized`, and `409 order-not-cancellable` from any other status. The order ends `cancelled` with `customer_cancelled`, with stock released and any authorization voided.
- **Duplicates and late events.** Given an event delivered twice, then the second changes nothing. Given an event that doesn't fit the current status (say `payment.authorized` for a `cancelling` order), then the status doesn't change; if stock or money moved, the saga releases or voids it.
- **Idempotent steps.** Besides the fields in the commands table, every command's `data` has an `idempotencyKey` of the form `order:<orderId>:<step>` (for example `order:<orderId>:authorize`, as in 4.3), which the receiver uses for its FakePay call or reservation. Given the worker crashes after the saga saved a step and before the command was sent, then on restart the saga continues and no side effect happens twice.
- **Stuck sagas.** Given FakePay fails every void (`POST /faults`), then after `COMPENSATION_MAX_ATTEMPTS` the order is `stuck`, `GET /admin/orders?status=stuck` lists it, and `POST /admin/orders/:id/retry` runs its compensations again. A sweeper retries sagas without progress for `SAGA_STUCK_AFTER_MS`.
- **Reservation expiry.** Active reservations past `expiresAt` whose order isn't `payment_authorized` or later are released by a scheduled job.

Artifacts: ADR on orchestration vs choreography; a sequence diagram of a declined payment after a reservation.

## 4.7 Cache, carts and locks

- **Product cache.** `GET /products/:id` reads through a Redis cache (TTL `PRODUCT_CACHE_TTL_SECONDS` with jitter). Given an admin updates a product, then the next read returns the new values.
- **No stale set.** Given a reader that missed the cache and loaded the old product before an update committed, when it writes its value to the cache after the update invalidated it, then the cache still never serves the old product (a test forces this interleaving; use leases or versioned keys).
- **Redis outage.** Given Redis is down, then product reads come from PostgreSQL and succeed; cart endpoints answer `503 cart-unavailable` with `Retry-After`; checkout of a cart already read works as before, because stock never depends on Redis.
- **Carts in Redis.** A cart is a hash `cart:<userId>` of product ID → quantity, whose TTL of `CART_TTL_DAYS` restarts on every change. The cart API is unchanged. A one-off script moves existing PostgreSQL carts to Redis.
- **Rate limits.** `POST /orders` allows `ORDER_RATE_LIMIT_PER_MINUTE` per customer, then `429 rate-limited` with `Retry-After`. Login throttling works as in SaaS 1.9 (per email and per IP).
- **Fenced lock.** The stuck-saga sweeper (or a single relay leader) runs only while it holds a Redis lock: `SET NX PX` with a random token, and a fencing number from `INCR`. Every database write it makes includes the fencing number, and the database rejects a number lower than the highest one it has accepted. Given a sweeper that paused past its lease while another took over, then the paused one's writes are rejected.
- **Stock stays in PostgreSQL.** Reservations and stock counts never live only in Redis.

Artifacts: ADR on why stock lives in PostgreSQL (constraints, transactions with orders, durability; Redis replication is asynchronous, so a failover can lose acknowledged writes).

## 4.8 Services and deployment

- **Services.** `payments` (the payments module and the FakePay client; consumes `payments.commands` and `payments.events`, publishes `payment.*` through its own outbox) and `notifications` (consumes `notifications.events`, sends email) run as separate processes and container images. The `api` keeps identity, catalog, inventory, cart and orders, and the `worker` and `relay` keep their roles for them.
- **Data ownership.** Each service has its own PostgreSQL schema and database user (`payments_app`, `notifications_app`, `shop_app`). Given each user, when it reads another service's tables, then PostgreSQL answers permission denied (a test checks it).
- **Contracts.** A shared package (`packages/contracts`) holds a Zod schema for every event and command type. Producers validate before writing to the outbox and consumers validate on receipt. Within `version: 1`, changes only add optional fields; a breaking change publishes a new version side by side until every consumer moved.
- **Gateway.** An ALB routes `/payments/*` (an admin read API: `GET /payments/orders/:orderId`) to the payments service and everything else to the API, with `/healthz` health checks per target group.
- **Environments.** Staging and production come from the same Terraform modules of the deployment platform (Phase 3) with different variables. Staging can be destroyed and recreated with one command; its monthly cost is recorded.
- **Independent deploys.** Each service has its own workflow with path filters (`packages/contracts/**` triggers every service that uses it), builds one image by digest, runs that service's migrations as a one-off ECS task, and deploys only that service. Given a change only in `payments`, when it's merged, then only the payments service gets a new task definition revision.
- **Rolling compatibility.** Given a payments deploy in progress, then old and new tasks both process messages correctly, because contracts are compatible in both directions.
- **Each service** has `/healthz` and `/readyz`, shuts down gracefully on `SIGTERM`, and logs `correlationId` with every message it handles.

Artifacts: ADR on service boundaries; an architecture diagram of the services, queues and databases; a demo of deploying one service without the others.
