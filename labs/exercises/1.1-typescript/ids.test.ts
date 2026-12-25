import { describe, expect, it } from 'vitest';
import { parseOrgId, parseUserId } from '#impl/1.1-typescript/ids.ts';

const uuid = '0190f5a2-7c3e-7b1a-9f4d-2c8e6a1b3d5f';

describe('parseOrgId', () => {
  it('accepts a UUID', () => {
    expect(parseOrgId(uuid)).toEqual({ ok: true, value: uuid });
  });

  it('lowercases an uppercase UUID', () => {
    expect(parseOrgId(uuid.toUpperCase())).toEqual({ ok: true, value: uuid });
  });

  it.each([
    ['an empty string', ''],
    ['a short string', 'abc'],
    ['a UUID without dashes', uuid.replaceAll('-', '')],
    ['a UUID with surrounding spaces', ` ${uuid} `],
    ['a UUID with extra characters', `${uuid}0`],
    ['non-hex characters', uuid.replace('0', 'g')],
  ])('rejects %s', (_label, value) => {
    expect(parseOrgId(value)).toEqual({ ok: false, error: { code: 'invalid_id', kind: 'org', value } });
  });
});

describe('parseUserId', () => {
  it('accepts a UUID and reports the user kind on failure', () => {
    expect(parseUserId(uuid)).toEqual({ ok: true, value: uuid });
    expect(parseUserId('nope')).toEqual({
      ok: false,
      error: { code: 'invalid_id', kind: 'user', value: 'nope' },
    });
  });
});
