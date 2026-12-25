import { describe, expect, it } from 'vitest';
import {
  classifyError,
  costMicroUsd,
  createLlmClient,
  serverDelayMs,
  type AttemptEvent,
  type ErrorKind,
  type LlmClientOptions,
} from '#impl/6.1-llm/llm-client.ts';
import { crash, createFakeProvider, fail, hang, respond, usage, type Step } from './fake-provider.ts';
import { START, createFakeTime } from './fake-time.ts';
import { LlmProviderError, LlmUnavailableError, type GenerateRequest, type ModelPrice } from './llm.ts';

// List prices of December 2026 in micro-dollars per million tokens (Kiro re-checks them at
// /checkpoint-start). gpt-oss runs locally on Ollama, so it costs nothing per token.
const PRICES: Record<string, ModelPrice> = {
  'gpt-6-luna': { input: 100_000, cachedInput: 10_000, cacheWrite: 125_000, output: 500_000 },
  'gemini-helium': { input: 1_500_000, cachedInput: 75_000, cacheWrite: 1_500_000, output: 7_500_000 },
  'gpt-oss:20b': { input: 0, cachedInput: 0, cacheWrite: 0, output: 0 },
};
const LUNA = PRICES['gpt-6-luna'] ?? { input: 0, cachedInput: 0, cacheWrite: 0, output: 0 };

const REQUEST: GenerateRequest = {
  messages: [{ role: 'user', content: 'Summarize incident INC-4821 in three sentences.' }],
  maxOutputTokens: 300,
};

const isTodo = (error: unknown) => error instanceof Error && error.message.startsWith('Not implemented yet');

/** What `fn` throws. A stub's "Not implemented yet" is rethrown so the test fails on it. */
function thrown(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    if (isTodo(error)) throw error;
    return error;
  }
  throw new Error('Expected an exception');
}

/** What `promise` rejects with. A stub's "Not implemented yet" is rethrown so the test fails on it. */
async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    if (isTodo(error)) throw error;
    return error;
  }
  throw new Error('Expected a rejection');
}

function setup(scripts: { openai?: Step[]; gemini?: Step[] }, overrides: Partial<LlmClientOptions> = {}) {
  const time = createFakeTime();
  const openai = createFakeProvider(time, 'openai', 'gpt-6-luna', scripts.openai ?? []);
  const gemini = createFakeProvider(time, 'gemini', 'gemini-helium', scripts.gemini ?? []);
  const events: AttemptEvent[] = [];
  const client = createLlmClient({
    providers: [openai, gemini],
    prices: PRICES,
    timers: time,
    random: () => 0.5,
    attemptTimeoutMs: 10_000,
    maxAttempts: 3,
    baseDelayMs: 1_000,
    maxDelayMs: 8_000,
    deadlineMs: 60_000,
    onAttempt: (event) => {
      events.push(event);
    },
    ...overrides,
  });
  const elapsed = () => time.now() - START;
  return { time, openai, gemini, events, client, elapsed };
}

describe('1. cost per call', () => {
  it('bills uncached, cached, cache-write and output tokens at their own rates', () => {
    // 4,000 uncached × $0.10 + 8,000 cached × $0.01 + 500 output × $0.50, per million tokens.
    expect(costMicroUsd(usage(12_000, 500, 8_000, 0), LUNA)).toBe(730);
    // 4,000 uncached × $0.10 + 8,000 cache writes × $0.125 + 500 output × $0.50.
    expect(costMicroUsd(usage(12_000, 500, 0, 8_000), LUNA)).toBe(1_650);
  });

  it('rounds up to a whole micro-dollar, once', () => {
    expect(costMicroUsd(usage(1, 0), LUNA)).toBe(1);
    expect(costMicroUsd(usage(0, 0), LUNA)).toBe(0);
    // 3 × 0.1 µ$ is 0.3 µ$, which rounds up to 1, not to 3 × 1.
    expect(costMicroUsd(usage(3, 0), LUNA)).toBe(1);
  });

  it('charges nothing for a local model', () => {
    expect(costMicroUsd(usage(50_000, 2_000), PRICES['gpt-oss:20b'] ?? LUNA)).toBe(0);
  });

  it('rejects usage whose cached tokens exceed the input tokens', () => {
    expect(thrown(() => costMicroUsd(usage(100, 10, 80, 30), LUNA))).toBeInstanceOf(RangeError);
  });
});

