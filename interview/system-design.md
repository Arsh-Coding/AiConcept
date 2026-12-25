# System design practice

One question per checkpoint, chosen so the checkpoint's topic is the core of the answer. Answer out loud or in writing in about 35 minutes, then compare with the key points. In reviews, Kiro plays the interviewer and asks follow-ups. Log each attempt in the System design log in [PROGRESS.md](../PROGRESS.md#system-design-log).

## Answer framework

1. **Requirements (5 min).** Functional requirements, then non-functional ones: scale, latency, availability, consistency, cost. Ask, don't assume.
2. **Estimates (3 min).** Requests per second at peak, storage per year, read/write ratio. Round numbers are fine.
3. **API (3 min).** The main endpoints or events, with their important fields.
4. **Data model (5 min).** Entities, keys, the access patterns that decide the database and indexes.
5. **High-level design (7 min).** Boxes and arrows for the main flows: clients, load balancer, services, databases, caches, queues.
6. **Deep dives (10 min).** The two or three hardest parts: hot spots, failure handling, consistency, scaling.
7. **Wrap-up (2 min).** Bottlenecks, trade-offs you made, what you'd monitor, what you'd do with more time.

## Q1. URL shortener

Design a service that turns long URLs into short links and redirects visitors, at 100 million new links per month.

Key points: ID generation (counter with base62, random IDs with collision checks, pre-allocated ranges) and its trade-offs; read-heavy traffic served by a cache in front of the database; 301 vs. 302 redirects and what each means for analytics; custom aliases and abuse prevention; click analytics written asynchronously.

## Q2. Configuration service

Design a service that stores configuration and feature flags for 200 microservices and pushes changes to them within seconds.

Key points: schema validation on write (the lesson of 1.1, applied to a platform); versioning and rollback; push (streaming, long polling) vs. pull with caching; what clients do when the service is down (last known good config); gradual rollouts by percentage or tenant; audit history of who changed what.

## Q3. Image thumbnail service

Users upload images; the service produces thumbnails in three sizes within a few seconds.

Key points: never resize on the request thread (the event loop lesson of 1.2); upload straight to object storage with presigned URLs; a queue and a worker pool sized for CPU; idempotent processing keyed by image and size; retries and a dead-letter path for corrupt files; a CDN in front of the outputs.

## Q4. Large CSV export

Customers export up to 10 million rows of their data as CSV from a web dashboard.

Key points: stream from the database with a cursor or keyset batches, never load everything (1.3); backpressure all the way to the client or to object storage; small exports synchronous, large ones as a background job with a download link; consistency of a long-running export (snapshot vs. live data); CSV injection; rate limits per tenant.

## Q5. Health checks and zero-downtime deploys

You run 20 instances of an API behind a load balancer. Design how deploys happen without dropping a single request.

Key points: liveness vs. readiness and what each checks (1.4); rolling deploys with health-check grace periods; connection draining and deregistration delay; handling `SIGTERM` (stop accepting, finish in-flight, close keep-alives, time out); backward-compatible database migrations; automatic rollback on failing health checks; blue-green vs. rolling vs. canary.

## Q6. Workspace chat data model

Design the database for a Slack-like product: workspaces, channels, members, messages, threads and reactions, with unread counts.

Key points: the schema with keys and constraints (1.5); indexes for "latest messages in a channel" and "my channels with unread counts"; threads as self-references; reactions as a junction table with a unique constraint; where unread state lives and how it's updated cheaply; when messages outgrow one PostgreSQL table (partitioning, a different store).

## Q7. Authentication service

Design login for a company with a web app, a mobile app and 30 internal services, including "log out of all devices".

Key points: sessions vs. JWTs and the hybrid used in 1.6; refresh-token rotation with reuse detection; how services verify tokens (asymmetric keys, a JWKS endpoint, key rotation); revocation and its latency; brute-force protection and enumeration; MFA and password reset; where an off-the-shelf identity provider beats building it.

