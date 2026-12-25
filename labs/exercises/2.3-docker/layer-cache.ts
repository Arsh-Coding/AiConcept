/**
 * Exercise 3 (checkpoint 2.3): predict which build steps miss the cache after a change.
 *
 * BuildKit reuses a step's cached result when the step's cache key is unchanged. Once one step
 * misses, every later step in that stage runs again, because each one builds on the previous
 * result. That's why the order of a Dockerfile decides whether a one-line code change rebuilds in
 * 5 seconds or reinstalls every npm package for 2 minutes. Interviewers ask about this model.
 *
 * TODO: implement `planRebuild(input)` with your `parseDockerfile`, `splitFlags` and `execForm`
 * from ./dockerfile.ts and the provided `isIgnored` and `sourceIncludes` from
 * ./context-match.ts. The model, based on Docker's cache invalidation rules:
 * - Which stages are built: the target (a stage name or index; default the last stage) and,
 *   recursively, every stage it uses through `FROM <stage>` or `COPY --from=<stage name or
 *   index>`. Other stages aren't built at all. Throw an Error for an unknown target.
 * - A whole stage rebuilds (every instruction after its FROM) when it starts FROM a stage that
 *   has a rebuilt instruction, when its base image is in `updatedImages`, or when its FROM line
 *   uses (`$NAME` or `${NAME}`) a global ARG listed in `changedArgs`.
 * - Otherwise, walk its instructions. The first one whose cache key changed misses, and so does
 *   every later instruction in the stage:
 *   - COPY or ADD from the build context misses if a changed file that `.dockerignore` doesn't
 *     exclude is included by one of its sources (every argument but the last; ignore URL
 *     sources).
 *   - `COPY --from=<stage>` misses if that stage has a rebuilt instruction. (BuildKit actually
 *     compares the copied files, so an identical rebuild can still hit; assume it doesn't.)
 *     `COPY --from=<image>` misses if the image is in `updatedImages`.
 *   - A build arg in `changedArgs` that an `ARG NAME` (or `ARG NAME=default`) earlier in this
 *     stage declared makes the next RUN miss (RUN sees every declared arg as an environment
 *     variable), and also any other instruction that uses `$NAME` or `${NAME}`. The ARG line
 *     itself doesn't miss, and an arg the stage never declares has no effect on it.
 *   - Nothing else changes a key here: the Dockerfile text is the same as in the cached build.
 * - Return the built stages in Dockerfile order (their name, or their index as a string if
 *   unnamed) and the line numbers of every instruction that misses, ascending. FROM lines are
 *   never listed.
 *
 * Docs: https://docs.docker.com/build/cache/invalidation/,
 *       https://docs.docker.com/build/building/multi-stage/,
 *       https://docs.docker.com/reference/dockerfile/#impact-on-build-caching
 */
import { todo } from '../../todo.ts';

export interface RebuildInput {
  readonly dockerfile: string;
  /** The lines of .dockerignore. */
  readonly dockerignore: readonly string[];
  /** Build-context files that changed since the cached build, relative to the context root. */
  readonly changedFiles: readonly string[];
  /** Build args whose values changed (`--build-arg GIT_SHA=...`). */
  readonly changedArgs?: readonly string[];
  /** Base images with new content behind the same reference (after `docker build --pull`). */
  readonly updatedImages?: readonly string[];
  /** The stage to build, by name or index. Default: the last stage. */
  readonly target?: string;
}

export interface RebuildPlan {
  /** Stages built for the target, in Dockerfile order: names, or indexes as strings. */
  readonly stages: readonly string[];
  /** Line numbers of the instructions that miss the cache, ascending. */
  readonly rebuild: readonly number[];
}

export function planRebuild(input: RebuildInput): RebuildPlan {
  return todo('2.3', 'planRebuild', input);
}
