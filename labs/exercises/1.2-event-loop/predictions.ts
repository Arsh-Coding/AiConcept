/**
 * Exercise 1 (checkpoint 1.2): predict the event loop.
 *
 * For each scenario in ./scenarios, read the code (don't run it yet) and write the labels in the
 * order you expect them to print. ordering.test.ts runs each scenario with Node and compares.
 *
 * Write your reasoning as a comment next to any line you're unsure about; the review will ask.
 * If a prediction is wrong, explain the surprise in NOTES.md before fixing it.
 */
export type ScenarioName = '01-microtasks' | '02-nested-queues' | '03-check-phase' | '04-async-await';

export const predictions: Record<ScenarioName, readonly string[]> = {
  // Labels: 'sync start', 'sync end', 'setTimeout 0', 'setImmediate', 'promise.then',
  //         'queueMicrotask', 'process.nextTick'
  '01-microtasks': [],

  // Labels: 'sync', 'tick 1', 'tick queued by tick 1', 'promise queued by tick 1',
  //         'promise 1', 'tick queued by promise 1', 'promise queued by promise 1'
  '02-nested-queues': [],

  // Labels: 'setTimeout 0', 'immediate 1', 'tick queued by immediate 1',
  //         'promise queued by immediate 1', 'immediate 2'
  '03-check-phase': [],

  // Labels: 'sync start', 'sync end', 'promise.then', 'T1 start', 'T1 after await 1',
  //         'T1 after await 2', 'T2 start', 'T2 after await 1', 'T2 after await 2'
  '04-async-await': [],
};
