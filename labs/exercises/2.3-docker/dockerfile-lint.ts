/**
 * Exercise 2 (checkpoint 2.3): lint a Dockerfile for the problems a reviewer looks for.
 *
 * Most image problems are visible in the Dockerfile before anything is built: a moving base tag,
 * a container that runs as root, a CMD that never receives SIGTERM, a cache order that reinstalls
 * every dependency on each commit, a secret baked into a layer. This is a small version of what
 * hadolint or `docker build --check` do.
 *
 * TODO: implement `lintDockerfile(text)` with your `parseDockerfile`, `splitFlags` and
 * `execForm` from ./dockerfile.ts. Return findings sorted by line, then by rule id. "Final stage"
 * means the last stage, the one that becomes the image.
 *
 * | Rule                  | Severity                | Reported when                                                     |
 * | --------------------- | ----------------------- | ----------------------------------------------------------------- |
 * | `base-not-pinned`     | warning, or info        | A FROM image has no tag or the tag `latest` (warning), or a tag    |
 * |                       |                         | without a digest (info). No finding with `@sha256:...`.            |
 * | `runs-as-root`        | error                   | The final stage's user is root (see below).                        |
 * | `shell-form-cmd`      | warning                 | A CMD or ENTRYPOINT in the final stage isn't exec form.            |
 * | `copy-before-install` | warning                 | A COPY/ADD of the whole context (a source `.` or `./`, no `--from`) |
 * |                       |                         | comes before an npm install (`npm ci`, `npm install`, `npm i`)     |
 * |                       |                         | in the same stage. Reported on the COPY line.                     |
 * | `npm-install-not-ci`  | warning                 | A RUN uses `npm install` or `npm i` instead of `npm ci`.           |
 * | `dev-deps-in-final`   | warning                 | A RUN in the final stage installs with npm without `--omit=dev`    |
 * |                       |                         | (or `--omit dev`), unless NODE_ENV=production is set by an earlier |
 * |                       |                         | ENV in that stage or inline (`RUN NODE_ENV=production npm ci`).    |
 * | `secret-in-build-arg` | error                   | An ARG or ENV defines a name that is, or ends in `_`, SECRET,      |
 * |                       |                         | PASSWORD, TOKEN or KEY (any case). One finding per instruction.    |
 * | `add-remote-url`      | warning                 | ADD has an http:// or https:// source and no `--checksum` flag.    |
 *
 * Details:
 * - `base-not-pinned` skips `scratch` and FROM lines that name an earlier stage. It replaces
 *   `$NAME` and `${NAME}` with the defaults of global ARGs (`ARG NODE_VERSION=24` before the first
 *   FROM) and skips the line if a variable has no default. The tag is what follows the last `:`
 *   after the last `/`, so `localhost:5000/app` has no tag.
 * - `runs-as-root`: the user is set by the final stage's last USER. With no USER in the final
 *   stage, it's inherited from the stage it starts FROM, if that is an earlier stage; otherwise
 *   it's root. `root`, `0`, `root:<group>` and `0:<group>` are root. Report on the line of that
 *   last USER if the final stage has one, otherwise on the final stage's FROM line.
 * - ENV has two forms: `ENV A=1 B="two words"` and the legacy `ENV NAME value with spaces`.
 * - HEALTHCHECK's own CMD isn't a CMD instruction.
 *
 * Docs: https://docs.docker.com/build/building/best-practices/,
 *       https://docs.docker.com/reference/build-checks/
 */
import { todo } from '../../todo.ts';

export type RuleId =
  | 'base-not-pinned'
  | 'runs-as-root'
  | 'shell-form-cmd'
  | 'copy-before-install'
  | 'npm-install-not-ci'
  | 'dev-deps-in-final'
  | 'secret-in-build-arg'
  | 'add-remote-url';

export type Severity = 'error' | 'warning' | 'info';

export interface Finding {
  readonly rule: RuleId;
  readonly line: number;
  readonly severity: Severity;
}

export function lintDockerfile(text: string): Finding[] {
  return todo('2.3', 'lintDockerfile', text);
}
