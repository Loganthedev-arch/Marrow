import type {
  ClientToSignalingMessage,
  SignalingToClientMessage,
} from '../../types/net';

export type SignalingStatus = 'connecting' | 'connected' | 'offline';

export interface SignalingClientHandlers {
  onOpen?: () => void;
  onClose?: () => void;
  onStatusChange?: (status: SignalingStatus) => void;
  onMessage: (msg: SignalingToClientMessage) => void;
  onRttUpdate?: (rttMs: number) => void;
}

const SESSION_STORAGE_KEY = 'marrow_p2p_reconnect_v1';

export interface SavedReconnectSession {
  code: string;
  peerId: string;
  reconnectToken: string;
}

export function saveReconnectSession(session: SavedReconnectSession | null) {
  try {
    if (!session) {
      sessionStorage.removeItem(SESSION_STORAGE_KEY);
    } else {
      sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
    }
  } catch {
    // Ignore restricted storage contexts
  }
}

export function loadReconnectSession(): SavedReconnectSession | null {
  try {
    const raw = sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.code === 'string' && typeof parsed.peerId === 'string' && typeof parsed.reconnectToken === 'string') {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Lightweight WebSocket signaling client connecting to the existing Node/Express /ws endpoint.
 * Strictly handles room codes, peer roster, WebRTC SDP/ICE, and host-migration epochs.
 */
export class SignalingClient {
  private ws: WebSocket | null = null;
  private handlers: SignalingClientHandlers;
  private pendingQueue: string[] = [];
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;
  private disposed = false;
  public status: SignalingStatus = 'connecting';
  public rttMs = 0;

  constructor(handlers: SignalingClientHandlers) {
    this.handlers = handlers;
    this.connect();
  }

  public isOpen(): boolean {
    return Boolean(this.ws && this.ws.readyState === WebSocket.OPEN);
  }

  private setStatus(next: SignalingStatus) {
    if (this.status === next) return;
    this.status = next;
    this.handlers.onStatusChange?.(next);
  }

  private connect() {
    if (this.disposed || typeof window === 'undefined') return;
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${window.location.host}/ws`;
    this.setStatus('connecting');

    try {
      const ws = new WebSocket(url);
      this.ws = ws;

      ws.onopen = () => {
        this.setStatus('connected');
        // Flush any queued room/signal frames
        while (this.pendingQueue.length > 0 && ws.readyState === WebSocket.OPEN) {
          const item = this.pendingQueue.shift();
          if (item) ws.send(item);
        }
        this.startHeartbeat();
        this.handlers.onOpen?.();
      };

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as SignalingToClientMessage;
          if (msg.type === 'pong') {
            this.rttMs = Math.max(1, Math.round(performance.now() - msg.ts));
            this.handlers.onRttUpdate?.(this.rttMs);
            return;
          }
          this.handlers.onMessage(msg);
        } catch {
          // Ignore malformed frame
        }
      };

      ws.onclose = () => {
        this.stopHeartbeat();
        this.setStatus('offline');
        this.handlers.onClose?.();
        if (!this.disposed) {
          this.reconnectTimer = window.setTimeout(() => this.connect(), 2000);
        }
      };

      ws.onerror = () => {
        // onclose will handle reconnect
      };
    } catch {
      this.setStatus('offline');
    }
  }

  private startHeartbeat() {
    this.stopHeartbeat();
    this.pingTimer = window.setInterval(() => {
      if (this.isOpen()) {
        this.send({ type: 'ping', ts: performance.now() });
      }
    }, 10_000);
  }

  private stopHeartbeat() {
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  public send(msg: ClientToSignalingMessage) {
    const raw = JSON.stringify(msg);
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(raw);
    } else if (!this.disposed) {
      if (this.pendingQueue.length < 32) {
        this.pendingQueue.push(raw);
      }
    }
  }

  public dispose() {
    this.disposed = true;
    this.stopHeartbeat();
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.pendingQueue = [];
    this.ws?.close();
    this.ws = null;
  }
}
