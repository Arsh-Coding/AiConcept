/**
 * Provided experiment (not an exercise): see which side closes an idle keep-alive connection first.
 *
 * Run from the workspace root:
 *   node labs/exercises/3.5-ecs/experiments/keep-alive-race.ts [serverKeepAliveMs] [reuseAfterMs ...]
 * Defaults: a server with keepAliveTimeout 1000 ms, reused after 900, 990, 1010 and 1100 ms.
 *
 * A Node server closes an idle connection `keepAliveTimeout` after its last response (the 1 s
 * `keepAliveTimeoutBuffer` is set to 0 here so the numbers line up). The client behaves like a load
 * balancer with a connection pool: after the first response it keeps the socket and sends the
 * next request on it after `reuseAfterMs`. If the server's close arrived first, that request has
 * nowhere to go. An ALB that already saw the close opens a new connection; it returns a 502 when
 * the close and a new request cross on the wire, which is why the errors are intermittent. Fix:
 * make the ALB the side that closes first (Node's keepAliveTimeout above the ALB idle timeout).
 *
 * Record the table in labs/exercises/3.5-ecs/NOTES.md, then rerun with a server timeout above every
 * reuse delay. Don't change this file; pass different numbers on the command line.
 */
import { once } from 'node:events';
import http from 'node:http';
import net, { type AddressInfo } from 'node:net';
import { performance } from 'node:perf_hooks';
import { setTimeout as sleep } from 'node:timers/promises';

const REQUEST = 'GET / HTTP/1.1\r\nHost: localhost\r\n\r\n';

const [serverArg, ...reuseArgs] = process.argv.slice(2);
const serverKeepAliveMs = Number(serverArg ?? '1000');
const reuseDelays = reuseArgs.length > 0 ? reuseArgs.map(Number) : [900, 990, 1010, 1100];

interface Trial {
  readonly reuseAfterMs: number;
  readonly result: string;
}

async function until(condition: () => boolean, timeoutMs: number): Promise<void> {
  const deadline = performance.now() + timeoutMs;
  while (!condition() && performance.now() < deadline) await sleep(1);
}

async function trial(port: number, reuseAfterMs: number): Promise<Trial> {
  const socket = net.connect(port, '127.0.0.1');
  socket.setEncoding('utf8');
  const chunks: string[] = [];
  const closes: number[] = [];
  const errors: string[] = [];
  socket.on('data', (chunk: string) => chunks.push(chunk));
  socket.on('end', () => closes.push(performance.now()));
  socket.on('error', (error: NodeJS.ErrnoException) => errors.push(error.code ?? error.message));
  await once(socket, 'connect');

  const responses = () => chunks.join('').split('HTTP/1.1 200').length - 1;
  socket.write(REQUEST);
  await until(() => responses() === 1, 2_000);
  const firstResponseAt = performance.now();

  await sleep(reuseAfterMs);
  const closedAt = closes[0];
  if (closedAt !== undefined) {
    socket.destroy();
    const after = Math.round(closedAt - firstResponseAt);
    return { reuseAfterMs, result: `server closed after ${after} ms, before the reuse (a pool reconnects)` };
  }
  socket.write(REQUEST);
  await until(() => responses() === 2 || closes.length > 0 || errors.length > 0, 500);
  socket.destroy();

  if (responses() === 2) return { reuseAfterMs, result: 'answered on the reused connection' };
  const reason = errors[0] ?? 'closed without an answer';
  // This is the case an ALB reports as a 502: the request went out on a connection being closed.
  return { reuseAfterMs, result: `request lost (${reason}): an ALB would answer 502` };
}

const server = http.createServer(
  { keepAliveTimeout: serverKeepAliveMs, keepAliveTimeoutBuffer: 0 },
  (_req, res) => {
    res.end('ok');
  },
);
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const { port } = server.address() as AddressInfo;

console.log(`Server keepAliveTimeout: ${serverKeepAliveMs} ms\n`);
console.log('| Reuse after (ms) | Result |');
console.log('| ---------------- | ------ |');
for (const delay of reuseDelays) {
  const { reuseAfterMs, result } = await trial(port, delay);
  console.log(`| ${reuseAfterMs} | ${result} |`);
}
server.close();
