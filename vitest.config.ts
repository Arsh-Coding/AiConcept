import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// `npm run verify` sets LAB_IMPL=answer-key so lab tests import the reference solutions
// instead of your exercise files. package.json "imports" does the same for tsc and Node.
const useAnswerKeys = process.env['LAB_IMPL'] === 'answer-key';
const answerKeys = fileURLToPath(new URL('./labs/answer-keys/', import.meta.url)).replaceAll('\\', '/');

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'program',
          include: ['tests/**/*.test.ts'],
        },
      },
      {
        resolve: {
          alias: useAnswerKeys ? [{ find: /^#impl\/(.*)$/, replacement: `${answerKeys}$1` }] : [],
        },
        test: {
          name: 'labs',
          include: ['labs/exercises/**/*.test.ts'],
          // Labs backed by Docker containers need time to pull images and start.
          testTimeout: 30_000,
          hookTimeout: 180_000,
        },
      },
    ],
  },
});
