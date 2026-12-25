---
inclusion: fileMatch
fileMatchPattern: ['**/*.ts', '**/tsconfig*.json']
---

# TypeScript conventions

Node runs `.ts` files directly by stripping types, and `tsc` only type-checks (`noEmit`). Code must follow these rules.

## Syntax Node can strip

- Only erasable syntax (`erasableSyntaxOnly`): no `enum`, no `namespace` with runtime code, no constructor parameter properties, no `import x = require()`. Use string-literal unions or `as const` objects instead of enums.
- Import with the `.ts` extension: `import { createApp } from './app.ts'`.
- Type-only imports use `import type` (`verbatimModuleSyntax`).
- No tsconfig `paths` aliases. Use package.json subpath imports that start with `#`.
- Node built-ins use the `node:` prefix: `import { once } from 'node:events'`.

## Type safety

- `strict`, `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes` are on. Handle `undefined` from indexing instead of using `!`.
- No `any`. Use `unknown` and narrow it. Caught errors are `unknown`.
- Validate data at trust boundaries (HTTP input, env vars, webhook payloads, job data, database JSON) with Zod, and derive types with `z.infer`.
- Prefer `readonly` arrays and properties for data that shouldn't change.
- Exhaustive `switch` on unions ends with a `never` check.

## Async

- No floating promises: await them, return them, or mark intentional fire-and-forget with `void` and handle errors.
- Express 5 forwards rejected promises from async handlers to the error handler; don't wrap handlers in try/catch just to call `next(err)`.

## Time and randomness

- Read time from the injected clock, not `Date.now()` or `new Date()`, in application code, so tests can control it.
