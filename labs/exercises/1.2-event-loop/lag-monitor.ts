/**
 * Exercise 2 (checkpoint 1.2): detect a blocked event loop.
 *
 * When synchronous work hogs the main thread (a big JSON.parse, a sync hash, a tight loop), every
 * other request waits. Production services measure this "event loop delay" and alert on it.
 *
 * TODO: implement `startLagMonitor` with `monitorEventLoopDelay` from `node:perf_hooks`.
 * - Enable the histogram when the monitor starts.
 * - `stop()` disables it and returns the stats in MILLISECONDS. The histogram records nanoseconds.
 *
 * Docs: https://nodejs.org/api/perf_hooks.html#perf_hooksmonitoreventloopdelayoptions
 */
import { todo } from '../../todo.ts';

export interface LagStats {
  readonly minMs: number;
  readonly maxMs: number;
  readonly meanMs: number;
  readonly p99Ms: number;
}

export interface LagMonitor {
  stop(): LagStats;
}

export function startLagMonitor(options: { readonly resolutionMs: number }): LagMonitor {
  return todo('1.2', 'startLagMonitor', options);
}