## Q8. Multi-tenant data isolation

You're building a B2B SaaS. Some customers are small; three enterprise customers demand their data be isolated. Design the data layer.

Key points: pool, bridge (schema per tenant) and silo models (1.7); tenant context from the request to the query; row-level security as a second layer and its pooling pitfall; noisy neighbors and per-tenant limits; per-tenant backup and deletion; a hybrid design that moves big tenants to their own database.

## Q9. Ticket booking

Design ticket sales for concerts where 50,000 people try to buy 5,000 seats in the first minute.

Key points: never sell a seat twice (row locks, conditional updates, or constraints, as in 1.8); temporary holds with expiry; a waiting room to shape the spike; idempotent payment and the order of "reserve, pay, confirm"; read-heavy seat maps served from cache with care; fairness and bot protection.

## Q10. Distributed rate limiter

Design rate limiting for a public API on 50 servers, with per-key limits that differ by pricing plan.

Key points: algorithms and their trade-offs (1.9); atomic updates in Redis with Lua; where limits are enforced (gateway vs. service); response headers and `Retry-After`; fail open vs. fail closed; hot keys; multi-region (local limits plus asynchronous sync, accepting some inaccuracy).

## Q11. Notification system

Design a system that sends email, SMS and push notifications for many product events, with user preferences and no duplicates.

Key points: an event in, a queue per channel, workers (1.10); preferences and quiet hours; templates and localization; idempotency keys per notification; retries with backoff and provider failover; rate limits per user and per provider; delivery tracking and the dead-letter path.

## Q12. Payment system

Design the payment and subscription backend for a SaaS that bills through a payment provider.

Key points: the provider as the source of truth and webhooks as the trigger (1.11); idempotency keys on outgoing calls and event-ID deduplication on incoming ones; out-of-order events and re-fetching state; a ledger or invoice history you can audit; failed payments and dunning; reconciliation jobs; PCI scope.

## Q13. Your SaaS platform at 100x

Take your Phase 1 SaaS platform and design it for 100 times today's traffic: 50,000 organizations, 2 million users, 5,000 requests per second at peak.

Key points: where today's design breaks first, with numbers; read replicas and connection pooling (PgBouncer); caching strategy and invalidation at scale; partitioning the audit log; queue and worker scaling; rate limiting per tenant; moving a big tenant to its own database; observability you'd need before any of it.

## Q14. Centralized logging

Design log collection for 200 servers and 50 services: every log line searchable within 30 seconds, kept for 30 days, with no lost lines when the log store is down.

Key points: structured logs and a shared schema (request ID, service, level); an agent per host reading journald and files (2.1) with a local disk buffer; a queue or stream between agents and the store to absorb spikes; indexing cost vs. retention (hot, warm and cold tiers); sampling debug logs, never errors; redacting secrets before they leave the host; alerting on log patterns vs. on metrics.

## Q15. Content delivery network

Design a CDN that serves static assets and cached API responses for a global audience, with purges that take effect within a minute.

Key points: how a user reaches the nearest edge (DNS-based routing vs. anycast, 2.2); TLS termination at the edge and certificate distribution; cache keys, `Cache-Control`, `Vary` and what must never be cached (anything with `Set-Cookie` or user data); origin shielding to protect the origin; purge by URL vs. by tag; stale-while-revalidate and serving stale when the origin is down.

## Q16. Container build service

Design a service that builds Docker images for 500 repositories on every push, with most builds finishing in under 3 minutes.

Key points: a job queue and an autoscaled runner fleet; isolation between tenants' builds (ephemeral VMs, rootless builders); layer caching shared across runners and how cache keys work (2.3); pulling base images through a mirror; build provenance and signing; quotas and fairness so one repo can't starve the rest; what you'd measure (queue time vs. build time).

## Q17. API gateway

Design the gateway in front of 40 internal services: routing, TLS, authentication, rate limiting and request logging, at 20,000 requests per second.