describe('1. server-requested delay', () => {
  it('reads retry-after-ms first, rounding up', () => {
    expect(serverDelayMs({ 'retry-after-ms': '1500' }, START)).toBe(1_500);
    expect(serverDelayMs({ 'retry-after-ms': '250.5' }, START)).toBe(251);
    expect(serverDelayMs({ 'retry-after-ms': '800', 'retry-after': '20' }, START)).toBe(800);
  });

  it('reads retry-after in seconds', () => {
    expect(serverDelayMs({ 'retry-after': '2' }, START)).toBe(2_000);
    expect(serverDelayMs({ 'retry-after': '0' }, START)).toBe(0);
  });

  it('reads retry-after as an HTTP date relative to now', () => {
    const in30s = new Date(START + 30_000).toUTCString(); // "Tue, 15 Jan 2030 09:00:30 GMT"
    expect(serverDelayMs({ 'retry-after': in30s }, START)).toBe(30_000);
    const past = new Date(START - 5_000).toUTCString();
    expect(serverDelayMs({ 'retry-after': past }, START)).toBe(0);
  });

  it('skips an invalid retry-after-ms and uses retry-after', () => {
    expect(serverDelayMs({ 'retry-after-ms': 'soon', 'retry-after': '3' }, START)).toBe(3_000);
    expect(serverDelayMs({ 'retry-after-ms': '-100', 'retry-after': '3' }, START)).toBe(3_000);
  });

  it('returns undefined when there is no usable delay', () => {
    expect(serverDelayMs({}, START)).toBeUndefined();
    expect(serverDelayMs({ 'retry-after': 'later, maybe' }, START)).toBeUndefined();
    expect(serverDelayMs({ 'retry-after': '-3' }, START)).toBeUndefined();
    // Reset headers say when a limit resets, not when to retry.
    expect(
      serverDelayMs({ 'x-ratelimit-reset-requests': '1s', 'x-ratelimit-reset-tokens': '6m0s' }, START),
    ).toBe(undefined);
  });
});

describe('1. error classification', () => {
  const error = (status: number | undefined, code?: string, headers?: Record<string, string>) =>
    new LlmProviderError('failed', {
      provider: 'openai',
      ...(status === undefined ? {} : { status }),
      ...(code === undefined ? {} : { code }),
      ...(headers === undefined ? {} : { headers }),
    });

  const cases: [string, unknown, ErrorKind][] = [
    ['no response (connection reset)', error(undefined), 'retryable'],
    ['408 request timeout', error(408), 'retryable'],
    ['409 conflict', error(409), 'retryable'],
    ['429 rate limit', error(429, 'rate_limit_exceeded'), 'retryable'],
    ['429 slow down', error(429, 'slow_down'), 'retryable'],
    ['500', error(500), 'retryable'],
    ['503 overloaded', error(503, 'server_is_overloaded'), 'retryable'],
    ['429 insufficient quota', error(429, 'insufficient_quota'), 'fallback'],
    ['429 project spend limit', error(429, 'project_spend_limit_exceeded'), 'fallback'],
    ['401 invalid key', error(401), 'fallback'],
    ['403 region not supported', error(403), 'fallback'],
    ['404 model not found', error(404, 'model_not_found'), 'fallback'],
    [
      '503 with x-should-retry: false',
      error(503, 'server_is_overloaded', { 'x-should-retry': 'false' }),
      'fallback',
    ],
    ['400 context too long', error(400, 'context_length_exceeded'), 'fatal'],
    [
      '400 even with x-should-retry: true',
      error(400, 'invalid_json_schema', { 'x-should-retry': 'true' }),
      'fatal',
    ],
    ['413 payload too large', error(413), 'fatal'],
    ['422 unprocessable', error(422), 'fatal'],
    [
      'a TypeError from a bug',
      new TypeError("Cannot read properties of undefined (reading 'text')"),
      'fatal',
    ],
  ];

  it.each(cases)('%s is %s', (_name, failure, expected) => {
    expect(classifyError(failure)).toBe(expected);
  });
});

