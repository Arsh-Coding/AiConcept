# Phase 7 (optional): Real-time ride-hailing backend

**Status:** outline. Kiro details each checkpoint if you decide to do this phase.

**Goal:** a ride-hailing backend built from scratch that matches drivers in real time and survives traffic spikes. You already know the domain from work, which makes for strong interview stories. Don't reuse your employer's code or confidential information.

**Project:** Project 4 (Scalable Real-Time Ride-Hailing & Driver Matching System).

## Decisions at the start of this phase

- Whether to do it at all. It helps most when you target companies building real-time systems.

## Checkpoints

### 7.1 Ride lifecycle and data model

- Driver and passenger registration, ride states and allowed transitions as a state machine.
- Fare calculation and its edge cases.
- Exit sketch: every invalid transition is rejected, and you can explain each state.

### 7.2 Live location and matching

- Driver location updates at high frequency, Redis GEO indexes, nearby-driver queries.
- A matching engine that offers rides and handles timeouts and rejections.
- Exit sketch: two passengers never get the same driver.

### 7.3 Real-time at scale

- Socket.io across several instances with a Redis adapter, sticky sessions behind the ALB.
- Horizontal scaling, backpressure on location streams, graceful shutdown of socket servers.
- Exit sketch: kill one instance during a ride and the passenger keeps receiving updates.

### 7.4 Scheduled rides and payments

- Scheduled rides with job scheduling, idempotent payments, notifications through a queue.
- Distributed coordination of driver availability.
- Exit sketch: a retried payment request never charges twice.

### 7.5 Deploy and load test

- Deploy on ECS with RDS and ElastiCache, CI/CD, monitoring, health checks.
- k6 tests for location updates and matching under load.
- Exit sketch: a report with measured numbers and the bottleneck you fixed.
