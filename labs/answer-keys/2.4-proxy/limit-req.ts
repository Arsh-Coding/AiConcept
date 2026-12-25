/** Reference solution for lab 2.4, exercise 2. */

export interface LimitReqOptions {
  readonly rate: number;
  readonly burst?: number;
  readonly delay?: number | 'nodelay';
}

export type LimitReqDecision =
  | { readonly status: 'PASSED'; readonly excess: number }
  | { readonly status: 'DELAYED'; readonly excess: number; readonly delayMs: number }
  | { readonly status: 'REJECTED'; readonly excess: number };

export interface LimitReq {
  check(key: string, nowMs: number): LimitReqDecision;
}

interface State {
  /** Thousandths of a request, like nginx's `lr->excess`. */
  readonly excess: number;
  /** When the last accepted request arrived. */
  readonly last: number;
}

const isCount = (value: number): boolean => Number.isInteger(value) && value >= 0;

export function createLimitReq(options: LimitReqOptions): LimitReq {
  const { rate, burst = 0, delay = 0 } = options;
  // nginx keeps the rate in requests per 1000 seconds: rate=10r/s is 10000, 30r/m is 500.
  const rateMilli = Math.floor(rate * 1000);
  if (!Number.isFinite(rate) || rateMilli <= 0) throw new RangeError(`Invalid rate: ${rate}`);
  if (!isCount(burst)) throw new RangeError(`Invalid burst: ${burst}`);
  if (delay !== 'nodelay' && !isCount(delay)) throw new RangeError(`Invalid delay: ${delay}`);
  const burstMilli = burst * 1000;
  const delayMilli = delay === 'nodelay' ? Number.POSITIVE_INFINITY : delay * 1000;

  const states = new Map<string, State>();

  return {
    check(key, nowMs) {
      // `limit_req_zone` skips empty keys, which is how `map` exempts trusted addresses.
      if (key === '') return { status: 'PASSED', excess: 0 };

      const state = states.get(key);
      let excess = 0; // a new key starts at zero, so an idle key gets burst + 1 requests at once
      if (state !== undefined) {
        const elapsedMs = Math.max(0, nowMs - state.last);
        // Leak `rate` requests per second since the last accepted request, then add this one.
        excess = Math.max(0, state.excess - Math.floor((rateMilli * elapsedMs) / 1000) + 1000);
      }

      // Over the burst: reject and leave the state alone, so hammering doesn't extend the block.
      if (excess > burstMilli) return { status: 'REJECTED', excess: excess / 1000 };

      states.set(key, { excess, last: nowMs });
      if (excess > delayMilli) {
        // Hold the request until the bucket has leaked down to `delay`.
        const delayMs = Math.floor(((excess - delayMilli) * 1000) / rateMilli);
        return { status: 'DELAYED', excess: excess / 1000, delayMs };
      }
      return { status: 'PASSED', excess: excess / 1000 };
    },
  };
}
