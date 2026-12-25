import { describe, expect, it } from 'vitest';
import { checkTimeouts, type TimeoutConfig, type TimeoutProblemCode } from '#impl/3.5-ecs/timeouts.ts';

/** A chain that works: the ALB closes idle connections first, draining outlasts requests, and so on. */
const good: TimeoutConfig = {
  launchType: 'FARGATE',
  alb: {
    idleTimeoutSeconds: 60,
    deregistrationDelaySeconds: 30,
    healthCheck: {
      path: '/healthz',
      intervalSeconds: 10,
      timeoutSeconds: 5,
      healthyThreshold: 3,
      unhealthyThreshold: 2,
    },
  },
  node: { keepAliveTimeoutMs: 65_000, headersTimeoutMs: 66_000, requestTimeoutMs: 300_000 },
  app: {
    shutdownTimeoutMs: 20_000,
    longestRequestMs: 10_000,
    livenessPath: '/healthz',
    readinessPath: '/readyz',
  },
  container: { stopTimeoutSeconds: 30 },
};

/** What you get by accepting every default: Node 24, a new ALB target group, ECS. */
const defaults: TimeoutConfig = {
  launchType: 'FARGATE',
  alb: {
    idleTimeoutSeconds: 60,
    deregistrationDelaySeconds: 300,
    healthCheck: {
      path: '/',
      intervalSeconds: 30,
      timeoutSeconds: 5,
      healthyThreshold: 5,
      unhealthyThreshold: 2,
    },
  },
  node: { keepAliveTimeoutMs: 5_000, headersTimeoutMs: 60_000, requestTimeoutMs: 300_000 },
  app: {
    shutdownTimeoutMs: 10_000,
    longestRequestMs: 10_000,
    livenessPath: '/healthz',
    readinessPath: '/readyz',
  },
  container: {},
};

type Overrides = {
  [K in keyof TimeoutConfig]?: TimeoutConfig[K] extends object ? Partial<TimeoutConfig[K]> : TimeoutConfig[K];
};

function withChanges(changes: Overrides, base: TimeoutConfig = good): TimeoutConfig {
  return {
    ...base,
    ...(changes.launchType === undefined ? {} : { launchType: changes.launchType }),
    alb: { ...base.alb, ...changes.alb },
    node: { ...base.node, ...changes.node },
    app: { ...base.app, ...changes.app },
    container: { ...base.container, ...changes.container },
    ...(changes.objectives === undefined
      ? {}
      : { objectives: { ...base.objectives, ...changes.objectives } }),
  };
}

const healthCheck = (changes: Partial<TimeoutConfig['alb']['healthCheck']>) => ({
  ...good.alb.healthCheck,
  ...changes,
});
const codes = (config: TimeoutConfig) => checkTimeouts(config).problems.map((problem) => problem.code);
const problem = (config: TimeoutConfig, code: TimeoutProblemCode) =>
  checkTimeouts(config).problems.find((candidate) => candidate.code === code);

