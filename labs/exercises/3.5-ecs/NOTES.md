# Lab 3.5 notes

Fill this in as you work. The checkpoint review reads it and asks about it.

## Keep-alive race

Run [experiments/keep-alive-race.ts](experiments/keep-alive-race.ts) with the defaults, then with a server timeout above every reuse delay (for example `2000`).

| Server keepAliveTimeout | Reuse after | Result |
| ----------------------- | ----------- | ------ |
| 1000 ms                 | 900 ms      |        |
| 1000 ms                 | 990 ms      |        |
| 1000 ms                 | 1010 ms     |        |
| 2000 ms                 | 1010 ms     |        |

Run the default case three times. Did the 990 ms row give the same result every time? What that tells you about why the ALB's 502s look random:

Which side must close an idle connection first, and the two settings in your app and Terraform that make it so:

## Your production timeout chain

Fill in the values you deploy, run them through your `checkTimeouts`, and paste its problems (there should be none).

| Setting                                   | Value |
| ----------------------------------------- | ----- |
| ALB idle timeout                          |       |
| Target group deregistration delay         |       |
| Health check path, interval, timeout      |       |
| Unhealthy and healthy thresholds          |       |
| Node `keepAliveTimeout`, `headersTimeout` |       |
| `SHUTDOWN_TIMEOUT_MS`                     |       |
| Container `stopTimeout`                   |       |
| Longest request you measured (and how)    |       |

## Failure drill

Deploy an image whose `/healthz` fails (or that exits on start) and watch the service events.

| Time | Event (from `aws ecs describe-services` or the console) |
| ---- | ------------------------------------------------------- |
|      |                                                         |

Circuit breaker threshold for your desired count, and how many tasks failed before the rollback:

ALB `HTTPCode_ELB_5XX_Count` and `HTTPCode_Target_5XX_Count` during the drill:

## Deploy duration

| Deregistration delay | Time from `update-service` to steady state |
| -------------------- | ------------------------------------------ |
| 300 s (default)      |                                            |
| Your value           |                                            |
