import { describe, expect, it } from 'vitest';
import {
  checkCompose,
  checkDockerCli,
  checkDockerDaemon,
  checkGit,
  checkGitIdentity,
  checkNode,
  checkNpm,
  checkPath,
  checkPort,
  checkWsl,
  later,
  parseCurrentCheckpoint,
  parseVersion,
  requirementsFor,
  summarize,
} from '../scripts/doctor-lib.mjs';

describe('staged requirements', () => {
  it('reads the current checkpoint from PROGRESS.md', () => {
    expect(parseCurrentCheckpoint('# Progress\n\n**Current checkpoint:** 1.4 SaaS skeleton + CI\n')).toBe(
      '1.4',
    );
    expect(parseCurrentCheckpoint('**Current checkpoint:** G1 Start applying')).toBe('G1');
    expect(parseCurrentCheckpoint('no marker here')).toBe('0.1');
  });

  it('needs only Node and Git before 1.4', () => {
    expect(requirementsFor('0.1')).toEqual({ docker: false, linux: false });
    expect(requirementsFor('1.3')).toEqual({ docker: false, linux: false });
  });

  it('adds Docker from 1.4 and Ubuntu on WSL from Phase 2', () => {
    expect(requirementsFor('1.4')).toEqual({ docker: true, linux: false });
    expect(requirementsFor('1.12')).toEqual({ docker: true, linux: false });
    expect(requirementsFor('2.1')).toEqual({ docker: true, linux: true });
    expect(requirementsFor('G1')).toEqual({ docker: true, linux: true });
  });

  it('marks checks that are not needed yet', () => {
    const result = later('Docker', '1.4');
    expect(result.status).toBe('skip');
    expect(result.detail).toContain('1.4');
  });
});

const ok = (stdout: string) => ({ status: 0, stdout, stderr: '' });
const failed = (stderr: string) => ({ status: 1, stdout: '', stderr });
const missing = { status: null, stdout: '', stderr: '', error: 'ENOENT' };

describe('parseVersion', () => {
  it.each([
    ['v26.1.0', [26, 1, 0]],
    ['26.0.0', [26, 0, 0]],
    ['git version 2.55.0.windows.5', [2, 55, 0]],
    ['Docker Compose version v5.5.1', [5, 5, 1]],
    ['2.39.1-desktop.1', [2, 39, 1]],
  ])('%s', (input, expected) => {
    expect(parseVersion(input)).toEqual(expected);
  });

  it('returns null when there is no version', () => {
    expect(parseVersion('command not found')).toBeNull();
  });
});

describe('checkNode', () => {
  it('passes on Node 24.12 or newer', () => {
    expect(checkNode('24.12.0').status).toBe('ok');
    expect(checkNode('24.21.0').status).toBe('ok');
    expect(checkNode('26.2.0').status).toBe('ok');
  });

  it.each(['24.11.1', '22.22.0', '20.19.0', '18.20.4', '14.21.3'])(
    'fails on Node %s with the minimum and an install hint',
    (version) => {
      const result = checkNode(version);
      expect(result.status).toBe('fail');
      expect(result.detail).toContain(version);
      expect(result.detail).toContain('24.12.0');
      expect(result.fix).toMatch(/nodejs\.org/);
    },
  );
});

describe('checkNpm', () => {
  it('passes on npm 10 or newer', () => {
    expect(checkNpm(ok('11.19.0\n')).status).toBe('ok');
  });

  it('fails on old or missing npm', () => {
    expect(checkNpm(ok('8.19.4')).status).toBe('fail');
    expect(checkNpm(missing).status).toBe('fail');
  });
});

describe('checkGit', () => {
  it('passes on Git 2.40 or newer', () => {
    expect(checkGit(ok('git version 2.55.0.windows.5')).status).toBe('ok');
  });

  it('fails when Git is missing', () => {
    expect(checkGit(missing).status).toBe('fail');
  });
});

describe('checkGitIdentity', () => {
  it('passes when name and email are set', () => {
    expect(checkGitIdentity(ok('Arshpreet Singh\n'), ok('me@example.com\n')).status).toBe('ok');
  });

  it('warns when either is missing', () => {
    const result = checkGitIdentity(ok(''), failed(''));
    expect(result.status).toBe('warn');
    expect(result.fix).toContain('git config --global user.email');
  });
});

