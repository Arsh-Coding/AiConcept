/**
 * Provided code (not an exercise): the errors the circuit breaker and the bulkhead reject with.
 * Don't change it. The API maps both to `503 service-unavailable` with a `Retry-After` header.
 */
export class CircuitOpenError extends Error {
  override readonly name = 'CircuitOpenError';
  /** How long until the breaker lets a trial call through; 0 while half-open trials are running. */
  readonly retryAfterMs: number;

  constructor(retryAfterMs: number) {
    super(`The circuit is open: try again in ${retryAfterMs} ms`);
    this.retryAfterMs = retryAfterMs;
  }
}

export class BulkheadFullError extends Error {
  override readonly name = 'BulkheadFullError';

  constructor(maxConcurrent: number, maxQueue: number) {
    super(`Bulkhead full: ${maxConcurrent} calls running and ${maxQueue} waiting`);
  }
}
