/**
 * Exercise 3 (checkpoint 6.6): redact secrets and personal data before they leave the app.
 *
 * Users paste API keys and customer emails into questions, documents contain card numbers, and
 * every prompt you send is stored by the provider for some time and by your logs for longer.
 * Redacting before the provider call and before logging limits what a leaked log or a provider
 * breach can expose. The counts go to metrics, so you see how often it happens.
 *
 * TODO: implement `luhnValid` and `redact`. Each match becomes `[REDACTED:<kind>]`. Patterns run
 * in this order, each on the output of the previous one, and the tests check:
 * 1. 'github-token': `ghp_`, `gho_`, `ghu_` or `ghr_` followed by 36 or more letters and digits;
 *    `ghs_` followed by 36 or more letters, digits, '.', '_' or '-' (installation tokens became
 *    JWTs in 2026, so they contain dots); `github_pat_` followed by 22 or more letters, digits
 *    or '_'. Running first means a `ghs_` JWT counts once, as a GitHub token.
 * 2. 'openai-key': `sk-`, an optional `proj-`, `svcacct-` or `admin-`, then 20 or more letters,
 *    digits, '_' or '-'.
 * 3. 'aws-access-key-id': `AKIA` (long-term) or `ASIA` (temporary) followed by exactly 16
 *    uppercase letters or digits, and no further letter or digit.
 * 4. 'jwt': `eyJ`, base64url characters, '.', `eyJ`, base64url characters, '.', and zero or more
 *    base64url characters (an unsigned token has an empty signature).
 * 5. 'email': local part of letters, digits and `._%+-`, '@', a domain of letters, digits, '-'
 *    and '.', ending in a top-level domain of two or more letters.
 * 6. 'card-number': 13 to 19 digits, optionally separated by single spaces or dashes, that pass
 *    the Luhn check. A digit run that is part of a longer digit run never matches.
 * Tokens must not start in the middle of a word: `mask-...` is not an OpenAI key and
 * `XAKIA...` is not an AWS key (no letter, digit or '_' directly before the match).
 * `counts` has all six kinds, 0 for the ones not found. Redacting twice gives the same text
 * as redacting once.
 *
 * `luhnValid(digits)`: true when `digits` is only digits (at least two) and passes the Luhn
 * checksum: from the right, double every second digit, subtract 9 from results above 9, and the
 * sum is a multiple of 10. About 1 in 10 random digit strings pass, so expect some false positives.
 *
 * Docs: https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/about-authentication-to-github#githubs-token-formats,
 * https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_identifiers.html#identifiers-prefixes,
 * https://www.rfc-editor.org/rfc/rfc7519 (JWT), https://en.wikipedia.org/wiki/Luhn_algorithm
 */
import { todo } from '../../todo.ts';

export type SecretKind =
  'github-token' | 'openai-key' | 'aws-access-key-id' | 'jwt' | 'email' | 'card-number';

export interface Redaction {
  readonly text: string;
  readonly counts: Readonly<Record<SecretKind, number>>;
}

export function luhnValid(digits: string): boolean {
  return todo('6.6', 'luhnValid', digits);
}

export function redact(text: string): Redaction {
  return todo('6.6', 'redact', text);
}
