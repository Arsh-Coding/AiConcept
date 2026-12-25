import { describe, expect, it } from 'vitest';
import {
  type CircuitBreaker,
  circuitBreakerThreshold,
  deploymentBounds,
  type SimulationOptions,
  simulateRollingDeployment,
  type TaskOutcome,
} from '#impl/3.5-ecs/rolling.ts';

/** Runs fn and reports whether it threw a RangeError. Other errors (like "Not implemented yet") propagate. */
function throwsRangeError(fn: () => unknown): boolean {
  try {
    fn();
  } catch (error) {
    if (error instanceof RangeError) return true;
    throw error;
  }
  return false;
}

const breakerOn: CircuitBreaker = { enable: true, rollback: true };
const allHealthy = (): TaskOutcome => 'healthy';
const allFail = (): TaskOutcome => 'fails';

function simulate(overrides: Partial<SimulationOptions>) {
  return simulateRollingDeployment({
    desiredCount: 4,
    minimumHealthyPercent: 100,
    maximumPercent: 200,
    circuitBreaker: breakerOn,
    taskOutcome: allHealthy,
    ...overrides,
  });
}

describe('1. deployment bounds and circuit breaker threshold', () => {
  it('rounds minimumHealthyPercent up and maximumPercent down', () => {
    expect(deploymentBounds(4, 50, 200)).toEqual({
      minHealthy: 2,
      maxRunning: 8,
      startBatch: 4,
      stopBatch: 2,
      stuck: false,
    });
    expect(deploymentBounds(4, 100, 200)).toEqual({
      minHealthy: 4,
      maxRunning: 8,
      startBatch: 4,
      stopBatch: 0,
      stuck: false,
    });
    expect(deploymentBounds(3, 50, 150)).toEqual({
      minHealthy: 2,
      maxRunning: 4,
      startBatch: 1,
      stopBatch: 1,
      stuck: false,
    });
    expect(deploymentBounds(5, 0, 100)).toEqual({
      minHealthy: 0,
      maxRunning: 5,
      startBatch: 0,
      stopBatch: 5,
      stuck: false,
    });
  });

  it('matches the examples in the ECS docs', () => {
    // 75% of 2 rounds up to 2, so no task can stop; 125% of 3 rounds down to 3, so none can start.
    expect(deploymentBounds(2, 75, 200).stopBatch).toBe(0);
    expect(deploymentBounds(3, 100, 125).startBatch).toBe(0);
  });

  it('flags configurations where the scheduler can neither start nor stop a task', () => {
    expect(deploymentBounds(2, 75, 125).stuck).toBe(true);
    expect(deploymentBounds(1, 100, 100).stuck).toBe(true);
    expect(deploymentBounds(1, 100, 200).stuck).toBe(false);
    expect(deploymentBounds(1, 0, 100).stuck).toBe(false);
    expect(deploymentBounds(0, 100, 100)).toEqual({
      minHealthy: 0,
      maxRunning: 0,
      startBatch: 0,
      stopBatch: 0,
      stuck: false,
    });
  });

  it('computes with integers, not floating-point fractions', () => {
    expect(deploymentBounds(25, 28, 116).minHealthy).toBe(7);
    expect(deploymentBounds(25, 28, 116).maxRunning).toBe(29);
    expect(deploymentBounds(25, 56, 228)).toMatchObject({ minHealthy: 14, maxRunning: 57 });
  });

  it.each([
    [-1, 100, 200],
    [2.5, 100, 200],
    [4, -1, 200],
    [4, 101, 200],
    [4, 50.5, 200],
    [4, 100, 99],
    [4, 100, Number.NaN],
  ])('rejects desired %s, min %s%%, max %s%%', (desired, min, max) => {
    expect(throwsRangeError(() => deploymentBounds(desired, min, max))).toBe(true);
  });

  it('defaults to half the desired count, clamped to 3..200, rounded up', () => {
    expect(circuitBreakerThreshold(1)).toBe(3);
    expect(circuitBreakerThreshold(4)).toBe(3);
    expect(circuitBreakerThreshold(7)).toBe(4);
    expect(circuitBreakerThreshold(25)).toBe(13);
    expect(circuitBreakerThreshold(400)).toBe(200);
    expect(circuitBreakerThreshold(800)).toBe(200);
  });

  it('supports the other threshold types', () => {
    expect(circuitBreakerThreshold(10, { type: 'BOUNDED_PERCENT', value: 100 })).toBe(10);
    expect(circuitBreakerThreshold(800, { type: 'UNBOUNDED_PERCENT', value: 50 })).toBe(400);
    expect(circuitBreakerThreshold(1, { type: 'UNBOUNDED_PERCENT', value: 50 })).toBe(1);
    expect(circuitBreakerThreshold(800, { type: 'COUNT', value: 5 })).toBe(5);
    expect(circuitBreakerThreshold(2, { type: 'COUNT', value: 1 })).toBe(1);
  });

  it('computes thresholds with integers too', () => {
    expect(circuitBreakerThreshold(100, { type: 'BOUNDED_PERCENT', value: 7 })).toBe(7);
    expect(circuitBreakerThreshold(100, { type: 'UNBOUNDED_PERCENT', value: 55 })).toBe(55);
  });

  it.each([
    [0, { type: 'BOUNDED_PERCENT', value: 50 }],
    [4, { type: 'BOUNDED_PERCENT', value: 0 }],
    [4, { type: 'UNBOUNDED_PERCENT', value: 101 }],
    [4, { type: 'COUNT', value: 0 }],
    [4, { type: 'COUNT', value: 1.5 }],
  ] as const)('rejects desired %s with %j', (desired, threshold) => {
    expect(throwsRangeError(() => circuitBreakerThreshold(desired, threshold))).toBe(true);
  });
});

