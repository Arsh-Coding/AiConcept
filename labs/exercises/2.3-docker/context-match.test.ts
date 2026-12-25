// Tests for the provided helper, so you can rely on its behavior. They pass from the start.
import { describe, expect, it } from 'vitest';
import { isIgnored, sourceIncludes } from './context-match.ts';

describe('provided: isIgnored', () => {
  const dockerignore = ['# local files', 'node_modules', '.git', '**/*.md', '!README.md', '.env', ''];

  it.each([
    ['node_modules/express/index.js', true],
    ['.git/HEAD', true],
    ['docs/guide.md', true],
    ['CHANGELOG.md', true],
    ['README.md', false],
    ['.env', true],
    ['.env.example', false],
    ['src/app.ts', false],
  ])('%s → %s', (file, ignored) => {
    expect(isIgnored(file, dockerignore)).toBe(ignored);
  });
});

describe('provided: sourceIncludes', () => {
  it.each([
    ['.', 'src/app.ts', true],
    ['./', 'package.json', true],
    ['src', 'src/db/migrate.ts', true],
    ['./src/', 'src/app.ts', true],
    ['src', 'srcs/app.ts', false],
    ['package*.json', 'package-lock.json', true],
    ['package*.json', 'packages/a.json', false],
    ['package.json', 'package-lock.json', false],
  ])('%s includes %s → %s', (source, file, included) => {
    expect(sourceIncludes(source, file)).toBe(included);
  });
});
