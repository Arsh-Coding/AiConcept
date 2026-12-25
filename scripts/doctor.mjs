// `npm run doctor [checkpoint]`: checks that this machine has what the current checkpoint needs.
// Tools are added as you progress: Node and Git now, Docker from 1.4, Ubuntu on WSL from Phase 2.
// Plain JavaScript on purpose, so it runs (and tells you to upgrade) even on an old Node version.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import net from 'node:net';
import process from 'node:process';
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
  DOCKER_FROM,
  later,
  LINUX_FROM,
  parseCurrentCheckpoint,
  requirementsFor,
  summarize,
} from './doctor-lib.mjs';

const isWindows = process.platform === 'win32';

/**
 * Runs a fixed command (no user input) and captures its output.
 * @param {string} command
 * @param {string[]} args
 * @param {{ shell?: boolean, env?: NodeJS.ProcessEnv }} [options]
 */
function run(command, args, options) {
  const spawnOptions = {
    encoding: /** @type {const} */ ('utf8'),
    timeout: 20000,
    windowsHide: true,
    env: (options && options.env) || process.env,
  };
  // npm is a .cmd file on Windows and needs a shell. The command is a fixed string, so
  // passing it as one string (instead of args + shell) avoids Node's DEP0190 warning.
  const result =
    options && options.shell
      ? spawnSync([command].concat(args).join(' '), Object.assign({ shell: true }, spawnOptions))
      : spawnSync(command, args, spawnOptions);
  return {
    status: result.status,
    stdout: result.stdout || '',
    stderr: result.stderr || '',
    error: result.error ? String(result.error.message) : undefined,
  };
}

/**
 * Resolves true if something accepts TCP connections on 127.0.0.1:port.
 * @param {number} port
 * @returns {Promise<boolean>}
 */
function isListening(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host: '127.0.0.1' });
    const done = (/** @type {boolean} */ value) => {
      socket.destroy();
      resolve(value);
    };
    socket.setTimeout(500, () => done(false));
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
  });
}

/**
 * The checkpoint to check for: `npm run doctor 1.4`, or the current one in PROGRESS.md.
 * @returns {string}
 */
function targetCheckpoint() {
  const argument = process.argv[2];
  if (argument && /^(\d+\.\d+|G1)$/.test(argument)) return argument;
  try {
    return parseCurrentCheckpoint(readFileSync(new URL('../PROGRESS.md', import.meta.url), 'utf8'));
  } catch {
    return '0.1';
  }
}

async function dockerChecks() {
  const ports = [
    [5432, 'PostgreSQL'],
    [6379, 'Redis'],
    [1025, 'Mailpit SMTP'],
    [8025, 'Mailpit UI'],
    [3000, 'SaaS API'],
  ];
  const portResults = await Promise.all(
    ports.map(async ([port, service]) =>
      checkPort(Number(port), String(service), await isListening(Number(port))),
    ),
  );
  return [
    checkDockerCli(run('docker', ['--version'])),
    checkDockerDaemon(run('docker', ['version', '--format', '{{.Server.Version}}'])),
    checkCompose(run('docker', ['compose', 'version', '--short'])),
  ].concat(portResults);
}

function linuxCheck() {
  if (!isWindows) {
    return checkWsl(
      process.platform,
      { status: null, stdout: '', stderr: '' },
      { status: null, stdout: '', stderr: '' },
    );
  }
  const wslEnv = Object.assign({}, process.env, { WSL_UTF8: '1' });
  return checkWsl(
    process.platform,
    run('wsl', ['--status'], { env: wslEnv }),
    run('wsl', ['-l', '-v'], { env: wslEnv }),
  );
}

async function main() {
  const checkpoint = targetCheckpoint();
  const needs = requirementsFor(checkpoint);

  const results = [
    checkNode(process.versions.node),
    checkNpm(run('npm', ['--version'], { shell: isWindows })),
    checkGit(run('git', ['--version'])),
    checkGitIdentity(
      run('git', ['config', '--global', 'user.name']),
      run('git', ['config', '--global', 'user.email']),
    ),
    checkPath(process.cwd()),
  ]
    .concat(needs.docker ? await dockerChecks() : [later('Docker', DOCKER_FROM)])
    .concat(needs.linux ? [linuxCheck()] : [later('Ubuntu on WSL 2', LINUX_FROM)]);

  const tags = { ok: '[ok]  ', warn: '[warn]', fail: '[FAIL]', skip: '[later]' };
  console.log(`\nEnvironment check for checkpoint ${checkpoint}\n`);
  for (const result of results) {
    console.log(`${tags[result.status]} ${result.label}: ${result.detail}`);
    if (result.fix && result.status !== 'ok') console.log(`       Fix: ${result.fix}`);
  }

  const summary = summarize(results);
  console.log('');
  if (summary.failures === 0) {
    console.log(`Ready for checkpoint ${checkpoint}. Type /checkpoint-start ${checkpoint} in Kiro chat.`);
    if (!needs.docker)
      console.log(`Docker comes later: run \`npm run doctor ${DOCKER_FROM}\` when you reach ${DOCKER_FROM}.`);
  } else {
    console.log(`${summary.failures} problem(s) to fix, ${summary.warnings} warning(s).`);
    console.log('Fix the [FAIL] items, then run `npm run doctor` again.');
  }
  process.exitCode = summary.exitCode;
}

main().catch((error) => {
  console.error('The doctor itself crashed:', error);
  process.exitCode = 2;
});
