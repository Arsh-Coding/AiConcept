/** Reference solution for lab 2.3, exercise 1. */

export interface Instruction {
  readonly line: number;
  readonly keyword: string;
  readonly args: string;
}

export interface Stage {
  readonly index: number;
  readonly name: string | undefined;
  readonly base: string;
  readonly from: Instruction;
  readonly instructions: readonly Instruction[];
}

export interface Dockerfile {
  readonly globalArgs: readonly Instruction[];
  readonly stages: readonly Stage[];
}

export interface Flag {
  readonly name: string;
  readonly value: string;
}

const KEYWORDS = new Set([
  'ADD',
  'ARG',
  'CMD',
  'COPY',
  'ENTRYPOINT',
  'ENV',
  'EXPOSE',
  'FROM',
  'HEALTHCHECK',
  'LABEL',
  'MAINTAINER',
  'ONBUILD',
  'RUN',
  'SHELL',
  'STOPSIGNAL',
  'USER',
  'VOLUME',
  'WORKDIR',
]);

// A backslash at the end of the line, optionally followed by spaces or tabs, continues it.
const CONTINUATION = /\\[ \t]*$/;
const FLAG = /^--([A-Za-z-]+)(?:=(\S*))?(?:\s+|$)/;

const isSkipped = (line: string): boolean => line.trim() === '' || line.trimStart().startsWith('#');

/** Splits the text into logical instructions: comments dropped, continuations joined. */
function readInstructions(text: string): Instruction[] {
  const lines = text.split('\n').map((line) => line.replace(/\r$/, ''));
  const instructions: Instruction[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const first = lines[i] ?? '';
    if (isSkipped(first)) continue;
    const startLine = i + 1;
    let joined = first.trimStart();
    while (CONTINUATION.test(joined)) {
      joined = joined.replace(CONTINUATION, '');
      // Comment and blank lines inside a continuation are skipped; they don't end it.
      do {
        i += 1;
      } while (i < lines.length && isSkipped(lines[i] ?? ''));
      if (i >= lines.length) break;
      joined += lines[i] ?? '';
    }
    const match = /^(\S+)\s*([\s\S]*)$/.exec(joined);
    const word = match?.[1] ?? '';
    const keyword = word.toUpperCase();
    if (!KEYWORDS.has(keyword))
      throw new Error(`Unknown instruction ${JSON.stringify(word)} on line ${startLine}`);
    instructions.push({ line: startLine, keyword, args: (match?.[2] ?? '').trim() });
  }
  return instructions;
}

export function splitFlags(args: string): { readonly flags: readonly Flag[]; readonly rest: string } {
  const flags: Flag[] = [];
  let rest = args.trim();
  let match = FLAG.exec(rest);
  while (match !== null) {
    flags.push({ name: match[1] ?? '', value: match[2] ?? '' });
    rest = rest.slice(match[0].length);
    match = FLAG.exec(rest);
  }
  return { flags, rest };
}

const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === 'string');

export function execForm(args: string): readonly string[] | undefined {
  if (!args.trimStart().startsWith('[')) return undefined;
  try {
    const parsed: unknown = JSON.parse(args);
    return isStringArray(parsed) ? parsed : undefined;
  } catch {
    return undefined; // not valid JSON (single quotes, a missing bracket): Docker runs it in a shell
  }
}

interface StageBuilder {
  readonly index: number;
  readonly name: string | undefined;
  readonly base: string;
  readonly from: Instruction;
  readonly instructions: Instruction[];
}

export function parseDockerfile(text: string): Dockerfile {
  const globalArgs: Instruction[] = [];
  const stages: StageBuilder[] = [];

  for (const instruction of readInstructions(text)) {
    if (instruction.keyword === 'FROM') {
      const [base = '', as, name] = splitFlags(instruction.args).rest.split(/\s+/); // drops --platform
      stages.push({
        index: stages.length,
        name: as?.toUpperCase() === 'AS' && name !== undefined ? name.toLowerCase() : undefined,
        base,
        from: instruction,
        instructions: [],
      });
      continue;
    }
    const current = stages[stages.length - 1];
    if (current !== undefined) current.instructions.push(instruction);
    else if (instruction.keyword === 'ARG') globalArgs.push(instruction);
    else throw new Error(`Only ARG may come before the first FROM (line ${instruction.line})`);
  }
  return { globalArgs, stages };
}
