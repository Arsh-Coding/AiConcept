/** Reference solution for lab 5.4, exercise 3. */
export interface QueueEstimate {
  readonly utilization: number;
  readonly meanLatencyMs: number;
  readonly percentileLatencyMs: number;
  readonly meanInSystem: number;
}

function nonNegative(name: string, value: number): number {
  if (!Number.isFinite(value) || value < 0)
    throw new RangeError(`${name} must be a finite number >= 0, got ${value}`);
  return value;
}

function positive(name: string, value: number): number {
  if (!Number.isFinite(value) || value <= 0)
    throw new RangeError(`${name} must be a finite number > 0, got ${value}`);
  return value;
}

function percentileFactor(percentile: number): number {
  if (!(percentile > 0 && percentile < 100)) {
    throw new RangeError(`percentile must be between 0 and 100, got ${percentile}`);
  }
  // Time in an M/M/1 system is exponential: P(T > t) = e^(-t / W), so t_p = W × ln(100 / (100 - p)).
  return Math.log(100 / (100 - percentile));
}

export function inFlight(ratePerSecond: number, latencyMs: number): number {
  return (nonNegative('ratePerSecond', ratePerSecond) * nonNegative('latencyMs', latencyMs)) / 1000;
}

export function closedLoopRate(vus: number, responseTimeMs: number, thinkTimeMs: number): number {
  const cycleMs = nonNegative('responseTimeMs', responseTimeMs) + nonNegative('thinkTimeMs', thinkTimeMs);
  positive('responseTimeMs + thinkTimeMs', cycleMs);
  // Each VU completes one request per (R + Z): the interactive response time law, X = N / (R + Z).
  return (nonNegative('vus', vus) * 1000) / cycleMs;
}

export function vusNeeded(ratePerSecond: number, responseTimeMs: number, thinkTimeMs: number): number {
  const cycleMs = nonNegative('responseTimeMs', responseTimeMs) + nonNegative('thinkTimeMs', thinkTimeMs);
  // Little's Law with the think time inside the "system": N = X × (R + Z). Multiply first.
  return Math.ceil((nonNegative('ratePerSecond', ratePerSecond) * cycleMs) / 1000);
}

export function poolThroughput(poolSize: number, holdTimeMs: number): number {
  if (!Number.isInteger(poolSize) || poolSize < 1)
    throw new RangeError(`poolSize must be an integer >= 1, got ${poolSize}`);
  return (poolSize * 1000) / positive('holdTimeMs', holdTimeMs);
}

export function mm1(serviceTimeMs: number, ratePerSecond: number, percentile = 99): QueueEstimate {
  const service = positive('serviceTimeMs', serviceTimeMs);
  const factor = percentileFactor(percentile);
  const utilization = (nonNegative('ratePerSecond', ratePerSecond) * service) / 1000;
  if (utilization >= 1) {
    // Arrivals outpace service: the queue (and every latency) grows for as long as the load lasts.
    const unbounded = Number.POSITIVE_INFINITY;
    return { utilization, meanLatencyMs: unbounded, percentileLatencyMs: unbounded, meanInSystem: unbounded };
  }
  const meanLatencyMs = service / (1 - utilization);
  return {
    utilization,
    meanLatencyMs,
    percentileLatencyMs: meanLatencyMs * factor,
    meanInSystem: utilization / (1 - utilization),
  };
}

export function maxRateFor(serviceTimeMs: number, targetMs: number, percentile = 99): number {
  const service = positive('serviceTimeMs', serviceTimeMs);
  const target = positive('targetMs', targetMs);
  const factor = percentileFactor(percentile);
  // S × factor / (1 - ρ) <= target  ⇔  ρ <= 1 - S × factor / target.
  const maxUtilization = 1 - (service * factor) / target;
  return maxUtilization <= 0 ? 0 : (maxUtilization * 1000) / service;
}
