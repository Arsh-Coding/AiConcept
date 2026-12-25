# SaaS Platform: specification

A multi-tenant B2B SaaS API. Companies (organizations) sign up, invite their team, manage projects, and subscribe to a plan. This spec is the contract for the SaaS project in Phases 1 and 2: the provided acceptance tests in [acceptance/](acceptance/) (1.4–1.8) and the tests you write from its Given/When/Then criteria (1.9 on, including how the app runs in a container, behind a proxy and for browsers in Phase 2). It defines **behavior**, not implementation: the data model, module structure and library choices beyond the [fixed stack](../README.md#the-stack) are yours to design and record in ADRs.

Sections are tagged with the checkpoint that introduces them.

## Contents

- [Conventions](#conventions)
- [Configuration](#configuration)
- [Code contracts](#code-contracts)
- [1.4 Platform](#14-platform)
- [1.5 Registration](#15-registration)
- [1.6 Authentication](#16-authentication)
- [1.7 Organizations, roles and projects](#17-organizations-roles-and-projects)
- [1.8 Plan limits, audit log and pagination](#18-plan-limits-audit-log-and-pagination)
- [1.9 Rate limiting and caching](#19-rate-limiting-and-caching)
- [1.10 Background jobs](#110-background-jobs)
- [1.11 Billing](#111-billing)
- [2.3 Container](#23-container)
- [2.4 Behind a reverse proxy](#24-behind-a-reverse-proxy)
- [2.5 Browser clients](#25-browser-clients)
- [2.7 Release metadata](#27-release-metadata)
- [Security requirements](#security-requirements)

## Conventions

- **JSON** request and response bodies, `camelCase` field names. Unknown request fields are ignored, never stored (this blocks mass assignment).
- **IDs** are UUID strings. **Timestamps** are ISO 8601 strings in UTC with milliseconds, e.g. `2030-01-15T09:00:00.000Z`.
- **Time** comes from the injected clock (`deps.clock`), never from `Date.now()`, `new Date()` or the database's `now()`. This covers `createdAt` values, token expiry and every business rule involving time. Tests run with a fake clock that starts at `2030-01-15T09:00:00.000Z` and only moves when a test advances it.
- **Authentication:** `Authorization: Bearer <access token>` unless an endpoint says otherwise.
- **Tenant routes** live under `/orgs/:orgId/...`. If the caller isn't a member of that organization, or it doesn't exist, or `:orgId` isn't a UUID, the response is **404** `not-found`, so outsiders can't learn which organizations exist. A member whose role lacks the permission gets **403** `forbidden`. A resource ID that belongs to a different organization is **404**.
- **Errors** use [RFC 9457](https://www.rfc-editor.org/rfc/rfc9457) problem details with `Content-Type: application/problem+json`:

  ```json
  {
    "type": "/problems/validation-error",
    "title": "Validation failed",
    "status": 400,
    "detail": "Request body has 2 invalid fields",
    "requestId": "8f14e45f-ceea-4c6f-9c7b-1a2b3c4d5e6f",
    "errors": [{ "field": "email", "message": "Invalid email address" }]
  }
  ```

  - `type` is `/problems/<slug>`, with the slugs listed in each section below. `title` is a short human summary; `status` repeats the HTTP status; `detail` is optional.
  - `requestId` equals the response's `X-Request-Id` header.
  - `errors` appears only on `validation-error`: one entry per invalid field, with `field` as a dot path (`address.city`) and a message.
  - Bodies never contain stack traces, SQL, internal error messages, file paths or hostnames.

- **Pagination** (from 1.8) uses keyset cursors: `?limit=<1–100, default 20>&cursor=<opaque string>`. Responses are `{ "items": [...], "nextCursor": "<string>" | null }`. An invalid `limit` is `400 validation-error`; a cursor the server didn't produce is `400 invalid-cursor`.

## Configuration

Read once at startup from environment variables and validated (lesson from 1.1). Invalid configuration stops the process with a message that never includes secret values. Add variables in the checkpoint that needs them; ignore unknown variables.

| Variable                  | From | Purpose                                                                                                                                                                   | Local value (`.env.example`)                        |
| ------------------------- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| `NODE_ENV`                | 1.4  | `development`, `test` or `production`                                                                                                                                     | `development`                                       |
| `HOST`                    | 1.4  | Interface to bind, default `0.0.0.0`                                                                                                                                      | `0.0.0.0`                                           |
| `PORT`                    | 1.4  | HTTP port, default `3000`                                                                                                                                                 | `3000`                                              |
| `LOG_LEVEL`               | 1.4  | pino level, default `info`                                                                                                                                                | `debug`                                             |
| `SHUTDOWN_TIMEOUT_MS`     | 1.4  | Graceful shutdown limit, default `10000`                                                                                                                                  | `10000`                                             |
| `DATABASE_URL`            | 1.4  | Runtime connection as `app_user`                                                                                                                                          | `postgres://app_user:app_user@localhost:5432/app`   |
| `MIGRATION_DATABASE_URL`  | 1.5  | Migrations connection as `app_owner`                                                                                                                                      | `postgres://app_owner:app_owner@localhost:5432/app` |
| `APP_URL`                 | 1.6  | Base URL for links in emails                                                                                                                                              | `http://localhost:3000`                             |
| `JWT_SECRET`              | 1.6  | Access-token signing key (at least 32 characters for HS256)                                                                                                               | a long random string                                |
| `SMTP_URL`                | 1.6  | Outgoing mail server                                                                                                                                                      | `smtp://localhost:1025` (Mailpit)                   |
| `MAIL_FROM`               | 1.6  | Sender address                                                                                                                                                            | `SaaS Platform <no-reply@saas.local>`               |
| `REDIS_URL`               | 1.9  | Redis connection                                                                                                                                                          | `redis://localhost:6379`                            |
| `STRIPE_SECRET_KEY`       | 1.11 | Stripe sandbox secret key                                                                                                                                                 | `sk_test_...`                                       |
| `STRIPE_WEBHOOK_SECRET`   | 1.11 | Webhook signing secret                                                                                                                                                    | `whsec_...` (from `stripe listen`)                  |
| `STRIPE_PRICE_PRO`        | 1.11 | Price ID of the Pro plan                                                                                                                                                  | `price_...`                                         |
| `STRIPE_PRICE_ENTERPRISE` | 1.11 | Price ID of the Enterprise plan                                                                                                                                           | `price_...`                                         |
| `TRUST_PROXY`             | 2.4  | Proxies allowed to set `X-Forwarded-*`: unset trusts none; a hop count, or comma-separated IPs, CIDRs and Express's names (`10.0.0.0/16`, `loopback`); `true` is rejected | unset; `loopback` behind your local Nginx           |
| `CORS_ORIGINS`            | 2.5  | Comma-separated exact origins that browsers may call the API from with credentials; unset or empty allows none                                                            | `http://localhost:3001`                             |
| `APP_VERSION`             | 2.7  | Release version that `GET /version` reports; required in production                                                                                                       | unset (`/version` reports `0.0.0-dev`)              |
| `GIT_SHA`                 | 2.7  | Full 40-character commit SHA of the running code; required in production                                                                                                  | unset (`/version` reports `unknown`)                |

In production (from 2.6), both database URLs end in `?sslmode=verify-full&sslrootcert=<path to the RDS CA bundle>`, `REDIS_URL` starts with `rediss://` and carries the AUTH token, and `HOST` is `127.0.0.1` because only Nginx talks to the app.

## Code contracts

The acceptance tests are black-box: they call your HTTP API and inspect the database. They import only these functions, which the scaffold declares as stubs:

| Module              | Export                                    | Contract                                                                                     |
| ------------------- | ----------------------------------------- | -------------------------------------------------------------------------------------------- |
| `src/config.ts`     | `loadConfig(env): AppConfig`              | Parses and validates the environment; throws on invalid configuration                        |
| `src/deps.ts`       | `createDeps(config, overrides?): AppDeps` | Composition root: builds every dependency. Tests override `clock`, `mailer` and `logger`     |
| `src/deps.ts`       | `closeDeps(deps): Promise<void>`          | Releases connections (database pool, later Redis and queues)                                 |
| `src/app.ts`        | `createApp(deps): Express`                | Builds the Express app. Must not start listening or open connections itself                  |
| `src/server.ts`     | `startServer(listener, options)`          | Starts an HTTP server and returns `{ url, server, close() }` (see [1.4](#graceful-shutdown)) |
| `src/db/migrate.ts` | `migrateToLatest(migrationDatabaseUrl)`   | Applies all pending migrations, then closes its connections (from 1.5)                       |

`src/main.ts` is the entry point (`npm start`): load config, create deps, create the app, start the server, and shut down on `SIGTERM` and `SIGINT`.

The test helpers in `tests/helpers/` call these. When you change `AppDeps` or config, update `tests/helpers/`, never the acceptance assertions.

## 1.4 Platform

### Health and readiness

| Endpoint       | Response                                                                                                                                                                                                           |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /healthz` | Liveness. `200 {"status":"ok"}` while the process runs, without touching dependencies                                                                                                                              |
| `GET /readyz`  | Readiness. `200 {"status":"ready","checks":{"database":"ok"}}` when PostgreSQL answers a query; otherwise `503 {"status":"not_ready","checks":{"database":"failed"}}` within 3 seconds, even if the database hangs |

From 1.9, `checks` also has `"redis"`.

### Request IDs and logging

- Every response has an `X-Request-Id` header. If the request sent one matching `^[A-Za-z0-9._-]{1,128}$`, reuse it; otherwise generate a UUID.
- Log one structured line per request (method, path, status, duration) through `deps.logger`, and include the request ID in every log line written while handling the request.
- Never log passwords, tokens, `Authorization` headers or cookies.

### Errors

| Situation                    | Status | `type` slug         |
| ---------------------------- | ------ | ------------------- |
| Unknown route or method      | 404    | `not-found`         |
| Body isn't valid JSON        | 400    | `malformed-json`    |
| JSON body larger than 100 KB | 413    | `payload-too-large` |
| Any unexpected error         | 500    | `internal-error`    |

The `X-Powered-By` header is never sent.

### Graceful shutdown

`startServer(listener, { port, host?, shutdownTimeoutMs, logger })` resolves once the server is listening, with:

- `url`: `http://<host>:<actual port>` (port `0` picks a free port).
- `server`: the `http.Server`.
- `close()`: stops accepting new connections, lets in-flight requests finish, closes idle keep-alive connections right away, and force-closes whatever is still open after `shutdownTimeoutMs`. Resolves when the server is closed.

On `SIGTERM` or `SIGINT`, `main.ts` calls `close()`, then `closeDeps()`, then exits with code 0.

## 1.5 Registration

### `POST /auth/register`

Request: `{ "email": string, "password": string, "name": string }`

| Field      | Rules                                                                                                                                                                                                                                                                               |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `email`    | Trimmed and lowercased before validation and storage; a valid address; at most 254 characters                                                                                                                                                                                       |
| `password` | 15 to 128 characters, counted as Unicode code points after NFC normalization ([NIST SP 800-63B-4](https://pages.nist.gov/800-63-4/sp800-63b.html)); not in [fixtures/common-passwords.txt](fixtures/common-passwords.txt) (compared case-insensitively); no other composition rules |
| `name`     | Trimmed; 1 to 100 characters                                                                                                                                                                                                                                                        |

Responses:

- `201 { "user": { "id", "email", "name", "createdAt" } }`, where `email` is the normalized address and `createdAt` is the clock's current time.
- `409 email-taken` if a user with that email exists, including when two registrations race.
- `400 validation-error` for invalid input.

Passwords are hashed with Argon2id using at least OWASP's minimum parameters (19 MiB memory, 2 iterations, parallelism 1) and never returned, logged or stored in plain text.

## 1.6 Authentication

### Tokens

- **Access token:** a signed JWT (HS256 with `JWT_SECRET`, or an asymmetric algorithm if you prefer and record why), `sub` = user ID, valid for 15 minutes (`exp - iat = 900`). Unsigned tokens (`alg: none`), tampered tokens and expired tokens are rejected.
- **Refresh token:** an opaque random string (at least 32 random bytes, base64url), sent only as a cookie:

  ```http
  Set-Cookie: refresh_token=<token>; Path=/auth; Max-Age=2592000; HttpOnly; Secure; SameSite=Strict
  ```

  Stored only as a hash. It rotates on every use: each refresh returns a new token and invalidates the old one. All tokens descending from one login form a **family**. Presenting an already-rotated token is treated as theft: it fails and revokes the whole family, so the newest token stops working too ([RFC 9700 §4.14.2](https://datatracker.ietf.org/doc/html/rfc9700#section-4.14.2)).

- A family expires after **30 days without a refresh** (idle timeout) or **90 days after login** (absolute lifetime), whichever comes first.

### Endpoints

| Endpoint                            | Request                          | Success                                                                                    | Failures                                                                                                                                 |
| ----------------------------------- | -------------------------------- | ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /auth/login`                  | `{ email, password }`            | `200 { accessToken, tokenType: "Bearer", expiresIn: 900 }` and the refresh cookie          | `401 invalid-credentials` for an unknown email or a wrong password, with identical bodies apart from `requestId`; `400 validation-error` |
| `GET /me`                           | Bearer token                     | `200 { "user": { id, email, name, createdAt } }`                                           | `401 unauthorized` (missing, malformed, invalid, expired)                                                                                |
| `POST /auth/refresh`                | `refresh_token` cookie           | `200 { accessToken, tokenType, expiresIn }` and a new refresh cookie                       | `401 invalid-refresh-token`                                                                                                              |
| `POST /auth/logout`                 | `refresh_token` cookie, optional | `204`, revokes the family, and clears the cookie (`refresh_token=; Path=/auth; Max-Age=0`) | Always `204`, even without a cookie                                                                                                      |
| `POST /auth/password-reset/request` | `{ email }`                      | `202 {}` whether or not the email exists                                                   | `400 validation-error` for a malformed email                                                                                             |
| `POST /auth/password-reset/confirm` | `{ token, newPassword }`         | `204`                                                                                      | `400 invalid-reset-token`; `400 validation-error` for the new password                                                                   |

### Password reset

- For an existing user, `request` sends an email to that address whose text contains `<APP_URL>/reset-password?token=<token>`, where the token is at least 32 random bytes, base64url. Unknown emails get the same `202` and no email.
- A reset token works once, expires 30 minutes after it's issued, and is stored only as a hash. Requesting a new token invalidates earlier unused ones.
- A successful reset sets the new password (same rules as registration) and revokes every refresh-token family of that user.

## 1.7 Organizations, roles and projects

### Roles and permissions

Every member of an organization has exactly one role.

| Action                                                          | owner | admin | member |
| --------------------------------------------------------------- | :---: | :---: | :----: |
| View the org, its members and projects                          |   ✓   |   ✓   |   ✓    |
| Create and edit projects                                        |   ✓   |   ✓   |   ✓    |
| Delete projects                                                 |   ✓   |   ✓   |        |
| Rename the org                                                  |   ✓   |   ✓   |        |
| Invite members and admins; revoke invitations; list invitations |   ✓   |   ✓   |        |
| Invite owners                                                   |   ✓   |       |        |
| Remove members                                                  |   ✓   |   ✓   |        |
| Remove admins and owners                                        |   ✓   |       |        |
| Change roles                                                    |   ✓   |       |        |
| View the audit log (1.8)                                        |   ✓   |   ✓   |        |
| View billing (1.11)                                             |   ✓   |   ✓   |        |
| Manage billing (1.11), delete the org                           |   ✓   |       |        |

- An organization always has at least one owner. Demoting or removing the last owner fails with `409 last-owner`.
- Any member can leave (remove themselves), except the last owner.

### Organizations

Org object: `{ "id", "name", "slug", "plan", "createdAt" }`, where `plan` is `free`, `pro` or `enterprise`.

| Endpoint              | Request          | Success                                                                           | Failures                                 |
| --------------------- | ---------------- | --------------------------------------------------------------------------------- | ---------------------------------------- |
| `POST /orgs`          | `{ name, slug }` | `201 { org }`; the creator becomes its owner; new orgs are on `free`              | `409 slug-taken`; `400 validation-error` |
| `GET /orgs`           |                  | `200 { items: [{ org, role }] }` for orgs the caller belongs to, sorted by `name` |                                          |
| `GET /orgs/:orgId`    |                  | `200 { org, role }`                                                               | `404 not-found`                          |
| `PATCH /orgs/:orgId`  | `{ name }`       | `200 { org }`                                                                     | `403`, `404`, `400`                      |
| `DELETE /orgs/:orgId` |                  | `204`; deletes the org and all its data                                           | `403`, `404`                             |

`name`: trimmed, 1–100 characters. `slug`: 3–40 characters of lowercase letters, digits and single hyphens, not starting or ending with a hyphen; unique across all orgs.

### Members

Member object: `{ "user": { "id", "email", "name" }, "role", "joinedAt" }`.

| Endpoint                              | Request    | Success                                                      | Failures                              |
| ------------------------------------- | ---------- | ------------------------------------------------------------ | ------------------------------------- |
| `GET /orgs/:orgId/members`            |            | `200 { items: [member] }` sorted by `joinedAt`, then user ID | `404`                                 |
| `PATCH /orgs/:orgId/members/:userId`  | `{ role }` | `200 { member }`                                             | `403`, `404`, `409 last-owner`, `400` |
| `DELETE /orgs/:orgId/members/:userId` |            | `204`                                                        | `403`, `404`, `409 last-owner`        |

A removed member loses access immediately: their next request to the org is `404`.

### Invitations

Invitation object: `{ "id", "email", "role", "expiresAt", "createdAt" }`.

| Endpoint                                        | Request           | Success                                          | Failures                                                                                                        |
| ----------------------------------------------- | ----------------- | ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| `POST /orgs/:orgId/invitations`                 | `{ email, role }` | `201 { invitation }` and an email                | `403`, `404`, `409 already-member`, `400`                                                                       |
| `GET /orgs/:orgId/invitations`                  |                   | `200 { items: [invitation] }`, pending only      | `403`, `404`                                                                                                    |
| `DELETE /orgs/:orgId/invitations/:invitationId` |                   | `204`                                            | `403`, `404`                                                                                                    |
| `POST /invitations/accept`                      | `{ token }`       | `200 { org, role }`; the caller becomes a member | `400 invalid-invitation`; `403 invitation-email-mismatch`; `409 already-member`; `409 seat-limit-reached` (1.8) |

- The email goes to the invited address, and its text contains `<APP_URL>/invitations/accept?token=<token>` (at least 32 random bytes, base64url; stored only as a hash).
- Invitations expire 7 days after creation and work once. Inviting an email that already has a pending invitation to the same org replaces it: the old token stops working.
- Accepting requires a logged-in user whose email equals the invited email (case-insensitive).
- Invalid, expired, revoked and already-used tokens are all `400 invalid-invitation`.

### Projects

Project object: `{ "id", "orgId", "name", "description", "createdBy", "createdAt", "updatedAt" }`. `name`: trimmed, 1–100 characters. `description`: string up to 1,000 characters or `null` (default `null`).

| Endpoint                                  | Request                   | Success                                                                                            | Failures                                     |
| ----------------------------------------- | ------------------------- | -------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| `POST /orgs/:orgId/projects`              | `{ name, description? }`  | `201 { project }`                                                                                  | `404`, `400`, `409 plan-limit-reached` (1.8) |
| `GET /orgs/:orgId/projects`               |                           | `200 { items, nextCursor }`, newest first (paginated from 1.8; before that `nextCursor` is `null`) | `404`                                        |
| `GET /orgs/:orgId/projects/:projectId`    |                           | `200 { project }`                                                                                  | `404`                                        |
| `PATCH /orgs/:orgId/projects/:projectId`  | `{ name?, description? }` | `200 { project }`                                                                                  | `404`, `400`                                 |
| `DELETE /orgs/:orgId/projects/:projectId` |                           | `204`                                                                                              | `403`, `404`                                 |

### Tenant isolation

Application checks come first. The database enforces isolation as a second line of defense:

- Every table holding one organization's data has an organization ID column, row-level security **enabled and forced**, and policies that limit rows to the current tenant.
- The API connects as `app_user`, which isn't a superuser, doesn't own the tables, and doesn't have `BYPASSRLS`. Migrations run as `app_owner`.
- The current tenant is set per transaction with `set_config('<your setting name>', <org id>, true)`, so it can't leak to the next request that reuses the pooled connection.

## 1.8 Plan limits, audit log and pagination

### Plan limits

| Plan       | Seats (members) | Projects  |
| ---------- | --------------- | --------- |
| free       | 3               | 3         |
| pro        | 20              | 50        |
| enterprise | unlimited       | unlimited |

- Accepting an invitation when the org is at its seat limit fails with `409 seat-limit-reached`. Pending invitations don't use seats.
- Creating a project at the limit fails with `409 plan-limit-reached`.
- Limits hold under concurrency: with one seat left and several invitations accepted at the same moment, exactly one succeeds.

### Audit log

Every change below writes an audit event **in the same transaction** as the change itself.

| Action                | When                            | `targetType` | `metadata`        |
| --------------------- | ------------------------------- | ------------ | ----------------- |
| `org.created`         | `POST /orgs`                    | `org`        | `{}`              |
| `org.updated`         | `PATCH /orgs/:orgId`            | `org`        | `{ name }`        |
| `member.invited`      | `POST /orgs/:orgId/invitations` | `invitation` | `{ email, role }` |
| `invitation.revoked`  | `DELETE .../invitations/:id`    | `invitation` | `{}`              |
| `member.joined`       | `POST /invitations/accept`      | `user`       | `{ role }`        |
| `member.role_changed` | `PATCH .../members/:userId`     | `user`       | `{ from, to }`    |
| `member.removed`      | `DELETE .../members/:userId`    | `user`       | `{}`              |
| `project.created`     | `POST .../projects`             | `project`    | `{}`              |
| `project.updated`     | `PATCH .../projects/:id`        | `project`    | `{}`              |
| `project.deleted`     | `DELETE .../projects/:id`       | `project`    | `{}`              |

`GET /orgs/:orgId/audit-events` (owner and admin; members get `403`) returns `{ items, nextCursor }` of `{ "id", "action", "actorId", "targetType", "targetId", "metadata", "createdAt" }`, newest first, ordered by `createdAt` descending and then by `id` descending.

### Pagination

Paginated lists (`/projects`, `/audit-events`) follow the [conventions](#conventions): stable order, no duplicates or gaps across pages even when many rows share a timestamp, and rows inserted while a client is paging don't appear in pages after the cursor that's older than them.

## 1.9 Rate limiting and caching

From here on you write the tests. Each criterion is a Given/When/Then you turn into one or more tests.

- **Login throttling (per email).** Given 5 failed logins for an email within 15 minutes, when any login for that email is attempted (even with the right password), then it fails with `429 too-many-attempts` and a `Retry-After` header in seconds, until the 15-minute window has passed. A successful login clears the email's failure count.
- **Login throttling (per IP).** Given 50 failed logins from one IP within 15 minutes, further logins from that IP get `429 too-many-attempts`.
- **Password reset requests.** Given 3 reset requests for one email within an hour, a fourth still returns `202` but sends no email.
- **API rate limits by plan.** Requests to `/orgs/:orgId/...` are limited per organization: free 60 per minute, pro 600, enterprise 6,000. Over the limit: `429 rate-limited` with `Retry-After`. Limits are atomic under concurrent requests (a Lua script or an atomic command, as in the lab).
- **Caching.** Org plan and membership lookups may be cached in Redis for at most 60 seconds. A plan change, role change or member removal takes effect on the next request (invalidate, don't wait for expiry).
- **Readiness.** `/readyz` reports `checks.redis`.
- **Redis outage.** Decide what happens to rate limits and login throttling when Redis is down, record it in an ADR, and test it. Reads of the API must keep working.

## 1.10 Background jobs

- **Worker process.** `src/worker.ts` (`npm run worker`) runs BullMQ workers, separate from the API process.
- **Email queue.** The API enqueues emails instead of sending them during the request. Sending retries up to 5 attempts with exponential backoff (configurable, so tests can use tiny delays). A job that fails every attempt stays in the failed set and is logged with its error; it's never silently dropped.
- **Duplicates.** Email jobs use a deterministic job ID (for example `invite:<invitationId>`), so retries of the same request don't send the same email twice.
- **Scheduled jobs.** An hourly job deletes expired refresh-token families, reset tokens and invitations. A daily job at 09:00 UTC emails each pending invitee whose invitation expires within 24 hours, at most once per invitation. Use BullMQ job schedulers (`upsertJobScheduler`) with `tz: 'UTC'`.
- **Shutdown.** On `SIGTERM` the worker stops taking jobs, lets active jobs finish (up to the shutdown timeout), closes its connections and exits with code 0.

## 1.11 Billing

Payments use a [Stripe sandbox](https://docs.stripe.com/sandboxes) with Stripe Checkout. Pro and Enterprise are monthly prices you create in the sandbox; Free has no Stripe subscription.

- **Checkout.** `POST /orgs/:orgId/billing/checkout { plan: "pro" | "enterprise" }` (owner) creates a Checkout Session in subscription mode for the org's Stripe customer (created once per org and reused) and returns `200 { url }`.
- **Webhook.** `POST /webhooks/stripe` verifies the `Stripe-Signature` header against the raw body (`400 invalid-signature` on failure), records the event ID so a duplicate delivery is acknowledged without being processed again, enqueues a `billing` job, and answers `200` quickly. Handle at least `checkout.session.completed`, `customer.subscription.created`, `.updated`, `.deleted`, `.trial_will_end`, `invoice.paid` and `invoice.payment_failed`.
- **Out-of-order events.** The billing job re-fetches the current subscription or invoice from the Stripe API instead of trusting the event's snapshot, because Stripe doesn't guarantee delivery order.
- **State.** `GET /orgs/:orgId/billing` (owner, admin) returns `{ plan, status, currentPeriodEnd, cancelAtPeriodEnd }`. The org's `plan` changes when Stripe confirms it, and caches are invalidated.
- **Plan changes.** `POST /orgs/:orgId/billing/change-plan { plan }` (owner) switches between Pro and Enterprise with proration. `POST .../billing/cancel` cancels at period end; `POST .../billing/resume` undoes that before the period ends.
- **Downgrades.** When a subscription ends, the org returns to `free`. Existing data stays; creating projects or accepting invitations above the free limits fails.
- **Failed payments.** `invoice.payment_failed` emails the owners. `customer.subscription.trial_will_end` emails the owners about the trial ending.
- **Invoices.** `GET /orgs/:orgId/billing/invoices` (owner, admin) lists synced invoices with keyset pagination: `{ id, number, amountPaid, currency, status, hostedInvoiceUrl, createdAt }`. `GET .../billing/invoices.csv` streams them as CSV with your serializer from lab 1.3.
- **Audit.** Plan changes write `subscription.*` audit events.
- **Deleting an org** with an active paid subscription fails with `409 subscription-active`.

Signed webhook fixtures for tests are in [fixtures/stripe/](fixtures/stripe/README.md).

## 2.3 Container

From Phase 2 the spec also covers how the app runs. These criteria apply to the image built from the repository's `Dockerfile`; test them with a script or with Testcontainers' `GenericContainer.fromDockerfile`.

- **One image, three commands.** Given the image, when a container starts without a command, then it runs the API; with `npm run worker` it runs the worker; with `npm run db:migrate` it applies pending migrations and exits 0, or exits non-zero with the error logged when a migration fails.
- **Not root.** Given a running container, `id -u` inside it isn't `0`, and the app process can't modify the application's files.
- **Port.** Given `PORT=8080`, the API listens on port 8080 inside the container.
- **Configuration from the environment only.** Given the image, it contains no `.env` file and no secret values, in its files or in `docker history`. When started with the variables from [Configuration](#configuration), it starts; when a required variable is missing, it exits non-zero with a message naming the variable (1.4).
- **Logs.** Given a running container, every log line goes to stdout as one JSON object, and nothing is written to log files inside the container.
- **Shutdown.** Given a request in flight, when the container gets `SIGTERM` (`docker stop`), then the request completes and the process exits with code `0` within `SHUTDOWN_TIMEOUT_MS`. The worker does the same with an active job (1.10).
- **Full stack.** Given a machine with only Docker and the repository, when you run `docker compose --profile app up`, then PostgreSQL, Redis and Mailpit start, migrations run once and finish before the API and the worker start, and `/readyz` returns `200`.
- **Size budget.** Given the budget recorded in the ADR, the built image (`docker image inspect --format '{{.Size}}'`) stays under it, checked by a script you can run in CI.
- **Artifacts:** the `Dockerfile` and `.dockerignore`, and an ADR on the base image and Dockerfile decisions, including the size budget.

## 2.4 Behind a reverse proxy

`TRUST_PROXY` decides which peers may tell the app the client's address and protocol. In Supertest requests come from `127.0.0.1`, so with `TRUST_PROXY=loopback` the test itself plays the proxy and can send `X-Forwarded-*` headers.

- **Trust nothing by default.** Given `TRUST_PROXY` is unset, when a request carries `X-Forwarded-For: 203.0.113.7` and `X-Forwarded-Proto: https`, then `req.ip` is the TCP peer's address, `req.protocol` is `http`, and per-IP login throttling (1.9) counts the peer.
- **The client address behind one proxy.** Given `TRUST_PROXY=loopback` and a request from `127.0.0.1` with `X-Forwarded-For: 198.51.100.10`, then `req.ip` is `198.51.100.10`. Given 50 failed logins for different emails with that header, a login with `X-Forwarded-For: 198.51.100.10` gets `429 too-many-attempts` and one with `198.51.100.11` doesn't.
- **Forged entries are ignored.** Given the same setup, when the client sent its own `X-Forwarded-For` and the proxy appended the real address (`X-Forwarded-For: 1.2.3.4, 198.51.100.10`), then `req.ip` is `198.51.100.10`, so changing the forged first entry on every attempt doesn't escape the per-IP limit.
- **Untrusted peers.** Given `TRUST_PROXY=10.0.0.5` (not the test's address), when a request from `127.0.0.1` sends `X-Forwarded-For` and `X-Forwarded-Proto: https`, then the app ignores both.
- **Protocol.** Given `TRUST_PROXY=loopback` and `X-Forwarded-Proto: https`, then `req.protocol` is `https` and `req.secure` is `true`.
- **Visible in logs.** From 2.4 the request log line (1.4) also records `ip` and `protocol`, so the criteria above can be tested through the fake logger and app logs line up with Nginx's.
- **Request IDs from the proxy.** Given Nginx sends `X-Request-Id` from `$request_id` (32 hex characters), the response's `X-Request-Id` and every log line for the request carry that value (the 1.4 rule).
- **Configuration.** `TRUST_PROXY=true` and invalid entries such as `10.0.0.0/33` or `not-an-ip` stop the process at startup with a message naming the variable.
- **Artifacts:** the Nginx configuration in `deploy/nginx/`, and an ADR on what is limited at the edge and what in the app.

## 2.5 Browser clients

`CORS_ORIGINS` lists exact origins (scheme, host and port, as browsers send them). The examples assume `CORS_ORIGINS=https://app.example.com`.

- **Allowed preflight.** Given `OPTIONS /orgs` with `Origin: https://app.example.com`, `Access-Control-Request-Method: POST` and `Access-Control-Request-Headers: authorization,content-type`, then the response is `204` with `Access-Control-Allow-Origin: https://app.example.com`, `Access-Control-Allow-Credentials: true`, `Access-Control-Allow-Methods` listing `GET`, `POST`, `PATCH` and `DELETE`, `Access-Control-Allow-Headers` listing `Authorization` and `Content-Type` (and `Idempotency-Key` if you use it), an `Access-Control-Max-Age` you choose, and `Vary: Origin`. No route handler runs.
- **Rejected preflight.** Given any other origin (another scheme, port or subdomain, or `null`), or a requested method or header outside those lists, then the response is `204` without any `Access-Control-*` header.
- **Actual requests from an allowed origin.** Given `Origin: https://app.example.com`, every response, including `400 validation-error`, `404`, `429` and `500`, has `Access-Control-Allow-Origin: https://app.example.com`, `Access-Control-Allow-Credentials: true`, `Access-Control-Expose-Headers` including `X-Request-Id` and `Retry-After`, and `Vary: Origin`.
- **Other origins.** Given `Origin: https://evil.example`, the request is processed as usual (CORS isn't access control) and the response has no `Access-Control-*` header, so the browser keeps it from that page.
- **Vary.** Every response, with or without an `Origin` header, has `Vary: Origin`, because its CORS headers depend on it.
- **Clients without `Origin`.** Requests without an `Origin` header (curl, Stripe webhooks, the earlier tests) behave exactly as before.
- **Refresh across origins.** Given a refresh cookie and `Origin: https://app.example.com`, `POST /auth/refresh` returns the new access token with the CORS headers above. The cookie keeps `HttpOnly; Secure; SameSite=Strict; Path=/auth` and has no `Domain` attribute, so only the API's host receives it.
- **Configuration.** Entries in `CORS_ORIGINS` that are `*`, `null`, not http or https, or that have a path, query or fragment stop the process at startup with a message naming the entry.
- **Artifacts:** `docs/ui-review.md`, `docs/demo.md` extended to the UI with a 3-minute video, and an ADR on browser authentication.

## 2.7 Release metadata

- **Version endpoint.** Given `APP_VERSION=1.4.0` and `GIT_SHA` set to a commit SHA, `GET /version` returns `200 {"version":"1.4.0","commit":"<GIT_SHA>"}` with `Cache-Control: no-store`, without authentication.
- **No dependencies.** Given PostgreSQL or Redis is down, `GET /version` still returns `200`: it doesn't touch either.
- **Nothing more.** The body has exactly those two fields: no Node version, hostname or environment name.
- **Health checks unchanged.** `GET /healthz` still returns exactly `{"status":"ok"}` (its 1.4 acceptance test checks the body), and `/readyz` keeps its 1.4 and 1.9 shape.
- **Configuration.** With `NODE_ENV=production`, a missing `APP_VERSION`, or a `GIT_SHA` that isn't 40 lowercase hex characters, stops the process at startup. Outside production both are optional, and `/version` reports `0.0.0-dev` and `unknown`.
- **Deploys prove the version.** Given a deploy of commit X, the pipeline treats the release as live only after `/version` reports X several times in a row, and otherwise rolls back (2.7).
- **Artifacts:** `.github/workflows/deploy.yml`, the deploy script in `deploy/`, the runbook update with the failure drill, and an ADR on the deployment strategy.

## Security requirements

These apply from the checkpoint that introduces each feature and are part of the 1.12 security self-review.

- Validate every input at the boundary with Zod; reject or ignore unknown fields; never build SQL by string concatenation.
- Hash passwords with Argon2id; store refresh, reset and invitation tokens only as hashes; compare secrets in constant time where it matters.
- Return the same response for "unknown email" and "wrong password", and for reset requests whether or not the account exists.
- Keep secrets in environment variables locally (`.env`, never committed) and in a secrets manager in production.
- Enforce tenant isolation in queries and with row-level security; return `404` for other tenants' resources.
- Send `X-Request-Id` on every response, and keep secrets out of logs and error responses.
