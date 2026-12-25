/**
 * Exercise 2 (checkpoint 2.4): emulate nginx `limit_req`, decision for decision.
 *
 * `limit_req zone=login burst=5 nodelay;` is one line of config, and most people who write it
 * can't say what `burst` and `nodelay` do. They change how many requests pass at once, which ones
 * wait, and for how long. This model follows `ngx_http_limit_req_module.c` in nginx 1.30, and
 * the tests' numbers match what nginx 1.30.9 logged for the same bursts.
 *
 * The model, per key (usually the client address, `$binary_remote_addr`):
 * - The state is `excess` (how many requests the key is ahead of the rate) and `last` (when the
 *   last accepted request arrived). A key seen for the first time has no state: its request is
 *   accepted with excess 0, and that becomes the state.
 * - For a key with state: `excess = max(0, storedExcess - rate * elapsedSeconds + 1)`, where
 *   elapsed = now - last (`nowMs` never decreases in the tests).
 * - If `excess > burst`, the request is rejected, and the state does NOT change: rejected
 *   requests don't push the key further behind.
 * - Otherwise the request is accepted and `{ excess, last: now }` is stored. It's delayed when
 *   `excess > delay`, by `(excess - delay) / rate` seconds; otherwise it passes at once.
 *   `delay` defaults to 0 (every excess request waits), `delay: 'nodelay'` means never wait, and a
 *   number is `limit_req ... delay=N`.
 * - So with `burst: 5`, an idle key can send burst + 1 = 6 requests at once.
 * - An empty key is never limited and keeps no state (that's how `map` exempts addresses).
 *
 * Do the arithmetic like nginx, in integer thousandths, so results are exact: rate in
 * requests per second times 1000 (`Math.floor(rate * 1000)`; 30r/m is rate 0.5, so 500), excess in
 * thousandths of a request, and `rate * elapsedMs / 1000` rounded down. Report `excess` in
 * requests (thousandths / 1000) and `delayMs` rounded down to a whole millisecond. Throw a
 * RangeError when rate isn't positive, or burst or delay isn't a non-negative integer.
 *
 * Decisions use the names nginx logs in `$limit_req_status`: PASSED, DELAYED, REJECTED.
 *
 * Docs: https://nginx.org/en/docs/http/ngx_http_limit_req_module.html,
 *       https://github.com/nginx/nginx/blob/stable-1.30/src/http/modules/ngx_http_limit_req_module.c
 */
import { todo } from '../../todo.ts';

export interface LimitReqOptions {
  /** Requests per second: `rate=10r/s` is 10, `rate=30r/m` is 0.5. */
  readonly rate: number;
  /** `burst=N`; default 0. */
  readonly burst?: number;
  /** `delay=N` as a number, `nodelay` as 'nodelay'; default 0. */
  readonly delay?: number | 'nodelay';
}

export type LimitReqDecision =
  | { readonly status: 'PASSED'; readonly excess: number }
  | { readonly status: 'DELAYED'; readonly excess: number; readonly delayMs: number }
  | { readonly status: 'REJECTED'; readonly excess: number };

export interface LimitReq {
  /** Decides one request for `key` arriving at `nowMs`. */
  check(key: string, nowMs: number): LimitReqDecision;
}

export function createLimitReq(options: LimitReqOptions): LimitReq {
  return todo('2.4', 'createLimitReq', options);
}
