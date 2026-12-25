import { describe, expect, it } from 'vitest';
import { lintDockerfile, type Finding, type RuleId } from '#impl/2.3-docker/dockerfile-lint.ts';

/** Joins lines with LF. */
const dockerfile = (...lines: string[]): string => lines.join('\n');

const DIGEST = `sha256:${'0123456789abcdef'.repeat(4)}`;
const PINNED = `node:24-bookworm-slim@${DIGEST}`;

/** Findings of one rule only, so each test is about one rule. */
const only = (rule: RuleId, text: string): Finding[] =>
  lintDockerfile(text).filter((finding) => finding.rule === rule);

const GOOD = dockerfile(
  '# syntax=docker/dockerfile:1',
  `FROM ${PINNED} AS deps`,
  'WORKDIR /app',
  'COPY package.json package-lock.json ./',
  'RUN --mount=type=cache,target=/root/.npm npm ci --omit=dev',
  '',
  `FROM ${PINNED} AS runtime`,
  'ENV NODE_ENV=production',
  'WORKDIR /app',
  'COPY --from=deps /app/node_modules ./node_modules',
  'COPY src ./src',
  'COPY package.json ./',
  'USER node',
  'EXPOSE 3000',
  'HEALTHCHECK --interval=10s --timeout=3s CMD node -e "fetch(\'http://127.0.0.1:3000/healthz\').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"',
  'CMD ["node", "src/main.ts"]',
);

describe('2. lintDockerfile', () => {
  it('finds nothing in a production-ready Dockerfile', () => {
    expect(lintDockerfile(GOOD)).toEqual([]);
  });

  it('reports every rule in a bad Dockerfile, sorted by line and rule', () => {
    const bad = dockerfile(
      'FROM node',
      'ARG NPM_TOKEN',
      'ENV STRIPE_SECRET_KEY=sk_test_123 LOG_LEVEL=info',
      'WORKDIR /app',
      'COPY . .',
      'RUN npm install',
      'ADD https://example.com/tool.tar.gz /opt/',
      'CMD npm start',
    );
    expect(lintDockerfile(bad)).toEqual([
      { rule: 'base-not-pinned', line: 1, severity: 'warning' },
      { rule: 'runs-as-root', line: 1, severity: 'error' },
      { rule: 'secret-in-build-arg', line: 2, severity: 'error' },
      { rule: 'secret-in-build-arg', line: 3, severity: 'error' },
      { rule: 'copy-before-install', line: 5, severity: 'warning' },
      { rule: 'dev-deps-in-final', line: 6, severity: 'warning' },
      { rule: 'npm-install-not-ci', line: 6, severity: 'warning' },
      { rule: 'add-remote-url', line: 7, severity: 'warning' },
      { rule: 'shell-form-cmd', line: 8, severity: 'warning' },
    ]);
  });
});

describe('2. lintDockerfile: base-not-pinned', () => {
  it.each([
    ['FROM node', 'warning'],
    ['FROM node:latest', 'warning'],
    ['FROM node:24-bookworm-slim', 'info'],
    [`FROM node:24-bookworm-slim@${DIGEST}`, undefined],
    [`FROM node@${DIGEST}`, undefined],
    ['FROM localhost:5000/team/app', 'warning'],
    ['FROM registry.example.com:5000/team/app:1.4', 'info'],
    ['FROM --platform=$BUILDPLATFORM node:24-alpine AS build', 'info'],
    ['FROM scratch', undefined],
  ])('%s', (from, severity) => {
    const expected = severity === undefined ? [] : [{ rule: 'base-not-pinned', line: 1, severity }];
    expect(only('base-not-pinned', dockerfile(from, 'USER node'))).toEqual(expected);
  });

  it('skips FROM lines that name an earlier stage', () => {
    expect(
      only('base-not-pinned', dockerfile(`FROM ${PINNED} AS base`, 'FROM base AS runtime', 'USER node')),
    ).toEqual([]);
  });

  it('uses global ARG defaults, and skips variables without one', () => {
    expect(
      only(
        'base-not-pinned',
        dockerfile('ARG NODE_VERSION=24', 'FROM node:${NODE_VERSION}-slim', 'USER node'),
      ),
    ).toEqual([{ rule: 'base-not-pinned', line: 2, severity: 'info' }]);
    expect(only('base-not-pinned', dockerfile('ARG TAG=latest', 'FROM node:$TAG', 'USER node'))).toEqual([
      { rule: 'base-not-pinned', line: 2, severity: 'warning' },
    ]);
    expect(only('base-not-pinned', dockerfile('ARG TAG', 'FROM node:$TAG', 'USER node'))).toEqual([]);
  });
});

