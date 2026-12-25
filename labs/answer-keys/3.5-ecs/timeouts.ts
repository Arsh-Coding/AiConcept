/** Reference solution for lab 3.5, exercise 3. */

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

const ECS_DEFAULT_STOP_TIMEOUT_SECONDS = 30;
const FARGATE_MAX_STOP_TIMEOUT_SECONDS = 120;

export function checkTimeouts(config: TimeoutConfig): TimeoutReport {
  const { alb, node, app } = config;
  const check = alb.healthCheck;
  const idleMs = alb.idleTimeoutSeconds * 1000;
  const stopTimeoutSeconds = config.container.stopTimeoutSeconds ?? ECS_DEFAULT_STOP_TIMEOUT_SECONDS;
  const detectUnhealthySeconds = check.intervalSeconds * check.unhealthyThreshold;
  const problems: TimeoutProblem[] = [];
  const error = (code: TimeoutProblemCode, message: string) =>
    problems.push({ code, severity: 'error', message });

  // The side that closes an idle connection first must be the ALB; otherwise a request can be
  // sent on a socket Node is closing, and the ALB turns the reset into a 502.
  if (node.keepAliveTimeoutMs !== 0 && node.keepAliveTimeoutMs <= idleMs) {
    error(
      'keep-alive-not-above-idle-timeout',
      `Node closes idle connections after keepAliveTimeout ${node.keepAliveTimeoutMs} ms, but the ALB keeps ` +
        `them for its idle timeout of ${alb.idleTimeoutSeconds} s, so requests the ALB sends on a closing ` +
        'connection fail with intermittent 502s. Set keepAliveTimeout above the idle timeout.',
    );
  }
  if (node.requestTimeoutMs !== 0 && node.headersTimeoutMs > node.requestTimeoutMs) {
    error(
      'headers-timeout-above-request-timeout',
      `headersTimeout ${node.headersTimeoutMs} ms is above requestTimeout ${node.requestTimeoutMs} ms; ` +
        'http.createServer throws ERR_OUT_OF_RANGE and the server never starts.',
    );
  }
  if (app.longestRequestMs >= idleMs) {
    error(
      'request-outlives-idle-timeout',
      `The longest request takes ${app.longestRequestMs} ms, at least the ALB idle timeout of ` +
        `${alb.idleTimeoutSeconds} s; a response that sends nothing for that long gets a 504 from the ALB.`,
    );
  }
  if (alb.deregistrationDelaySeconds * 1000 < app.longestRequestMs) {
    error(
      'drain-shorter-than-longest-request',
      `The deregistration delay of ${alb.deregistrationDelaySeconds} s ends before the longest request ` +
        `(${app.longestRequestMs} ms) finishes, so requests still in flight are cut off during deploys.`,
    );
  }
  if (config.launchType === 'FARGATE' && stopTimeoutSeconds > FARGATE_MAX_STOP_TIMEOUT_SECONDS) {
    error(
      'stop-timeout-above-fargate-max',
      `stopTimeout ${stopTimeoutSeconds} s is above the Fargate maximum of ${FARGATE_MAX_STOP_TIMEOUT_SECONDS} s.`,
    );
  }
  // SIGTERM arrives after draining; the app must finish its own shutdown before SIGKILL.
  if (app.shutdownTimeoutMs >= stopTimeoutSeconds * 1000) {
    error(
      'shutdown-not-below-stop-timeout',
      `The app may take ${app.shutdownTimeoutMs} ms to shut down, but ECS sends SIGKILL ` +
        `${stopTimeoutSeconds} s after SIGTERM; in-flight work is lost and the container exits with 137.`,
    );
  }
  if (check.timeoutSeconds >= check.intervalSeconds) {
    error(
      'health-check-timeout-not-below-interval',
      `The health check timeout of ${check.timeoutSeconds} s is not below its interval of ` +
        `${check.intervalSeconds} s; a slow check would still be running when the next one starts.`,
    );
  }
  const objective = config.objectives?.detectUnhealthyWithinSeconds;
  if (objective !== undefined && detectUnhealthySeconds > objective) {
    problems.push({
      code: 'slow-unhealthy-detection',
      severity: 'warning',
      message:
        `An unhealthy target is taken out after ${check.unhealthyThreshold} failed checks ${check.intervalSeconds} s ` +
        `apart, about ${detectUnhealthySeconds} s, more than the objective of ${objective} s.`,
    });
  }
  if (check.path === app.readinessPath) {
    error(
      'health-check-on-readiness',
      `The target group checks the readiness path ${check.path}. ECS replaces tasks that fail load balancer ` +
        `health checks, so a database blip would replace every task at once. Check ${app.livenessPath} instead.`,
    );
  } else if (check.path !== app.livenessPath) {
    error(
      'health-check-not-liveness',
      `The target group checks ${check.path}, not the liveness path ${app.livenessPath}; an unknown path ` +
        'returns 404 and every target stays unhealthy.',
    );
  }

  return {
    problems,
    derived: {
      stopTimeoutSeconds,
      detectUnhealthySeconds,
      worstCaseStopSeconds: alb.deregistrationDelaySeconds + stopTimeoutSeconds,
    },
  };
}
