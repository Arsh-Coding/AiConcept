/**
 * Provided helper (not an exercise): which build-context files `.dockerignore` excludes and which
 * files a COPY source includes; don't change it. Exercise 3 uses it so you can focus on how the
 * cache works rather than on glob syntax.
 *
 * Patterns follow Docker's rules: `*` matches within one path segment, `?` one character, `**`
 * any number of segments (including none), `[a-z]` a character class. Leading and trailing
 * slashes don't matter. A pattern that matches a directory also matches everything inside it.
 * In .dockerignore, `#` starts a comment, `!` re-includes files, and the last matching line wins.
 *
 * Docs: https://docs.docker.com/build/concepts/context/#dockerignore-files
 */
import path from 'node:path';

const cache = new Map<string, RegExp>();

function toRegExp(pattern: string): RegExp {
  const cached = cache.get(pattern);
  if (cached !== undefined) return cached;
  let source = '';
  for (let i = 0; i < pattern.length; i += 1) {
    const char = pattern.charAt(i);
    if (char === '*' && pattern.charAt(i + 1) === '*') {
      // `**/` matches zero or more whole segments; a trailing `**` matches the rest.
      if (pattern.charAt(i + 2) === '/') {
        source += '(?:.*/)?';
        i += 2;
      } else {
        source += '.*';
        i += 1;
      }
    } else if (char === '*') source += '[^/]*';
    else if (char === '?') source += '[^/]';
    else if (char === '[') {
      const end = pattern.indexOf(']', i + 1);
      if (end === -1) source += '\\[';
      else {
        const body = pattern.slice(i + 1, end);
        source += `[${body.startsWith('^') || body.startsWith('!') ? `^${body.slice(1)}` : body}]`;
        i = end;
      }
    } else source += char.replace(/[.+^${}()|\\/]/g, '\\$&');
  }
  const regexp = new RegExp(`^${source}$`);
  cache.set(pattern, regexp);
  return regexp;
}

/** Removes `./`, leading and trailing slashes, and `.`/`..` segments. */
function clean(pattern: string): string {
  const normalized = path.posix.normalize(pattern.trim());
  return normalized.replace(/^\/+|\/+$/g, '').replace(/^\.$/, '');
}

/** True if the pattern matches the file or one of the directories that contain it. */
function matchesOrParent(pattern: string, file: string): boolean {
  const regexp = toRegExp(pattern);
  const segments = file.split('/');
  for (let length = 1; length <= segments.length; length += 1) {
    if (regexp.test(segments.slice(0, length).join('/'))) return true;
  }
  return false;
}

/** True if `.dockerignore` (given as its lines) keeps `file` out of the build context. */
export function isIgnored(file: string, dockerignore: readonly string[]): boolean {
  let ignored = false;
  for (const raw of dockerignore) {
    const line = raw.trim();
    if (line === '' || line.startsWith('#')) continue;
    const negated = line.startsWith('!');
    const pattern = clean(negated ? line.slice(1) : line);
    if (pattern !== '' && matchesOrParent(pattern, clean(file))) ignored = !negated;
  }
  return ignored;
}

/**
 * True if a COPY or ADD source (as written in the Dockerfile) includes the context file:
 * `.` includes everything, `src` includes `src/app.ts`, `package*.json` includes
 * `package-lock.json`.
 */
export function sourceIncludes(source: string, file: string): boolean {
  const pattern = clean(source);
  const target = clean(file);
  if (pattern === '') return true;
  if (/[*?[]/.test(pattern)) return matchesOrParent(pattern, target);
  return target === pattern || target.startsWith(`${pattern}/`);
}