Key points: what belongs in the gateway and what stays in services (2.4); TLS termination and re-encryption to services; validating JWTs at the edge with cached keys; rate limiting with a shared store vs. local approximations; timeouts, retries and their budgets so the gateway doesn't amplify an outage; trusted proxy headers and client IPs; config rollout without restarts; the gateway as a single point of failure.

## Q18. Search autocomplete

Design typeahead suggestions for a search box: results within 50 ms while the user types, ranked by popularity, updated daily.

Key points: the client side (debouncing, cancelling stale requests, caching prefixes, 2.5); a trie or prefix index with the top K suggestions stored at each node; building the index offline from query logs and swapping it atomically; sharding by prefix and hot prefixes like "a"; personalization vs. cacheability; filtering offensive suggestions.

## Q19. Scaling a web app from one server to a million users

Your app runs on one EC2 instance with the database on the same machine. Walk through how it grows to a million users, step by step.

Key points: what fails first on one box (2.6); moving the database to a managed service with backups; stateless app servers behind a load balancer, with sessions and uploads moved out of local disk; caching and a CDN; read replicas and connection pooling; queues for slow work; multiple availability zones; the monitoring you need before each step, so you scale because of a measured bottleneck and not a guess.

## Q20. Continuous deployment system

Design the system that deploys 100 services to production many times a day, with automatic rollback.

Key points: build once and promote the same artifact through environments (2.7); deploy strategies (rolling, blue-green, canary) and when each fits; health checks that prove the new version is serving; automatic rollback signals (error rate, latency, failed health checks); locking so two deploys of one service don't overlap; database migrations that are safe to run before the code; audit history of who deployed what.

## Q21. File storage and sharing

Design a Dropbox-like service: users upload files up to 10 GB, share them, and see changes on all their devices.

Key points: uploads straight to object storage with presigned URLs and multipart upload (3.1); metadata in a database, content in S3; chunking and content hashing for deduplication and resumable uploads; sync with a change log per user and cursors; sharing permissions checked on every download URL; conflicts when two devices edit the same file; storage classes and lifecycle rules for cost.

## Q22. Disaster recovery for your SaaS

Your SaaS runs in one AWS region. The business wants it back within 1 hour (RTO) with at most 5 minutes of data lost (RPO) if that region fails. Design it.

Key points: RTO and RPO drive everything, and cost grows as they shrink; backup and restore vs. pilot light vs. warm standby vs. active-active; cross-region database replicas or snapshot copies; infrastructure as code, so the second region is a `terraform apply`, not a week of clicking (3.2); DNS failover and its TTLs; secrets and container images available in both regions; game days that prove the plan works.

## Q23. Secrets management service

Design a service that stores database passwords, API keys and certificates for 300 services, with rotation and an audit trail.

Key points: encryption at rest with envelope encryption and a key management service; workload identity instead of bootstrap secrets (OIDC federation, IAM roles, 3.3); short-lived dynamic credentials vs. long-lived static ones; rotation without downtime (two valid versions at once); caching in clients, and what happens when the service is down; audit logs of every read; break-glass access.

## Q24. Container image registry

Design a registry like ECR that stores images for thousands of teams and serves pulls from 10,000 nodes during a large deploy.

Key points: content-addressed storage where layers are blobs keyed by digest and shared across images; manifests, tags and why mutable tags are risky (3.4); pull spikes served from object storage, a CDN or a node-local cache; garbage collection of unreferenced layers; vulnerability scanning on push and when new CVEs appear; replication across regions; signing and admission policies.

## Q25. Video upload pipeline

Design the pipeline behind a video platform: users upload videos up to 4 GB, and viewers can watch them in several resolutions within minutes.

Key points: resumable multipart uploads straight to object storage; a job per rendition on a worker fleet that scales with queue depth (ECS or Batch, 3.5); splitting a video into segments to transcode in parallel; idempotent jobs keyed by video and rendition; adaptive streaming (HLS) served through a CDN; status updates to the uploader; cost per minute of video.

