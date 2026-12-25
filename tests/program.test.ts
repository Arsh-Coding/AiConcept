/**
 * Program integrity check (`npm run check`).
 * Catches broken links, checkpoint lists that drifted apart, and "ready" checkpoints missing pieces.
 */
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  anchors,
  exists,
  extractLinks,
  firstLinkTarget,
  headings,
  isDirectory,
  listFiles,
  read,
  section,
  tableRows,
  unwrapLink,
} from './lib/markdown.ts';

const CHECKPOINT_ID = /^(\d+\.\d+|G1)$/;
const STATUSES = ['not started', 'in progress', 'passed', 'tested out', 'assisted', 'not yet'];
const REQUIRED_SECTIONS = ['Why interviewers care', 'Test-out', 'Learn', 'Exit criteria', 'Practice'];

const markdownFiles = listFiles('', (name) => name.endsWith('.md'));

function roadmapIds(): string[] {
  return tableRows(read('ROADMAP.md'), (cell) => CHECKPOINT_ID.test(cell)).map((cells) =>
    unwrapLink(cells[0] ?? ''),
  );
}

interface ProgressRow {
  id: string;
  doc: string | undefined;
  content: string;
  status: string;
}

function progressRows(): ProgressRow[] {
  return tableRows(read('PROGRESS.md'), (cell) => CHECKPOINT_ID.test(cell)).map((cells) => ({
    id: unwrapLink(cells[0] ?? ''),
    doc: firstLinkTarget(cells[1] ?? ''),
    content: (cells[2] ?? '').toLowerCase(),
    status: (cells[3] ?? '').toLowerCase(),
  }));
}

function readyCheckpoints(): (ProgressRow & { doc: string })[] {
  return progressRows()
    .filter((row) => row.content === 'ready' && row.id !== 'G1')
    .map((row) => {
      if (row.doc === undefined) throw new Error(`Checkpoint ${row.id} is ready but has no doc link`);
      return { ...row, doc: row.doc.split('#')[0] ?? row.doc };
    });
}

describe('links', () => {
  it.each(markdownFiles)('%s has no broken relative links', (file) => {
    const broken: string[] = [];
    for (const link of extractLinks(read(file))) {
      if (/^[a-z][a-z0-9+.-]*:/i.test(link.target)) continue; // http:, https:, mailto:, kiro-artifact:
      const [targetPath = '', anchor] = link.target.split('#');
      const resolved =
        targetPath === ''
          ? file
          : path.posix.normalize(path.posix.join(path.posix.dirname(file), targetPath));
      if (!exists(resolved)) {
        broken.push(`line ${link.line}: ${link.target} (missing ${resolved})`);
        continue;
      }
      if (anchor !== undefined && anchor !== '' && resolved.endsWith('.md')) {
        if (!anchors(read(resolved)).has(anchor))
          broken.push(`line ${link.line}: ${link.target} (no #${anchor})`);
      }
    }
    expect(broken).toEqual([]);
  });
});

