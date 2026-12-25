/**
 * Provided code (not an exercise): an in-memory FakePay for the tests. Don't change it.
 *
 * The card token picks the behavior, like the project's FakePay service:
 * - tok_approve: authorizes right away.
 * - tok_decline: declines with reason 'card_declined'.
 * - tok_slow: authorizes after `slowMs` (default 5,000 ms). The charge completes even if the
 *   caller stops waiting, because the provider doesn't know the caller gave up.
 * - tok_error: answers 500 and charges nothing.
 * - tok_lose_response: charges, then the response never arrives (a dropped connection).
 * A repeated idempotency key returns the first result (409 while that request is still processing)
 * and never charges twice. Aborting a call rejects it with the signal's reason.
 */
import type { Timers } from './fake-time.ts';
import {
  ProviderError,
  type AuthorizeRequest,
  type AuthorizeResult,
  type LookupResult,
  type PaymentProvider,
} from './provider.ts';

export interface Charge {
  readonly idempotencyKey: string;
  readonly amountMinor: number;
  readonly providerRef: string;
}

export interface FakePay extends PaymentProvider {
  /** Authorizations the card was really charged for. */
  readonly charges: readonly Charge[];
  /** How many times each method was called. */
  readonly calls: { readonly authorize: number; readonly lookup: number };
  /** Calls whose caller aborted them (for example on a timeout). */
  readonly aborted: number;
  /** The next `count` lookups fail: 'error' answers 503, 'hang' never answers until aborted. */
  failNextLookups(count: number, mode: 'error' | 'hang'): void;
}

export function createFakePay(timers: Timers, options: { readonly slowMs?: number } = {}): FakePay {
  const slowMs = options.slowMs ?? 5_000;
  const results = new Map<string, AuthorizeResult | 'processing'>();
  const charges: Charge[] = [];
  const calls = { authorize: 0, lookup: 0 };
  let aborted = 0;
  let lookupFailures: { count: number; mode: 'error' | 'hang' } = { count: 0, mode: 'error' };

  /** Waits for `work`, or rejects with the signal's reason as soon as the caller aborts. */
  function untilAborted<T>(signal: AbortSignal, work: Promise<T>): Promise<T> {
    if (signal.aborted) {
      aborted += 1;
      return Promise.reject(signal.reason as Error);
    }
    return new Promise<T>((resolve, reject) => {
      const onAbort = () => {
        aborted += 1;
        reject(signal.reason as Error);
      };
      signal.addEventListener('abort', onAbort, { once: true });
      work.then(
        (value) => {
          signal.removeEventListener('abort', onAbort);
          resolve(value);
        },
        (error: unknown) => {
          signal.removeEventListener('abort', onAbort);
          reject(error instanceof Error ? error : new Error(String(error)));
        },
      );
    });
  }

  const never = <T>() => new Promise<T>(() => undefined);

  function charge(request: AuthorizeRequest): AuthorizeResult {
    const providerRef = `fp_${charges.length + 1}`;
    charges.push({ idempotencyKey: request.idempotencyKey, amountMinor: request.amountMinor, providerRef });
    const result = { status: 'authorized', providerRef } as const;
    results.set(request.idempotencyKey, result);
    return result;
  }

  return {
    charges,
    calls,
    get aborted() {
      return aborted;
    },
    failNextLookups(count, mode) {
      lookupFailures = { count, mode };
    },

    authorize(request, signal) {
      calls.authorize += 1;
      const previous = results.get(request.idempotencyKey);
      if (previous === 'processing') {
        return Promise.reject(new ProviderError(409, 'A request with this idempotency key is processing'));
      }
      if (previous !== undefined) return untilAborted(signal, Promise.resolve(previous));

      switch (request.cardToken) {
        case 'tok_approve':
          return untilAborted(signal, Promise.resolve(charge(request)));
        case 'tok_decline': {
          const result = { status: 'declined', reason: 'card_declined' } as const;
          results.set(request.idempotencyKey, result);
          return untilAborted(signal, Promise.resolve(result));
        }
        case 'tok_slow': {
          results.set(request.idempotencyKey, 'processing');
          const done = timers.sleep(slowMs).then(() => charge(request));
          return untilAborted(signal, done);
        }
        case 'tok_lose_response':
          charge(request);
          return untilAborted(signal, never<AuthorizeResult>());
        case 'tok_error':
          return Promise.reject(new ProviderError(500, 'Internal server error'));
        default:
          return Promise.reject(new ProviderError(400, `Unknown card token: ${request.cardToken}`));
      }
    },

    lookup(idempotencyKey, signal) {
      calls.lookup += 1;
      if (lookupFailures.count > 0) {
        lookupFailures.count -= 1;
        if (lookupFailures.mode === 'hang') return untilAborted(signal, never<LookupResult>());
        return Promise.reject(new ProviderError(503, 'Service unavailable'));
      }
      const result = results.get(idempotencyKey);
      const answer: LookupResult =
        result === undefined
          ? { status: 'not_found' }
          : result === 'processing'
            ? { status: 'processing' }
            : result;
      return untilAborted(signal, Promise.resolve(answer));
    },
  };
}
