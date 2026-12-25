import { setTimeout as sleep } from 'node:timers/promises';
import { describe, expect, it } from 'vitest';
import { startLagMonitor } from '#impl/1.2-event-loop/lag-monitor.ts';

function blockFor(ms: number): void {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    // Busy-wait: the event loop can't run anything else meanwhile.
  }
}

describe('startLagMonitor', () => {
  // Only the robust direction is tested: a 300 ms block must show up as a large delay.
  // "No blocking means a small delay" depends on machine load, so it's an experiment in the doc.
  it('reports a blocked event loop in milliseconds', async () => {
    const monitor = startLagMonitor({ resolutionMs: 10 });
    await sleep(50);
    blockFor(300);
    await sleep(50); // let the delayed timer fire so the histogram records the delay
    const stats = monitor.stop();

    expect(stats.maxMs).toBeGreaterThanOrEqual(200);
    expect(stats.maxMs, 'looks like nanoseconds; convert to milliseconds').toBeLessThan(10_000);
    expect(stats.meanMs).toBeGreaterThan(0);
    expect(stats.minMs).toBeLessThanOrEqual(stats.meanMs);
    expect(Number.isFinite(stats.p99Ms)).toBe(true);
  });
});
