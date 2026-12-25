// Scenario 4: async/await.
// Each `await` gives other queued microtasks a turn. Two async functions run "at the same time".
import { readFile } from 'node:fs';

const log = (label: string): void => {
  console.log(label);
};

async function task(name: string): Promise<void> {
  log(`${name} start`);
  await Promise.resolve();
  log(`${name} after await 1`);
  await Promise.resolve();
  log(`${name} after await 2`);
}

readFile(import.meta.filename, () => {
  log('sync start');
  void task('T1');
  void task('T2');
  void Promise.resolve().then(() => {
    log('promise.then');
  });
  log('sync end');
});