## Q26. Metrics and alerting system

Design a monitoring system like CloudWatch or Prometheus: 10 million time series, dashboards, and alerts that fire within a minute.

Key points: the data model (metric name, labels, timestamp, value) and why label cardinality is the main cost (3.6); push vs. pull collection; time-series storage with compression and downsampling for old data; aggregation for queries over many series; alert evaluation that keeps working when parts of the system fail; alerting on symptoms vs. causes, and avoiding alert fatigue.

## Q27. News feed

Design the home feed for a social app with 200 million daily users: each user sees recent posts from accounts they follow, newest first.

Key points: fan-out on write vs. fan-out on read, and the hybrid for accounts with millions of followers (practice the method from 4.1 on this one); feed storage per user (a capped list in a cache); ranking as a separate step; pagination with cursors; media served from a CDN; what happens when a post is deleted or an account goes private.

## Q28. Inventory for a multi-warehouse retailer

Design inventory tracking for a retailer with 50 warehouses and 2 million SKUs, selling online and in stores.

Key points: the schema (SKUs, locations, on-hand, reserved, available) with constraints that make negative stock impossible (4.2); reservations with expiry vs. decrementing at checkout; an append-only ledger of stock movements vs. mutable counters; read models for "available near me"; reconciling with physical counts; which reads may be stale and which may not.

## Q29. Flash sale

Design a sale where 1,000 discounted items go on sale at noon and 500,000 users try to buy in the first minute.

Key points: why one synchronous request (reserve, pay, confirm) gets fragile under this load (4.3); a waiting room or queue in front of checkout; stock decremented atomically with a conditional update, never read-then-write; pre-generating tokens for the available units; idempotent order creation; bot protection; what each user sees when stock runs out.

## Q30. Distributed message queue

Design a durable message broker like RabbitMQ or Kafka for 100,000 messages per second.

Key points: queues vs. partitioned logs and what each model gives consumers (4.4); persistence and replication (quorum queues, in-sync replicas); acknowledgments and redelivery; ordering guarantees and their scope (per queue, per partition key); consumer groups and rebalancing; dead-letter handling; backpressure when consumers fall behind; at-least-once vs. effectively-once.

## Q31. Webhook delivery service

Design a service that delivers events to customers' webhook URLs, like Stripe's: at least once, signed, with retries for up to three days.

Key points: the transactional outbox so an event is never lost between your database and the queue (4.5); per-endpoint queues so one slow customer doesn't block others; retries with exponential backoff and jitter, then disabling broken endpoints; HMAC signatures with timestamps against replay; ordering (usually not guaranteed, so customers deduplicate by event ID); SSRF protection when calling customer URLs; a delivery log customers can see.

## Q32. E-commerce checkout with sagas

Design checkout across inventory, payment, order and shipping services, where any step can fail and nothing may be charged without an order.

Key points: an orchestrated saga with compensating actions (release stock, refund, 4.6); explicit order states and allowed transitions; what the user sees while the saga runs; timeouts on each step and the "payment outcome unknown" case; idempotency keys on every call; reconciliation for sagas stuck in the middle; why a distributed transaction (two-phase commit) is rarely the answer.

## Q33. Distributed cache

Design a cache cluster like Memcached or Redis Cluster that serves 1 million reads per second.

Key points: consistent hashing or hash slots, and what happens when a node joins or leaves (4.7); replication and failover; eviction policies; hot keys (local caching, key splitting); stampedes and leases; cache-aside vs. write-through; why the cache must never be the source of truth for money or stock.

## Q34. Hotel booking platform

Design a platform where travelers search hotels and book rooms, and hotels manage inventory and prices.

Key points: service boundaries (search, inventory, booking, payments) and which ones deserve to be separate services (4.8); search served from a read-optimized index that may be slightly stale; booking checked against the source of truth with a constraint or lock; holds with expiry during payment; overbooking policies; how an API gateway routes to each service; deploying one service without the others.

