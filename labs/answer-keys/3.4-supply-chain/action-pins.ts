/** Reference solution for lab 3.4, exercise 3. */

export type PinProblem =
  'missing-ref' | 'docker-not-pinned' | 'short-sha' | 'not-pinned' | 'no-version-comment';

export interface PinFinding {
  readonly line: number;
  readonly uses: string;
  readonly problem: PinProblem;
  readonly severity: 'error' | 'warning';
}

const FULL_SHA = /^[0-9a-f]{40}$/i;
const SHORT_SHA = /^[0-9a-f]{7,39}$/i;
const DOCKER_DIGEST = /@sha256:[a-f0-9]{64}$/;
// `|`, `>`, and their chomping/indentation modifiers: `|-`, `>+`, `|2`, `|2-`.
const BLOCK_SCALAR = /^[|>][0-9+-]*$/;
const KEY = /^([A-Za-z0-9_-]+):(?:\s+(.*))?$/;

interface Scalar {
  readonly value: string;
  /** Text after `#`, trimmed; null when there is no comment. */
  readonly comment: string | null;
}

function commentAfter(rest: string): string | null {
  const match = /^\s*#(.*)$/.exec(rest);
  return match === null ? null : (match[1] ?? '').trim();
}

/** Splits a YAML value into the scalar and its trailing comment, respecting quotes. */
function readScalar(raw: string): Scalar {
  const quote = raw[0];
  if (quote === '"' || quote === "'") {
    // Inside quotes `#` is data, not a comment. (Escapes don't matter for action references.)
    const end = raw.indexOf(quote, 1);
    if (end !== -1) return { value: raw.slice(1, end), comment: commentAfter(raw.slice(end + 1)) };
  }
  // In a plain scalar a comment needs whitespace before `#`, so `@v1#x` stays part of the value.
  const match = /\s#/.exec(raw);
  if (match === null) return { value: raw.trim(), comment: null };
  return { value: raw.slice(0, match.index).trim(), comment: raw.slice(match.index + 2).trim() };
}

function problemOf(uses: string, comment: string | null): PinProblem | null {
  if (uses.startsWith('./')) return null; // same repository, pinned by the commit being built
  if (uses.startsWith('docker://')) return DOCKER_DIGEST.test(uses) ? null : 'docker-not-pinned';
  const at = uses.lastIndexOf('@');
  if (at === -1) return 'missing-ref';
  const ref = uses.slice(at + 1);
  if (FULL_SHA.test(ref)) return comment === null || comment === '' ? 'no-version-comment' : null;
  // Short SHAs look pinned but aren't a full commit ID; anything else is a tag or a branch.
  return SHORT_SHA.test(ref) ? 'short-sha' : 'not-pinned';
}

export function findUnpinnedActions(workflowYaml: string): readonly PinFinding[] {
  const findings: PinFinding[] = [];
  // Column of the key that opened the current block scalar, or null outside one.
  let blockColumn: number | null = null;

  workflowYaml.split(/\r?\n/).forEach((text, index) => {
    const content = text.trimStart();
    const indent = text.length - content.length;

    if (blockColumn !== null) {
      if (content === '' || indent > blockColumn) return; // still script text, not YAML keys
      blockColumn = null;
    }
    if (content === '' || content.startsWith('#')) return;

    // Skip list markers ("- "), remembering where the key itself starts.
    const marker = /^(?:-\s+)*/.exec(content)?.[0] ?? '';
    const key = KEY.exec(content.slice(marker.length));
    if (key === null) return;
    const scalar = readScalar(key[2] ?? '');

    if (BLOCK_SCALAR.test(scalar.value)) {
      blockColumn = indent + marker.length;
      return;
    }
    if (key[1] !== 'uses') return;

    const problem = problemOf(scalar.value, scalar.comment);
    if (problem !== null) {
      findings.push({
        line: index + 1,
        uses: scalar.value,
        problem,
        severity: problem === 'no-version-comment' ? 'warning' : 'error',
      });
    }
  });

  return findings;
}
