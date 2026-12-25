/**
 * Provided code (not an exercise): the key names the exercises and the tests share. Don't change it.
 *
 * Keys that one Lua script touches together share a hash tag (the part in braces), so they land in
 * the same slot of a Redis or Valkey cluster. A cluster refuses a script whose keys are in
 * different slots.
 */

/** The lock itself: a string holding the owner's token, with the lease as its TTL. */
export const lockKey = (resource: string): string => `lock:{${resource}}`;

/** The fencing counter of a resource: an integer that only ever goes up, and never expires. */
export const fenceKey = (resource: string): string => `fence:{${resource}}`;

/** A fenced resource (exercise 2): a hash with the fields `value` and `fence`. */
export const fencedKey = (name: string): string => `fenced:{${name}}`;

/** A cached value (exercise 3). */
export const cacheKey = (key: string): string => `cache:{${key}}`;

/** The lease on a cached value: the token of the one caller allowed to fill it. */
export const leaseKey = (key: string): string => `lease:{${key}}`;
