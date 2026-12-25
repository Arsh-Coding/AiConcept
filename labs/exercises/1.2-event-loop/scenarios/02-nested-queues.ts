// Scenario 2: callbacks that schedule more callbacks.
// What runs first when a nextTick callback queues a promise, and a promise callback queues a nextTick?
import { readFile } from 'node:fs';

const log = (label: string): void => {
  console.log(label);
};

readFile(import.meta.filename, () => {
  process.nextTick(() => {
    log('tick 1');
    process.nextTick(() => {
      log('tick queued by tick 1');
    });
    void Promise.resolve().then(() => {
      log('promise queued by tick 1');
    });
  });
  void Promise.resolve().then(() => {
    log('promise 1');
    process.nextTick(() => {
      log('tick queued by promise 1');
    });
    void Promise.resolve().then(() => {
      log('promise queued by promise 1');
    });
  });
  log('sync');
});