describe('3. timeout chain', () => {
  it('accepts a consistent chain and reports the derived timings', () => {
    expect(checkTimeouts(good)).toEqual({
      problems: [],
      derived: { stopTimeoutSeconds: 30, detectUnhealthySeconds: 20, worstCaseStopSeconds: 60 },
    });
  });

  it('finds the two problems hidden in the defaults', () => {
    const report = checkTimeouts(defaults);
    expect(report.problems.map((found) => found.code)).toEqual([
      'keep-alive-not-above-idle-timeout',
      'health-check-not-liveness',
    ]);
    // 300 s of draining plus the 30 s default stop timeout, per task, during every deploy.
    expect(report.derived).toEqual({
      stopTimeoutSeconds: 30,
      detectUnhealthySeconds: 60,
      worstCaseStopSeconds: 330,
    });
  });

  describe('keep-alive', () => {
    it('reports a Node keep-alive timeout at or below the ALB idle timeout, with the values', () => {
      const found = problem(defaults, 'keep-alive-not-above-idle-timeout');
      expect(found?.severity).toBe('error');
      expect(found?.message).toContain('5000');
      expect(found?.message).toContain('60');
      expect(codes(withChanges({ node: { keepAliveTimeoutMs: 60_000 } }))).toEqual([
        'keep-alive-not-above-idle-timeout',
      ]);
      expect(codes(withChanges({ node: { keepAliveTimeoutMs: 60_001 } }))).toEqual([]);
    });

    it('follows a changed ALB idle timeout', () => {
      expect(codes(withChanges({ alb: { idleTimeoutSeconds: 120 } }))).toEqual([
        'keep-alive-not-above-idle-timeout',
      ]);
    });

    it('accepts a disabled keep-alive timeout (0), because the ALB then closes first', () => {
      expect(codes(withChanges({ node: { keepAliveTimeoutMs: 0 } }))).toEqual([]);
    });

    it('reports a headers timeout above the request timeout, unless the request timeout is off', () => {
      const config = withChanges({ node: { headersTimeoutMs: 400_000 } });
      expect(codes(config)).toEqual(['headers-timeout-above-request-timeout']);
      expect(problem(config, 'headers-timeout-above-request-timeout')?.message).toContain('400000');
      expect(codes(withChanges({ node: { headersTimeoutMs: 400_000, requestTimeoutMs: 0 } }))).toEqual([]);
      expect(codes(withChanges({ node: { headersTimeoutMs: 300_000 } }))).toEqual([]);
    });
  });

  describe('requests and draining', () => {
    it('reports a request that lasts as long as the idle timeout, and the drain that is too short for it', () => {
      const config = withChanges({ app: { longestRequestMs: 60_000 } });
      expect(codes(config)).toEqual(['request-outlives-idle-timeout', 'drain-shorter-than-longest-request']);
      expect(problem(config, 'request-outlives-idle-timeout')?.message).toContain('60000');
      expect(codes(withChanges({ app: { longestRequestMs: 29_000 } }))).toEqual([]);
    });

    it('reports a deregistration delay shorter than the longest request', () => {
      const config = withChanges({ alb: { deregistrationDelaySeconds: 5 } });
      expect(codes(config)).toEqual(['drain-shorter-than-longest-request']);
      expect(problem(config, 'drain-shorter-than-longest-request')?.message).toContain('10000');
      expect(codes(withChanges({ alb: { deregistrationDelaySeconds: 10 } }))).toEqual([]);
    });
  });

  describe('stopping tasks', () => {
    it('reports a stopTimeout above 120 s on Fargate only', () => {
      expect(codes(withChanges({ container: { stopTimeoutSeconds: 121 } }))).toEqual([
        'stop-timeout-above-fargate-max',
      ]);
      expect(codes(withChanges({ container: { stopTimeoutSeconds: 120 } }))).toEqual([]);
      expect(codes(withChanges({ launchType: 'EC2', container: { stopTimeoutSeconds: 300 } }))).toEqual([]);
    });

    it('reports an app shutdown that SIGKILL would cut short, using the 30 s default', () => {
      const config = withChanges({ app: { shutdownTimeoutMs: 30_000 } }, defaults);
      const found = problem(config, 'shutdown-not-below-stop-timeout');
      expect(found?.severity).toBe('error');
      expect(found?.message).toContain('30000');
      expect(found?.message).toContain('30');
      expect(checkTimeouts(config).derived.stopTimeoutSeconds).toBe(30);
      expect(codes(withChanges({ app: { shutdownTimeoutMs: 29_999 } }))).toEqual([]);
      expect(
        codes(withChanges({ app: { shutdownTimeoutMs: 45_000 }, container: { stopTimeoutSeconds: 60 } })),
      ).toEqual([]);
    });
  });

  describe('health checks', () => {
    it('reports a timeout that is not below the interval', () => {
      const config = withChanges({ alb: { healthCheck: healthCheck({ timeoutSeconds: 10 }) } });
      expect(codes(config)).toEqual(['health-check-timeout-not-below-interval']);
      expect(problem(config, 'health-check-timeout-not-below-interval')?.message).toContain('10');
    });

    it('warns when detection is slower than the objective, and only when there is one', () => {
      const slow = withChanges({ objectives: { detectUnhealthyWithinSeconds: 15 } });
      const found = problem(slow, 'slow-unhealthy-detection');
      expect(found?.severity).toBe('warning');
      expect(found?.message).toContain('20');
      expect(codes(withChanges({ objectives: { detectUnhealthyWithinSeconds: 20 } }))).toEqual([]);
      expect(
        codes(
          withChanges({ alb: { healthCheck: healthCheck({ intervalSeconds: 30, unhealthyThreshold: 5 }) } }),
        ),
      ).toEqual([]);
    });

    it('reports a target group that checks readiness', () => {
      const config = withChanges({ alb: { healthCheck: healthCheck({ path: '/readyz' }) } });
      expect(codes(config)).toEqual(['health-check-on-readiness']);
      expect(problem(config, 'health-check-on-readiness')?.message).toContain('/readyz');
    });

    it('reports a path that is not the liveness endpoint', () => {
      const config = withChanges({ alb: { healthCheck: healthCheck({ path: '/' }) } });
      expect(codes(config)).toEqual(['health-check-not-liveness']);
      expect(problem(config, 'health-check-not-liveness')?.message).toContain('/healthz');
    });
  });

  it('lists every problem in the documented order', () => {
    const everythingWrong = withChanges({
      alb: {
        deregistrationDelaySeconds: 60,
        healthCheck: {
          path: '/readyz',
          intervalSeconds: 30,
          timeoutSeconds: 30,
          healthyThreshold: 5,
          unhealthyThreshold: 5,
        },
      },
      node: { keepAliveTimeoutMs: 5_000, headersTimeoutMs: 70_000, requestTimeoutMs: 60_000 },
      app: { shutdownTimeoutMs: 200_000, longestRequestMs: 90_000 },
      container: { stopTimeoutSeconds: 150 },
      objectives: { detectUnhealthyWithinSeconds: 10 },
    });
    const report = checkTimeouts(everythingWrong);
    expect(report.problems.map((found) => [found.code, found.severity])).toEqual([
      ['keep-alive-not-above-idle-timeout', 'error'],
      ['headers-timeout-above-request-timeout', 'error'],
      ['request-outlives-idle-timeout', 'error'],
      ['drain-shorter-than-longest-request', 'error'],
      ['stop-timeout-above-fargate-max', 'error'],
      ['shutdown-not-below-stop-timeout', 'error'],
      ['health-check-timeout-not-below-interval', 'error'],
      ['slow-unhealthy-detection', 'warning'],
      ['health-check-on-readiness', 'error'],
    ]);
    expect(report.problems.every((found) => found.message.length > 20)).toBe(true);
    expect(report.derived).toEqual({
      stopTimeoutSeconds: 150,
      detectUnhealthySeconds: 150,
      worstCaseStopSeconds: 210,
    });
  });
});
