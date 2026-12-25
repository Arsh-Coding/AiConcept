/**
 * Provided code (not an exercise): a scripted LLM provider for the tests. Don't change it.
 *
 * Each call runs the next step of the script: answer, fail with an error, or hang until the
 * caller's signal aborts it (like an HTTP request whose response never comes). A step can take
 * simulated time on the fake clock (`afterMs`), and aborting the signal cuts it short.
 */
import { abortReason, type FakeTime } from './fake-time.ts';
import {
  LlmProviderError,
  type GenerateRequest,
  type GenerateResponse,
  type LlmProvider,
  type ProviderErrorDetails,
  type Usage,
} from './llm.ts';

export type Step =
  | { readonly kind: 'respond'; readonly response: GenerateResponse; readonly afterMs: number }
  | { readonly kind: 'fail'; readonly error: Error; readonly afterMs: number }
  | { readonly kind: 'hang' };

export interface FakeProvider extends LlmProvider {
  /** Requests received, in order. */
  readonly requests: GenerateRequest[];
  /** Calls that were still running when their signal aborted. */
  readonly aborted: number;
}

export function usage(
  inputTokens: number,
  outputTokens: number,
  cachedInputTokens = 0,
  cacheWriteTokens = 0,
): Usage {
  return { inputTokens, cachedInputTokens, cacheWriteTokens, outputTokens };
}

export function respond(text: string, options: { usage?: Usage; afterMs?: number } = {}): Step {
  return {
    kind: 'respond',
    response: { text, usage: options.usage ?? usage(100, 20), finishReason: 'stop' },
    afterMs: options.afterMs ?? 0,
  };
}

/** A failure with an HTTP status (or `undefined` for "no response at all"). */
export function fail(
  status: number | undefined,
  options: { code?: string; headers?: Readonly<Record<string, string>>; afterMs?: number } = {},
): Step {
  const details: ProviderErrorDetails = {
    provider: 'fake',
    ...(status === undefined ? {} : { status }),
    ...(options.code === undefined ? {} : { code: options.code }),
    ...(options.headers === undefined ? {} : { headers: options.headers }),
  };
  const message = status === undefined ? 'connection reset' : `HTTP ${status}`;
  return { kind: 'fail', error: new LlmProviderError(message, details), afterMs: options.afterMs ?? 0 };
}

/** A failure that isn't an LlmProviderError, like a bug in an adapter. */
export function crash(error: Error): Step {
  return { kind: 'fail', error, afterMs: 0 };
}

export const hang: Step = { kind: 'hang' };

function waitForAbort(signal: AbortSignal): Promise<never> {
  return new Promise<never>((_resolve, reject) => {
    if (signal.aborted) {
      reject(abortReason(signal));
      return;
    }
    signal.addEventListener(
      'abort',
      () => {
        reject(abortReason(signal));
      },
      { once: true },
    );
  });
}

export function createFakeProvider(
  time: FakeTime,
  name: string,
  model: string,
  steps: readonly Step[],
): FakeProvider {
  const requests: GenerateRequest[] = [];
  let aborted = 0;

  return {
    name,
    model,
    requests,
    get aborted() {
      return aborted;
    },
    async generate(request, signal) {
      requests.push(request);
      const step = steps[requests.length - 1];
      if (step === undefined) throw new Error(`${name}: no scripted step for call ${requests.length}`);
      const onAbort = () => {
        aborted += 1;
      };
      signal.addEventListener('abort', onAbort, { once: true });
      try {
        switch (step.kind) {
          case 'hang':
            return await waitForAbort(signal);
          case 'respond':
            if (step.afterMs > 0) await time.sleep(step.afterMs, signal);
            return step.response;
          case 'fail':
            if (step.afterMs > 0) await time.sleep(step.afterMs, signal);
            throw step.error;
          default: {
            const unexpected: never = step;
            throw new Error(`Unknown step ${JSON.stringify(unexpected)}`);
          }
        }
      } finally {
        signal.removeEventListener('abort', onAbort);
      }
    },
  };
}
