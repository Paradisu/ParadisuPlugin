/**
 * Serves preview packs to the Minecraft client on the same computer. Blockbench lets plugins use `net` but not `http`,
 * so this answers the one kind of request the client makes: `GET /<secret>/<sha1>.zip`.
 */
import type * as Net from 'node:net';

/** Packs kept, since a client may still be downloading an earlier one. */
const KEPT = 3;
const MAX_HEADER_BYTES = 8192;

export class PackServer {
  readonly path: string;
  private readonly packs = new Map<string, Uint8Array>();
  private readonly server: Net.Server;

  constructor(net: typeof Net, path: string) {
    this.path = path;
    this.server = net.createServer(socket => this.answer(socket));
  }

  /** Listens on a free port of the loopback interface only. */
  start(): Promise<number> {
    return new Promise((resolve, reject) => {
      this.server.once('error', reject);
      this.server.listen(0, '127.0.0.1', () => resolve((this.server.address() as Net.AddressInfo).port));
    });
  }

  add(sha1: string, zip: Uint8Array): void {
    this.packs.delete(sha1);
    this.packs.set(sha1, zip);
    for (const old of [...this.packs.keys()].slice(0, -KEPT)) this.packs.delete(old);
  }

  stop(): void {
    this.server.close();
    this.packs.clear();
  }

  private answer(socket: Net.Socket): void {
    let header = '';
    socket.on('error', () => socket.destroy());
    socket.setTimeout(10_000, () => socket.destroy());
    socket.on('data', chunk => {
      header += chunk.toString('latin1');
      if (header.length > MAX_HEADER_BYTES) return socket.destroy();
      if (!header.includes('\r\n\r\n')) return;
      socket.removeAllListeners('data');
      const [, method, url] = /^(GET|HEAD) (\S+) HTTP\/1\.[01]\r\n/.exec(header) ?? [];
      const prefix = `/${this.path}/`;
      const pack = url?.startsWith(prefix) && url.endsWith('.zip') ? this.packs.get(url.slice(prefix.length, -4)) : undefined;
      if (!pack) {
        socket.end('HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n');
        return;
      }
      socket.write(
        `HTTP/1.1 200 OK\r\nContent-Type: application/zip\r\nContent-Length: ${pack.length}\r\nConnection: close\r\n\r\n`,
      );
      if (method === 'GET') socket.end(pack);
      else socket.end();
    });
  }
}