describe('2. lintDockerfile: runs-as-root', () => {
  it('reports a final stage without USER on its FROM line', () => {
    expect(
      only(
        'runs-as-root',
        dockerfile(`FROM ${PINNED} AS deps`, 'USER node', `FROM ${PINNED}`, 'CMD ["node", "x.ts"]'),
      ),
    ).toEqual([{ rule: 'runs-as-root', line: 3, severity: 'error' }]);
  });

  it('accepts a non-root USER, by name or number', () => {
    expect(only('runs-as-root', dockerfile(`FROM ${PINNED}`, 'USER node'))).toEqual([]);
    expect(only('runs-as-root', dockerfile(`FROM ${PINNED}`, 'USER 1000:1000'))).toEqual([]);
  });

  it('reports the last USER when it switches back to root', () => {
    expect(only('runs-as-root', dockerfile(`FROM ${PINNED}`, 'USER node', 'RUN id', 'USER root'))).toEqual([
      { rule: 'runs-as-root', line: 4, severity: 'error' },
    ]);
    expect(only('runs-as-root', dockerfile(`FROM ${PINNED}`, 'USER 0:0'))).toEqual([
      { rule: 'runs-as-root', line: 2, severity: 'error' },
    ]);
  });

  it('only looks at the final stage', () => {
    expect(
      only('runs-as-root', dockerfile(`FROM ${PINNED} AS build`, 'RUN id', `FROM ${PINNED}`, 'USER node')),
    ).toEqual([]);
  });

  it('inherits the user from an earlier stage the final stage starts from', () => {
    expect(
      only(
        'runs-as-root',
        dockerfile(`FROM ${PINNED} AS base`, 'USER node', 'FROM base AS runtime', 'CMD ["node", "x.ts"]'),
      ),
    ).toEqual([]);
  });
});

describe('2. lintDockerfile: shell-form-cmd', () => {
  it.each([
    ['CMD node src/main.ts', true],
    ['CMD ["node", "src/main.ts"]', false],
    ["CMD ['node', 'src/main.ts']", true], // single quotes aren't JSON, so this is shell form
    ['ENTRYPOINT node src/main.ts', true],
    ['ENTRYPOINT ["node"]', false],
  ])('%s', (instruction, reported) => {
    const findings = only('shell-form-cmd', dockerfile(`FROM ${PINNED}`, 'USER node', instruction));
    expect(findings).toEqual(reported ? [{ rule: 'shell-form-cmd', line: 3, severity: 'warning' }] : []);
  });

  it('ignores earlier stages and the CMD inside HEALTHCHECK', () => {
    const text = dockerfile(
      `FROM ${PINNED} AS build`,
      'CMD npm test',
      `FROM ${PINNED}`,
      'USER node',
      'HEALTHCHECK CMD node -e "process.exit(0)"',
      'CMD ["node", "src/main.ts"]',
    );
    expect(only('shell-form-cmd', text)).toEqual([]);
  });
});

describe('2. lintDockerfile: copy-before-install', () => {
  it.each([
    [['COPY . .', 'RUN npm ci'], [1]],
    [['COPY ./ /app/', 'RUN npm install'], [1]],
    [['COPY package*.json ./', 'RUN npm ci', 'COPY . .'], []],
    [['COPY --from=deps /app .', 'RUN npm ci'], []],
    [['COPY . .', 'RUN npm test'], []],
  ])('%j', (instructions, offsets) => {
    const text = dockerfile(`FROM ${PINNED}`, 'USER node', ...instructions);
    expect(only('copy-before-install', text)).toEqual(
      offsets.map((offset) => ({ rule: 'copy-before-install', line: 2 + offset, severity: 'warning' })),
    );
  });

  it('only compares instructions of the same stage', () => {
    const text = dockerfile(
      `FROM ${PINNED} AS source`,
      'COPY . .',
      `FROM ${PINNED}`,
      'RUN npm ci --omit=dev',
      'USER node',
    );
    expect(only('copy-before-install', text)).toEqual([]);
  });
});

