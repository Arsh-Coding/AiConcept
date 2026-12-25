import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { causeChain, errorMessage, isErrnoException } from '#impl/1.1-typescript/errors.ts';

describe('errorMessage', () => {
  it.each([
    ['an Error', new Error('disk full'), 'disk full'],
    ['a TypeError', new TypeError('bad type'), 'bad type'],
    ['a string', 'plain failure', 'plain failure'],
    ['an object with a message', { message: 'from a library' }, 'from a library'],
    ['an object with a non-string message', { message: 42 }, 'Unknown error'],
    ['undefined', undefined, 'Unknown error'],
    ['null', null, 'Unknown error'],
    ['a number', 404, 'Unknown error'],
  ])('handles %s', (_label, input, expected) => {
    expect(errorMessage(input)).toBe(expected);
  });
});

describe('isErrnoException', () => {
  it('recognizes a real Node.js system error', () => {
    let caught: unknown;
    try {
      readFileSync('this-file-does-not-exist.txt');
    } catch (error) {
      caught = error;
    }
    expect(isErrnoException(caught)).toBe(true);
  });

  it.each([
    ['an Error without a code', new Error('no code')],
    ['an Error with a numeric code', Object.assign(new Error('numeric'), { code: 500 })],
    ['a plain object with a code', { code: 'ENOENT', message: 'not an Error' }],
    ['a string', 'ENOENT'],
  ])('rejects %s', (_label, input) => {
    expect(isErrnoException(input)).toBe(false);
  });

  it('accepts an Error with a string code', () => {
    expect(isErrnoException(Object.assign(new Error('refused'), { code: 'ECONNREFUSED' }))).toBe(true);
  });
});

describe('causeChain', () => {
  it('follows causes outermost first', () => {
    const error = new Error('request failed', {
      cause: new Error('query failed', { cause: 'socket closed' }),
    });
    expect(causeChain(error)).toEqual(['request failed', 'query failed', 'socket closed']);
  });

  it('returns a single message when there is no cause', () => {
    expect(causeChain(new Error('alone'))).toEqual(['alone']);
    expect(causeChain('just a string')).toEqual(['just a string']);
  });

  it('stops when an error repeats', () => {
    const first = new Error('first');
    const second = new Error('second', { cause: first });
    first.cause = second;
    expect(causeChain(first)).toEqual(['first', 'second']);
  });

  it('stops after 10 entries', () => {
    let error = new Error('level 0');
    for (let level = 1; level < 20; level += 1) error = new Error(`level ${level}`, { cause: error });
    const chain = causeChain(error);
    expect(chain).toHaveLength(10);
    expect(chain[0]).toBe('level 19');
  });
});
