/**
 * Provided code (not an exercise): one load generator against a server that stalls. Don't change it.
 *
 * The server answers every request in `serviceMs`, except that every request sent during the stall
 * [stallStartMs, stallEndMs) is answered at stallEndMs + serviceMs: think of a lock held by a
 * migration, a long garbage collection pause or a database failover.
 *
 * - `closedLoop` is one virtual user that sends a request every `intervalMs`, but only after the
 *   previous answer arrived (k6's constant-vus with a sleep that paces each iteration). During the
 *   stall it waits, so it sends one request where users would have sent a hundred.
 * - `openLoop` sends a request every `intervalMs` whatever happens (k6's constant-arrival-rate with
 *   enough VUs). Its latencies are what users experienced.
 *
 * Both return latencies in milliseconds, in the order they were recorded.
 */
export interface StallingServer {
  readonly serviceMs: number;
  readonly stallStartMs: number;
  readonly stallEndMs: number;
}

export interface Run {
  /** Time between requests when nothing is slow. */
  readonly intervalMs: number;
  /** Requests are sent while the clock is below this. */
  readonly durationMs: number;
}

/** When the server answers a request sent at `sentAt`. */
export function answeredAt(server: StallingServer, sentAt: number): number {
  const stalled = sentAt >= server.stallStartMs && sentAt < server.stallEndMs;
  return (stalled ? server.stallEndMs : sentAt) + server.serviceMs;
}

export function closedLoop(server: StallingServer, run: Run): number[] {
  const latencies: number[] = [];
  let sentAt = 0;
  while (sentAt < run.durationMs) {
    const answer = answeredAt(server, sentAt);
    latencies.push(answer - sentAt);
    // The next request waits for this answer: a late answer delays every request behind it.
    sentAt = Math.max(sentAt + run.intervalMs, answer);
  }
  return latencies;
}

export function openLoop(server: StallingServer, run: Run): number[] {
  const latencies: number[] = [];
  for (let sentAt = 0; sentAt < run.durationMs; sentAt += run.intervalMs) {
    latencies.push(answeredAt(server, sentAt) - sentAt);
  }
  return latencies;
}
