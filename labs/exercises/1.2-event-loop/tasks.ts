/**
 * Provided code (not an exercise): the work your worker pool runs.
 * Your worker file calls `runTask` for each task it receives.
 */
export type Task =
  | { readonly kind: 'fib'; readonly n: number }
  | { readonly kind: 'sleep'; readonly ms: number }
  | { readonly kind: 'fail'; readonly message: string }
  | { readonly kind: 'exit'; readonly code: number };

/** Deliberately slow recursive Fibonacci: pure CPU work. */
export function fib(n: number): number {
  return n < 2 ? n : fib(n - 1) + fib(n - 2);
}

/**
 * Runs a task synchronously on the current thread and returns its result.
 * - `fib`: returns fib(n).
 * - `sleep`: blocks the thread for `ms` milliseconds, then returns `ms`.
 * - `fail`: throws an Error with `message`.
 * - `exit`: ends the current thread with exit code `code`, simulating a crashed worker.
 */
export function runTask(task: Task): number {
  switch (task.kind) {
    case 'fib':
      return fib(task.n);
    case 'sleep':
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, task.ms);
      return task.ms;
    case 'fail':
      throw new Error(task.message);
    case 'exit':
      return process.exit(task.code);
  }
}
