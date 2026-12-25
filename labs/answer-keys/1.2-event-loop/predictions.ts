/** Reference solution for lab 1.2, exercise 1. */
export type ScenarioName = '01-microtasks' | '02-nested-queues' | '03-check-phase' | '04-async-await';

export const predictions: Record<ScenarioName, readonly string[]> = {
  // Inside an I/O callback: synchronous code first, then the whole nextTick queue, then the whole
  // microtask queue (promises and queueMicrotask in FIFO order), then the check phase
  // (setImmediate), and timers only on the next loop iteration.
  '01-microtasks': [
    'sync start',
    'sync end',
    'process.nextTick',
    'promise.then',
    'queueMicrotask',
    'setImmediate',
    'setTimeout 0',
  ],

  // Node drains the nextTick queue completely (including ticks added meanwhile), then drains the
  // microtask queue completely (including promises added meanwhile), and repeats while either has work.
  '02-nested-queues': [
    'sync',
    'tick 1',
    'tick queued by tick 1',
    'promise 1',
    'promise queued by tick 1',
    'promise queued by promise 1',
    'tick queued by promise 1',
  ],

  // Since Node 11, nextTicks and microtasks run after each setImmediate callback, not after the
  // whole batch. The timer waits for the next loop iteration.
  '03-check-phase': [
    'immediate 1',
    'tick queued by immediate 1',
    'promise queued by immediate 1',
    'immediate 2',
    'setTimeout 0',
  ],

  // Each `await` queues the rest of the function as a microtask, so T1 and T2 take turns,
  // and the promise callback queued after both calls runs between their first and second awaits.
  '04-async-await': [
    'sync start',
    'T1 start',
    'T2 start',
    'sync end',
    'T1 after await 1',
    'T2 after await 1',
    'promise.then',
    'T1 after await 2',
    'T2 after await 2',
  ],
};
