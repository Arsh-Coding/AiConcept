/**
 * Exercise 7 (checkpoint 1.3): profile before you optimize.
 *
 * This function is correct but slow on large inputs. Don't guess why. Profile it:
 *
 * 1. Run:  node --cpu-prof --cpu-prof-dir=.scratch labs/exercises/1.3-streams/experiments/profile-dedupe.ts
 * 2. Open the .cpuprofile file from .scratch/ in Chrome DevTools (Performance tab → Load profile)
 *    or in your editor, and find the function with the most self time.
 * 3. Make it fast without changing its behavior (dedupe.test.ts must keep passing).
 * 4. Record the before and after timings and what the profile showed in ../NOTES.md.
 */

/** Unique emails, compared case-insensitively and ignoring surrounding spaces. Keeps the first
 * occurrence (trimmed and lowercased) and the original order. */
export function uniqueEmails(emails: readonly string[]): string[] {
  const result: string[] = [];
  for (const email of emails) {
    const normalized = email.trim().toLowerCase();
    if (!result.includes(normalized)) result.push(normalized);
  }
  return result;
}
