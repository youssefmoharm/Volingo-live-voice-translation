import type { ClientMessage, ServerMessage } from '@volingo/shared';

/**
 * WebSocket to the server that reconnects by itself (with back-off) when the
 * network drops, and calls `onOpen` each time so the caller can rejoin.
 */
export class Signaling {
  private ws: WebSocket | null = null;
  private closed = false;
  private retries = 0;
  private readonly url: string;
  private readonly onMessage: (msg: ServerMessage) => void;
  private readonly onOpen: () => void;
  private readonly onStatus: (online: boolean) => void;

  constructor(opts: {
    onMessage: (msg: ServerMessage) => void;
    onOpen: () => void;
    onStatus: (online: boolean) => void;
  }) {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    this.url = `${proto}://${location.host}/ws`;
    this.onMessage = opts.onMessage;
    this.onOpen = opts.onOpen;
    this.onStatus = opts.onStatus;
    this.connect();
    window.addEventListener('online', this.retryNow);
  }

  get isOpen(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  send(msg: ClientMessage): void {
    if (this.isOpen) this.ws!.send(JSON.stringify(msg));
  }

  close(): void {
    this.closed = true;
    window.removeEventListener('online', this.retryNow);
    this.ws?.close();
  }

  private retryNow = () => {
    if (!this.isOpen && !this.closed) {
      this.ws?.close();
      this.connect();
    }
  };

  private connect(): void {
    const ws = new WebSocket(this.url);
    this.ws = ws;
    ws.onopen = () => {
      this.retries = 0;
      this.onStatus(true);
      this.onOpen();
    };
    ws.onmessage = (e) => {
      try {
        this.onMessage(JSON.parse(String(e.data)) as ServerMessage);
      } catch {
        /* ignore malformed */
      }
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.onStatus(false);
      if (this.closed) return;
      const delay = Math.min(5000, 500 * 2 ** this.retries++);
      setTimeout(() => {
        if (!this.closed && this.ws === ws) this.connect();
      }, delay);
    };
  }
}
