/**
 * Provided code (not an exercise): an approximate token counter. Don't change it.
 *
 * Real tokenizers differ per model and need vocabulary files of several megabytes. A chunk budget
 * only needs a stable estimate, so this one uses two rules:
 * - a run of letters, digits and underscores costs 1 token per 6 characters, rounded up
 *   ("the" 1, "database" 2, "internationalization" 4);
 * - every other character costs 1 token, and whitespace is free.
 *
 * English prose comes out close to common tokenizers. Text in other scripts can use more tokens
 * than this says, so keep your chunk budget well below the embedding model's input limit (8,192
 * tokens for OpenAI's text-embedding-3 models, December 2026), and never use it for billing.
 */
export function countTokens(text: string): number {
  let tokens = 0;
  for (const [piece] of text.matchAll(/[\p{L}\p{M}\p{N}_]+|[^\s\p{L}\p{M}\p{N}_]/gu)) {
    tokens += /^[\p{L}\p{M}\p{N}_]/u.test(piece) ? Math.ceil(piece.length / 6) : 1;
  }
  return tokens;
}
