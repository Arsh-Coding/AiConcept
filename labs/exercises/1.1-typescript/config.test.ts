import { describe, expect, it } from 'vitest';
import { loadConfig } from '#impl/1.1-typescript/config.ts';

const secret = 'a-very-long-secret-value-with-32-characters-or-more';
const databaseUrl = 'postgres://app:s3cret-password@localhost:5432/app';
const minimal = { DATABASE_URL: databaseUrl, JWT_SECRET: secret };

function issuesFor(env: Record<string, string | undefined>): string[] {
  const result = loadConfig(env);
  if (result.ok) throw new Error('expected loadConfig to fail');
  return result.error.issues.map((issue) => issue.variable);
}

describe('loadConfig', () => {
  it('applies defaults to a minimal environment', () => {
    expect(loadConfig(minimal)).toEqual({
      ok: true,
      value: {
        nodeEnv: 'development',
        port: 3000,
        databaseUrl,
        logLevel: 'info',
        jwtSecret: secret,
        allowedOrigins: [],
      },
    });
  });

  it('parses every variable', () => {
    const result = loadConfig({
      ...minimal,
      NODE_ENV: 'production',
      PORT: '8080',
      LOG_LEVEL: 'warn',
      ALLOWED_ORIGINS: 'https://app.example.com, https://admin.example.com',
      UNRELATED: 'ignored',
    });
    expect(result).toEqual({
      ok: true,
      value: {
        nodeEnv: 'production',
        port: 8080,
        databaseUrl,
        logLevel: 'warn',
        jwtSecret: secret,
        allowedOrigins: ['https://app.example.com', 'https://admin.example.com'],
      },
    });
  });

  it('accepts the postgresql:// scheme too', () => {
    const url = 'postgresql://app:pw@db.internal:5432/app';
    expect(loadConfig({ ...minimal, DATABASE_URL: url })).toMatchObject({
      ok: true,
      value: { databaseUrl: url },
    });
  });

  it('treats empty strings as unset', () => {
    expect(loadConfig({ ...minimal, PORT: '', LOG_LEVEL: '', ALLOWED_ORIGINS: '' })).toMatchObject({
      ok: true,
      value: { port: 3000, logLevel: 'info', allowedOrigins: [] },
    });
  });

  it.each(['abc', '0', '65536', '3000.5', '-1'])('rejects PORT=%s', (port) => {
    expect(issuesFor({ ...minimal, PORT: port })).toEqual(['PORT']);
  });

  it('rejects an unknown NODE_ENV and LOG_LEVEL', () => {
    expect(issuesFor({ ...minimal, NODE_ENV: 'staging', LOG_LEVEL: 'verbose' }).sort()).toEqual([
      'LOG_LEVEL',
      'NODE_ENV',
    ]);
  });

  it('requires DATABASE_URL and JWT_SECRET', () => {
    expect(issuesFor({}).sort()).toEqual(['DATABASE_URL', 'JWT_SECRET']);
  });

  it('rejects a database URL that is not PostgreSQL', () => {
    expect(issuesFor({ ...minimal, DATABASE_URL: 'mysql://app:pw@localhost/app' })).toEqual(['DATABASE_URL']);
    expect(issuesFor({ ...minimal, DATABASE_URL: 'not a url' })).toEqual(['DATABASE_URL']);
  });

  it('rejects a JWT secret shorter than 32 characters', () => {
    expect(issuesFor({ ...minimal, JWT_SECRET: 'too-short' })).toEqual(['JWT_SECRET']);
  });

  it('rejects an origin that is not a URL', () => {
    expect(issuesFor({ ...minimal, ALLOWED_ORIGINS: 'https://ok.example.com,not-a-url' })).toEqual([
      'ALLOWED_ORIGINS',
    ]);
  });

  it('reports every problem at once', () => {
    expect(issuesFor({ PORT: 'abc', NODE_ENV: 'staging' }).sort()).toEqual([
      'DATABASE_URL',
      'JWT_SECRET',
      'NODE_ENV',
      'PORT',
    ]);
  });

  it('never puts secret values in error messages', () => {
    const shortSecret = 'leaky-secret-123';
    const badUrl = 'mysql://root:hunter2-password@localhost/app';
    const result = loadConfig({ DATABASE_URL: badUrl, JWT_SECRET: shortSecret });
    expect(result.ok).toBe(false);
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain(shortSecret);
    expect(serialized).not.toContain('hunter2-password');
  });
});
