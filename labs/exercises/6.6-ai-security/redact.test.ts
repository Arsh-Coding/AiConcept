import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { luhnValid, redact, type SecretKind } from '#impl/6.6-ai-security/redact.ts';

// Fake credentials in the documented formats. None of them works anywhere.
// They're joined from pieces at runtime so no complete key-shaped string sits in the source:
// secret scanners (GitHub push protection, gitleaks) would otherwise block pushes of this file.
// OPENAI_MARKER is the fixed fragment OpenAI puts inside its keys, which the scanners look for.
const fake = (...parts: readonly string[]): string => parts.join('');
const OPENAI_MARKER = fake('T3Blb', 'kFJ');
const GHP = fake('ghp', '_', 'aBcDeFgHiJkLmNoPqRsTuVwXyZ0123456789');
const PAT = fake(
  'github',
  '_pat_',
  '11ABCDEFG0123456789abcd_EfGhIjKlMnOpQrStUvWxYz0123456789aBcDeFgHiJkLmNoPqRsTuVw',
);
const GHS_JWT = 'ghs_1234567_eyJhbGciOiJSUzI1NiJ9.eyJpc3MiOiIxMjM0NTY3In0.c2lnbmF0dXJlLWJ5dGVz';
const OPENAI_PROJECT = fake(
  'sk-',
  'proj-',
  'Ab3dEf6hIj9kLm2nOp5qRs8tUv1wXy4z_-',
  OPENAI_MARKER,
  '0aB1cD2eF3',
);
const OPENAI_LEGACY = fake('sk-', 'AbCdEfGhIjKlMnOpQrSt', OPENAI_MARKER, 'UvWxYz0123456789abcd');
const AWS_KEY = 'AKIAIOSFODNN7EXAMPLE';
const AWS_TEMP = 'ASIAY34FZKBOKMUTVV7A';
const JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyLTEifQ.dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
const UNSIGNED_JWT = 'eyJhbGciOiJub25lIn0.eyJzdWIiOiIxIn0.';

const none: Record<SecretKind, number> = {
  'github-token': 0,
  'openai-key': 0,
  'aws-access-key-id': 0,
  jwt: 0,
  email: 0,
  'card-number': 0,
};
const counts = (found: Partial<Record<SecretKind, number>>) => ({ ...none, ...found });

describe('3. luhnValid', () => {
  it('accepts numbers that pass the checksum', () => {
    for (const digits of ['4111111111111111', '378282246310005', '6011111111111117', '79927398713']) {
      expect(luhnValid(digits), digits).toBe(true);
    }
  });

  it('rejects a wrong check digit and anything that is not only digits', () => {
    for (const value of ['4111111111111112', '4111 1111 1111 1111', '', '7', 'abcd']) {
      expect(luhnValid(value), value).toBe(false);
    }
  });
});

describe('3. redact', () => {
  it('redacts every GitHub token format, including JWT installation tokens', () => {
    const result = redact(`classic ${GHP}, fine-grained ${PAT}, app ${GHS_JWT}`);
    expect(result.text).toBe(
      'classic [REDACTED:github-token], fine-grained [REDACTED:github-token], app [REDACTED:github-token]',
    );
    expect(result.counts).toEqual(counts({ 'github-token': 3 }));
  });

  it('redacts OpenAI-style keys, project and legacy', () => {
    const result = redact(`OPENAI_API_KEY=${OPENAI_PROJECT}\nold: ${OPENAI_LEGACY}`);
    expect(result.text).toBe('OPENAI_API_KEY=[REDACTED:openai-key]\nold: [REDACTED:openai-key]');
    expect(result.counts).toEqual(counts({ 'openai-key': 2 }));
  });

  it('redacts AWS access key IDs, long-term and temporary', () => {
    const result = redact(`id=${AWS_KEY} session=${AWS_TEMP}.`);
    expect(result.text).toBe('id=[REDACTED:aws-access-key-id] session=[REDACTED:aws-access-key-id].');
    expect(result.counts).toEqual(counts({ 'aws-access-key-id': 2 }));
  });

  it('redacts JWTs, signed or not', () => {
    const result = redact(`Authorization: Bearer ${JWT}\nunsigned ${UNSIGNED_JWT} end`);
    expect(result.text).toBe('Authorization: Bearer [REDACTED:jwt]\nunsigned [REDACTED:jwt] end');
    expect(result.counts).toEqual(counts({ jwt: 2 }));
  });

  it('redacts email addresses but leaves a sentence-ending period', () => {
    const result = redact('Contact alice.smith+billing@example.co.uk or bob@acme.io.');
    expect(result.text).toBe('Contact [REDACTED:email] or [REDACTED:email].');
    expect(result.counts).toEqual(counts({ email: 2 }));
  });

  it('redacts Luhn-valid card numbers of 13 to 19 digits, with or without separators', () => {
    const text = [
      'visa 4111 1111 1111 1111',
      'stripe 4242-4242-4242-4242',
      'amex 378282246310005',
      'old visa 4222222222222',
      'long 6221260000000000001',
    ].join('\n');
    const result = redact(text);
    expect(result.text).toBe(
      [
        'visa [REDACTED:card-number]',
        'stripe [REDACTED:card-number]',
        'amex [REDACTED:card-number]',
        'old visa [REDACTED:card-number]',
        'long [REDACTED:card-number]',
      ].join('\n'),
    );
    expect(result.counts).toEqual(counts({ 'card-number': 5 }));
  });

  it('keeps numbers that fail Luhn, are too short, or belong to a longer digit run', () => {
    const text = 'typo 4111 1111 1111 1112, short 411111111117, run 12345678901234567894, order 1234-5678';
    expect(redact(text)).toEqual({ text, counts: none });
  });

  it('does not start a match in the middle of a word or a longer token', () => {
    const text = `mask-${'a'.repeat(30)} X${AWS_KEY} ${AWS_KEY}X xeyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig`;
    expect(redact(text)).toEqual({ text, counts: none });
  });

  it('leaves ordinary technical text alone', () => {
    const text =
      'Qdrant listens on 6333; release 2026.12.26; request 0b6c3f8e-61b4-4a5e-9d0c-6f1f7d2f8a11; email me at alice at example dot com.';
    expect(redact(text)).toEqual({ text, counts: none });
  });

  it('counts several kinds in one text', () => {
    const result = redact(`user ops@example.com used ${AWS_KEY} and ${GHP}; card 4242424242424242`);
    expect(result.text).toBe(
      'user [REDACTED:email] used [REDACTED:aws-access-key-id] and [REDACTED:github-token]; card [REDACTED:card-number]',
    );
    expect(result.counts).toEqual(
      counts({ email: 1, 'aws-access-key-id': 1, 'github-token': 1, 'card-number': 1 }),
    );
  });

  it('gives the same text when run twice, and finds nothing the second time', () => {
    const once = redact(`a ${GHS_JWT} b ${JWT} c alice@example.com d 4111111111111111`);
    expect(redact(once.text)).toEqual({ text: once.text, counts: none });
  });

  it('never lets a classic GitHub token through, whatever surrounds it', async () => {
    expect(redact(GHP).text).toBe('[REDACTED:github-token]');
    const tokenBody = fc.stringMatching(/^[A-Za-z0-9]{36,40}$/);
    const surrounding = fc.string({ unit: 'grapheme-ascii', maxLength: 40 });
    await fc.assert(
      fc.property(surrounding, tokenBody, surrounding, (before, body, after) => {
        const token = `ghp_${body}`;
        const output = redact(`${before} ${token} ${after}`).text;
        expect(output).not.toContain(token);
      }),
    );
  });
});
