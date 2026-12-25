/** Reference solution for lab 4.3, exercise 2. */
import type { Timers } from '../../exercises/4.3-order-flow/fake-time.ts';
import type {
  AuthorizeRequest,
  LookupResult,
  PaymentProvider,
} from '../../exercises/4.3-order-flow/provider.ts';

export type PaymentOutcome =
  | { readonly kind: 'succeeded'; readonly providerRef: string }
  | { readonly kind: 'declined'; readonly reason: string }
  | { readonly kind: 'unknown'; readonly reason: 'timeout' | 'provider-error' };

export type ResolvedOutcome =
  | { readonly kind: 'succeeded'; readonly providerRef: string }
  | { readonly kind: 'declined'; readonly reason: string }
  | { readonly kind: 'not-charged' }
  | { readonly kind: 'unknown' };

export interface PaymentDeps {
  readonly provider: PaymentProvider;
  readonly timers: Timers;
}

export interface AuthorizeOptions {
  readonly timeoutMs: number;
}

export interface ResolveOptions {
  readonly attempts: number;
  readonly delayMs: number;
  readonly timeoutMs: number;
}

export async function authorizePayment(
  deps: PaymentDeps,
  request: AuthorizeRequest,
  options: AuthorizeOptions,
): Promise<PaymentOutcome> {
  // The signal both ends our wait and tells the HTTP client to drop the request.
  const signal = deps.timers.timeoutSignal(options.timeoutMs);
  try {
    const result = await deps.provider.authorize(request, signal);
    return result.status === 'authorized'
      ? { kind: 'succeeded', providerRef: result.providerRef }
      : { kind: 'declined', reason: result.reason };
  } catch {
    // The request may have reached the provider and charged the card, so this is never a
    // failure, only an outcome we don't know yet. Only an explicit decline is a "no".
    return { kind: 'unknown', reason: signal.aborted ? 'timeout' : 'provider-error' };
  }
}

/** One lookup with its own timeout. A failed or timed-out lookup tells us nothing, so it's 'no-answer'. */
async function lookup(
  deps: PaymentDeps,
  idempotencyKey: string,
  timeoutMs: number,
): Promise<LookupResult | { readonly status: 'no-answer' }> {
  try {
    // Look up, never authorize again: a second authorization is exactly the double charge we fear.
    return await deps.provider.lookup(idempotencyKey, deps.timers.timeoutSignal(timeoutMs));
  } catch {
    return { status: 'no-answer' };
  }
}

export async function resolveUnknown(
  deps: PaymentDeps,
  idempotencyKey: string,
  options: ResolveOptions,
): Promise<ResolvedOutcome> {
  for (let attempt = 1; attempt <= options.attempts; attempt += 1) {
    const result = await lookup(deps, idempotencyKey, options.timeoutMs);
    switch (result.status) {
      case 'authorized':
        return { kind: 'succeeded', providerRef: result.providerRef };
      case 'declined':
        return { kind: 'declined', reason: result.reason };
      case 'not_found':
        return { kind: 'not-charged' };
      case 'processing':
      case 'no-answer':
        break; // nothing new yet: ask again after a pause
      default: {
        const unexpected: never = result;
        throw new Error(`Unexpected lookup result: ${JSON.stringify(unexpected)}`);
      }
    }
    if (attempt < options.attempts) await deps.timers.sleep(options.delayMs);
  }
  // Still unknown: keep the order as is and let reconciliation try again later.
  return { kind: 'unknown' };
}
