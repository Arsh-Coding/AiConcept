/**
 * Provided code (not an exercise): the provider interface, its types and the errors the three
 * exercises share. Don't change it.
 *
 * Your project's adapters (OpenAI Responses API, Gemini Interactions API, Ollama) implement
 * `LlmProvider`: each one translates a `GenerateRequest` into its API, translates the answer back,
 * and turns every failure into an `LlmProviderError` carrying the HTTP status, the provider's error
 * code and the response headers. Everything above that interface (timeouts, retries, fallback,
 * cost) is provider-agnostic, and that's what exercise 1 builds.
 */

export interface ChatMessage {
  readonly role: 'system' | 'user' | 'assistant';
  readonly content: string;
}

export interface JsonSchemaFormat {
  /** Short name of the schema; OpenAI's `text.format` requires one. */
  readonly name: string;
  readonly schema: Readonly<Record<string, unknown>>;
}

export interface GenerateRequest {
  readonly messages: readonly ChatMessage[];
  readonly maxOutputTokens: number;
  readonly temperature?: number;
  /** Ask the provider to constrain its output to this JSON Schema (structured output). */
  readonly jsonSchema?: JsonSchemaFormat;
}

/** Token counts as the provider reports them. */
export interface Usage {
  /** Every input token, including the cached and cache-write tokens below. */
  readonly inputTokens: number;
  /** Input tokens read from the provider's prompt cache, billed at the cached-input rate. */
  readonly cachedInputTokens: number;
  /** Input tokens written to the prompt cache, billed at the cache-write rate. */
  readonly cacheWriteTokens: number;
  /** Output tokens, including hidden reasoning tokens. */
  readonly outputTokens: number;
}

export interface GenerateResponse {
  readonly text: string;
  readonly usage: Usage;
  /** 'length' means the output hit maxOutputTokens and is cut off. */
  readonly finishReason: 'stop' | 'length' | 'content-filter';
}

export interface LlmProvider {
  /** Provider name, e.g. 'openai', 'gemini', 'ollama'. */
  readonly name: string;
  /** Model ID, e.g. 'gpt-6-luna'. */
  readonly model: string;
  /** Must stop the HTTP request and reject when `signal` aborts. */
  generate(request: GenerateRequest, signal: AbortSignal): Promise<GenerateResponse>;
}

/**
 * Prices in micro-dollars (1 µ$ = $0.000001) per million tokens, so token × price products stay
 * integers. Example, gpt-6-luna in December 2026: $0.10 per 1M input tokens is `input: 100_000`.
 */
export interface ModelPrice {
  readonly input: number;
  readonly cachedInput: number;
  readonly cacheWrite: number;
  readonly output: number;
}

/** 429 error codes that mean money or quota ran out: retrying the same provider can't help. */
export const QUOTA_ERROR_CODES: ReadonlySet<string> = new Set([
  'insufficient_quota',
  'credit_balance_exhausted',
  'organization_spend_limit_exceeded',
  'project_spend_limit_exceeded',
  'api_key_spend_limit_exceeded',
  'organization_usage_limit_exceeded',
]);

export interface ProviderErrorDetails {
  readonly provider: string;
  /** HTTP status; absent when no response arrived (connection refused or reset, DNS failure). */
  readonly status?: number;
  /** The provider's error code, e.g. 'rate_limit_exceeded'. */
  readonly code?: string;
  /** Response headers, names in lowercase. */
  readonly headers?: Readonly<Record<string, string>>;
  readonly cause?: unknown;
}

/** Every failed adapter call, normalized. */
export class LlmProviderError extends Error {
  override readonly name = 'LlmProviderError';
  readonly provider: string;
  readonly status: number | undefined;
  readonly code: string | undefined;
  readonly headers: Readonly<Record<string, string>>;

  constructor(message: string, details: ProviderErrorDetails) {
    super(message, { cause: details.cause });
    this.provider = details.provider;
    this.status = details.status;
    this.code = details.code;
    this.headers = details.headers ?? {};
  }
}

/** Thrown by the client when no provider produced an answer. */
export class LlmUnavailableError extends Error {
  override readonly name = 'LlmUnavailableError';
  /** 'deadline': the call's time budget ran out. 'exhausted': every provider was tried. */
  readonly reason: 'deadline' | 'exhausted';
  /** Attempts made across all providers. */
  readonly attempts: number;

  constructor(reason: 'deadline' | 'exhausted', attempts: number, cause: unknown) {
    super(`No LLM provider answered (${reason} after ${attempts} attempts)`, { cause });
    this.reason = reason;
    this.attempts = attempts;
  }
}

/** A stream reported an error, or sent data that isn't valid. */
export class StreamError extends Error {
  override readonly name = 'StreamError';
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

/** The stream ended before its terminal event, so the text received so far is incomplete. */
export class StreamInterruptedError extends Error {
  override readonly name = 'StreamInterruptedError';
  readonly partialText: string;

  constructor(partialText: string) {
    super('The stream ended before its terminal event');
    this.partialText = partialText;
  }
}

/** The model's output still failed validation after the repair attempt. */
export class StructuredOutputError extends Error {
  override readonly name = 'StructuredOutputError';
  /** The last raw text the model returned. */
  readonly rawText: string;
  /** Why that text failed: `path: message` lines, or `invalid JSON: ...`. */
  readonly errors: readonly string[];
  readonly attempts: number;

  constructor(rawText: string, errors: readonly string[], attempts: number) {
    super(`Structured output failed validation after ${attempts} attempts: ${errors.join('; ')}`);
    this.rawText = rawText;
    this.errors = errors;
    this.attempts = attempts;
  }
}
