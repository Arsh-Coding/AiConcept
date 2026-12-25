// Scenario 3: the check phase.
// Two setImmediate callbacks, one of which queues a nextTick and a promise, plus a timer.
import { readFile } from 'node:fs';

const log = (label: string): void => {
  console.log(label);
};

readFile(import.meta.filename, () => {
  setTimeout(() => {
    log('setTimeout 0');
  }, 0);
  setImmediate(() => {
    log('immediate 1');
    process.nextTick(() => {
      log('tick queued by immediate 1');
    });
    void Promise.resolve().then(() => {
      log('promise queued by immediate 1');
    });
  });
  setImmediate(() => {
    log('immediate 2');
  });
});
