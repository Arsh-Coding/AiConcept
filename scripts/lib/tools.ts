import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = fileURLToPath(new URL('../../', import.meta.url));
export const EXERCISES = path.join(ROOT, 'labs', 'exercises');

const require = createRequire(import.meta.url);

/** Absolute path of a package's bin script, so tools run through Node without a shell. */
function binPath(packageName: string, binName: string): string {
  const manifestPath = require.resolve(`${packageName}/package.json`);
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
    bin?: string | Record<string, string>;
  };
  const bin = typeof manifest.bin === 'string' ? manifest.bin : manifest.bin?.[binName];
  if (bin === undefined) throw new Error(`${packageName} has no "${binName}" bin`);
  return path.join(path.dirname(manifestPath), bin);
}

const TOOLS = {
  tsc: () => binPath('@typescript/native', 'tsc'),
  vitest: () => binPath('vitest', 'vitest'),
} as const;

/** Runs a dev tool with output streamed to the terminal. Returns true if it exited with code 0. */
export function runTool(
  tool: keyof typeof TOOLS,
  args: readonly string[],
  env: NodeJS.ProcessEnv = {},
): boolean {
  const result = spawnSync(process.execPath, [TOOLS[tool](), ...args], {
    cwd: ROOT,
    stdio: 'inherit',
    env: { ...process.env, ...env },
  });
  if (result.error) throw result.error;
  return result.status === 0;
}

/** Lab folder names under labs/exercises, e.g. "1.1-typescript", sorted by checkpoint. */
export function listLabs(): string[] {
  return readdirSync(EXERCISES, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && /^\d+\.\d+-/.test(entry.name))
    .map((entry) => entry.name)
    .sort((a, b) => {
      const [aMajor = 0, aMinor = 0] = (a.split('-')[0] ?? '').split('.').map(Number);
      const [bMajor = 0, bMinor = 0] = (b.split('-')[0] ?? '').split('.').map(Number);
      return aMajor - bMajor || aMinor - bMinor;
    });
}

export function findLab(id: string): string | undefined {
  return listLabs().find((name) => name.startsWith(`${id}-`));
}

/** Labs whose tests start containers (they import Testcontainers somewhere). */
export function labNeedsDocker(lab: string): boolean {
  const dir = path.join(EXERCISES, lab);
  const files = readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((file) =>
    file.endsWith('.ts'),
  );
  return files.some((file) => readFileSync(path.join(dir, file), 'utf8').includes('testcontainers'));
}

/** True when the Docker engine answers. */
export function dockerAvailable(): boolean {
  const result = spawnSync('docker', ['version', '--format', '{{.Server.Version}}'], {
    encoding: 'utf8',
    timeout: 20_000,
    windowsHide: true,
  });
  return result.status === 0 && result.stdout.trim() !== '';
}

export const DOCKER_HINT =
  'Start Docker Desktop (setup is in checkpoint 1.4), wait for "Engine running", then run `npm run doctor 1.4`.';

export function heading(text: string): void {
  console.log(`\n=== ${text} ===\n`);
}