describe('1. client', () => {
  it('refuses to start without a price for every model', () => {
    const time = createFakeTime();
    const unknownModel = createFakeProvider(time, 'openai', 'gpt-7-preview', []);
    const error = thrown(() =>
      createLlmClient({
        providers: [unknownModel],
        prices: PRICES,
        timers: time,
        random: () => 0.5,
        attemptTimeoutMs: 10_000,
        maxAttempts: 3,
        baseDelayMs: 1_000,
        maxDelayMs: 8_000,
        deadlineMs: 60_000,
      }),
    );
    expect(error).toBeInstanceOf(Error);
    expect(String(error)).toContain('gpt-7-preview');
  });

  it('answers with the provider, model, attempts and cost', async () => {
    const { time, openai, client, events } = setup({
      openai: [respond('Two disks filled up.', { usage: usage(12_000, 500, 8_000) })],
    });
    const result = await time.run(client.generate(REQUEST));
    expect(result).toMatchObject({
      text: 'Two disks filled up.',
      provider: 'openai',
      model: 'gpt-6-luna',
      attempts: 1,
      costMicroUsd: 730,
      finishReason: 'stop',
    });
    expect(openai.requests).toEqual([REQUEST]);
    expect(events).toEqual([
      {
        provider: 'openai',
        model: 'gpt-6-luna',
        attempt: 1,
        outcome: 'success',
        durationMs: 0,
        status: undefined,
        costMicroUsd: 730,
      },
    ]);
  });

  it('retries a 503 after full-jitter backoff', async () => {
    const { time, client, events, elapsed } = setup({ openai: [fail(503), fail(503), respond('ok')] });
    const result = await time.run(client.generate(REQUEST));
    expect(result).toMatchObject({ provider: 'openai', attempts: 3 });
    // random() = 0.5: waits of 0.5 × 1,000 and 0.5 × 2,000 ms.
    expect(elapsed()).toBe(1_500);
    expect(events.map((event) => [event.attempt, event.outcome, event.status])).toEqual([
      [1, 'retryable', 503],
      [2, 'retryable', 503],
      [3, 'success', undefined],
    ]);
  });

  it('caps the backoff at maxDelayMs', async () => {
    const { time, client, elapsed } = setup(
      { openai: [fail(500), fail(500), fail(500), respond('ok')] },
      { maxAttempts: 4, maxDelayMs: 1_500 },
    );
    await time.run(client.generate(REQUEST));
    // 0.5 × 1,000, then 0.5 × min(1,500, 2,000), then 0.5 × min(1,500, 4,000).
    expect(elapsed()).toBe(500 + 750 + 750);
  });

  it('waits as long as Retry-After asks instead of backing off', async () => {
    const { time, client, elapsed } = setup({
      openai: [fail(429, { code: 'rate_limit_exceeded', headers: { 'retry-after': '2' } }), respond('ok')],
    });
    await time.run(client.generate(REQUEST));
    expect(elapsed()).toBe(2_000);
  });

  it('times out a hanging attempt, aborts it, and retries', async () => {
    const { time, openai, client, events, elapsed } = setup({ openai: [hang, respond('ok')] });
    const result = await time.run(client.generate(REQUEST));
    expect(result).toMatchObject({ text: 'ok', attempts: 2 });
    expect(openai.aborted, 'the hanging call saw its signal abort').toBe(1);
    expect(elapsed()).toBe(10_000 + 500);
    expect(events[0]).toMatchObject({ outcome: 'timeout', durationMs: 10_000 });
  });

  it('falls back to the next provider when its retries run out', async () => {
    const { time, client, events, elapsed } = setup({
      openai: [fail(503), fail(503), fail(503)],
      gemini: [respond('from gemini', { usage: usage(1_000, 100) })],
    });
    const result = await time.run(client.generate(REQUEST));
    expect(result).toMatchObject({
      text: 'from gemini',
      provider: 'gemini',
      model: 'gemini-helium',
      attempts: 4,
    });
    // 1,000 input × $1.50 + 100 output × $7.50, per million tokens.
    expect(result.costMicroUsd).toBe(2_250);
    expect(elapsed(), 'no wait after the last attempt on openai').toBe(1_500);
    expect(events.map((event) => [event.provider, event.attempt, event.outcome])).toEqual([
      ['openai', 1, 'retryable'],
      ['openai', 2, 'retryable'],
      ['openai', 3, 'retryable'],
      ['gemini', 1, 'success'],
    ]);
  });

  it.each([
    ['a spend limit', fail(429, { code: 'project_spend_limit_exceeded' })],
    ['an invalid key', fail(401, { code: 'invalid_api_key' })],
  ])('falls back at once on %s, without retrying', async (_name, failure) => {
    const { time, openai, client, events, elapsed } = setup({ openai: [failure], gemini: [respond('ok')] });
    const result = await time.run(client.generate(REQUEST));
    expect(result.provider).toBe('gemini');
    expect(openai.requests).toHaveLength(1);
    expect(elapsed()).toBe(0);
    expect(events.map((event) => event.outcome)).toEqual(['fallback', 'success']);
  });

  it('fails fast on a bad request: no retry, no fallback', async () => {
    const { time, openai, gemini, client, events } = setup({
      openai: [fail(400, { code: 'context_length_exceeded' })],
      gemini: [respond('should not be called')],
    });
    const error = await rejection(time.run(client.generate(REQUEST)));
    expect(error).toBeInstanceOf(LlmProviderError);
    expect(error).toMatchObject({ status: 400, code: 'context_length_exceeded' });
    expect(openai.requests).toHaveLength(1);
    expect(gemini.requests).toHaveLength(0);
    expect(events.map((event) => event.outcome)).toEqual(['fatal']);
  });

  it('treats an unexpected exception as a bug, not as a provider failure', async () => {
    const bug = new TypeError("Cannot read properties of undefined (reading 'text')");
    const { time, gemini, client } = setup({ openai: [crash(bug)], gemini: [respond('ok')] });
    expect(await rejection(time.run(client.generate(REQUEST)))).toBe(bug);
    expect(gemini.requests).toHaveLength(0);
  });

  it('reports exhaustion with the attempt count and the last error when every provider fails', async () => {
    const { time, client } = setup({
      openai: [fail(503), fail(503), fail(503)],
      gemini: [fail(500), fail(502), fail(503, { code: 'server_is_overloaded' })],
    });
    const error = await rejection(time.run(client.generate(REQUEST)));
    expect(error).toBeInstanceOf(LlmUnavailableError);
    expect(error).toMatchObject({ reason: 'exhausted', attempts: 6 });
    expect((error as LlmUnavailableError).cause).toMatchObject({ status: 503, code: 'server_is_overloaded' });
  });

  it('skips a wait that would pass the deadline and tries the next provider', async () => {
    const { time, openai, client, elapsed } = setup(
      { openai: [fail(429, { headers: { 'retry-after': '30' } })], gemini: [respond('ok')] },
      { deadlineMs: 10_000 },
    );
    const result = await time.run(client.generate(REQUEST));
    expect(result.provider).toBe('gemini');
    expect(openai.requests).toHaveLength(1);
    expect(elapsed()).toBe(0);
  });

  it('shortens the last attempt to fit the deadline, then reports the deadline', async () => {
    const time = createFakeTime();
    const openai = createFakeProvider(time, 'openai', 'gpt-6-luna', [hang, hang, hang]);
    const events: AttemptEvent[] = [];
    const client = createLlmClient({
      providers: [openai],
      prices: PRICES,
      timers: time,
      random: () => 0,
      attemptTimeoutMs: 8_000,
      maxAttempts: 3,
      baseDelayMs: 1_000,
      maxDelayMs: 8_000,
      deadlineMs: 10_000,
      onAttempt: (event) => {
        events.push(event);
      },
    });
    const error = await rejection(time.run(client.generate(REQUEST)));
    expect(error).toBeInstanceOf(LlmUnavailableError);
    expect(error).toMatchObject({ reason: 'deadline', attempts: 2 });
    expect(time.now() - START).toBe(10_000);
    expect(events.map((event) => event.durationMs)).toEqual([8_000, 2_000]);
  });

  it('stops at once when the caller cancels during an attempt', async () => {
    const { time, openai, gemini, client, events } = setup({ openai: [hang], gemini: [respond('ok')] });
    const controller = new AbortController();
    const pending = rejection(client.generate(REQUEST, controller.signal));
    await time.advance(1_000);
    const reason = new Error('the user closed the tab');
    controller.abort(reason);
    expect(await pending).toBe(reason);
    expect(openai.aborted).toBe(1);
    expect(gemini.requests).toHaveLength(0);
    expect(events).toMatchObject([{ outcome: 'cancelled', durationMs: 1_000 }]);
  });

  it('stops at once when the caller cancels during a wait', async () => {
    const { time, openai, client } = setup({
      openai: [fail(503, { headers: { 'retry-after': '30' } }), respond('too late')],
    });
    const controller = new AbortController();
    const pending = rejection(client.generate(REQUEST, controller.signal));
    await time.advance(5_000);
    const reason = new Error('the user closed the tab');
    controller.abort(reason);
    expect(await pending).toBe(reason);
    expect(openai.requests, 'no attempt after the cancelled wait').toHaveLength(1);
  });
});
