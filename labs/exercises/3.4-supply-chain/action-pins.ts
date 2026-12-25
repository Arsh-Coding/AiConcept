/**
 * Exercise 3 (checkpoint 3.4): find GitHub Actions references that aren't pinned to a commit.
 *
 * A tag like `@v4` or `@0.34.2` is a pointer that the action's owner, or anyone holding their
 * credentials, can move. On March 19, 2026, 76 of the 77 version tags of
 * `aquasecurity/trivy-action` were force-pushed to code that stole CI secrets. Workflows pinned to
 * a full commit SHA kept running the code their owners had reviewed, unless that code fetched
 * another action by tag. This checker runs in CI and fails the build on references that can move.
 *
 * TODO: implement `findUnpinnedActions(workflowYaml)`. Scan the text line by line (no YAML
 * library) and return one finding per problem, in line order, with 1-based line numbers.
 * - A `uses:` key is a line whose content, after indentation and an optional `- ` list marker,
 *   starts with `uses:` followed by a space. The value may be wrapped in single or double quotes
 *   and may be followed by a comment (` # ...`). `uses` in a finding is the bare value.
 * - Not keys: comment lines, and lines inside block scalars. A block scalar starts at a key whose
 *   value is `|` or `>` with optional modifiers (`|-`, `>+`, `|2`), like `run: |`. It continues on
 *   every following line that is blank or indented more than that key's first character.
 * - No finding for local actions and local reusable workflows (values starting with `./`), or for
 *   `docker://` images pinned with `@sha256:` and 64 lowercase hex characters.
 * - 'missing-ref' (error): no `@` at all, like `actions/checkout`.
 * - 'docker-not-pinned' (error): a `docker://` image without such a digest.
 * - 'short-sha' (error): the ref after the last `@` is 7 to 39 hex characters.
 * - 'not-pinned' (error): any other ref that isn't exactly 40 hex characters (tags, branches).
 * - 'no-version-comment' (warning): pinned to a full SHA but without a comment saying which
 *   version it is, so reviewers and Dependabot can't tell.
 *
 * Docs: https://docs.github.com/en/actions/reference/security/secure-use#using-third-party-actions
 */
import { todo } from '../../todo.ts';

export type PinProblem =
  'missing-ref' | 'docker-not-pinned' | 'short-sha' | 'not-pinned' | 'no-version-comment';

export interface PinFinding {
  readonly line: number;
  /** The value of `uses:` without quotes or comment, like `actions/setup-node@v4`. */
  readonly uses: string;
  readonly problem: PinProblem;
  readonly severity: 'error' | 'warning';
}

export function findUnpinnedActions(workflowYaml: string): readonly PinFinding[] {
  return todo('3.4', 'findUnpinnedActions', workflowYaml);
}
