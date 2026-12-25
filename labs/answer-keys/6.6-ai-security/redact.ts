/** Reference solution for lab 6.6, exercise 3. */

export type SecretKind =
  'github-token' | 'openai-key' | 'aws-access-key-id' | 'jwt' | 'email' | 'card-number';

export interface Redaction {
  readonly text: string;
  readonly counts: Readonly<Record<SecretKind, number>>;
}

export function luhnValid(digits: string): boolean {
  if (!/^\d{2,}$/.test(digits)) return false;
  let sum = 0;
  let double = false;
  for (let index = digits.length - 1; index >= 0; index -= 1) {
    let digit = Number(digits[index]);
    if (double) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    double = !double;
  }
  return sum % 10 === 0;
}

// No letter, digit or '_' right before a token: "mask-..." is not an OpenAI key.
const START = String.raw`(?<![A-Za-z0-9_])`;

// Order matters: a ghs_ installation token is a JWT inside, and must count once, as GitHub's.
const PATTERNS: readonly (readonly [SecretKind, RegExp])[] = [
  [
    'github-token',
    new RegExp(
      `${START}(?:gh[pour]_[A-Za-z0-9]{36,}|ghs_[A-Za-z0-9._-]{36,}|github_pat_[A-Za-z0-9_]{22,})`,
      'g',
    ),
  ],
  ['openai-key', new RegExp(`${START}sk-(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{20,}`, 'g')],
  ['aws-access-key-id', new RegExp(`${START}(?:AKIA|ASIA)[A-Z0-9]{16}(?![A-Za-z0-9])`, 'g')],
  ['jwt', new RegExp(`${START}eyJ[A-Za-z0-9_-]+\\.eyJ[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]*`, 'g')],
  ['email', /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g],
  // 13 to 19 digits with optional single separators; the lookarounds keep it out of longer runs.
  ['card-number', /(?<!\d)\d(?:[ -]?\d){12,18}(?!\d)/g],
];

export function redact(text: string): Redaction {
  const counts: Record<SecretKind, number> = {
    'github-token': 0,
    'openai-key': 0,
    'aws-access-key-id': 0,
    jwt: 0,
    email: 0,
    'card-number': 0,
  };
  let output = text;
  for (const [kind, pattern] of PATTERNS) {
    output = output.replace(pattern, (match) => {
      // Luhn removes about 9 in 10 random digit strings; order numbers and timestamps stay.
      if (kind === 'card-number' && !luhnValid(match.replace(/[ -]/g, ''))) return match;
      counts[kind] += 1;
      return `[REDACTED:${kind}]`;
    });
  }
  return { text: output, counts };
}
