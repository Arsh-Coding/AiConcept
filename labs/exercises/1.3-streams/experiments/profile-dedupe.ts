// Times uniqueEmails on 60,000 emails (half of them duplicates).
// Profile it: node --cpu-prof --cpu-prof-dir=.scratch labs/exercises/1.3-streams/experiments/profile-dedupe.ts
import { performance } from 'node:perf_hooks';
import { uniqueEmails } from '#impl/1.3-streams/dedupe.ts';

const emails = Array.from({ length: 60_000 }, (_, i) => `  User${i % 30_000}@Example.com `);

const start = performance.now();
const unique = uniqueEmails(emails);
const ms = performance.now() - start;

console.log(`${emails.length} emails -> ${unique.length} unique in ${ms.toFixed(0)} ms`);
