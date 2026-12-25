/** Reference solution for lab 2.3, exercise 2. */
import { execForm, parseDockerfile, splitFlags, type Instruction, type Stage } from './dockerfile.ts';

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

const NPM_INSTALL = /\bnpm\s+(?:ci|install|i)\b/;
const NPM_INSTALL_NOT_CI = /\bnpm\s+(?:install|i)\b/;
const OMIT_DEV = /--omit[= ]dev\b/;
const NODE_ENV_PRODUCTION = /\bNODE_ENV[= ]["']?production\b/;
const SECRET_NAME = /(?:^|_)(?:SECRET|PASSWORD|TOKEN|KEY)$/i;
const VARIABLE = /\$(?:\{(\w+)\}|(\w+))/g;

/** Names an ARG or ENV instruction defines: `A=1 B=2`, or the legacy `ENV NAME value`. */
function definedNames(instruction: Instruction): string[] {
  const tokens = instruction.args.split(/\s+/).filter((token) => token !== '');
  const first = tokens[0];
  if (first === undefined) return [];
  if (instruction.keyword === 'ENV' && !first.includes('=')) return [first];
  return tokens.flatMap((token) => /^([A-Za-z_]\w*)(?:=|$)/.exec(token)?.[1] ?? []);
}

/** Global ARG defaults, for `${NAME}` in FROM lines. */
function globalDefaults(args: readonly Instruction[]): Map<string, string> {
  const defaults = new Map<string, string>();
  for (const arg of args) {
    for (const token of arg.args.split(/\s+/)) {
      const match = /^(\w+)=(.*)$/.exec(token);
      if (match?.[1] !== undefined) defaults.set(match[1], (match[2] ?? '').replace(/^["']|["']$/g, ''));
    }
  }
  return defaults;
}

/** The severity for an image reference, or undefined when it's pinned by digest. */
function pinning(image: string): Severity | undefined {
  if (image.includes('@')) return undefined;
  const lastSlash = image.lastIndexOf('/');
  const lastColon = image.lastIndexOf(':');
  // A colon before the last slash is a registry port (localhost:5000/app), not a tag.
  const tag = lastColon > lastSlash ? image.slice(lastColon + 1) : undefined;
  return tag === undefined || tag === 'latest' ? 'warning' : 'info';
}

const isRoot = (user: string): boolean => /^(?:root|0)(?::.*)?$/.test(user.trim());

/** Sources of a COPY or ADD: every argument but the destination. */
function sources(instruction: Instruction): string[] {
  const { rest } = splitFlags(instruction.args);
  const parts = execForm(rest) ?? rest.split(/\s+/).filter((part) => part !== '');
  return parts.slice(0, -1);
}

const hasFlag = (instruction: Instruction, name: string): boolean =>
  splitFlags(instruction.args).flags.some((flag) => flag.name === name);

export function lintDockerfile(text: string): Finding[] {
  const parsed = parseDockerfile(text);
  const findings: Finding[] = [];
  const report = (rule: RuleId, line: number, severity: Severity): void => {
    findings.push({ rule, line, severity });
  };
  const stageNames = new Set<string>();
  const defaults = globalDefaults(parsed.globalArgs);

  for (const arg of parsed.globalArgs) {
    if (definedNames(arg).some((name) => SECRET_NAME.test(name)))
      report('secret-in-build-arg', arg.line, 'error');
  }

  for (const stage of parsed.stages) {
    // base-not-pinned: earlier stages and scratch aren't images to pin. A variable without a
    // default could be anything at build time, so there's nothing to judge.
    const variables = [...stage.base.matchAll(VARIABLE)].map((match) => match[1] ?? match[2] ?? '');
    if (
      !stageNames.has(stage.base.toLowerCase()) &&
      stage.base !== 'scratch' &&
      variables.every((name) => defaults.has(name))
    ) {
      const image = stage.base.replace(
        VARIABLE,
        (_match, braced: string | undefined, bare: string | undefined) => {
          return defaults.get(braced ?? bare ?? '') ?? '';
        },
      );
      const severity = pinning(image);
      if (severity !== undefined) report('base-not-pinned', stage.from.line, severity);
    }
    if (stage.name !== undefined) stageNames.add(stage.name);

    let wholeContextCopy: Instruction | undefined;
    for (const instruction of stage.instructions) {
      const { keyword, args, line } = instruction;
      if ((keyword === 'COPY' || keyword === 'ADD') && !hasFlag(instruction, 'from')) {
        if (sources(instruction).some((source) => source === '.' || source === './'))
          wholeContextCopy ??= instruction;
      }
      if (keyword === 'RUN' && NPM_INSTALL.test(args) && wholeContextCopy !== undefined) {
        // Any change to any file invalidates this copy, so npm reinstalls on every commit.
        report('copy-before-install', wholeContextCopy.line, 'warning');
        wholeContextCopy = undefined;
      }
      if (keyword === 'RUN' && NPM_INSTALL_NOT_CI.test(args)) report('npm-install-not-ci', line, 'warning');
      if (
        (keyword === 'ARG' || keyword === 'ENV') &&
        definedNames(instruction).some((name) => SECRET_NAME.test(name))
      ) {
        // Build args and ENV values end up in the image config and history, readable by anyone
        // who can pull the image. Secrets belong in RUN --mount=type=secret.
        report('secret-in-build-arg', line, 'error');
      }
      if (keyword === 'ADD' && !hasFlag(instruction, 'checksum')) {
        if (sources(instruction).some((source) => /^https?:\/\//.test(source)))
          report('add-remote-url', line, 'warning');
      }
    }
  }

  const final = parsed.stages[parsed.stages.length - 1];
  if (final !== undefined) lintFinalStage(final, parsed.stages, report);

  return findings.sort((a, b) => a.line - b.line || a.rule.localeCompare(b.rule));
}

function lintFinalStage(
  final: Stage,
  stages: readonly Stage[],
  report: (rule: RuleId, line: number, severity: Severity) => void,
): void {
  // runs-as-root: the last USER wins; without one, the user comes from the parent stage, and an
  // image's default user is root unless something set another one.
  const lastUser = final.instructions.filter((instruction) => instruction.keyword === 'USER').at(-1);
  const user = lastUser?.args ?? inheritedUser(final, stages);
  if (user === undefined || isRoot(user)) report('runs-as-root', lastUser?.line ?? final.from.line, 'error');

  let productionEnv = false;
  for (const instruction of final.instructions) {
    const { keyword, args, line } = instruction;
    if (keyword === 'ENV' && NODE_ENV_PRODUCTION.test(args)) productionEnv = true;
    if ((keyword === 'CMD' || keyword === 'ENTRYPOINT') && execForm(args) === undefined) {
      // Shell form runs `/bin/sh -c "..."`: the shell is PID 1 and SIGTERM may never reach Node.
      report('shell-form-cmd', line, 'warning');
    }
    if (keyword === 'RUN' && NPM_INSTALL.test(args) && !OMIT_DEV.test(args)) {
      if (!productionEnv && !NODE_ENV_PRODUCTION.test(args)) report('dev-deps-in-final', line, 'warning');
    }
  }
}

/** The user a stage inherits from the earlier stage it starts FROM, or undefined (root). */
function inheritedUser(stage: Stage, stages: readonly Stage[]): string | undefined {
  const parent = stages.find(
    (candidate) =>
      candidate.index < stage.index &&
      candidate.name !== undefined &&
      candidate.name === stage.base.toLowerCase(),
  );
  if (parent === undefined) return undefined;
  const lastUser = parent.instructions.filter((instruction) => instruction.keyword === 'USER').at(-1);
  return lastUser?.args ?? inheritedUser(parent, stages);
}
