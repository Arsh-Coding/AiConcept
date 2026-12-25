/** Reference solution for lab 1.3, exercise 7. */
export function uniqueEmails(emails: readonly string[]): string[] {
  // The profile shows Array.prototype.includes dominating: each call scans the whole result,
  // so the original is O(n²). A Set lookup is O(1) on average, making the whole thing O(n).
  const seen = new Set<string>();
  for (const email of emails) seen.add(email.trim().toLowerCase());
  // Sets iterate in insertion order, which preserves the first occurrences' order.
  return [...seen];
}
