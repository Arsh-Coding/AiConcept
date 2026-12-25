import { describe, expect, it } from 'vitest';
import { planRebuild, type RebuildInput } from '#impl/2.3-docker/layer-cache.ts';

/** Joins lines with LF; the comments show each line's number. */
const dockerfile = (...lines: string[]): string => lines.join('\n');

const SAAS = dockerfile(
  '# syntax=docker/dockerfile:1', // 1
  'FROM node:24-bookworm-slim AS base', // 2
  'WORKDIR /app', // 3
  '', // 4
  'FROM base AS deps', // 5
  'COPY package.json package-lock.json ./', // 6
  'RUN --mount=type=cache,target=/root/.npm npm ci --omit=dev', // 7
  '', // 8
  'FROM base AS test', // 9
  'COPY package.json package-lock.json ./', // 10
  'RUN npm ci', // 11
  'COPY . .', // 12
  'RUN npm test', // 13
  '', // 14
  'FROM base AS runtime', // 15
  'ENV NODE_ENV=production', // 16
  'COPY --from=deps /app/node_modules ./node_modules', // 17
  'COPY package.json ./', // 18
  'COPY src ./src', // 19
  'USER node', // 20
  'ARG GIT_SHA', // 21
  'ENV GIT_SHA=${GIT_SHA}', // 22
  'CMD ["node", "src/main.ts"]', // 23
);

const DOCKERIGNORE = ['.git', 'node_modules', '.env', 'coverage', '**/*.md'];

const plan = (overrides: Partial<RebuildInput> = {}) =>
  planRebuild({ dockerfile: SAAS, dockerignore: DOCKERIGNORE, changedFiles: [], ...overrides });

const range = (from: number, to: number): number[] =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);

describe('3. planRebuild: one stage at a time', () => {
  it('rebuilds nothing when nothing changed, and skips stages the target does not use', () => {
    expect(plan()).toEqual({ stages: ['base', 'deps', 'runtime'], rebuild: [] });
  });

  it('rebuilds from the first COPY that sees a changed file, to the end of the stage', () => {
    expect(plan({ changedFiles: ['src/app.ts'] })).toEqual({
      stages: ['base', 'deps', 'runtime'],
      rebuild: range(19, 23),
    });
  });

  it('never lets files excluded by .dockerignore invalidate a step', () => {
    const ignoredOnly = ['README.md', 'docs/notes.md', '.git/HEAD', 'node_modules/x/index.js', '.env'];
    expect(plan({ target: 'test', changedFiles: ignoredOnly })).toEqual({
      stages: ['base', 'test'],
      rebuild: [],
    });
    expect(plan({ target: 'test', changedFiles: ['tests/app.test.ts'] }).rebuild).toEqual([12, 13]);
  });

  it('matches glob sources and directory sources', () => {
    const text = dockerfile(
      'FROM node:24-bookworm-slim', // 1
      'WORKDIR /app', // 2
      'COPY package*.json ./', // 3
      'RUN npm ci --omit=dev', // 4
      'COPY src ./src', // 5
    );
    const rebuild = (changedFiles: string[]) =>
      planRebuild({ dockerfile: text, dockerignore: [], changedFiles }).rebuild;
    expect(rebuild(['package.json'])).toEqual([3, 4, 5]);
    expect(rebuild(['src/db/migrate.ts'])).toEqual([5]);
    expect(rebuild(['scripts/seed.ts']), 'a file no COPY includes').toEqual([]);
  });
});

describe('3. planRebuild: across stages', () => {
  it('reinstalls dependencies when the lockfile changes, and rebuilds what copies them', () => {
    expect(plan({ changedFiles: ['package-lock.json'] })).toEqual({
      stages: ['base', 'deps', 'runtime'],
      rebuild: [6, 7, ...range(17, 23)],
    });
  });

  it('builds only the stages the target needs', () => {
    expect(plan({ target: 'test', changedFiles: ['package-lock.json'] })).toEqual({
      stages: ['base', 'test'],
      rebuild: range(10, 13),
    });
  });

  it('rebuilds every stage built on an updated base image', () => {
    expect(plan({ updatedImages: ['node:24-bookworm-slim'] })).toEqual({
      stages: ['base', 'deps', 'runtime'],
      rebuild: [3, 6, 7, ...range(16, 23)],
    });
  });

  it('follows COPY --from by stage index, and by external image', () => {
    const text = dockerfile(
      'FROM node:24-bookworm-slim', // 1
      'WORKDIR /app', // 2
      'COPY package.json package-lock.json ./', // 3
      'RUN npm ci --omit=dev', // 4
      'FROM node:24-bookworm-slim', // 5
      'COPY --from=0 /app/node_modules /app/node_modules', // 6
      'COPY --from=ghcr.io/example/tools:1.2 /usr/bin/tool /usr/local/bin/tool', // 7
      'COPY src /app/src', // 8
    );
    expect(planRebuild({ dockerfile: text, dockerignore: [], changedFiles: ['package-lock.json'] })).toEqual({
      stages: ['0', '1'],
      rebuild: [3, 4, 6, 7, 8],
    });
    expect(
      planRebuild({
        dockerfile: text,
        dockerignore: [],
        changedFiles: [],
        updatedImages: ['ghcr.io/example/tools:1.2'],
      }),
    ).toEqual({ stages: ['0', '1'], rebuild: [7, 8] });
  });

  it('rejects an unknown target', () => {
    expect(plan({ target: 'deps' }).stages, 'a known target works').toEqual(['base', 'deps']);
    expect(() => plan({ target: 'nope' })).toThrow();
  });
});

describe('3. planRebuild: build args', () => {
  it('misses at the first use of a changed arg, not at its ARG line', () => {
    expect(plan({ changedArgs: ['GIT_SHA'] }).rebuild).toEqual([22, 23]);
  });

  it('makes every RUN after the ARG miss, used or not', () => {
    const text = dockerfile(
      'FROM node:24-bookworm-slim', // 1
      'ARG GIT_SHA', // 2: declared too early
      'WORKDIR /app', // 3
      'COPY package.json package-lock.json ./', // 4
      'RUN npm ci --omit=dev', // 5
      'COPY src ./src', // 6
      'USER node', // 7
      'CMD ["node", "src/main.ts"]', // 8
    );
    const rebuild = (changedArgs: string[]) =>
      planRebuild({ dockerfile: text, dockerignore: [], changedFiles: [], changedArgs }).rebuild;
    expect(rebuild(['GIT_SHA'])).toEqual([5, 6, 7, 8]);
    expect(rebuild(['NOT_DECLARED']), 'an arg the stage never declares').toEqual([]);
  });

  it('rebuilds a stage whose FROM uses a changed global arg, and the stages built on it', () => {
    const text = dockerfile(
      'ARG NODE_VERSION=24', // 1
      'FROM node:${NODE_VERSION}-bookworm-slim AS base', // 2
      'WORKDIR /app', // 3
      'FROM base', // 4
      'COPY src ./src', // 5
    );
    expect(
      planRebuild({ dockerfile: text, dockerignore: [], changedFiles: [], changedArgs: ['NODE_VERSION'] }),
    ).toEqual({
      stages: ['base', '1'],
      rebuild: [3, 5],
    });
  });
});