## Q35. Test platform for a large monorepo

Design the CI test system for a monorepo with 8,000 tests and 300 engineers, so the full suite runs in under 10 minutes and flaky tests don't block merges.

Key points: the test pyramid and which tests run on every push vs. nightly (5.1); test selection based on what changed; sharding by historical duration; hermetic tests with containers instead of shared databases; detecting flaky tests by rerunning and quarantining them with an owner; contract tests instead of a full end-to-end environment; metrics on test time and flake rate.

## Q36. Secure document upload service

Design a service where customers upload invoices and contracts that other users later preview and download. Security is the main requirement.

Key points: a threat model of the flow (5.2); presigned uploads with size and type limits; content-type sniffing, malware scanning and a quarantine bucket; serving files from a separate domain with `Content-Disposition` so uploaded HTML or SVG can't run scripts; authorization on every download; SSRF and path traversal in any "import from URL" feature; encryption and retention rules.

## Q37. Distributed tracing system

Design a tracing system like Jaeger or AWS X-Ray for 300 services producing 50,000 spans per second.

Key points: trace context propagation across HTTP and message queues (5.3); span collection through agents or collectors; head sampling vs. tail sampling (keep every error and slow trace); storage and indexing by trace ID, service and duration; linking traces to logs and metrics; cost control; what an engineer does with a trace during an incident.

## Q38. Distributed load testing service

Design a service like Grafana Cloud k6 that runs load tests of up to 1 million virtual users from several regions.

Key points: open vs. closed workload models and coordinated omission (5.4); distributing a scenario across many load generator machines and starting them together; collecting metrics as histograms, not raw samples; merging percentiles correctly across generators; protecting third parties (only test targets you own); live results and stopping a test that breaks production.

## Q39. Multi-region active-active API

Design an API that serves users from two regions at once and keeps working when one region fails.

Key points: routing users to a region (latency-based DNS, anycast) and failing over (5.5); which data can be written in both regions and how conflicts resolve; which data needs a single writer; timeouts, retries and circuit breakers between regions; capacity in each region to absorb the other's traffic; testing failover regularly; what users see during the switch.

## Q40. Zero-downtime migration of a 2 TB table

You need to change the primary key type of a 2 TB `orders` table from `integer` to `bigint` while the app takes 3,000 writes per second. Design the migration.

Key points: expand and contract (5.6); a new column or table, dual writes, and a backfill in small batches with throttling; verifying the copy before switching reads; feature flags to switch reads and writes separately; locks to avoid (`ALTER ... TYPE` rewrites the table); rollback at each step; how long each phase takes.

## Q41. LLM gateway

Design a gateway that every team in a company uses to call LLM providers, with per-team budgets and no secrets in application code.

Key points: one API over several providers and model fallback (6.1); per-team keys, quotas and token budgets; streaming responses through the gateway; retries that respect rate limits; caching (exact and semantic) and when it's unsafe; redacting sensitive data before it leaves the company; logging prompts with privacy controls; cost attribution per team and feature.

## Q42. Document ingestion for 10 million documents

Design an ingestion pipeline that extracts, chunks and embeds 10 million documents, then keeps the index current as documents change.

Key points: queues and workers sized for extraction and embedding throughput (6.2); provider rate limits and batching; idempotent, resumable jobs; content hashes so only changed chunks are re-embedded; re-embedding everything when you change the embedding model (versioned indexes); deleting a document everywhere it was copied; tenant isolation in the vector store; cost per document.

## Q43. RAG-based assistant at scale

Design a question-answering assistant over a company's documents for 50,000 employees, with answers that cite sources and respect document permissions.

Key points: retrieval (hybrid search, filters, reranking) and context assembly within a token budget (6.3); permissions enforced at retrieval time, not in the prompt; citations users can verify; "I don't know" when retrieval finds nothing; latency budget across retrieval, reranking and generation, and streaming; caching; quality monitoring with feedback; cost per question.

