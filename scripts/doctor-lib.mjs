// Pure check functions for `npm run doctor`.
// Plain JavaScript with conservative syntax on purpose: it must run on old Node versions
// so it can tell you to upgrade. Each check takes command results and returns a result object.

/**
 * @typedef {'ok' | 'warn' | 'fail' | 'skip'} Status
 * @typedef {{ status: Status, label: string, detail: string, fix?: string }} CheckResult
 * @typedef {{ status: number | null, stdout: string, stderr: string, error?: string }} CommandResult
 */

// The program runs on Node 24. Running .ts files directly (type stripping) is stable from 24.12.
const MINIMUM_NODE = [24, 12, 0];

/**
 * Extracts the first `major.minor.patch` (or `major.minor`) version from a string.
 * @param {string} text
 * @returns {number[] | null}
 */
export function parseVersion(text) {
  const match = /(\d+)\.(\d+)(?:\.(\d+))?/.exec(text);
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3] || 0)];
}

/**
 * Compares two [major, minor, patch] versions: negative, zero or positive.
 * @param {number[]} a
 * @param {number[]} b
 * @returns {number}
 */
export function compareVersions(a, b) {
  for (let i = 0; i < 3; i += 1) {
    const difference = (a[i] || 0) - (b[i] || 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

/**
 * @param {CommandResult} result
 * @returns {boolean}
 */
function succeeded(result) {
  return result.status === 0 && !result.error;
}

/**
 * Removes null bytes (wsl.exe can print UTF-16) and normalizes line endings.
 * @param {string} text
 * @returns {string}
 */
function clean(text) {
  return text.split('\u0000').join('').replace(/\r\n/g, '\n');
}

/**
 * @param {string} nodeVersion e.g. process.versions.node
 * @returns {CheckResult}
 */
export function checkNode(nodeVersion) {
  const version = parseVersion(nodeVersion);
  const label = 'Node.js';
  const minimum = MINIMUM_NODE.join('.');
  if (version && compareVersions(version, MINIMUM_NODE) >= 0)
    return { status: 'ok', label, detail: nodeVersion };
  return {
    status: 'fail',
    label,
    detail: `${nodeVersion} found, need ${minimum} or newer (it runs TypeScript files directly)`,
    fix: 'Install the latest Node 24 from https://nodejs.org (it replaces your current Node), then open a new terminal.',
  };
}

/**
 * @param {CommandResult} result output of `npm --version`
 * @returns {CheckResult}
 */
export function checkNpm(result) {
  const label = 'npm';
  const version = succeeded(result) ? parseVersion(result.stdout) : null;
  if (version && version[0] >= 10) return { status: 'ok', label, detail: result.stdout.trim() };
  return {
    status: 'fail',
    label,
    detail: version ? `${result.stdout.trim()} found, need 10 or newer` : 'not found',
    fix: 'npm ships with Node.js. Installing a current Node LTS gives you a current npm.',
  };
}

/**
 * @param {CommandResult} result output of `git --version`
 * @returns {CheckResult}
 */
export function checkGit(result) {
  const label = 'Git';
  const version = succeeded(result) ? parseVersion(result.stdout) : null;
  if (version && (version[0] > 2 || (version[0] === 2 && version[1] >= 40))) {
    return { status: 'ok', label, detail: result.stdout.trim() };
  }
  return {
    status: 'fail',
    label,
    detail: version ? `${result.stdout.trim()} found, need 2.40 or newer` : 'not found',
    fix: 'Install Git for Windows: winget install Git.Git',
  };
}

/**
 * @param {CommandResult} name output of `git config --global user.name`
 * @param {CommandResult} email output of `git config --global user.email`
 * @returns {CheckResult}
 */
export function checkGitIdentity(name, email) {
  const label = 'Git identity';
  const hasName = succeeded(name) && name.stdout.trim() !== '';
  const hasEmail = succeeded(email) && email.stdout.trim() !== '';
  if (hasName && hasEmail)
    return { status: 'ok', label, detail: `${name.stdout.trim()} <${email.stdout.trim()}>` };
  return {
    status: 'warn',
    label,
    detail: 'user.name or user.email is not set, so commits will fail',
    fix: 'git config --global user.name "Your Name" && git config --global user.email "you@example.com"',
  };
}

/**
 * @param {CommandResult} result output of `docker --version`
 * @returns {CheckResult}
 */
export function checkDockerCli(result) {
  const label = 'Docker CLI';
  if (succeeded(result)) return { status: 'ok', label, detail: result.stdout.trim() };
  return {
    status: 'fail',
    label,
    detail: 'not found',
    fix: 'Install Docker Desktop with the WSL 2 backend: winget install Docker.DockerDesktop. See checkpoint 0.1.',
  };
}

/**
 * @param {CommandResult} result output of `docker version --format {{.Server.Version}}`
 * @returns {CheckResult}
 */
export function checkDockerDaemon(result) {
  const label = 'Docker engine';
  if (succeeded(result) && result.stdout.trim() !== '') {
    return { status: 'ok', label, detail: `running (server ${result.stdout.trim()})` };
  }
  return {
    status: 'fail',
    label,
    detail: 'not reachable, so labs and tests that use containers will fail',
    fix: 'Start Docker Desktop and wait until it says "Engine running", then run the doctor again.',
  };
}

/**
 * @param {CommandResult} result output of `docker compose version --short`
 * @returns {CheckResult}
 */
export function checkCompose(result) {
  const label = 'Docker Compose';
  const version = succeeded(result) ? parseVersion(result.stdout) : null;
  if (version && version[0] >= 2) return { status: 'ok', label, detail: result.stdout.trim() };
  return {
    status: 'fail',
    label,
    detail: version
      ? `${result.stdout.trim()} is the old docker-compose v1`
      : 'the `docker compose` plugin was not found',
    fix: 'Update Docker Desktop. It includes the `docker compose` plugin (v2 or newer).',
  };
}

/**
 * @param {string} platform process.platform
 * @param {CommandResult} status output of `wsl --status`
 * @param {CommandResult} list output of `wsl -l -v`
 * @returns {CheckResult}
 */
export function checkWsl(platform, status, list) {
  const label = 'WSL';
  if (platform !== 'win32') return { status: 'skip', label, detail: 'not Windows' };
  if (!succeeded(status)) {
    return {
      status: 'fail',
      label,
      detail: 'not installed',
      fix: 'Run `wsl --install` in an administrator PowerShell, then restart Windows.',
    };
  }
  const defaultVersion = /Default Version:\s*(\d)/i.exec(clean(status.stdout));
  if (defaultVersion && defaultVersion[1] !== '2') {
    return {
      status: 'fail',
      label,
      detail: `default version is ${defaultVersion[1]}, Docker Desktop needs WSL 2`,
      fix: 'wsl --set-default-version 2',
    };
  }
  const distributions = clean(list.stdout)
    .split('\n')
    .slice(1)
    .map((line) => line.replace(/^\s*\*?\s*/, '').split(/\s+/)[0] || '')
    .filter((name) => name !== '');
  if (!distributions.some((name) => /^ubuntu/i.test(name))) {
    return {
      status: 'warn',
      label,
      detail: 'WSL 2 works, but no Ubuntu distribution is installed (you need it from Phase 2)',
      fix: 'wsl --install -d Ubuntu',
    };
  }
  return { status: 'ok', label, detail: `WSL 2 with ${distributions.join(', ')}` };
}

/**
 * @param {string} cwd
 * @returns {CheckResult}
 */
export function checkPath(cwd) {
  const label = 'Folder path';
  if (!/\s/.test(cwd)) return { status: 'ok', label, detail: cwd };
  return {
    status: 'warn',
    label,
    detail: `"${cwd}" contains a space. The program's scripts quote paths, but some tools break on spaces`,
    fix: 'If a tool fails with a path error, move this folder to a path without spaces, e.g. C:\\dev\\ai-learning.',
  };
}

/** @type {Record<number, string>} */
const PORT_ENV = {
  5432: 'POSTGRES_PORT',
  6379: 'REDIS_PORT',
  8025: 'MAILPIT_UI_PORT',
  1025: 'MAILPIT_SMTP_PORT',
  3000: 'PORT',
};

/**
 * @param {number} port
 * @param {string} service
 * @param {boolean} inUse
 * @returns {CheckResult}
 */
export function checkPort(port, service, inUse) {
  const label = `Port ${port} (${service})`;
  if (!inUse) return { status: 'ok', label, detail: 'free' };
  const envName = PORT_ENV[port] || 'the port';
  return {
    status: 'warn',
    label,
    detail: 'something is already listening on it',
    fix:
      `If it's the SaaS project's own Compose stack, ignore this. Otherwise stop the other service ` +
      `or set ${envName} in projects/saas-platform/.env.`,
  };
}

/** Checkpoints that first need each tool. */
export const DOCKER_FROM = '1.4';
export const LINUX_FROM = '2.1';

/**
 * Reads the "Current checkpoint" line of PROGRESS.md. Defaults to 0.1.
 * @param {string} progressText
 * @returns {string}
 */
export function parseCurrentCheckpoint(progressText) {
  const match = /\*\*Current checkpoint:\*\*\s*(\d+\.\d+|G1)\b/.exec(progressText);
  return match ? match[1] : '0.1';
}

/**
 * Orders checkpoint IDs: 1.10 comes after 1.9, and G1 sits between Phase 2 and Phase 3.
 * @param {string} id
 * @returns {number}
 */
function checkpointRank(id) {
  if (id === 'G1') return 2 * 1000 + 999;
  const parts = id.split('.');
  return Number(parts[0]) * 1000 + Number(parts[1] || 0);
}

/**
 * Which optional tools the given checkpoint needs.
 * @param {string} checkpoint
 * @returns {{ docker: boolean, linux: boolean }}
 */
export function requirementsFor(checkpoint) {
  const rank = checkpointRank(checkpoint);
  return { docker: rank >= checkpointRank(DOCKER_FROM), linux: rank >= checkpointRank(LINUX_FROM) };
}

/**
 * A check that isn't needed yet.
 * @param {string} label
 * @param {string} from
 * @returns {CheckResult}
 */
export function later(label, from) {
  return { status: 'skip', label, detail: `not needed until checkpoint ${from}` };
}

/**
 * @param {CheckResult[]} results
 * @returns {{ failures: number, warnings: number, exitCode: number }}
 */
export function summarize(results) {
  const failures = results.filter((result) => result.status === 'fail').length;
  const warnings = results.filter((result) => result.status === 'warn').length;
  return { failures, warnings, exitCode: failures > 0 ? 1 : 0 };
}
