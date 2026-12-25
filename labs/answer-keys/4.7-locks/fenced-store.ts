/** Reference solution for lab 4.7, exercise 2. */
import type { Redis } from 'ioredis';
import { fencedKey } from '../../exercises/4.7-locks/keys.ts';

// The check and the write are one atomic step. tonumber() matters: compared as strings, '9' > '10'.
const FENCED_WRITE = `
local stored = tonumber(redis.call('HGET', KEYS[1], 'fence') or '0')
local fence = tonumber(ARGV[2])
if fence < stored then
  return 0
end
redis.call('HSET', KEYS[1], 'value', ARGV[1], 'fence', ARGV[2])
return 1
`;

export async function fencedWrite(
  redis: Redis,
  name: string,
  value: string,
  fence: number,
): Promise<boolean> {
  if (!Number.isInteger(fence) || fence <= 0)
    throw new RangeError(`fence must be a whole number > 0, got ${fence}`);
  return (await redis.eval(FENCED_WRITE, 1, fencedKey(name), value, fence)) === 1;
}
