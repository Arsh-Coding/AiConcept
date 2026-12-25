/** Reference solution for lab 6.1, exercise 1. */
import type { Timers } from '../../exercises/6.1-llm/fake-time.ts';
import {
  LlmProviderError,
  LlmUnavailableError,
  QUOTA_ERROR_CODES,
  type GenerateRequest,
  type GenerateResponse,
  type LlmProvider,
  type ModelPrice,
  type Usage,
} from '../../exercises/6.1-llm/llm.ts';

export type ErrorKind = 'retryable' | 'fallback' | 'fatal';

export interface AttemptEvent {
  readonly provider: string;
  readonly model: string;
  readonly attempt: number;
  readonly outcome: 'success' | 'timeout' | ErrorKind | 'cancelled';
  readonly durationMs: number;
  readonly status: number | undefined;
  readonly costMicroUsd: number | undefined;
}

export interface LlmClientOptions {
  readonly providers: readonly LlmProvider[];
  readonly prices: Readonly<Record<string, ModelPrice>>;
  readonly timers: Timers;
  readonly random: () => number;
  readonly attemptTimeoutMs: number;
  readonly maxAttempts: number;
  readonly baseDelayMs: number;
  readonly maxDelayMs: number;
  readonly deadlineMs: number;
  readonly onAttempt?: (event: AttemptEvent) => void;
}

export interface GenerateResult extends GenerateResponse {
  readonly provider: string;
  readonly model: string;
  readonly attempts: number;
  readonly costMicroUsd: number;
}

export interface LlmClient {
  generate(request: GenerateRequest, signal?: AbortSignal): Promise<GenerateResult>;
}

const TOKENS_PER_PRICE_UNIT = 1_000_000;

export function costMicroUsd(usage: Usage, price: ModelPrice): number {
  const uncached = usage.inputTokens - usage.cachedInputTokens - usage.cacheWriteTokens;
  if (uncached < 0) {
    throw new RangeError('cachedInputTokens + cacheWriteTokens exceed inputTokens');
  }
  // Integer products, one division, one rounding: no float drift, and never billing less than
  // the provider will (rounding up keeps budgets conservative).
  const total =
    uncached * price.input +
    usage.cachedInputTokens * price.cachedInput +
    usage.cacheWriteTokens * price.cacheWrite +
    usage.outputTokens * price.output;
  return Math.ceil(total / TOKENS_PER_PRICE_UNIT);
}

const MILLISECONDS = /^\d+(\.\d+)?$/;
const SECONDS = /^\d+$/;
// IMF-fixdate, the HTTP date format: "Tue, 15 Jan 2030 09:00:30 GMT".
const HTTP_DATE = /^[A-Z][a-z]{2}, \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT$/;

export function serverDelayMs(headers: Readonly<Record<string, string>>, nowMs: number): number | undefined {
  const ms = headers['retry-after-ms']?.trim();
  if (ms !== undefined && MILLISECONDS.test(ms)) return Math.ceil(Number(ms));

  const retryAfter = headers['retry-after']?.trim();
  if (retryAfter === undefined) return undefined;
  if (SECONDS.test(retryAfter)) return Number(retryAfter) * 1000;
  if (!HTTP_DATE.test(retryAfter)) return undefined; // Date.parse alone would accept "-3"
  const date = Date.parse(retryAfter);
  return Number.isNaN(date) ? undefined : Math.max(0, date - nowMs);
}

/**
 * A function call, so TypeScript doesn't keep `signal.aborted` narrowed to false across the
 * `await` between two checks.
 */
const isAborted = (signal: AbortSignal): boolean => signal.aborted;

/** 4xx statuses that say something about the provider or the moment, not about the request. */
const NOT_THE_REQUESTS_FAULT = new Set([401, 403, 404, 408, 409, 429]);