## Q44. LLM evaluation platform

Design a platform that evaluates LLM features before release and monitors them in production.

Key points: test sets with expected sources and answers, and how they grow from production failures (6.4); retrieval metrics vs. answer-quality metrics; LLM-as-judge with calibration against human labels; regression gates in CI with tolerance for noise; online signals (thumbs, follow-up questions, escalations); comparing prompt and model versions side by side; sampling production traffic for review with privacy controls.

## Q45. AI agent platform

Design a platform that runs AI agents with tools (search, ticketing, internal APIs) for many teams, safely.

Key points: the agent loop with limits on steps, time and cost (6.5); tool definitions and validation of every tool argument; permissions checked on the user's behalf, not the agent's; sandboxing tools that run code; long-running tasks with checkpoints and resumption; traces of every model and tool call; human approval for risky actions; exposing tools to other clients over MCP.

## Q46. Content moderation system

Design moderation for a platform with 5 million posts per day: harmful content removed quickly, with appeals.

Key points: a pipeline of fast checks (hashes of known bad content, rules) then ML classifiers and LLMs for harder cases; thresholds that trade false positives against misses; human review queues with priorities; adversarial users and prompt injection when LLMs judge user content (6.6); appeals and audit trails; latency (before or after publishing); measuring precision and recall per category.

## Q47. Support chatbot for 10 million users

Design a customer support chatbot that answers from help articles and account data, and hands off to humans.

Key points: conversation state and memory within a token budget; retrieval over help articles plus tool calls for account data with the user's permissions; handoff to humans with the context attached; cost per conversation and model routing (small model first); monitoring answer quality, latency and spend (6.7); rollouts with A/B tests; safety limits on what the bot may promise.

## Q48. Package delivery tracking

Design tracking for a delivery company: 5 million packages a day, each with scans at every hop and a customer-facing status page.

Key points: the package lifecycle as a state machine with allowed transitions (7.1); scan events arriving late, duplicated or out of order; an append-only event history plus a current-state view; ETA predictions; notifications on state changes without duplicates; read-heavy status pages served from cache; data retention.

## Q49. Ride-hailing dispatch

Design matching for a ride-hailing app: 1 million drivers send their location every 4 seconds, and riders get matched in under 10 seconds.

Key points: location ingestion at 250,000 writes per second; a geospatial index (geohash cells, Redis GEO, H3) partitioned by city (7.2); finding candidates and ranking them by ETA, not straight-line distance; offering a ride to one driver at a time with a timeout; never assigning one driver twice (atomic reservation); surge areas; what happens when a matching server dies.

## Q50. Chat with presence

Design one-to-one and group chat with online indicators and typing status for 50 million daily users.

Key points: persistent connections (WebSockets) and how many one server holds (7.3); routing a message to the server that holds the recipient's connection (a pub/sub layer or a connection registry); message storage, ordering per conversation and delivery receipts; offline delivery and push notifications; presence with heartbeats and the cost of fanning out status changes; reconnecting without losing messages.

## Q51. Distributed job scheduler

Design a scheduler that runs millions of one-time and recurring jobs at their scheduled times, each exactly once in effect.

Key points: storing jobs indexed by next run time and claiming due jobs without two workers taking the same one (7.4); leases and what happens when a worker dies mid-job; idempotent job handlers because at-least-once is the realistic guarantee; time zones and daylight saving time for recurring jobs; spreading out jobs that all start at midnight; retries and dead letters; observability on lateness.

## Q52. Real-time surge pricing

Design surge pricing for a ride-hailing app: prices per area that update every minute from supply and demand.

Key points: aggregating ride requests and available drivers per geographic cell over a sliding window (streaming vs. micro-batches); smoothing so prices don't jump around; quoting a price to the rider and honoring it for a few minutes; consistency between the price shown and the price charged; limits and fairness rules; load testing the pipeline with realistic location traffic (7.5); monitoring for anomalies.
