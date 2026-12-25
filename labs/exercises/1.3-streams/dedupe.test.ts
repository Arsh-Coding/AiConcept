import { describe, expect, it } from 'vitest';
import { uniqueEmails } from '#impl/1.3-streams/dedupe.ts';

// These tests pass before and after your optimization: behavior must not change.
describe('uniqueEmails', () => {
  it('removes duplicates case-insensitively, ignoring surrounding spaces', () => {
    expect(uniqueEmails(['A@x.com', ' a@X.com ', 'b@x.com', 'B@X.COM'])).toEqual(['a@x.com', 'b@x.com']);
  });

  it('keeps the order of first occurrences', () => {
    expect(uniqueEmails(['c@x.com', 'a@x.com', 'c@x.com', 'b@x.com', 'a@x.com'])).toEqual([
      'c@x.com',
      'a@x.com',
      'b@x.com',
    ]);
  });

  it('handles an empty list', () => {
    expect(uniqueEmails([])).toEqual([]);
  });

  it('handles a large list', () => {
    const emails = Array.from({ length: 20_000 }, (_, i) => `user${i % 10_000}@example.com`);
    const unique = uniqueEmails(emails);
    expect(unique).toHaveLength(10_000);
    expect(unique[9_999]).toBe('user9999@example.com');
  });
});
