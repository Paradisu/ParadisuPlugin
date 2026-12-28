/** Speaks the preview protocol of the Paper server's `PreviewServer`. */
export const PROTOCOL = 3;

export interface Reply {
  v: number;
  type: 'ok' | 'error' | 'pack.status';
  id?: number;
  message?: string;
  status?: string;
  session?: string;
  player?: string;
  clips?: string[];
}

export interface Paired {
  session: string;
  /** The public name of the session, which its pack namespace uses. */
  sessionId: string;
  player: string;
}

interface Pending {
  resolve: (reply: Reply) => void;
  reject: (error: Error) => void;
}

export class PreviewClient {
  onStatus: (status: string) => void = () => {};
  /** Told the close code, unless the connection was closed with {@link close}. */
  onClose: (code: number) => void = () => {};
  /** An error which answers no request, such as a refused {@link send}. */
  onError: (message: string) => void = () => {};
  private socket: WebSocket | undefined;
  private readonly pending = new Map<number, Pending>();
  private nextId = 1;

  connect(url: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const socket = new WebSocket(url);
      socket.onopen = () => {
        this.socket = socket;
        resolve();
      };
      socket.onerror = () => reject(new Error(`Could not connect to ${url}`));
      socket.onmessage = event => this.receive(String(event.data));
      socket.onclose = event => {
        if (this.socket !== socket) return;
        this.socket = undefined;
        this.fail('The server closed the connection');
        this.onClose(event?.code ?? 1006);
      };
    });
  }

  get connected(): boolean {
    return this.socket !== undefined;
  }

  /** Closes the connection on purpose: whatever is waiting fails now, and `onClose` is not called. */
  close(): void {
    const socket = this.socket;
    this.socket = undefined;
    this.fail('The connection was closed');
    socket?.close();
  }

  /** Sends a message and waits for its `ok`; an `error` reply rejects. */
  request<T = Reply>(type: string, fields: object = {}): Promise<T> {
    const socket = this.socket;
    if (!socket) return Promise.reject(new Error('Not connected'));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as Pending['resolve'], reject });
      socket.send(JSON.stringify({ v: PROTOCOL, id, type, ...fields }));
    });
  }

  /** Sends a message which has no reply. Does nothing when not connected. */
  send(type: string, fields: object = {}): void {
    this.socket?.send(JSON.stringify({ v: PROTOCOL, type, ...fields }));
  }

  private fail(message: string): void {
    for (const { reject } of this.pending.values()) reject(new Error(message));
    this.pending.clear();
  }

  private receive(text: string): void {
    const reply = JSON.parse(text) as Reply;
    if (reply.type === 'pack.status') return this.onStatus(reply.status ?? '');
    if (reply.id === undefined && reply.type === 'error') return this.onError(reply.message ?? 'The server refused');
    const waiting = reply.id === undefined ? undefined : this.pending.get(reply.id);
    if (!waiting) return;
    this.pending.delete(reply.id!);
    if (reply.type === 'ok') waiting.resolve(reply);
    else waiting.reject(new Error(reply.message ?? 'The server refused'));
  }
}
