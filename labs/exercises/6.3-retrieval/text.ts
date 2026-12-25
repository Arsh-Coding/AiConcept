/**
 * Provided code (not an exercise): the keyword tokenizer and the approximate token counter. Don't
 * change it.
 */

/**
 * Words for keyword search: lowercase runs of letters, digits and underscores, so 'ERR_4012' stays
 * one word and "Don't" becomes 'don' and 't'. No stemming ('deploys' doesn't match 'deploy') and
 * no stop word list: BM25 already gives common words a low weight.
 */
export function tokenize(text: string): string[] {
  return text.toLowerCase().match(/[\p{L}\p{M}\p{N}_]+/gu) ?? [];
}

/**
 * The approximate token counter from lab 6.2: 1 token per 6 characters of a word (rounded up), 1
 * per other character, whitespace is free. So the count of two texts joined by whitespace is the
 * sum of their counts.
 */
export function countTokens(text: string): number {
  let tokens = 0;
  for (const [piece] of text.matchAll(/[\p{L}\p{M}\p{N}_]+|[^\s\p{L}\p{M}\p{N}_]/gu)) {
    tokens += /^[\p{L}\p{M}\p{N}_]/u.test(piece) ? Math.ceil(piece.length / 6) : 1;
  }
  return tokens;
}
