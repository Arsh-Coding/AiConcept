/** Reference solution for lab 1.9, exercises 1-2. */
import { randomUUID } from 'node:crypto';
import type { Redis } from 'ioredis';

export interface RateLimitResult {
  readonly allowed: boolean;
  readonly remaining: number;
  readonly retryAfterMs: number;
}

export interface SlidingWindowOptions {
  readonly limit: number;
  readonly windowMs: number;
  readonly now: () => number;
}

// Runs atomically inside Redis: no other client's command can run between these steps.
const SLIDING_WINDOW = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
redis.call('ZREMRANGEBYSCORE', key, '-inf', now - window)
local count = redis.call('ZCARD', key)
if count < limit then
  redis.call('ZADD', key, now, ARGV[4])
  redis.call('PEXPIRE', key, window)
  return {1, limit - count - 1, 0}
end
local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
return {0, 0, tonumber(oldest[2]) + window - now}
`;

function toResult(reply: unknown): RateLimitResult {
  const [allowed, remaining, retryAfterMs] = reply as [number, number, number];
  return { allowed: allowed === 1, remaining, retryAfterMs };
}

export function createSlidingWindowLimiter(
  redis: Redis,
  options: SlidingWindowOptions,
): { hit(key: string): Promise<RateLimitResult> } {
  return {
    async hit(key) {
      const now = options.now();
      // A unique member per hit: several hits in the same millisecond must all count.
      const member = `${now}-${randomUUID()}`;
      return toResult(
        await redis.eval(
          SLIDING_WINDOW,
          1,
          `ratelimit:sw:${key}`,
          now,
          options.windowMs,
          options.limit,
          member,
        ),
      );
    },
  };
}

export interface TokenBucketOptions {
  readonly capacity: number;
  readonly refillPerSecond: number;
  readonly now: () => number;
}

const TOKEN_BUCKET = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local capacity = tonumber(ARGV[2])
local perSecond = tonumber(ARGV[3])
local requested = tonumber(ARGV[4])
local state = redis.call('HMGET', key, 'tokens', 'updated')
local tokens = tonumber(state[1])
local updated = tonumber(state[2])
if tokens == nil then
  tokens = capacity
  updated = now
end
tokens = math.min(capacity, tokens + (now - updated) * perSecond / 1000)
local allowed = 0
local retry = 0
if tokens >= requested then
  tokens = tokens - requested
  allowed = 1
else
  retry = math.ceil((requested - tokens) * 1000 / perSecond)
end
redis.call('HSET', key, 'tokens', tostring(tokens), 'updated', now)
-- Once the bucket would be full again, the key carries no information, so let it expire.
redis.call('PEXPIRE', key, math.ceil((capacity - tokens) * 1000 / perSecond) + 1000)
return {allowed, math.floor(tokens), retry}
`;

export function createTokenBucketLimiter(
  redis: Redis,
  options: TokenBucketOptions,
): { take(key: string, tokens?: number): Promise<RateLimitResult> } {
  return {
    async take(key, tokens = 1) {
      const reply = await redis.eval(
        TOKEN_BUCKET,
        1,
        `ratelimit:tb:${key}`,
        options.now(),
        options.capacity,
        options.refillPerSecond,
        tokens,
      );
      return toResult(reply);
    },
  };
}
