/**
 * Exercise 3 (checkpoint 1.2): a worker thread pool.
 *
 * CPU-heavy work (image resizing, PDF parsing, big computations) blocks the event loop and stalls
 * every request. Worker threads run JavaScript on other threads. Starting a worker is slow, so
 * services keep a fixed pool and queue tasks for it.
 *
 * TODO: implement `createWorkerPool(size)`:
 * - Start `size` workers up front with
 *   `new Worker(new URL('./pool-worker.ts', import.meta.url))`, and write the worker side in
 *   ./pool-worker.ts. You design the message format between them.
 * - Each worker runs one task at a time. `run()` sends the task to an idle worker, or queues it
 *   until one is free. `active` and `queued` must be correct right after `run()` returns.
 * - A task that throws rejects with an Error carrying the same message, and its worker keeps working.
 * - A worker that exits unexpectedly (task kind 'exit') rejects its task with an Error whose message
 *   contains "exited", and is replaced so the pool keeps `size` workers.
 * - `close()` terminates every worker. Running and queued tasks, and any later `run()` calls,
 *   reject with an Error whose message contains "closed".
 *
 * Docs: https://nodejs.org/api/worker_threads.html
 */
import { todo } from '../../todo.ts';
import type { Task } from './tasks.ts';

export interface WorkerPool {
  /** Runs a task on an idle worker, or queues it. Resolves with the task's result. */
  run(task: Task): Promise<number>;
  /** Tasks currently running on a worker. */
  readonly active: number;
  /** Tasks waiting for an idle worker. */
  readonly queued: number;
  /** Terminates all workers and rejects unfinished tasks. */
  close(): Promise<void>;
}

export function createWorkerPool(size: number): WorkerPool {
  return todo('1.2', 'createWorkerPool', size);
}
