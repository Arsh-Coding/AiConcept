/** Reference solution for lab 1.1, exercise 5. */
import { z } from 'zod';
import { err, ok, type Result } from './result.ts';

/** Env files often contain `KEY=` with no value; treat that as unset so defaults apply. */
const envVar = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (value === '' ? undefined : value), schema);

const origins = z
  .string()
  .default('')
  .transform((value) =>
    value
      .split(',')
      .map((origin) => origin.trim())
      .filter((origin) => origin !== ''),
  )
  .pipe(z.array(z.url()));

export const configSchema = z
  .object({
    NODE_ENV: envVar(z.enum(['development', 'test', 'production']).default('development')),
    PORT: envVar(z.coerce.number().int().min(1).max(65_535).default(3000)),
    DATABASE_URL: envVar(z.url({ protocol: /^postgres(ql)?$/ })),
    LOG_LEVEL: envVar(z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info')),
    JWT_SECRET: envVar(z.string().min(32)),
    ALLOWED_ORIGINS: envVar(origins),
  })
  .transform((env) => ({
    nodeEnv: env.NODE_ENV,
    port: env.PORT,
    databaseUrl: env.DATABASE_URL,
    logLevel: env.LOG_LEVEL,
    jwtSecret: env.JWT_SECRET,
    allowedOrigins: env.ALLOWED_ORIGINS,
  }));

export type Config = z.infer<typeof configSchema>;

export interface ConfigError {
  readonly code: 'invalid_config';
  readonly issues: readonly { readonly variable: string; readonly message: string }[];
}

export function loadConfig(env: Readonly<Record<string, string | undefined>>): Result<Config, ConfigError> {
  const parsed = configSchema.safeParse(env);
  if (parsed.success) return ok(parsed.data);
  // Keep only the variable name and Zod's message. Zod's messages describe the rule
  // ("Too small: expected string to have >=32 characters"), not the value.
  return err({
    code: 'invalid_config',
    issues: parsed.error.issues.map((issue) => ({
      variable: String(issue.path[0] ?? '(root)'),
      message: issue.message,
    })),
  });
}
