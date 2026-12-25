/**
 * Exercise 1 (checkpoint 6.1): one client over several LLM providers, with timeouts, retries,
 * fallback and cost per call.
 *
 * Provider calls fail in ordinary ways: 429 when you send too fast, 500 and 503 when a model is
 * overloaded, connections that hang. Some failures mean "try again soon" (retry, then fall back),
 * some mean "this provider can't serve you" (quota or spend limit reached, bad key: move to the
 * next provider now), and some mean "this request is wrong" (a 400: every provider would reject it,
 * so fail fast instead of paying for the same error three times). Getting this wrong either drops
 * requests that would have succeeded or multiplies load on a provider that is already struggling.
 *
 * TODO: implement the four functions.
 *
 * - `costMicroUsd(usage, price)`: the cost of one call in micro-dollars, rounded up to an integer.
 *   Uncached input = inputTokens - cachedInputTokens - cacheWriteTokens, billed at `price.input`;
 *   cached tokens at `price.cachedInput`; cache writes at `price.cacheWrite`; output at
 *   `price.output` (prices are per million tokens). Sum the integer products first, divide by
 *   1,000,000 once, then round up. Throws a RangeError when cached + cache-write tokens exceed
 *   inputTokens.
 *
 * - `serverDelayMs(headers, nowMs)`: the wait the server asked for, or undefined.
 *   1. `retry-after-ms`: a non-negative number of milliseconds (decimals allowed, rounded up).
 *   2. Otherwise `retry-after`: whole seconds (digits only), or an HTTP date in IMF-fixdate form
 *      ('Tue, 15 Jan 2030 09:00:30 GMT'), in which case the delay is the date minus nowMs, and 0
 *      if the date has passed. (Date.parse alone also accepts strings like '-3'.)
 *   Invalid values are ignored (fall through to the next header, then undefined). Never use the
 *   `x-ratelimit-reset-*` headers: they say when a limit resets, not when to retry.
 *
 * - `classifyError(error)`: what a failed call means. Rules in this order:
 *   1. Not an LlmProviderError: 'fatal' (a bug in your code or an adapter; retrying hides it).
 *   2. A 4xx status other than 401, 403, 404, 408, 409 and 429: 'fatal'.
 *   3. Header `x-should-retry: false`: 'fallback'.
 *   4. 429 with a code in QUOTA_ERROR_CODES: 'fallback'.
 *   5. 401, 403, 404: 'fallback'.
 *   6. No status (no response arrived), 408, 409, 429, 500-599: 'retryable'.
 *   7. Anything else: 'fatal'.
 *
 * - `createLlmClient(options)` returns a client whose `generate(request, signal?)`:
 *   - Throws at creation (not at the first call) if `providers` is empty, if `maxAttempts < 1`, or
 *     if a provider's model has no entry in `prices` (the message names the model).
 *   - Tries the providers in order, up to `maxAttempts` attempts each. The deadline of the whole
 *     call is the start time + `deadlineMs`. Each attempt gets a timeout of
 *     min(attemptTimeoutMs, deadline - now), combined with the caller's signal
 *     (`AbortSignal.any`); pass the combined signal to `provider.generate`.
 *   - On success, returns the response plus `provider`, `model`, `attempts` (total so far, across
 *     providers) and `costMicroUsd`.
 *   - An attempt that timed out counts as 'retryable'; any other failure is `classifyError(error)`:
 *     'fatal' rejects with that error right away (no retry, no fallback); 'fallback' moves to the
 *     next provider; 'retryable' waits and tries again while attempts remain on this provider. The
 *     wait is `serverDelayMs(error.headers, now)` if the server gave one, otherwise full-jitter
 *     backoff: random() * min(maxDelayMs, baseDelayMs * 2 ** (attempt - 1)). If the wait would
 *     reach or pass the deadline, don't wait: move to the next provider.
 *   - If the caller's signal aborts (during an attempt or a wait), reject with `signal.reason` at
 *     once: no retry, no fallback.
 *   - Before each attempt, if the deadline has passed, reject with
 *     `new LlmUnavailableError('deadline', attempts, lastError)`. When no provider is left, reject
 *     with an LlmUnavailableError whose reason is 'deadline' if the deadline has passed, else
 *     'exhausted'.
 *   - Calls `onAttempt` once per attempt, after it ends, with the outcome: 'success', 'timeout',
 *     'retryable', 'fallback', 'fatal' or 'cancelled' (the caller aborted).
 *   Use `timers` for every clock read, timeout and wait: the tests run on a fake clock.
 *   TypeScript keeps `signal.aborted` narrowed to false after a check, even across an `await`; read
 *   it through a small function when you check it a second time.
 *
 * Docs: https://developers.openai.com/api/docs/guides/rate-limits#retrying-with-exponential-backoff,
 * https://developers.openai.com/api/docs/guides/error-codes,
 * https://developers.openai.com/api/docs/pricing,
 * https://nodejs.org/api/globals.html#static-method-abortsignalanysignals
 */
import { todo } from '../../todo.ts';
import type { Timers } from './fake-time.ts';
import type { GenerateRequest, GenerateResponse, LlmProvider, ModelPrice, Usage } from './llm.ts';

export type ErrorKind = 'retryable' | 'fallback' | 'fatal';

export interface AttemptEvent {
  readonly provider: string;
  readonly model: string;
  /** 1 for the first attempt on this provider. */
  readonly attempt: number;
  readonly outcome: 'success' | 'timeout' | ErrorKind | 'cancelled';
  readonly durationMs: number;
  /** HTTP status of a failed attempt, if it had one. */
  readonly status: number | undefined;
  /** Cost of a successful attempt; undefined for failed ones. */
  readonly costMicroUsd: number | undefined;
}

export interface LlmClientOptions {
  /** In order of preference; the ones after the first are fallbacks. */
  readonly providers: readonly LlmProvider[];
  /** Keyed by model ID. */
  readonly prices: Readonly<Record<string, ModelPrice>>;
  readonly timers: Timers;
  /** A number in [0, 1), injected so tests control the jitter. */
  readonly random: () => number;
  readonly attemptTimeoutMs: number;
  /** Attempts per provider, including the first. */
  readonly maxAttempts: number;
  readonly baseDelayMs: number;
  readonly maxDelayMs: number;
  /** Time budget of one generate() call, across retries and fallbacks. */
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

export function costMicroUsd(usage: Usage, price: ModelPrice): number {
  return todo('6.1', 'costMicroUsd', usage, price);
}

export function serverDelayMs(headers: Readonly<Record<string, string>>, nowMs: number): number | undefined {
  return todo('6.1', 'serverDelayMs', headers, nowMs);
}

export function classifyError(error: unknown): ErrorKind {
  return todo('6.1', 'classifyError', error);
}

export function createLlmClient(options: LlmClientOptions): LlmClient {
  return todo('6.1', 'createLlmClient', options);
}