export function classifyError(error: unknown): ErrorKind {
  if (!(error instanceof LlmProviderError)) return 'fatal';
  const { status, code, headers } = error;
  // A bad request fails the same way everywhere: don't retry it, don't fall back.
  if (status !== undefined && status >= 400 && status < 500 && !NOT_THE_REQUESTS_FAULT.has(status))
    return 'fatal';
  if (headers['x-should-retry'] === 'false') return 'fallback';
  // Out of money or quota: waiting won't fix it within this call, another provider might.
  if (status === 429 && code !== undefined && QUOTA_ERROR_CODES.has(code)) return 'fallback';
  if (status === 401 || status === 403 || status === 404) return 'fallback';
  if (status === undefined || status === 408 || status === 409 || status === 429) return 'retryable';
  if (status >= 500 && status <= 599) return 'retryable';
  return 'fatal';
}

export function createLlmClient(options: LlmClientOptions): LlmClient {
  const { providers, prices, timers } = options;
  if (providers.length === 0) throw new RangeError('At least one provider is required');
  if (options.maxAttempts < 1) throw new RangeError('maxAttempts must be at least 1');
  // Fail at startup, not on the first request: a call we can't price is a call we can't budget.
  for (const provider of providers) {
    if (prices[provider.model] === undefined) throw new Error(`No price for model ${provider.model}`);
  }

  const backoffMs = (attempt: number) =>
    options.random() * Math.min(options.maxDelayMs, options.baseDelayMs * 2 ** (attempt - 1));

  return {
    async generate(request, signal) {
      const deadline = timers.now() + options.deadlineMs;
      let attempts = 0;
      let lastError: unknown;

      for (const provider of providers) {
        const price = prices[provider.model];
        if (price === undefined) throw new Error(`No price for model ${provider.model}`);

        for (let attempt = 1; attempt <= options.maxAttempts; attempt += 1) {
          if (signal !== undefined && isAborted(signal)) throw signal.reason;
          const remaining = deadline - timers.now();
          if (remaining <= 0) throw new LlmUnavailableError('deadline', attempts, lastError);

          const timeout = timers.timeoutSignal(Math.min(options.attemptTimeoutMs, remaining));
          const attemptSignal = signal === undefined ? timeout : AbortSignal.any([signal, timeout]);
          const startedAt = timers.now();
          attempts += 1;
          const report = (
            outcome: AttemptEvent['outcome'],
            status: number | undefined,
            cost: number | undefined,
          ) => {
            options.onAttempt?.({
              provider: provider.name,
              model: provider.model,
              attempt,
              outcome,
              durationMs: timers.now() - startedAt,
              status,
              costMicroUsd: cost,
            });
          };

          try {
            const response = await provider.generate(request, attemptSignal);
            const cost = costMicroUsd(response.usage, price);
            report('success', undefined, cost);
            return {
              ...response,
              provider: provider.name,
              model: provider.model,
              attempts,
              costMicroUsd: cost,
            };
          } catch (error) {
            const status = error instanceof LlmProviderError ? error.status : undefined;
            if (signal !== undefined && isAborted(signal)) {
              // The caller gave up: their answer is gone, so another attempt only costs money.
              report('cancelled', status, undefined);
              throw signal.reason;
            }
            const kind: ErrorKind = timeout.aborted ? 'retryable' : classifyError(error);
            report(timeout.aborted ? 'timeout' : kind, status, undefined);
            lastError = error;
            if (kind === 'fatal') throw error;
            if (kind === 'fallback' || attempt === options.maxAttempts) break;

            const fromServer =
              error instanceof LlmProviderError ? serverDelayMs(error.headers, timers.now()) : undefined;
            const wait = fromServer ?? backoffMs(attempt);
            // Waiting past the deadline can't produce an answer in time; another provider might.
            if (timers.now() + wait >= deadline) break;
            await timers.sleep(wait, signal);
          }
        }
      }

      throw new LlmUnavailableError(timers.now() >= deadline ? 'deadline' : 'exhausted', attempts, lastError);
    },
  };
}
