/** Reference solution for lab 1.2, exercise 3. */
import { Worker } from 'node:worker_threads';
import type { Task } from '../../exercises/1.2-event-loop/tasks.ts';

export interface WorkerPool {
  run(task: Task): Promise<number>;
  readonly active: number;
  readonly queued: number;
  close(): Promise<void>;
}

interface Job {
  readonly task: Task;
  readonly resolve: (value: number) => void;
  readonly reject: (error: Error) => void;
}

type Reply = { ok: true; value: number } | { ok: false; message: string };

function isReply(message: unknown): message is Reply {
  if (typeof message !== 'object' || message === null || !('ok' in message)) return false;
  return message.ok === true
    ? 'value' in message && typeof message.value === 'number'
    : 'message' in message && typeof message.message === 'string';
}

const WORKER_URL = new URL('./pool-worker.ts', import.meta.url);

export function createWorkerPool(size: number): WorkerPool {
  if (!Number.isInteger(size) || size < 1) throw new RangeError('size must be a positive integer');

  const idle: Worker[] = [];
  const busy = new Map<Worker, Job>();
  const queue: Job[] = [];
  let closed = false;

  function dispatch(): void {
    for (let worker = idle.pop(); worker !== undefined; worker = idle.pop()) {
      const job = queue.shift();
      if (job === undefined) {
        idle.push(worker);
        return;
      }
      busy.set(worker, job);
      worker.postMessage(job.task);
    }
  }

  function finish(worker: Worker): Job | undefined {
    const job = busy.get(worker);
    busy.delete(worker);
    return job;
  }

  function spawn(): void {
    const worker = new Worker(WORKER_URL);

    worker.on('message', (message: unknown) => {
      const job = finish(worker);
      if (job === undefined) return;
      if (!isReply(message)) job.reject(new Error('worker sent an invalid reply'));
      else if (message.ok) job.resolve(message.value);
      else job.reject(new Error(message.message));
      idle.push(worker);
      dispatch();
    });

    // An uncaught exception inside the worker: 'error' fires, then 'exit'.
    worker.on('error', (error: unknown) => {
      finish(worker)?.reject(error instanceof Error ? error : new Error(String(error)));
    });

    worker.on('exit', (code) => {
      const index = idle.indexOf(worker);
      if (index !== -1) idle.splice(index, 1);
      finish(worker)?.reject(new Error(`worker exited with code ${code}`));
      if (!closed) {
        spawn();
        dispatch();
      }
    });

    idle.push(worker);
  }

  for (let i = 0; i < size; i += 1) spawn();

  return {
    run(task) {
      if (closed) return Promise.reject(new Error('pool is closed'));
      return new Promise<number>((resolve, reject) => {
        queue.push({ task, resolve, reject });
        dispatch();
      });
    },
    get active() {
      return busy.size;
    },
    get queued() {
      return queue.length;
    },
    async close() {
      if (closed) return;
      closed = true;
      const closedError = (): Error => new Error('pool is closed');
      for (const job of queue.splice(0)) job.reject(closedError());
      const workers = [...idle, ...busy.keys()];
      for (const job of busy.values()) job.reject(closedError());
      busy.clear();
      idle.length = 0;
      await Promise.all(workers.map((worker) => worker.terminate()));
    },
  };
}
