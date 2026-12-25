/**
 * Provided test helper (not an exercise): a raw TCP server that plays a scripted HTTP response;
 * don't change it.
 *
 * It reads the request head (everything up to the first blank line), records it, then hands the
 * connection to a script. The script writes the response in pieces, each as its own write with
 * a pause after it, so the bytes reach your client split at awkward places, the way they can on
 * a real network. TCP is a byte stream: nothing guarantees that one `write()` on one side is one
 * `'data'` event on the other.
 */
import net from 'node:net';

export interface Reply {
  /** Writes one piece, then yields to the event loop so it arrives on its own. */
  send(piece: string | Buffer): Promise<void>;
  /** Sends each piece separately. */
  sendAll(pieces: readonly (string | Buffer)[]): Promise<void>;
  /** Closes the connection (sends FIN), which ends a body framed by the connection closing. */
  end(): void;
}

export interface ScriptedServer {
  /** `http://127.0.0.1:<port>` */
  readonly url: string;
  readonly port: number;
  /** The raw request heads received so far, including the final blank line. */
  readonly requests: readonly string[];
  close(): Promise<void>;
}

export type Script = (reply: Reply, request: string) => Promise<void> | void;

const yieldToEventLoop = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

/** Splits text or bytes into pieces of `size` bytes; `size` 1 sends byte by byte. */
export function pieces(data: string | Buffer, size: number): Buffer[] {
  const bytes = typeof data === 'string' ? Buffer.from(data, 'latin1') : data;
  const result: Buffer[] = [];
  for (let start = 0; start < bytes.length; start += size) result.push(bytes.subarray(start, start + size));
  return result;
}

/** Starts a server on 127.0.0.1 with a random free port. Every connection runs `script`. */
export async function startScriptedServer(script: Script): Promise<ScriptedServer> {
  const requests: string[] = [];
  const sockets = new Set<net.Socket>();

  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.setNoDelay(true);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => undefined); // a client that hangs up mid-response is fine here

    let received = Buffer.alloc(0);
    let started = false;
    socket.on('data', (chunk: Buffer) => {
      if (started) return;
      received = Buffer.concat([received, chunk]);
      const end = received.indexOf('\r\n\r\n');
      if (end === -1) return;
      started = true;
      const head = received.subarray(0, end + 4).toString('latin1');
      requests.push(head);
      const reply: Reply = {
        async send(piece) {
          if (socket.destroyed) return;
          await new Promise<void>((resolve) => {
            socket.write(piece, () => {
              resolve();
            });
          });
          await yieldToEventLoop();
        },
        async sendAll(list) {
          for (const piece of list) await reply.send(piece);
        },
        end() {
          socket.end();
        },
      };
      Promise.resolve(script(reply, head)).catch(() => {
        socket.destroy();
      });
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      resolve();
    });
  });
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('Expected a TCP address');

  return {
    url: `http://127.0.0.1:${address.port}`,
    port: address.port,
    requests,
    async close() {
      for (const socket of sockets) socket.destroy();
      await new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
      });
    },
  };
}
