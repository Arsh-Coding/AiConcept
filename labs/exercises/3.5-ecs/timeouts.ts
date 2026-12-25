/**
 * Exercise 3 (checkpoint 3.5): check the timeout chain of a service behind an ALB on ECS.
 *
 * Most "random" 502s, 504s and cut-off requests during deploys come from timeouts that disagree:
 * the ALB keeps an idle connection longer than Node does, the target group stops draining before
 * the slowest request ends, or ECS kills the container before the app finishes shutting down.
 * Each value is fine on its own; the problems are in how they relate.
 *
 * TODO: `checkTimeouts(config)` returns the problems below, in this order, plus derived values.
 * Each problem has a `message` that explains the consequence and includes the values involved as
 * they're written in the config (for example 5000 and 60 for the first rule).
 * - 'keep-alive-not-above-idle-timeout' (error): `node.keepAliveTimeoutMs` is at most the ALB idle
 *   timeout. The ALB reuses idle connections up to its idle timeout; if Node closes one first, a
 *   request sent at that moment fails and the ALB answers 502. 0 disables Node's keep-alive
 *   timeout (the ALB then always closes first), which is fine. Compare `keepAliveTimeoutMs`
 *   itself, without the 1 s `keepAliveTimeoutBuffer` that Node 24 adds.
 * - 'headers-timeout-above-request-timeout' (error): `headersTimeoutMs` > `requestTimeoutMs`
 *   while `requestTimeoutMs` isn't 0. `http.createServer` throws ERR_OUT_OF_RANGE for that.
 * - 'request-outlives-idle-timeout' (error): `app.longestRequestMs` is at least the ALB idle
 *   timeout. A response that sends nothing for that long gets a 504 from the ALB.
 * - 'drain-shorter-than-longest-request' (error): the deregistration delay is shorter than the
 *   longest request, so draining ends while requests are still in flight.
 * - 'stop-timeout-above-fargate-max' (error): Fargate and a `stopTimeout` above 120 seconds.
 * - 'shutdown-not-below-stop-timeout' (error): `app.shutdownTimeoutMs` is at least the stop
 *   timeout (`container.stopTimeoutSeconds`, or the ECS default of 30 when it's missing). ECS sends
 *   SIGKILL before the app finishes, and the container exits with 137.
 * - 'health-check-timeout-not-below-interval' (error): the health check timeout is at least its
 *   interval.
 * - 'slow-unhealthy-detection' (warning): only when `objectives.detectUnhealthyWithinSeconds` is
 *   set and detection takes longer. Detection time = interval × unhealthy threshold.
 * - 'health-check-on-readiness' (error): the target group checks `app.readinessPath`. ECS replaces
 *   tasks that fail load balancer health checks, so a database blip would restart every task.
 * - 'health-check-not-liveness' (error): the path is neither the readiness nor the liveness path
 *   (the ALB default `/` usually returns 404).
 *
 * Derived values: `stopTimeoutSeconds` (with the default applied), `detectUnhealthySeconds`, and
 * `worstCaseStopSeconds` = deregistration delay + stop timeout (how long ECS may take to stop one
 * task in a deploy).
 *
 * Docs: https://docs.aws.amazon.com/elasticloadbalancing/latest/application/edit-load-balancer-attributes.html#connection-idle-timeout,
 * https://nodejs.org/api/http.html#serverkeepalivetimeout,
 * https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task-lifecycle-explanation.html
 */
import { todo } from '../../todo.ts';

export interface TimeoutConfig {
  readonly launchType: 'FARGATE' | 'EC2';
  readonly alb: {
    readonly idleTimeoutSeconds: number;
    readonly deregistrationDelaySeconds: number;
    readonly healthCheck: {
      readonly path: string;
      readonly intervalSeconds: number;
      readonly timeoutSeconds: number;
      readonly healthyThreshold: number;
      readonly unhealthyThreshold: number;
    };
  };
  readonly node: {
    readonly keepAliveTimeoutMs: number;
    readonly headersTimeoutMs: number;
    readonly requestTimeoutMs: number;
  };
  readonly app: {
    readonly shutdownTimeoutMs: number;
    readonly longestRequestMs: number;
    readonly livenessPath: string;
    readonly readinessPath: string;
  };
  readonly container: { readonly stopTimeoutSeconds?: number };
  readonly objectives?: { readonly detectUnhealthyWithinSeconds?: number };
}

export type TimeoutProblemCode =
  | 'keep-alive-not-above-idle-timeout'
  | 'headers-timeout-above-request-timeout'
  | 'request-outlives-idle-timeout'
  | 'drain-shorter-than-longest-request'
  | 'stop-timeout-above-fargate-max'
  | 'shutdown-not-below-stop-timeout'
  | 'health-check-timeout-not-below-interval'
  | 'slow-unhealthy-detection'
  | 'health-check-on-readiness'
  | 'health-check-not-liveness';

export interface TimeoutProblem {
  readonly code: TimeoutProblemCode;
  readonly severity: 'error' | 'warning';
  readonly message: string;
}

export interface TimeoutReport {
  readonly problems: readonly TimeoutProblem[];
  readonly derived: {
    readonly stopTimeoutSeconds: number;
    readonly detectUnhealthySeconds: number;
    readonly worstCaseStopSeconds: number;
  };
}

export function checkTimeouts(config: TimeoutConfig): TimeoutReport {
  return todo('3.5', 'checkTimeouts', config);
}