describe('2. lintDockerfile: npm-install-not-ci and dev-deps-in-final', () => {
  it.each([
    ['RUN npm install', true],
    ['RUN npm i', true],
    ['RUN npm install --omit=dev', true],
    ['RUN npm ci', false],
    ['RUN npm init -y', false],
  ])('npm-install-not-ci: %s', (run, reported) => {
    const findings = only('npm-install-not-ci', dockerfile(`FROM ${PINNED}`, run, 'USER node'));
    expect(findings).toEqual(reported ? [{ rule: 'npm-install-not-ci', line: 2, severity: 'warning' }] : []);
  });

  it.each([
    [['RUN npm ci'], true],
    [['RUN npm ci --omit=dev'], false],
    [['RUN npm ci --omit dev'], false],
    [['ENV NODE_ENV=production', 'RUN npm ci'], false],
    [['ENV NODE_ENV production', 'RUN npm ci'], false],
    [['RUN NODE_ENV=production npm ci'], false],
    [['RUN npm ci', 'ENV NODE_ENV=production'], true],
  ])('dev-deps-in-final: %j', (instructions, reported) => {
    const findings = only('dev-deps-in-final', dockerfile(`FROM ${PINNED}`, ...instructions, 'USER node'));
    expect(findings.map((finding) => finding.line)).toEqual(
      reported ? [instructions.indexOf('RUN npm ci') + 2] : [],
    );
  });

  it('dev-deps-in-final ignores build stages', () => {
    const text = dockerfile(`FROM ${PINNED} AS build`, 'RUN npm ci', `FROM ${PINNED}`, 'USER node');
    expect(only('dev-deps-in-final', text)).toEqual([]);
  });
});

describe('2. lintDockerfile: secret-in-build-arg and add-remote-url', () => {
  it.each([
    ['ARG NPM_TOKEN', true],
    ['ARG DB_PASSWORD=changeme', true],
    ['ARG SECRET', true],
    ['ENV JWT_SECRET=dev-only', true],
    ['ENV LOG_LEVEL=info API_KEY=abc', true],
    ['ENV GITHUB_TOKEN ghp_example', true],
    ['ARG NODE_VERSION=24', false],
    ['ENV TOKENIZER_MODE=fast', false],
    ['ENV MONKEY=1', false],
  ])('secret-in-build-arg: %s', (instruction, reported) => {
    const findings = only('secret-in-build-arg', dockerfile(`FROM ${PINNED}`, instruction, 'USER node'));
    expect(findings).toEqual(reported ? [{ rule: 'secret-in-build-arg', line: 2, severity: 'error' }] : []);
  });

  it('secret-in-build-arg checks global ARGs and reports each instruction once', () => {
    const text = dockerfile(
      'ARG NPM_TOKEN',
      `FROM ${PINNED}`,
      'ENV AWS_SECRET_ACCESS_KEY=x AWS_SESSION_TOKEN=y',
      'USER node',
    );
    expect(only('secret-in-build-arg', text)).toEqual([
      { rule: 'secret-in-build-arg', line: 1, severity: 'error' },
      { rule: 'secret-in-build-arg', line: 3, severity: 'error' },
    ]);
  });

  it.each([
    ['ADD https://example.com/tool.tar.gz /opt/', true],
    ['ADD http://example.com/tool.tar.gz /opt/', true],
    [`ADD --checksum=${DIGEST} https://example.com/tool.tar.gz /opt/`, false],
    ['ADD vendor/tool.tar.gz /opt/', false],
  ])('add-remote-url: %s', (instruction, reported) => {
    const findings = only('add-remote-url', dockerfile(`FROM ${PINNED}`, instruction, 'USER node'));
    expect(findings).toEqual(reported ? [{ rule: 'add-remote-url', line: 2, severity: 'warning' }] : []);
  });
});