describe('2. rolling deployment simulator', () => {
  it('starts a full batch first with 100% / 200%', () => {
    const run = simulate({});
    expect(run.result).toBe('completed');
    expect(run.rounds).toEqual([
      { round: 1, old: 4, newHealthy: 0, newPending: 4, started: 4, stopped: 0, failureCount: 0 },
      { round: 2, old: 0, newHealthy: 4, newPending: 0, started: 0, stopped: 4, failureCount: 0 },
    ]);
    expect(run).toMatchObject({
      minHealthySeen: 4,
      maxRunningSeen: 8,
      tasksStarted: 4,
      tasksFailed: 0,
      threshold: 3,
    });
  });

  it('stops old tasks first with 50% / 100%', () => {
    const run = simulate({ minimumHealthyPercent: 50, maximumPercent: 100 });
    expect(run.result).toBe('completed');
    expect(
      run.rounds.map(({ old, newHealthy, newPending, started, stopped }) => [
        old,
        newHealthy,
        newPending,
        started,
        stopped,
      ]),
    ).toEqual([
      [2, 0, 2, 2, 2],
      [0, 2, 2, 2, 2],
      [0, 4, 0, 0, 0],
    ]);
    expect(run).toMatchObject({ minHealthySeen: 2, maxRunningSeen: 4 });
  });

  it('moves in smaller batches with 100% / 150%', () => {
    const run = simulate({ maximumPercent: 150 });
    expect(run.result).toBe('completed');
    expect(run.rounds).toHaveLength(3);
    expect(run).toMatchObject({ minHealthySeen: 4, maxRunningSeen: 6, tasksStarted: 4 });
  });

  it('takes the service down when minimumHealthyPercent is 0', () => {
    const run = simulate({ minimumHealthyPercent: 0, maximumPercent: 100 });
    expect(run.result).toBe('completed');
    expect(run.minHealthySeen).toBe(0);
  });

  it('needs maximumPercent above 100 to replace a single task without downtime', () => {
    expect(simulate({ desiredCount: 1 })).toMatchObject({
      result: 'completed',
      minHealthySeen: 1,
      maxRunningSeen: 2,
    });
    expect(simulate({ desiredCount: 1, maximumPercent: 100 }).result).toBe('stuck');
    expect(simulate({ desiredCount: 1, minimumHealthyPercent: 0, maximumPercent: 100 }).minHealthySeen).toBe(
      0,
    );
  });

  it('reports a configuration that blocks the deployment as stuck in the first round', () => {
    const run = simulate({ desiredCount: 2, minimumHealthyPercent: 75, maximumPercent: 125 });
    expect(run.result).toBe('stuck');
    expect(run.rounds).toEqual([
      { round: 1, old: 2, newHealthy: 0, newPending: 0, started: 0, stopped: 0, failureCount: 0 },
    ]);
  });

  it('never breaks its bounds, for any configuration', () => {
    for (let desired = 1; desired <= 12; desired += 1) {
      for (const min of [0, 25, 50, 75, 100]) {
        for (const max of [100, 125, 150, 200]) {
          const bounds = deploymentBounds(desired, min, max);
          const run = simulate({ desiredCount: desired, minimumHealthyPercent: min, maximumPercent: max });
          const label = `desired ${desired}, ${min}% / ${max}%`;
          expect(run.result, label).toBe(bounds.stuck ? 'stuck' : 'completed');
          expect(run.minHealthySeen, label).toBeGreaterThanOrEqual(bounds.minHealthy);
          expect(run.maxRunningSeen, label).toBeLessThanOrEqual(Math.max(bounds.maxRunning, desired));
        }
      }
    }
  });

  it('rolls back when consecutive failures reach the threshold, and old tasks keep serving', () => {
    const run = simulate({ taskOutcome: allFail });
    expect(run.result).toBe('rolled-back');
    expect(run.tasksFailed).toBe(3); // the 4th task is never evaluated
    expect(run.minHealthySeen).toBe(4);
    expect(run.rounds.at(-1)).toEqual({
      round: 2,
      old: 4,
      newHealthy: 0,
      newPending: 0,
      started: 0,
      stopped: 0,
      failureCount: 3,
    });
  });

  it('uses the threshold for the desired count', () => {
    const run = simulate({ desiredCount: 10, taskOutcome: allFail });
    expect(run).toMatchObject({ result: 'rolled-back', threshold: 5, tasksFailed: 5 });
  });

  it('resets the failure count on every healthy task by default', () => {
    const everyOtherFails = (index: number): TaskOutcome => (index % 2 === 1 ? 'fails' : 'healthy');
    const run = simulate({ taskOutcome: everyOtherFails });
    expect(run).toMatchObject({ result: 'completed', tasksFailed: 3, tasksStarted: 7 });
    expect(Math.max(...run.rounds.map((round) => round.failureCount))).toBe(1);

    const cumulative = simulate({
      taskOutcome: everyOtherFails,
      circuitBreaker: { ...breakerOn, resetOnHealthyTask: false },
    });
    expect(cumulative).toMatchObject({ result: 'rolled-back', tasksFailed: 3 });
    expect(cumulative.rounds).toHaveLength(3);
  });

  it('counts healthy tasks that settle before the failure that trips the breaker', () => {
    const firstTwoHealthy = (index: number): TaskOutcome => (index < 2 ? 'healthy' : 'fails');
    const run = simulate({ taskOutcome: firstTwoHealthy });
    // Round 2: 2 healthy, 2 failures; round 3: the next failure is the 3rd in a row.
    expect(run.rounds.map(({ old, newHealthy, failureCount }) => [old, newHealthy, failureCount])).toEqual([
      [4, 0, 0],
      [2, 2, 2],
      [4, 0, 3],
    ]);
    expect(run.result).toBe('rolled-back');
  });

  it('fails without rolling back when rollback is off, leaving tasks as they are', () => {
    const firstTwoHealthy = (index: number): TaskOutcome => (index < 2 ? 'healthy' : 'fails');
    const run = simulate({ taskOutcome: firstTwoHealthy, circuitBreaker: { enable: true, rollback: false } });
    expect(run.result).toBe('failed');
    expect(run.rounds.at(-1)).toMatchObject({ old: 2, newHealthy: 2, newPending: 0 });
  });

  it('honors a COUNT threshold', () => {
    const run = simulate({
      taskOutcome: allFail,
      circuitBreaker: { ...breakerOn, thresholdConfiguration: { type: 'COUNT', value: 1 } },
    });
    expect(run).toMatchObject({ result: 'rolled-back', threshold: 1, tasksFailed: 1 });
  });

  it('keeps replacing failed tasks forever without a circuit breaker', () => {
    const run = simulate({
      taskOutcome: allFail,
      circuitBreaker: { enable: false, rollback: false },
      maxRounds: 10,
    });
    expect(run.result).toBe('unfinished');
    expect(run.threshold).toBeNull();
    expect(run.rounds).toHaveLength(10);
    expect(run.tasksStarted).toBe(40);
    expect(run.tasksFailed).toBe(36);
    expect(run.rounds.every((round) => round.failureCount === 0)).toBe(true);
  });

  it('defaults to 50 rounds', () => {
    const run = simulate({ taskOutcome: allFail, circuitBreaker: { enable: false, rollback: false } });
    expect(run.rounds).toHaveLength(50);
  });

  it('asks for each launch index exactly once, in order', () => {
    const asked: number[] = [];
    simulate({
      maximumPercent: 150,
      taskOutcome: (index) => {
        asked.push(index);
        return 'healthy';
      },
    });
    expect(asked).toEqual([0, 1, 2, 3]);
  });

  it('rejects a desired count below 1', () => {
    expect(throwsRangeError(() => simulate({ desiredCount: 0 }))).toBe(true);
  });
});
