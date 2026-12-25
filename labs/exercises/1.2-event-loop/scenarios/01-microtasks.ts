// Scenario 1: microtasks vs. macrotasks.
// Everything runs inside an I/O callback (the poll phase), so the order doesn't depend on
// how fast the process started.
import { readFile } from 'node:fs';

const log = (label: string): void => {
  console.log(label);
};

readFile(import.meta.filename, () => {
  log('sync start');
  setTimeout(() => {
    log('setTimeout 0');
  }, 0);
  setImmediate(() => {
    log('setImmediate');
  });
  void Promise.resolve().then(() => {
    log('promise.then');
  });
  queueMicrotask(() => {
    log('queueMicrotask');
  });
  process.nextTick(() => {
    log('process.nextTick');
  });
  log('sync end');
});