describe('Docker checks', () => {
  it('fails when the Docker CLI is missing', () => {
    expect(checkDockerCli(missing).status).toBe('fail');
    expect(checkDockerCli(ok('Docker version 29.8.1, build 4a63305')).status).toBe('ok');
  });

  it('fails with a "start Docker Desktop" hint when the daemon is not reachable', () => {
    const result = checkDockerDaemon(
      failed('failed to connect to the docker API at npipe:////./pipe/dockerDesktopLinuxEngine'),
    );
    expect(result.status).toBe('fail');
    expect(result.fix).toMatch(/Docker Desktop/);
    expect(checkDockerDaemon(ok('29.8.1\n')).status).toBe('ok');
  });

  it('requires Compose v2 or newer (the `docker compose` plugin)', () => {
    expect(checkCompose(ok('5.5.1\n')).status).toBe('ok');
    expect(checkCompose(ok('v2.39.1-desktop.1')).status).toBe('ok');
    expect(checkCompose(ok('1.29.2')).status).toBe('fail');
    expect(checkCompose(failed("docker: 'compose' is not a docker command.")).status).toBe('fail');
  });
});

describe('checkWsl', () => {
  const status = 'Default Distribution: docker-desktop\r\nDefault Version: 2\r\n';
  const listWithUbuntu =
    '  NAME              STATE           VERSION\r\n* docker-desktop    Running         2\r\n  Ubuntu-24.04      Stopped         2\r\n';
  const listWithoutUbuntu =
    '  NAME              STATE           VERSION\r\n* docker-desktop    Running         2\r\n';

  it('is skipped outside Windows', () => {
    expect(checkWsl('linux', missing, missing).status).toBe('skip');
  });

  it('passes with WSL 2 and an Ubuntu distribution', () => {
    expect(checkWsl('win32', ok(status), ok(listWithUbuntu)).status).toBe('ok');
  });

  it('handles UTF-16 output that arrives with null bytes', () => {
    const utf16ish = listWithUbuntu.split('').join('\u0000');
    expect(checkWsl('win32', ok(status.split('').join('\u0000')), ok(utf16ish)).status).toBe('ok');
  });

  it('warns when Ubuntu is missing (needed from Phase 2)', () => {
    const result = checkWsl('win32', ok(status), ok(listWithoutUbuntu));
    expect(result.status).toBe('warn');
    expect(result.fix).toContain('wsl --install -d Ubuntu');
  });

  it('fails when WSL is not installed or defaults to version 1', () => {
    expect(checkWsl('win32', missing, missing).status).toBe('fail');
    expect(checkWsl('win32', ok('Default Version: 1'), ok(listWithUbuntu)).status).toBe('fail');
  });
});

describe('checkPath', () => {
  it('passes for a path without spaces', () => {
    expect(checkPath('C:\\dev\\ai-learning').status).toBe('ok');
  });

  it('warns for a path with spaces', () => {
    const result = checkPath('C:\\Users\\ACER\\Desktop\\Ai learning');
    expect(result.status).toBe('warn');
    expect(result.detail).toContain('space');
  });
});

describe('checkPort', () => {
  it('passes when the port is free and warns when something listens on it', () => {
    expect(checkPort(5432, 'PostgreSQL', false).status).toBe('ok');
    const busy = checkPort(5432, 'PostgreSQL', true);
    expect(busy.status).toBe('warn');
    expect(busy.fix).toContain('POSTGRES_PORT');
  });
});

describe('summarize', () => {
  it('counts failures and warnings and sets the exit code', () => {
    const summary = summarize([
      { status: 'ok', label: 'a', detail: '' },
      { status: 'warn', label: 'b', detail: '' },
      { status: 'fail', label: 'c', detail: '' },
      { status: 'skip', label: 'd', detail: '' },
    ]);
    expect(summary).toEqual({ failures: 1, warnings: 1, exitCode: 1 });
    expect(summarize([{ status: 'ok', label: 'a', detail: '' }]).exitCode).toBe(0);
  });
});
