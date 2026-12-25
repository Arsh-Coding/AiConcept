/**
 * Provided code (not an exercise): the payment provider contract, as the project's FakePay client
 * exposes it. Don't change it.
 *
 * Every authorization carries an idempotency key chosen by the shop (for example
 * `order:<orderId>:authorize`). The provider remembers what it did for each key, so a repeated call
 * never charges twice, and `lookup` can tell you what happened to a call whose response you lost.
 */
export interface AuthorizeRequest {
  readonly idempotencyKey: string;
  readonly amountMinor: number;
  readonly currency: string;
  /** FakePay picks its behavior from the token: tok_approve, tok_decline, tok_slow, tok_error, tok_lose_response. */
  readonly cardToken: string;
}

export type AuthorizeResult =
  | { readonly status: 'authorized'; readonly providerRef: string }
  | { readonly status: 'declined'; readonly reason: string };

export type LookupResult =
  | AuthorizeResult
  /** The provider received the request and hasn't finished it. */
  | { readonly status: 'processing' }
  /** The provider never received a request with this key, so nothing was charged. */
  | { readonly status: 'not_found' };

/** An HTTP error response from the provider (5xx, or 409 while the same key is still processing). */
export class ProviderError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ProviderError';
    this.status = status;
  }
}

export interface PaymentProvider {
  /** Rejects with the signal's reason when `signal` aborts, or with a ProviderError. */
  authorize(request: AuthorizeRequest, signal: AbortSignal): Promise<AuthorizeResult>;
  /** Rejects with the signal's reason when `signal` aborts, or with a ProviderError. */
  lookup(idempotencyKey: string, signal: AbortSignal): Promise<LookupResult>;
}
