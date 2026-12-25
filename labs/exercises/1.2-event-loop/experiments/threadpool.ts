// Experiment (checkpoint 1.2): how libuv's threadpool limits "async" work.
//
// crypto.pbkdf2 is asynchronous, but the hashing itself runs on libuv's threadpool, which has
// 4 threads by default. This script starts 8 hashes at once and prints when each one finishes.
//
// Run it with different pool sizes and record the results in ../NOTES.md:
//   Git Bash:    UV_THREADPOOL_SIZE=1 node labs/exercises/1.2-event-loop/experiments/threadpool.ts
//   PowerShell:  $env:UV_THREADPOOL_SIZE=1; node labs/exercises/1.2-event-loop/experiments/threadpool.ts
import { pbkdf2 } from 'node:crypto';
import { cpus } from 'node:os';
import { performance } from 'node:perf_hooks';

const HASHES = 8;
const start = performance.now();
const elapsed = (): string => `${(performance.now() - start).toFixed(0).padStart(5)} ms`;

console.log(
  `UV_THREADPOOL_SIZE=${process.env['UV_THREADPOOL_SIZE'] ?? '(default 4)'}, CPU cores: ${cpus().length}`,
);

for (let i = 1; i <= HASHES; i += 1) {
  pbkdf2('password', 'salt', 300_000, 64, 'sha512', (error) => {
    if (error) throw error;
    console.log(`${elapsed()}  hash ${i} done`);
  });
}

// This timer shows the main thread stays free while the threadpool works.
const ticker = setInterval(() => {
  console.log(`${elapsed()}  main thread tick`);
}, 250);
setTimeout(() => {
  clearInterval(ticker);
}, 1_500);
