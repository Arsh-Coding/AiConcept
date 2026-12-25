/**
 * Exercise 1 (checkpoint 4.7): a Redis lock with a token and a fencing number.
 *
 * A lock in Redis is a key that only one client manages to create (`SET key token NX PX ttl`), with
 * a TTL so a crashed holder can't block everyone forever. That TTL is also the weakness: a holder
 * that pauses longer than the TTL (a GC pause, a slow disk, a frozen VM) still believes it holds the
 * lock after someone else took it. The token makes release and extend safe (only the owner's token
 * matches), and the fencing number lets the protected resource reject the paused holder (exercise 2).
 *
 * TODO: implement the three functions. Each one is a single Lua script (`redis.eval`), so no other
 * client's command can run between its steps. Key names are in ./keys.ts.
 * - `acquireLock(redis, resource, ttlMs)`: generate a random token (crypto.randomUUID). In one
 *   script: `SET lockKey token NX PX ttlMs`; if it was set, `INCR fenceKey` and return the new
 *   value; if not, return nothing. Resolve with { resource, token, fence } or null when the lock is
 *   held. The fence key never expires: if it did, numbers would start again at 1. A ttlMs that
 *   isn't a whole number > 0 throws a RangeError.
 * - `releaseLock(redis, lease)`: delete the lock only if it still holds the lease's token. Resolve
 *   true when this call deleted it, false otherwise (it expired, or another client holds it now).
 * - `extendLock(redis, lease, ttlMs)`: if the lock still holds the lease's token, set its TTL to
 *   ttlMs and resolve true; otherwise false.
 *
 * Docs: https://redis.io/docs/latest/develop/clients/patterns/distributed-locks/,
 * https://martin.kleppmann.com/2016/02/08/how-to-do-distributed-locking.html
 */
import type { Redis } from 'ioredis';
import { todo } from '../../todo.ts';

export interface Lease {
  readonly resource: string;
  /** Random, unique per acquisition: proves who holds the lock. */
  readonly token: string;
  /** From INCR: every acquisition of this resource gets a higher number than the one before. */
  readonly fence: number;
}

export function acquireLock(redis: Redis, resource: string, ttlMs: number): Promise<Lease | null> {
  return todo('4.7', 'acquireLock', redis, resource, ttlMs);
}

export function releaseLock(redis: Redis, lease: Lease): Promise<boolean> {
  return todo('4.7', 'releaseLock', redis, lease);
}

export function extendLock(redis: Redis, lease: Lease, ttlMs: number): Promise<boolean> {
  return todo('4.7', 'extendLock', redis, lease, ttlMs);
}
