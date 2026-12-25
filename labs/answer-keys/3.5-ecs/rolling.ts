/** Reference solution for lab 3.5, exercises 1-2. */

export interface DeploymentBounds {
  readonly minHealthy: number;
  readonly maxRunning: number;
  readonly startBatch: number;
  readonly stopBatch: number;
  readonly stuck: boolean;
}

export interface ThresholdConfiguration {
  readonly type: 'BOUNDED_PERCENT' | 'UNBOUNDED_PERCENT' | 'COUNT';
  readonly value: number;
}

export interface CircuitBreaker {
  readonly enable: boolean;
  readonly rollback: boolean;
  readonly resetOnHealthyTask?: boolean;
  readonly thresholdConfiguration?: ThresholdConfiguration;
}

export type TaskOutcome = 'healthy' | 'fails';

export interface SimulationOptions {
  readonly desiredCount: number;
  readonly minimumHealthyPercent: number;
  readonly maximumPercent: number;
  readonly circuitBreaker: CircuitBreaker;
  readonly taskOutcome: (launchIndex: number) => TaskOutcome;
  readonly maxRounds?: number;
}

export interface RoundSnapshot {
  readonly round: number;
  readonly old: number;
  readonly newHealthy: number;
  readonly newPending: number;
  readonly started: number;
  readonly stopped: number;
  readonly failureCount: number;
}

export type SimulationResultKind = 'completed' | 'rolled-back' | 'failed' | 'stuck' | 'unfinished';

export interface SimulationResult {
  readonly result: SimulationResultKind;
  readonly rounds: readonly RoundSnapshot[];
  readonly threshold: number | null;
  readonly tasksStarted: number;
  readonly tasksFailed: number;
  readonly minHealthySeen: number;
  readonly maxRunningSeen: number;
}

function requireInteger(name: string, value: number, min: number, max = Number.POSITIVE_INFINITY): void {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new RangeError(`${name} must be an integer from ${min} to ${max}, got ${value}`);
  }
}

// Multiply before dividing: desired × percent is an exact integer, so only the final division
// rounds. 25 * (28 / 100) would be 7.000000000000001 and round up to 8.
const percentOf = (count: number, percent: number) => (count * percent) / 100;

export function deploymentBounds(
  desiredCount: number,
  minimumHealthyPercent: number,
  maximumPercent: number,
): DeploymentBounds {
  requireInteger('desiredCount', desiredCount, 0);
  requireInteger('minimumHealthyPercent', minimumHealthyPercent, 0, 100);
  requireInteger('maximumPercent', maximumPercent, 100);
  const minHealthy = Math.ceil(percentOf(desiredCount, minimumHealthyPercent));
  const maxRunning = Math.floor(percentOf(desiredCount, maximumPercent));
  const startBatch = maxRunning - desiredCount;
  const stopBatch = desiredCount - minHealthy;
  // Neither "start first" nor "stop first" is possible: the scheduler can't make a move.
  return {
    minHealthy,
    maxRunning,
    startBatch,
    stopBatch,
    stuck: desiredCount > 0 && startBatch === 0 && stopBatch === 0,
  };
}

export function circuitBreakerThreshold(
  desiredCount: number,
  threshold: ThresholdConfiguration = { type: 'BOUNDED_PERCENT', value: 50 },
): number {
  requireInteger('desiredCount', desiredCount, 1);
  switch (threshold.type) {
    case 'COUNT':
      requireInteger('threshold value', threshold.value, 1);
      return threshold.value;
    case 'UNBOUNDED_PERCENT':
      requireInteger('threshold value', threshold.value, 1, 100);
      return Math.ceil(percentOf(desiredCount, threshold.value));
    case 'BOUNDED_PERCENT':
      requireInteger('threshold value', threshold.value, 1, 100);
      // At least 3 so one unlucky task can't fail a small service; at most 200 for big ones.
      return Math.min(200, Math.max(3, Math.ceil(percentOf(desiredCount, threshold.value))));
    default: {
      const unknown: never = threshold.type;
      throw new RangeError(`unknown threshold type ${String(unknown)}`);
    }
  }
}

export function simulateRollingDeployment(options: SimulationOptions): SimulationResult {
  const { desiredCount, circuitBreaker: breaker } = options;
  requireInteger('desiredCount', desiredCount, 1);
  const { minHealthy, maxRunning } = deploymentBounds(
    desiredCount,
    options.minimumHealthyPercent,
    options.maximumPercent,
  );
  const threshold = breaker.enable
    ? circuitBreakerThreshold(desiredCount, breaker.thresholdConfiguration)
    : null;
  const resetOnHealthy = breaker.resetOnHealthyTask ?? true;
  const maxRounds = options.maxRounds ?? 50;

  let old = desiredCount;
  let newHealthy = 0;
  let pending: number[] = []; // launch indexes of tasks started last round
  let failureCount = 0;
  let tasksStarted = 0;
  let tasksFailed = 0;
  let minHealthySeen = desiredCount;
  let maxRunningSeen = desiredCount;
  const rounds: RoundSnapshot[] = [];

  const finish = (result: SimulationResultKind): SimulationResult => ({
    result,
    rounds,
    threshold,
    tasksStarted,
    tasksFailed,
    minHealthySeen,
    maxRunningSeen,
  });

  for (let round = 1; round <= maxRounds; round += 1) {
    let started = 0;
    let stopped = 0;
    const snapshot = () => {
      rounds.push({ round, old, newHealthy, newPending: pending.length, started, stopped, failureCount });
    };

    // 1. Settle last round's tasks, in launch order.
    const settling = pending;
    pending = [];
    for (const launchIndex of settling) {
      if (options.taskOutcome(launchIndex) === 'healthy') {
        newHealthy += 1;
        if (resetOnHealthy) failureCount = 0;
        continue;
      }
      tasksFailed += 1;
      if (threshold === null) continue;
      failureCount += 1;
      if (failureCount >= threshold) {
        // Tasks after this one in the round are never evaluated: the deployment is over.
        if (breaker.rollback) {
          // Back to the last COMPLETED deployment: the old revision at full strength.
          old = desiredCount;
          newHealthy = 0;
          snapshot();
          return finish('rolled-back');
        }
        snapshot();
        return finish('failed');
      }
    }

    // 2. Old tasks whose place a healthy new task has taken.
    while (old > 0 && old + newHealthy > desiredCount) {
      old -= 1;
      stopped += 1;
    }

    // 3. Done?
    if (old === 0 && newHealthy === desiredCount) {
      snapshot();
      return finish('completed');
    }

    // 4. Make room within maximumPercent, never dropping below minimumHealthyPercent, then start.
    const needed = desiredCount - newHealthy;
    let room = maxRunning - old - newHealthy;
    while (room < needed && old > 0 && old - 1 + newHealthy >= minHealthy) {
      old -= 1;
      stopped += 1;
      room += 1;
    }
    minHealthySeen = Math.min(minHealthySeen, old + newHealthy);
    const toStart = Math.min(needed, room);
    for (let i = 0; i < toStart; i += 1) pending.push(tasksStarted + i);
    if (toStart > 0) {
      started = toStart;
      tasksStarted += toStart;
    }
    maxRunningSeen = Math.max(maxRunningSeen, old + newHealthy + pending.length);

    snapshot();
    // 5. No move possible: the configuration blocks the deployment.
    if (started === 0 && stopped === 0) return finish('stuck');
  }

  return finish('unfinished');
}
