/** Reference solution for lab 5.5, exercise 3. */
import { CircuitOpenError } from '../../exercises/5.5-resilience/errors.ts';
import type { Clock } from '../../exercises/5.5-resilience/fake-time.ts';

export type BreakerState = 'closed' | 'open' | 'half-open';

export interface BreakerOptions {
  readonly windowSize: number;
  readonly minimumCalls: number;
  readonly failureRateThreshold: number;
  readonly openMs: number;
  readonly halfOpenCalls: number;
  readonly isFailure?: (error: unknown) => boolean;
}

export interface StateChange {
  readonly from: BreakerState;
  readonly to: BreakerState;
  readonly at: number;
}

export interface CircuitBreaker {
  readonly state: BreakerState;
  execute<T>(fn: () => Promise<T>): Promise<T>;
  onStateChange(listener: (change: StateChange) => void): () => void;
}

function validate(options: BreakerOptions): void {
  const positiveInteger = (value: number) => Number.isInteger(value) && value >= 1;
  if (!positiveInteger(options.windowSize)) throw new RangeError('windowSize must be an integer >= 1');
  if (!positiveInteger(options.minimumCalls) || options.minimumCalls > options.windowSize) {
    throw new RangeError('minimumCalls must be an integer from 1 to windowSize');
  }
  if (!(options.failureRateThreshold > 0 && options.failureRateThreshold <= 100)) {
    throw new RangeError('failureRateThreshold must be above 0 and at most 100');
  }
  if (!Number.isFinite(options.openMs) || options.openMs <= 0) throw new RangeError('openMs must be > 0');
  if (!positiveInteger(options.halfOpenCalls)) throw new RangeError('halfOpenCalls must be an integer >= 1');
}

export function createCircuitBreaker(clock: Clock, options: BreakerOptions): CircuitBreaker {
  validate(options);
  const isFailure = options.isFailure ?? (() => true);
  const listeners = new Set<(change: StateChange) => void>();

  let state: BreakerState = 'closed';
  // Bumped on every transition. A call remembers the generation it started in, and its outcome
  // only counts if nothing changed meanwhile.
  let generation = 0;
  let window: boolean[] = []; // true = failure, oldest first
  let openedAt = 0;
  let trialsStarted = 0;
  let trialsSucceeded = 0;

  function transition(to: BreakerState): void {
    const change: StateChange = { from: state, to, at: clock.now() };
    state = to;
    generation += 1;
    window = [];
    trialsStarted = 0;
    trialsSucceeded = 0;
    if (to === 'open') openedAt = change.at;
    for (const listener of [...listeners]) listener(change);
  }

  function record(startedIn: number, failed: boolean): void {
    if (startedIn !== generation) return;
    if (state === 'closed') {
      window.push(failed);
      if (window.length > options.windowSize) window.shift();
      if (window.length < options.minimumCalls) return;
      const failures = window.filter(Boolean).length;
      if ((failures * 100) / window.length >= options.failureRateThreshold) transition('open');
    } else if (state === 'half-open') {
      if (failed) {
        transition('open'); // still broken: back off for another openMs
      } else {
        trialsSucceeded += 1;
        if (trialsSucceeded >= options.halfOpenCalls) transition('closed');
      }
    }
  }

  return {
    get state() {
      return state;
    },
    async execute<T>(fn: () => Promise<T>): Promise<T> {
      if (state === 'open') {
        const remaining = openedAt + options.openMs - clock.now();
        if (remaining > 0) throw new CircuitOpenError(remaining);
        transition('half-open'); // this call is the first trial
      }
      if (state === 'half-open') {
        if (trialsStarted >= options.halfOpenCalls) throw new CircuitOpenError(0);
        trialsStarted += 1;
      }
      const startedIn = generation;
      try {
        const value = await fn();
        record(startedIn, false);
        return value;
      } catch (error) {
        // A declined card is an answer, not an outage: it rethrows but counts as a success.
        record(startedIn, isFailure(error));
        throw error;
      }
    },
    onStateChange(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
