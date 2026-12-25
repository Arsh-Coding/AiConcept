/**
 * Exercise 2 (checkpoint 4.7): a resource that checks fencing numbers.
 *
 * A lock alone can't stop a holder that paused past its lease: when it wakes up, it writes as if it
 * still held the lock. Only the resource can stop it, by remembering the highest fencing number it
 * has accepted and refusing anything lower. Here the resource is a Redis hash; in the project it's
 * a PostgreSQL row, checked in the same UPDATE that writes.
 *
 * TODO: implement `fencedWrite(redis, name, value, fence)` as one Lua script on `fencedKey(name)`,
 * a hash with the fields `value` and `fence`:
 * - Read the stored fence (0 when the hash doesn't exist).
 * - A fence lower than the stored one: change nothing, resolve false.
 * - A fence equal or higher: store `value` and `fence`, resolve true. Equal is allowed, because the
 *   same lease may write several times.
 * - A fence that isn't a whole number > 0 throws a RangeError before anything is sent.
 * Compare numbers, not strings: as strings, "9" sorts after "10".
 *
 * Docs: https://martin.kleppmann.com/2016/02/08/how-to-do-distributed-locking.html,
 * https://redis.io/docs/latest/develop/interact/programmability/eval-intro/
 */
import type { Redis } from 'ioredis';
import { todo } from '../../todo.ts';

export function fencedWrite(redis: Redis, name: string, value: string, fence: number): Promise<boolean> {
  return todo('4.7', 'fencedWrite', redis, name, value, fence);
}
