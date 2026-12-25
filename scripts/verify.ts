// `npm run verify [id]`: runs labs against the answer keys, proving each lab can be solved.
// With no argument it also type-checks the program itself. Labs that need Docker are skipped
// (and reported) while Docker isn't running.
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
const labs = id === undefined ? listLabs() : [findLab(id)].filter((lab): lab is string => lab !== undefined);

if (labs.length === 0) {
  console.error(`No lab for "${id ?? ''}". Labs: ${listLabs().join(', ')}`);
  process.exit(1);
}

const results: [string, boolean][] = [];

if (id === undefined) {
  heading('Program type check');
  results.push(['program type check', runTool('tsc', ['--noEmit', '-p', 'tsconfig.json'])]);
}

for (const lab of labs) {
  heading(`Lab ${lab}: type check against the answer key`);
  results.push([
    `${lab} types`,
    runTool('tsc', ['--noEmit', '-p', `labs/exercises/${lab}`, '--customConditions', 'answer-key']),
  ]);
}

const docker = dockerAvailable();
const runnable = labs.filter((lab) => docker || !labNeedsDocker(lab));
const skipped = labs.filter((lab) => !runnable.includes(lab));

if (runnable.length > 0) {
  heading('Lab tests against the answer keys');
  results.push([
    'lab tests',
    runTool('vitest', ['run', '--project', 'labs', ...runnable.map((lab) => `labs/exercises/${lab}`)], {
      LAB_IMPL: 'answer-key',
    }),
  ]);
}

heading('Summary');
for (const [name, passed] of results) console.log(`${passed ? 'passed' : 'FAILED'}  ${name}`);
for (const lab of skipped) console.log(`skipped ${lab} tests (needs Docker)`);
if (skipped.length > 0) console.log(`\n${DOCKER_HINT}`);
if (results.some(([, passed]) => !passed)) process.exitCode = 1;
