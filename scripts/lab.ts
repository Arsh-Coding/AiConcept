// `npm run lab <id>`: type-checks one lab and runs its tests against your exercise files.
import {
  DOCKER_HINT,
  dockerAvailable,
  findLab,
  heading,
  labNeedsDocker,
  listLabs,
  runTool,
} from './lib/tools.ts';

const id = process.argv[2];
const lab = id === undefined ? undefined : findLab(id);

if (lab === undefined) {
  console.error(
    id === undefined ? 'Usage: npm run lab <checkpoint>, e.g. npm run lab 1.1' : `No lab for "${id}".`,
  );
  console.error(`Labs: ${listLabs().join(', ')}`);
  process.exit(1);
}

const labDir = `labs/exercises/${lab}`;

heading(`Lab ${lab}: type check`);
const typesPass = runTool('tsc', ['--noEmit', '-p', labDir]);
if (typesPass) console.log('No type errors.');

heading(`Lab ${lab}: tests`);
let testsPass = false;
if (labNeedsDocker(lab) && !dockerAvailable()) {
  console.log(
    `This lab's tests run PostgreSQL or Redis in Docker, and Docker isn't running.\n${DOCKER_HINT}`,
  );
} else {
  testsPass = runTool('vitest', ['run', '--project', 'labs', labDir]);
}

heading('Summary');
console.log(`Type check: ${typesPass ? 'passed' : 'FAILED'}`);
console.log(`Tests:      ${testsPass ? 'passed' : 'FAILED'}`);

if (typesPass && testsPass) {
  console.log(`\nLab ${id ?? ''} passes. Type /checkpoint-review ${id ?? ''} in Kiro chat for your review.`);
} else {
  process.exitCode = 1;
}
