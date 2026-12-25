/** Reference solution for lab 4.7, exercise 1. */
import { randomUUID } from 'node:crypto';
import type { Redis } from 'ioredis';
import { fenceKey, lockKey } from '../../exercises/4.7-locks/keys.ts';

export interface Lease {
  readonly resource: string;
  readonly token: string;
  readonly fence: number;
}

// Taking the lock and drawing the fencing number happen together: no other client can take the
// lock in between, and a refused attempt doesn't use up a number.
const ACQUIRE = `
if redis.call('SET', KEYS[1], ARGV[1], 'NX', 'PX', ARGV[2]) then
  return redis.call('INCR', KEYS[2])
end
return false
`;

// Compare-and-delete: a plain DEL could remove a lock that expired and now belongs to someone else.
// (Redis 8.4 added DELEX ... IFEQ for this; the script works on every Redis and Valkey version.)
const RELEASE = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0
`;

const EXTEND = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('PEXPIRE', KEYS[1], ARGV[2])
end
return 0
`;

function checkTtl(ttlMs: number): void {
  if (!Number.isInteger(ttlMs) || ttlMs <= 0)
    throw new RangeError(`ttlMs must be a whole number > 0, got ${ttlMs}`);
}

export async function acquireLock(redis: Redis, resource: string, ttlMs: number): Promise<Lease | null> {
  checkTtl(ttlMs);
  const token = randomUUID();
  const fence: unknown = await redis.eval(ACQUIRE, 2, lockKey(resource), fenceKey(resource), token, ttlMs);
  // Lua's false comes back as null; INCR's integer as a number.
  return typeof fence === 'number' ? { resource, token, fence } : null;
}

export async function releaseLock(redis: Redis, lease: Lease): Promise<boolean> {
  return (await redis.eval(RELEASE, 1, lockKey(lease.resource), lease.token)) === 1;
}

export async function extendLock(redis: Redis, lease: Lease, ttlMs: number): Promise<boolean> {
  checkTtl(ttlMs);
  return (await redis.eval(EXTEND, 1, lockKey(lease.resource), lease.token, ttlMs)) === 1;
}
