/** Reference solution for lab 1.2, exercise 2. */
import { monitorEventLoopDelay } from 'node:perf_hooks';

export interface LagStats {
  readonly minMs: number;
  readonly maxMs: number;
  readonly meanMs: number;
  readonly p99Ms: number;
}

export interface LagMonitor {
  stop(): LagStats;
}

const NS_PER_MS = 1_000_000;

export function startLagMonitor(options: { readonly resolutionMs: number }): LagMonitor {
  const histogram = monitorEventLoopDelay({ resolution: options.resolutionMs });
  histogram.enable();
  return {
    stop() {
      histogram.disable();
      return {
        minMs: histogram.min / NS_PER_MS,
        maxMs: histogram.max / NS_PER_MS,
        meanMs: histogram.mean / NS_PER_MS,
        p99Ms: histogram.percentile(99) / NS_PER_MS,
      };
    },
  };
}
