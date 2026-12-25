/**
 * Exercises 1-2 (checkpoint 3.5): ECS rolling deployment math, and a deployment simulator.
 *
 * During a rolling update ECS keeps at least `minimumHealthyPercent` of the desired count healthy
 * (rounded up) and at most `maximumPercent` running or pending (rounded down). Those two numbers
 * decide how fast a deploy goes, how much extra capacity it uses, and whether it can move at all:
 * with 2 desired tasks, 75% and 125%, ECS can neither start nor stop a task, so the deploy sticks.
 * The deployment circuit breaker decides when failing new tasks fail the whole deploy.
 *
 * TODO, exercise 1:
 * - `deploymentBounds(desiredCount, minimumHealthyPercent, maximumPercent)`:
 *   minHealthy = ceil(desired × min / 100) and maxRunning = floor(desired × max / 100);
 *   startBatch = maxRunning − desired (new tasks ECS may start before stopping any old one);
 *   stopBatch = desired − minHealthy (old tasks it may stop before any new one is healthy);
 *   stuck = desired > 0 and both batches are 0. Do the math in integers: 25 tasks at 28% need 7,
 *   but `25 * (28 / 100)` is 7.000000000000001 in floating point and rounds up to 8.
 *   Throw a RangeError unless desiredCount is an integer ≥ 0, minimumHealthyPercent an integer
 *   from 0 to 100, and maximumPercent an integer ≥ 100 (this lab models replica services).
 * - `circuitBreakerThreshold(desiredCount, threshold)`: how many task failures fail the deploy.
 *   BOUNDED_PERCENT (the default, with value 50): ceil(value × desired / 100), clamped to 3..200.
 *   UNBOUNDED_PERCENT: the same without the clamp. COUNT: the value itself. Throw a RangeError
 *   unless desiredCount is an integer ≥ 1, a percent value is an integer from 1 to 100, and a
 *   COUNT value is an integer ≥ 1.
 *
 * TODO, exercise 2: `simulateRollingDeployment(options)` replays a deploy in rounds, where a round
 * stands for one health check cycle. It's a simplified model of the ECS scheduler, not its code.
 * Start: `desiredCount` old tasks, all healthy, and nothing new. In each round:
 * 1. Settle: each task started in the previous round becomes healthy or fails, in launch order,
 *    according to `taskOutcome(launchIndex)` (0 for the first new task of the deploy, then 1, ...).
 *    A failed task is gone. With the breaker enabled, a failure adds 1 to the breaker's count and
 *    a healthy task resets the count to 0, unless `resetOnHealthyTask` is false. The moment the
 *    count reaches the threshold, the deploy fails and later tasks in the round aren't settled:
 *    with `rollback`, every new task is stopped and the old revision is back at `desiredCount`
 *    (result 'rolled-back'); without it, unsettled tasks are stopped and the rest stay as they are
 *    (result 'failed').
 * 2. Replace: while old > 0 and old + newHealthy > desiredCount, stop one old task.
 * 3. Done: when old is 0 and newHealthy is desiredCount, the result is 'completed'.
 * 4. Start: needed = desiredCount − newHealthy, room = maxRunning − old − newHealthy. While
 *    room < needed, old > 0 and old − 1 + newHealthy ≥ minHealthy, stop one old task (room grows
 *    by one). Then start min(needed, room) new tasks if that's more than 0.
 * 5. Stuck: if the round started nothing and stopped nothing, the result is 'stuck'.
 * 6. After `maxRounds` rounds (default 50) without a result: 'unfinished'. Without a circuit
 *    breaker, ECS keeps replacing failed tasks indefinitely; this is the state the breaker ends.
 * Record a snapshot at the end of every round, including the round that produced the result.
 * `minHealthySeen` is the lowest old + newHealthy at any point (start with desiredCount), and
 * `maxRunningSeen` the highest old + newHealthy + newPending.
 *
 * Docs: https://docs.aws.amazon.com/AmazonECS/latest/developerguide/deployment-type-ecs.html,
 * https://docs.aws.amazon.com/AmazonECS/latest/developerguide/deployment-circuit-breaker.html
 */
import { todo } from '../../todo.ts';

export interface DeploymentBounds {
  readonly minHealthy: number;
  readonly maxRunning: number;
  readonly startBatch: number;
  readonly stopBatch: number;
  readonly stuck: boolean;
}

/** The `thresholdConfiguration` of the ECS deployment circuit breaker. */
export interface ThresholdConfiguration {
  readonly type: 'BOUNDED_PERCENT' | 'UNBOUNDED_PERCENT' | 'COUNT';
  readonly value: number;
}

/** Field names as in the ECS API's `deploymentCircuitBreaker`. */
export interface CircuitBreaker {
  readonly enable: boolean;
  readonly rollback: boolean;
  /** Default true: only consecutive failures count. */
  readonly resetOnHealthyTask?: boolean;
  /** Default BOUNDED_PERCENT with value 50. */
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
  /** New tasks started in this round. */
  readonly started: number;
  /** Old tasks stopped in this round. */
  readonly stopped: number;
  /** The circuit breaker's failure count at the end of the round (0 when disabled). */
  readonly failureCount: number;
}

export type SimulationResultKind = 'completed' | 'rolled-back' | 'failed' | 'stuck' | 'unfinished';

export interface SimulationResult {
  readonly result: SimulationResultKind;
  readonly rounds: readonly RoundSnapshot[];
  /** null when the breaker is disabled. */
  readonly threshold: number | null;
  readonly tasksStarted: number;
  readonly tasksFailed: number;
  readonly minHealthySeen: number;
  readonly maxRunningSeen: number;
}

export function deploymentBounds(
  desiredCount: number,
  minimumHealthyPercent: number,
  maximumPercent: number,
): DeploymentBounds {
  return todo('3.5', 'deploymentBounds', desiredCount, minimumHealthyPercent, maximumPercent);
}

export function circuitBreakerThreshold(
  desiredCount: number,
  threshold: ThresholdConfiguration = { type: 'BOUNDED_PERCENT', value: 50 },
): number {
  return todo('3.5', 'circuitBreakerThreshold', desiredCount, threshold);
}

export function simulateRollingDeployment(options: SimulationOptions): SimulationResult {
  return todo('3.5', 'simulateRollingDeployment', options);
}
