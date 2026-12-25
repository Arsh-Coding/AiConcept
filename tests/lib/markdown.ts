import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = fileURLToPath(new URL('../../', import.meta.url));

export function read(relativePath: string): string {
  return readFileSync(path.join(ROOT, relativePath), 'utf8');
}

export function exists(relativePath: string): boolean {
  return existsSync(path.join(ROOT, relativePath));
}

const SKIP_DIRS = new Set(['node_modules', '.git', '.scratch']);

/** Lists files under `dir` (relative to ROOT) whose names satisfy `accept`, as POSIX-style relative paths. */
export function listFiles(dir: string, accept: (name: string) => boolean): string[] {
  const results: string[] = [];
  const walk = (relative: string): void => {
    for (const entry of readdirSync(path.join(ROOT, relative), { withFileTypes: true })) {
      if (SKIP_DIRS.has(entry.name)) continue;
      const child = relative === '' ? entry.name : `${relative}/${entry.name}`;
      if (entry.isDirectory()) walk(child);
      else if (accept(entry.name)) results.push(child);
    }
  };
  walk(dir);
  return results.sort();
}

export function isDirectory(relativePath: string): boolean {
  return exists(relativePath) && statSync(path.join(ROOT, relativePath)).isDirectory();
}

/** Removes fenced code blocks and inline code so examples inside them aren't treated as links or headings. */
export function stripCode(markdown: string): string {
  return markdown.replace(/^(```|~~~)[^\n]*\n[\s\S]*?^\1[^\n]*$/gm, '').replace(/`[^`\n]*`/g, '');
}

export interface Link {
  text: string;
  target: string;
  line: number;
}

export function extractLinks(markdown: string): Link[] {
  const links: Link[] = [];
  const lines = stripCode(markdown).split('\n');
  lines.forEach((lineText, index) => {
    for (const match of lineText.matchAll(/(?<!!)\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
      links.push({ text: match[1] ?? '', target: match[2] ?? '', line: index + 1 });
    }
  });
  return links;
}

/** GitHub-style heading anchor: lowercase, punctuation removed, spaces become hyphens. */
export function slugify(heading: string): string {
  return heading
    .trim()
    .toLowerCase()
    .replace(/<[^>]+>/g, '')
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s/g, '-');
}

export function headings(markdown: string): { level: number; text: string }[] {
  return stripCode(markdown)
    .split('\n')
    .map((line) => /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line))
    .filter((match): match is RegExpExecArray => match !== null)
    .map((match) => ({ level: (match[1] ?? '').length, text: match[2] ?? '' }));
}

export function anchors(markdown: string): Set<string> {
  const seen = new Map<string, number>();
  const result = new Set<string>();
  for (const { text } of headings(markdown)) {
    const base = slugify(text.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1'));
    const count = seen.get(base) ?? 0;
    result.add(count === 0 ? base : `${base}-${count}`);
    seen.set(base, count + 1);
  }
  return result;
}

/** Returns the cells of Markdown table rows whose first cell satisfies `isKey`. Link syntax is unwrapped. */
export function tableRows(markdown: string, isKey: (firstCell: string) => boolean): string[][] {
  return stripCode(markdown)
    .split('\n')
    .filter((line) => line.trim().startsWith('|'))
    .map((line) =>
      line
        .trim()
        .replace(/^\||\|$/g, '')
        .split('|')
        .map((cell) => cell.trim()),
    )
    .filter((cells) => isKey(unwrapLink(cells[0] ?? '')));
}

export function unwrapLink(cell: string): string {
  return cell.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').trim();
}

export function firstLinkTarget(cell: string): string | undefined {
  return /\[[^\]]*\]\(([^)\s]+)\)/.exec(cell)?.[1];
}

/**
 * Returns the body of the `## <title>` section (up to the next heading of level 1 or 2).
 * Code blocks are removed first so `# comments` inside them don't end the section.
 */
export function section(markdown: string, titlePrefix: string): string | undefined {
  const lines = stripCode(markdown).split('\n');
  const start = lines.findIndex((line) => line.startsWith('## ') && line.slice(3).startsWith(titlePrefix));
  if (start === -1) return undefined;
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => /^#{1,2}\s/.test(line));
  return (end === -1 ? rest : rest.slice(0, end)).join('\n');
}
