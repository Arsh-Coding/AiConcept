/**
 * Exercise 1 (checkpoint 2.3): parse a Dockerfile the way BuildKit reads it.
 *
 * Exercises 2 and 3 build on this parser (a linter and a cache predictor), and both are only as
 * good as its handling of the format's details: continuation lines, comments that may sit inside
 * them, case-insensitive keywords, and stages.
 *
 * TODO: implement `parseDockerfile(text)`:
 * - Lines may end with LF or CRLF.
 * - A line whose first non-whitespace character is `#` is a comment, even inside a continuation.
 *   That includes parser directives such as `# syntax=docker/dockerfile:1`, which you can treat as
 *   comments. A `#` anywhere else is part of the arguments (`RUN echo "#1"`).
 * - Blank lines are ignored, also inside a continuation.
 * - A line ending in a backslash (optionally followed by spaces or tabs) continues on the next
 *   non-comment, non-blank line: remove the backslash, the whitespace after it and the line break,
 *   and append the next line as it is. Trim the joined arguments at the end.
 * - The first word is the keyword, case-insensitive: return it upper-cased. Throw an Error that
 *   mentions the line number for a keyword that isn't one of the Dockerfile instructions (ADD,
 *   ARG, CMD, COPY, ENTRYPOINT, ENV, EXPOSE, FROM, HEALTHCHECK, LABEL, MAINTAINER, ONBUILD, RUN,
 *   SHELL, STOPSIGNAL, USER, VOLUME, WORKDIR).
 * - `line` is the 1-based line where the instruction starts.
 * - Only ARG may come before the first FROM (global args, usable in FROM lines). Throw for anything
 *   else before it.
 * - `FROM [--platform=<p>] <base> [AS <name>]` starts a stage; `AS` is case-insensitive and stage
 *   names are stored lower-cased (BuildKit treats them case-insensitively).
 *
 * Also implement two helpers the next exercises need:
 * - `splitFlags(args)`: the leading `--name=value` (or bare `--name`) flags of COPY, ADD, RUN or
 *   FROM arguments, in order, and the rest. `--mount=type=cache,target=/root/.npm npm ci` gives
 *   `[{ name: 'mount', value: 'type=cache,target=/root/.npm' }]` and `npm ci`.
 * - `execForm(args)`: the array if the arguments are a JSON array of strings (exec form, as in
 *   `CMD ["node", "src/main.ts"]`), otherwise undefined. Only double quotes are JSON, so
 *   `['node']` is NOT exec form.
 *
 * Docs: https://docs.docker.com/reference/dockerfile/#format,
 *       https://docs.docker.com/reference/dockerfile/#shell-and-exec-form
 */
import { todo } from '../../todo.ts';

export interface Instruction {
  /** 1-based line where the instruction starts. */
  readonly line: number;
  /** Upper-case keyword: FROM, RUN, COPY, ... */
  readonly keyword: string;
  /** Everything after the keyword, continuation lines joined, trimmed. */
  readonly args: string;
}

export interface Stage {
  /** Position among the stages, from 0. */
  readonly index: number;
  /** The `AS` name, lower-cased, if any. */
  readonly name: string | undefined;
  /** What the stage starts from: an image reference or an earlier stage's name, as written. */
  readonly base: string;
  /** The FROM instruction itself. */
  readonly from: Instruction;
  /** The instructions after FROM, up to the next FROM. */
  readonly instructions: readonly Instruction[];
}

export interface Dockerfile {
  /** ARG instructions before the first FROM. */
  readonly globalArgs: readonly Instruction[];
  readonly stages: readonly Stage[];
}

export interface Flag {
  readonly name: string;
  /** The text after `=`, or '' for a bare flag such as `--link`. */
  readonly value: string;
}

export function parseDockerfile(text: string): Dockerfile {
  return todo('2.3', 'parseDockerfile', text);
}

export function splitFlags(args: string): { readonly flags: readonly Flag[]; readonly rest: string } {
  return todo('2.3', 'splitFlags', args);
}

export function execForm(args: string): readonly string[] | undefined {
  return todo('2.3', 'execForm', args);
}
