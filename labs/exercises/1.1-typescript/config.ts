/**
 * Exercise 5 (checkpoint 1.1): validated configuration with Zod.
 *
 * Environment variables are untrusted strings. Parse them once at startup into a typed object,
 * and refuse to start with a clear message when something is wrong.
 *
 * TODO: write `configSchema` so that `loadConfig` returns this shape (type-tests/config.test-d.ts):
 *
 * | Field          | From env var      | Rules                                                          |
 * | -------------- | ----------------- | -------------------------------------------------------------- |
 * | nodeEnv        | NODE_ENV          | 'development' / 'test' / 'production', default 'development'   |
 * | port           | PORT              | integer 1–65535, default 3000                                  |
 * | databaseUrl    | DATABASE_URL      | required, a URL starting with postgres:// or postgresql://     |
 * | logLevel       | LOG_LEVEL         | fatal / error / warn / info / debug / trace / silent, default info |
 * | jwtSecret      | JWT_SECRET        | required, at least 32 characters                               |
 * | allowedOrigins | ALLOWED_ORIGINS   | comma-separated URLs, whitespace trimmed, default []           |
 *
 * Treat empty strings as unset (`PORT=` in a .env file means "use the default"). Report every
 * problem at once, not just the first. Error messages must never contain the values of
 * DATABASE_URL or JWT_SECRET, because startup errors end up in logs.
 */
import { z } from 'zod';
import { todo } from '../../todo.ts';
import type { Result } from './result.ts';

export const configSchema = z.object({});

export type Config = z.infer<typeof configSchema>;

export interface ConfigError {
  readonly code: 'invalid_config';
  /** One entry per problem: the env var name (e.g. "PORT") and a human-readable message. */
  readonly issues: readonly { readonly variable: string; readonly message: string }[];
}

export function loadConfig(env: Readonly<Record<string, string | undefined>>): Result<Config, ConfigError> {
  return todo('1.1', 'loadConfig', env);
}