describe('checkpoint lists', () => {
  it('ROADMAP.md and PROGRESS.md list the same checkpoints in the same order', () => {
    const fromRoadmap = roadmapIds();
    expect(fromRoadmap.length).toBeGreaterThan(30);
    expect(progressRows().map((row) => row.id)).toEqual(fromRoadmap);
  });

  it('checkpoint IDs are unique', () => {
    const ids = roadmapIds();
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('every PROGRESS.md row has a known content status and learner status', () => {
    for (const row of progressRows()) {
      expect(['ready', 'outline'], `content status of ${row.id}`).toContain(row.content);
      expect(STATUSES, `learner status of ${row.id}`).toContain(row.status);
    }
  });

  it('every checkpoint in phases 0 to 7 is ready', () => {
    const ready = readyCheckpoints().map((row) => row.id);
    const expected = roadmapIds().filter((id) => id !== 'G1');
    expect(expected).toEqual(
      expect.arrayContaining(['0.1', '1.12', '2.1', '3.6', '4.8', '5.6', '6.7', '7.5']),
    );
    expect(ready).toEqual(expected);
  });
});

describe('ready checkpoints', () => {
  const ready = readyCheckpoints();

  it.each(ready)('$id doc has every required section', ({ doc }) => {
    expect(exists(doc), `${doc} exists`).toBe(true);
    const titles = headings(read(doc))
      .filter((heading) => heading.level === 2)
      .map((heading) => heading.text);
    for (const required of REQUIRED_SECTIONS) {
      expect(
        titles.some((title) => title.startsWith(required)),
        `"## ${required}" in ${doc}`,
      ).toBe(true);
    }
    expect(
      titles.some(
        (title) => title.startsWith('Lab') || title.startsWith('Build') || title.startsWith('Setup'),
      ),
      `${doc} needs a "## Lab", "## Build" or "## Setup" section`,
    ).toBe(true);
  });

  it.each(ready.filter(({ doc }) => exists(doc) && section(read(doc), 'Lab') !== undefined))(
    '$id lab links to an exercise folder with tests and a matching answer key',
    ({ doc }) => {
      const labSection = section(read(doc), 'Lab') ?? '';
      const labDirs = extractLinks(labSection)
        .map((link) =>
          path.posix.normalize(path.posix.join(path.posix.dirname(doc), link.target.split('#')[0] ?? '')),
        )
        .filter((target) => /^labs\/exercises\/[^/]+\/?$/.test(target))
        .map((target) => target.replace(/\/$/, ''));
      expect(labDirs.length, `${doc} lab section links to labs/exercises/<lab>/`).toBeGreaterThan(0);
      for (const dir of labDirs) {
        expect(isDirectory(dir), dir).toBe(true);
        expect(listFiles(dir, (name) => name.endsWith('.test.ts')).length, `tests in ${dir}`).toBeGreaterThan(
          0,
        );
        expect(
          isDirectory(dir.replace('labs/exercises/', 'labs/answer-keys/')),
          `answer key for ${dir}`,
        ).toBe(true);
      }
    },
  );

  it.each(ready)('$id practice section links to a DSA set and a system design question', ({ doc }) => {
    expect(exists(doc), `${doc} exists`).toBe(true);
    const practice = extractLinks(section(read(doc), 'Practice') ?? '').map((link) => link.target);
    expect(
      practice.some((target) => target.includes('interview/dsa.md#')),
      `${doc} DSA link`,
    ).toBe(true);
    expect(
      practice.some((target) => target.includes('interview/system-design.md#')),
      `${doc} design link`,
    ).toBe(true);
  });
});

describe('SaaS acceptance suites', () => {
  it.each(['1.4', '1.5', '1.6', '1.7', '1.8'])('checkpoint %s has a provided suite', (id) => {
    const dir = `curriculum/phase-1/saas-spec/acceptance/${id}`;
    expect(isDirectory(dir), dir).toBe(true);
    expect(listFiles(dir, (name) => name.endsWith('.test.ts')).length).toBeGreaterThan(0);
  });

  it('the project scaffold has the helpers the suites import', () => {
    for (const helper of ['api.ts', 'database.ts', 'env.ts', 'fakes.ts', 'inspect.ts', 'test-app.ts']) {
      expect(exists(`projects/saas-platform/tests/helpers/${helper}`), helper).toBe(true);
    }
  });
});

describe('steering files', () => {
  const files = listFiles('.kiro/steering', (name) => name.endsWith('.md'));

  it('exist', () => {
    expect(files.map((file) => path.posix.basename(file))).toEqual(
      expect.arrayContaining(['tutor.md', 'checkpoint-start.md', 'checkpoint-review.md', 'typescript.md']),
    );
  });

  it.each(files)('%s has valid front matter', (file) => {
    const frontMatter = /^---\n([\s\S]*?)\n---\n/.exec(read(file).replace(/\r\n/g, '\n'))?.[1];
    expect(frontMatter, `${file} front matter`).toBeDefined();
    const inclusion = /^inclusion:\s*(\S+)/m.exec(frontMatter ?? '')?.[1];
    expect(['always', 'manual', 'fileMatch', 'auto']).toContain(inclusion);
    if (inclusion === 'fileMatch') expect(frontMatter).toMatch(/^fileMatchPattern:/m);
  });
});
