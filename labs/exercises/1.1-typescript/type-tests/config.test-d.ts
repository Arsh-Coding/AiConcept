// Type tests: checked by `tsc` (npm run lab 1.1), never executed.
import { expectTypeOf } from 'vitest';
import type { Config } from '#impl/1.1-typescript/config.ts';

export function configTypeTests(): void {
  // Config is derived from the schema with z.infer, so this only passes when the schema
  // produces exactly this shape (camelCase keys, defaults applied, PORT as a number).
  expectTypeOf<Config>().toEqualTypeOf<{
    nodeEnv: 'development' | 'test' | 'production';
    port: number;
    databaseUrl: string;
    logLevel: 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' | 'silent';
    jwtSecret: string;
    allowedOrigins: string[];
  }>();
}
