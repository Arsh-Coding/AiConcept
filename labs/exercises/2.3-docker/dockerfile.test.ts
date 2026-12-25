import { describe, expect, it } from 'vitest';
import { execForm, parseDockerfile, splitFlags } from '#impl/2.3-docker/dockerfile.ts';

/** Joins lines with LF. Write a literal backslash as '\\'. */
const dockerfile = (...lines: string[]): string => lines.join('\n');

describe('1. parseDockerfile', () => {
  it('reads keywords case-insensitively, with trimmed arguments and line numbers', () => {
    const parsed = parseDockerfile(
      dockerfile('FROM node:24-bookworm-slim', '', 'workdir /app', 'Run   npm ci  '),
    );
    expect(parsed.globalArgs).toEqual([]);
    expect(parsed.stages).toEqual([
      {
        index: 0,
        name: undefined,
        base: 'node:24-bookworm-slim',
        from: { line: 1, keyword: 'FROM', args: 'node:24-bookworm-slim' },
        instructions: [
          { line: 3, keyword: 'WORKDIR', args: '/app' },
          { line: 4, keyword: 'RUN', args: 'npm ci' },
        ],
      },
    ]);
  });

  it('skips comments, including indented ones and parser directives, but keeps # inside arguments', () => {
    const parsed = parseDockerfile(
      dockerfile(
        '# syntax=docker/dockerfile:1',
        'FROM alpine',
        '  # an indented comment',
        'RUN echo "#1 is not a comment"',
      ),
    );
    expect(parsed.stages[0]?.from.line).toBe(2);
    expect(parsed.stages[0]?.instructions).toEqual([
      { line: 4, keyword: 'RUN', args: 'echo "#1 is not a comment"' },
    ]);
  });

  it('joins continuation lines, keeping the text around them as it is', () => {
    const parsed = parseDockerfile(
      dockerfile('FROM alpine', 'RUN apk add --no-cache \\', '    curl \\', '    git'),
    );
    expect(parsed.stages[0]?.instructions).toEqual([
      { line: 2, keyword: 'RUN', args: 'apk add --no-cache ' + '    curl ' + '    git' },
    ]);
  });

  it('skips comments and blank lines inside a continuation, and allows spaces after the backslash', () => {
    const parsed = parseDockerfile(
      dockerfile(
        'FROM alpine',
        'RUN echo one \\  ',
        '# a comment in the middle',
        '',
        '  two',
        'RUN echo last \\',
      ),
    );
    expect(parsed.stages[0]?.instructions).toEqual([
      { line: 2, keyword: 'RUN', args: 'echo one ' + '  two' },
      { line: 6, keyword: 'RUN', args: 'echo last' },
    ]);
  });

  it('handles CRLF line endings', () => {
    const parsed = parseDockerfile('FROM alpine\r\nRUN echo hi \\\r\n  there\r\n');
    expect(parsed.stages[0]?.instructions).toEqual([
      { line: 2, keyword: 'RUN', args: 'echo hi ' + '  there' },
    ]);
  });

  it('groups instructions into stages, with lower-cased names and global args', () => {
    const parsed = parseDockerfile(
      dockerfile(
        'ARG NODE_VERSION=24',
        'FROM node:${NODE_VERSION}-slim AS Deps',
        'COPY package.json ./',
        'FROM --platform=linux/arm64 deps as runtime',
        'CMD ["node", "src/main.ts"]',
        'FROM scratch',
      ),
    );
    expect(parsed.globalArgs).toEqual([{ line: 1, keyword: 'ARG', args: 'NODE_VERSION=24' }]);
    expect(parsed.stages.map(({ index, name, base }) => ({ index, name, base }))).toEqual([
      { index: 0, name: 'deps', base: 'node:${NODE_VERSION}-slim' },
      { index: 1, name: 'runtime', base: 'deps' },
      { index: 2, name: undefined, base: 'scratch' },
    ]);
    expect(parsed.stages[1]?.from).toEqual({
      line: 4,
      keyword: 'FROM',
      args: '--platform=linux/arm64 deps as runtime',
    });
    expect(parsed.stages[1]?.instructions).toEqual([
      { line: 5, keyword: 'CMD', args: '["node", "src/main.ts"]' },
    ]);
    expect(parsed.stages[2]?.instructions).toEqual([]);
  });

  it('rejects an unknown instruction, naming the line', () => {
    expect(
      parseDockerfile(dockerfile('FROM alpine', 'RUN npm ci')).stages,
      'valid input parses',
    ).toHaveLength(1);
    expect(() => parseDockerfile(dockerfile('FROM alpine', 'RUNN npm ci'))).toThrow(/line 2/);
  });

  it('rejects instructions before the first FROM, except ARG', () => {
    expect(
      parseDockerfile(dockerfile('ARG A=1', 'FROM alpine')).globalArgs,
      'ARG first is fine',
    ).toHaveLength(1);
    expect(() => parseDockerfile(dockerfile('RUN echo hi', 'FROM alpine'))).toThrow();
  });
});

describe('1. splitFlags and execForm', () => {
  it('reads the leading flags in order and returns the rest', () => {
    expect(splitFlags('--from=deps --chown=node:node /app/node_modules ./node_modules')).toEqual({
      flags: [
        { name: 'from', value: 'deps' },
        { name: 'chown', value: 'node:node' },
      ],
      rest: '/app/node_modules ./node_modules',
    });
    expect(
      splitFlags(
        '--mount=type=secret,id=npmrc,target=/root/.npmrc --mount=type=cache,target=/root/.npm npm ci',
      ),
    ).toEqual({
      flags: [
        { name: 'mount', value: 'type=secret,id=npmrc,target=/root/.npmrc' },
        { name: 'mount', value: 'type=cache,target=/root/.npm' },
      ],
      rest: 'npm ci',
    });
    expect(splitFlags('--link src ./src')).toEqual({
      flags: [{ name: 'link', value: '' }],
      rest: 'src ./src',
    });
  });

  it('only treats flags at the start as flags', () => {
    expect(splitFlags('npm ci --omit=dev')).toEqual({ flags: [], rest: 'npm ci --omit=dev' });
  });

  it.each([
    ['["node", "src/main.ts"]', ['node', 'src/main.ts']],
    ['[ "npm" , "start" ]', ['npm', 'start']],
    ['node src/main.ts', undefined],
    ["['node', 'src/main.ts']", undefined],
    ['["node", 1]', undefined],
    ['["node",', undefined],
    ['{"cmd": "node"}', undefined],
  ])('execForm(%s)', (args, expected) => {
    expect(execForm(args)).toEqual(expected);
  });
});
