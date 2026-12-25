/** Reference solution for lab 2.3, exercise 3. */
import { isIgnored, sourceIncludes } from '../../exercises/2.3-docker/context-match.ts';
import { execForm, parseDockerfile, splitFlags, type Instruction, type Stage } from './dockerfile.ts';

export interface RebuildInput {
  readonly dockerfile: string;
  readonly dockerignore: readonly string[];
  readonly changedFiles: readonly string[];
  readonly changedArgs?: readonly string[];
  readonly updatedImages?: readonly string[];
  readonly target?: string;
}

export interface RebuildPlan {
  readonly stages: readonly string[];
  readonly rebuild: readonly number[];
}

const VARIABLE = /\$(?:\{(\w+)\}|(\w+))/g;

/** Names of the variables an argument string uses (`$NAME` or `${NAME}`). */
const usedVariables = (text: string): string[] =>
  [...text.matchAll(VARIABLE)].map((match) => match[1] ?? match[2] ?? '');

/** Names an `ARG A` / `ARG A=1 B=2` instruction declares. */
const declaredArgs = (instruction: Instruction): string[] =>
  instruction.args.split(/\s+/).flatMap((token) => /^(\w+)(?:=|$)/.exec(token)?.[1] ?? []);

export function planRebuild(input: RebuildInput): RebuildPlan {
  const { stages, globalArgs } = parseDockerfile(input.dockerfile);
  const changedArgs = new Set(input.changedArgs ?? []);
  const updatedImages = new Set(input.updatedImages ?? []);
  // Files the builder never sees can't change any cache key.
  const changedFiles = input.changedFiles.filter((file) => !isIgnored(file, input.dockerignore));
  const changedGlobals = new Set(globalArgs.flatMap(declaredArgs).filter((name) => changedArgs.has(name)));

  const byName = new Map<string, Stage>();
  for (const stage of stages) if (stage.name !== undefined) byName.set(stage.name, stage);
  /** The stage a FROM base or COPY --from value refers to, if it is a stage at all. */
  const stageRef = (ref: string, before: number): Stage | undefined => {
    const stage = /^\d+$/.test(ref) ? stages[Number(ref)] : byName.get(ref.toLowerCase());
    return stage !== undefined && stage.index < before ? stage : undefined;
  };
  const copyFrom = (instruction: Instruction): string | undefined =>
    instruction.keyword === 'COPY' || instruction.keyword === 'ADD'
      ? splitFlags(instruction.args).flags.find((flag) => flag.name === 'from')?.value
      : undefined;

  // Which stages the target needs: BuildKit walks the dependency graph and skips the rest.
  const target =
    input.target === undefined ? stages[stages.length - 1] : stageRef(input.target, Number.POSITIVE_INFINITY);
  if (target === undefined) throw new Error(`Unknown target ${JSON.stringify(input.target ?? '')}`);
  const needed = new Set<number>();
  const visit = (stage: Stage): void => {
    if (needed.has(stage.index)) return;
    needed.add(stage.index);
    const parent = stageRef(stage.base, stage.index);
    if (parent !== undefined) visit(parent);
    for (const instruction of stage.instructions) {
      const from = copyFrom(instruction);
      const source = from === undefined ? undefined : stageRef(from, stage.index);
      if (source !== undefined) visit(source);
    }
  };
  visit(target);

  const rebuiltStages = new Set<number>();
  const rebuild: number[] = [];

  /** Whether one instruction's cache key changed, given the args its stage declared so far. */
  const missesCache = (
    instruction: Instruction,
    stageIndex: number,
    declared: ReadonlySet<string>,
  ): boolean => {
    const changedDeclared = [...declared].filter((name) => changedArgs.has(name));
    if (changedDeclared.length > 0) {
      // RUN gets every declared build arg as an environment variable, used or not.
      if (instruction.keyword === 'RUN') return true;
      if (usedVariables(instruction.args).some((name) => changedDeclared.includes(name))) return true;
    }
    if (instruction.keyword !== 'COPY' && instruction.keyword !== 'ADD') return false;
    const from = copyFrom(instruction);
    if (from !== undefined) {
      const source = stageRef(from, stageIndex);
      return source !== undefined ? rebuiltStages.has(source.index) : updatedImages.has(from);
    }
    // From the build context: the checksum of the copied files is the cache key.
    const { rest } = splitFlags(instruction.args);
    const parts = execForm(rest) ?? rest.split(/\s+/).filter((part) => part !== '');
    const sources = parts.slice(0, -1).filter((source) => !/^https?:\/\//.test(source));
    return sources.some((source) => changedFiles.some((file) => sourceIncludes(source, file)));
  };

  for (const stage of stages.filter((candidate) => needed.has(candidate.index))) {
    const parent = stageRef(stage.base, stage.index);
    const wholeStage =
      (parent !== undefined && rebuiltStages.has(parent.index)) ||
      updatedImages.has(stage.base) ||
      usedVariables(stage.base).some((name) => changedGlobals.has(name));

    let firstMiss = wholeStage ? 0 : -1;
    const declared = new Set<string>();
    for (let i = 0; !wholeStage && i < stage.instructions.length; i += 1) {
      const instruction = stage.instructions[i];
      if (instruction === undefined) continue;
      if (instruction.keyword === 'ARG') {
        for (const name of declaredArgs(instruction)) declared.add(name);
        continue;
      }
      if (missesCache(instruction, stage.index, declared)) {
        firstMiss = i;
        break;
      }
    }

    if (firstMiss !== -1) {
      rebuiltStages.add(stage.index);
      // A miss invalidates every later step: each one runs on top of the previous result.
      for (const instruction of stage.instructions.slice(firstMiss)) rebuild.push(instruction.line);
    }
  }

  return {
    stages: stages
      .filter((stage) => needed.has(stage.index))
      .map((stage) => stage.name ?? String(stage.index)),
    rebuild: rebuild.sort((a, b) => a - b),
  };
}
