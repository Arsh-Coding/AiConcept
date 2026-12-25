/** Reference solution for lab 1.2, exercise 3 (worker side). */
import { parentPort } from 'node:worker_threads';
import { runTask, type Task } from '../../exercises/1.2-event-loop/tasks.ts';

if (parentPort === null) throw new Error('pool-worker.ts must run inside a worker thread');
const port = parentPort;

port.on('message', (task: Task) => {
  try {
    port.postMessage({ ok: true, value: runTask(task) });
  } catch (error) {
    // Report the failure instead of crashing: the worker stays available for the next task.
    port.postMessage({ ok: false, message: error instanceof Error ? error.message : String(error) });
  }
});
