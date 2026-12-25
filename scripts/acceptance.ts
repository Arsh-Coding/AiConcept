// `npm run acceptance <id> [project-dir]`: copies a checkpoint's acceptance tests into the SaaS
// project. Existing files are never overwritten, so your local changes are safe.
import { copyFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { ROOT } from './lib/tools.ts';

const SUITES = path.join(ROOT, 'curriculum', 'phase-1', 'saas-spec', 'acceptance');
const id = process.argv[2];
const project = path.resolve(ROOT, process.argv[3] ?? path.join('projects', 'saas-platform'));
const available = existsSync(SUITES) ? readdirSync(SUITES).filter((name) => /^\d+\.\d+$/.test(name)) : [];

if (id === undefined || !available.includes(id)) {
  console.error(
    id === undefined
      ? 'Usage: npm run acceptance <checkpoint>, e.g. npm run acceptance 1.4'
      : `No acceptance suite for "${id}".`,
  );
  console.error(`Suites: ${available.join(', ')}. From 1.9 on you write the tests yourself.`);
  process.exit(1);
}
if (!existsSync(path.join(project, 'package.json'))) {
  console.error(`No project at ${project}.`);
  process.exit(1);
}

const source = path.join(SUITES, id);
const target = path.join(project, 'tests', 'acceptance', id);
mkdirSync(target, { recursive: true });

let copied = 0;
for (const file of readdirSync(source)) {
  const destination = path.join(target, file);
  if (existsSync(destination)) {
    console.log(`kept     tests/acceptance/${id}/${file} (already exists)`);
    continue;
  }
  copyFileSync(path.join(source, file), destination);
  console.log(`added    tests/acceptance/${id}/${file}`);
  copied += 1;
}

console.log(
  `\n${copied} file(s) added. Run them from projects/saas-platform with: npx vitest run tests/acceptance/${id}`,
);
