import crypto from 'crypto';
import type { BossId } from '../types/game.ts';
import type {
  ClientToSignalingMessage,
  SignalingPeerSummary,
  SignalingToClientMessage,
} from '../types/net.ts';

export const MAX_PLAYERS_PER_ROOM = 10;
export const ROOM_CODE_LENGTH = 6;
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const PEER_RECONNECT_GRACE_MS = 20_000;
export const HOST_MIGRATION_GRACE_MS = 4_000;
export const EMPTY_ROOM_TTL_MS = 60_000;
export const IDLE_ROOM_TTL_MS = 2 * 60 * 60 * 1000;
export const MAX_SIGNALING_PAYLOAD_BYTES = 16 * 1024;

/** Public STUN-only ICE server list (direct P2P only; no TURN relay). */
export const PUBLIC_STUN_ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

export interface SignalingSocket {
  send(payload: string): void;
  close(code?: number, reason?: string): void;
  isOpen(): boolean;
}

export interface SignalingPeerRecord {
  peerId: string;
  callsign: string;
  reconnectToken: string;
  socket: SignalingSocket | null;
  connected: boolean;
  joinedAt: number;
  lastSeenAt: number;
  rttMs: number;
  disconnectedAt?: number;
}

export interface SignalingRoomRecord {
  code: string;
  hostId: string;
  hostEpoch: number;
  bossId: BossId;
  inMission: boolean;
  locked: boolean;
  createdAt: number;
  lastActivityAt: number;
  peers: Map<string, SignalingPeerRecord>;
  bannedPeerIds: Set<string>;
  hostUnreachableReports: Set<string>;
}

export function normalizeRoomCode(raw: string): string {
  return String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 8);
}

export function formatRoomCode(code: string): string {
  const clean = normalizeRoomCode(code);
  if (clean.length === 6) {
    return `${clean.slice(0, 3)}-${clean.slice(3)}`;
  }
  return clean;
}

function sanitizeCallsign(raw: unknown, fallback: string): string {
  const s = String(raw ?? '')
    .replace(/[\r\n\t]/g, ' ')
    .trim()
    .slice(0, 20);
  return s || fallback;
}

interface RateBucket {
  count: number;
  resetAt: number;
}

export class SignalingRoomManager {
  public readonly rooms = new Map<string, SignalingRoomRecord>();
  private socketContext = new Map<SignalingSocket, { code: string; peerId: string }>();
  private rateBuckets = new Map<string, RateBucket>();
  private nowFn: () => number;

  constructor(nowFn: () => number = () => Date.now()) {
    this.nowFn = nowFn;
  }

  public getRoomSummary(rawCode: string) {
    const code = normalizeRoomCode(rawCode);
    const room = this.rooms.get(code);
    if (!room) return null;
    return {
      code: room.code,
      bossId: room.bossId,
      inMission: room.inMission,
      locked: room.locked,
      playerCount: room.peers.size,
      maxPlayers: MAX_PLAYERS_PER_ROOM,
    };
  }

  private checkRateLimit(key: string, maxRequests: number, windowMs: number): boolean {
    const now = this.nowFn();
    const bucket = this.rateBuckets.get(key);
    if (!bucket || now >= bucket.resetAt) {
      this.rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
      return true;
    }
    if (bucket.count >= maxRequests) {
      return false;
    }
    bucket.count++;
    return true;
  }

  private generateRoomCode(): string {
    for (let attempt = 0; attempt < 64; attempt++) {
      const bytes = crypto.randomBytes(ROOM_CODE_LENGTH);
      let code = '';
      for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
        code += ROOM_CODE_ALPHABET[bytes[i] % ROOM_CODE_ALPHABET.length];
      }
      if (!this.rooms.has(code)) return code;
    }
    throw new Error('Failed to allocate unique room code');
  }

  private generateToken(): string {
    return crypto.randomBytes(18).toString('base64url');
  }

  private send(socket: SignalingSocket | null, msg: SignalingToClientMessage) {
    if (!socket || !socket.isOpen()) return;
    socket.send(JSON.stringify(msg));
  }

  private serializePeers(room: SignalingRoomRecord): SignalingPeerSummary[] {
    return Array.from(room.peers.values())
      .sort((a, b) => a.joinedAt - b.joinedAt)
      .map((p) => ({
        peerId: p.peerId,
        callsign: p.callsign,
        connected: p.connected,
        joinedAt: p.joinedAt,
        rttMs: p.rttMs,
      }));
  }

  private broadcastPeers(room: SignalingRoomRecord) {
    const payload: SignalingToClientMessage = {
      type: 'room:peers',
      code: room.code,
      hostId: room.hostId,
      hostEpoch: room.hostEpoch,
      bossId: room.bossId,
      inMission: room.inMission,
      locked: room.locked,
      peers: this.serializePeers(room),
    };
    const raw = JSON.stringify(payload);
    for (const peer of room.peers.values()) {
      if (peer.socket && peer.socket.isOpen()) {
        peer.socket.send(raw);
      }
    }
  }

  private broadcastRoom(room: SignalingRoomRecord, msg: SignalingToClientMessage, excludePeerId?: string) {
    const raw = JSON.stringify(msg);
    for (const peer of room.peers.values()) {
      if (excludePeerId && peer.peerId === excludePeerId) continue;
      if (peer.socket && peer.socket.isOpen()) {
        peer.socket.send(raw);
      }
    }
  }

  public handleMessage(socket: SignalingSocket, rawData: string, clientIp = 'unknown') {
    if (Buffer.byteLength(rawData, 'utf8') > MAX_SIGNALING_PAYLOAD_BYTES) {
      this.send(socket, { type: 'room:error', message: 'Signaling payload too large.' });
      return;
    }

    let msg: ClientToSignalingMessage;
    try {
      msg = JSON.parse(rawData) as ClientToSignalingMessage;
    } catch {
      this.send(socket, { type: 'room:error', message: 'Malformed signaling message.' });
      return;
    }

    if (!msg || typeof msg.type !== 'string') return;
    const now = this.nowFn();

    switch (msg.type) {
      case 'ping': {
        const ctx = this.socketContext.get(socket);
        if (ctx) {
          const room = this.rooms.get(ctx.code);
          const peer = room?.peers.get(ctx.peerId);
          if (peer) peer.lastSeenAt = now;
          if (room) room.lastActivityAt = now;
        }
        this.send(socket, { type: 'pong', ts: Number(msg.ts) || now, serverTime: now });
        return;
      }

      case 'room:create': {
        if (!this.checkRateLimit(`create:${clientIp}`, 15, 60_000)) {
          this.send(socket, { type: 'room:error', message: 'Too many rooms created. Try again shortly.' });
          return;
        }
        this.detachSocket(socket, true);

        const peerId = String(msg.peerId || `op_${crypto.randomBytes(4).toString('hex')}`).slice(0, 32);
        const callsign = sanitizeCallsign(msg.callsign, 'Operative-1');
        const code = this.generateRoomCode();
        const reconnectToken = this.generateToken();

        const peer: SignalingPeerRecord = {
          peerId,
          callsign,
          reconnectToken,
          socket,
          connected: true,
          joinedAt: now,
          lastSeenAt: now,
          rttMs: 0,
        };

        const room: SignalingRoomRecord = {
          code,
          hostId: peerId,
          hostEpoch: 1,
          bossId: (msg.bossId || 'devourer') as BossId,
          inMission: false,
          locked: false,
          createdAt: now,
          lastActivityAt: now,
          peers: new Map([[peerId, peer]]),
          bannedPeerIds: new Set(),
          hostUnreachableReports: new Set(),
        };

        this.rooms.set(code, room);
        this.socketContext.set(socket, { code, peerId });

        this.send(socket, {
          type: 'room:created',
          code,
          peerId,
          hostId: room.hostId,
          hostEpoch: room.hostEpoch,
          reconnectToken,
          bossId: room.bossId,
          peers: this.serializePeers(room),
          iceServers: PUBLIC_STUN_ICE_SERVERS,
        });
        return;
      }

      case 'room:join': {
        if (!this.checkRateLimit(`join:${clientIp}`, 30, 60_000)) {
          this.send(socket, { type: 'room:error', message: 'Too many join attempts. Please wait a moment.' });
          return;
        }
        const code = normalizeRoomCode(msg.code);
        const room = this.rooms.get(code);
        if (!room) {
          this.send(socket, { type: 'room:error', code: 'NOT_FOUND', message: `Squad room ${formatRoomCode(code)} not found.` });
          return;
        }
        const peerId = String(msg.peerId || `op_${crypto.randomBytes(4).toString('hex')}`).slice(0, 32);
        if (room.bannedPeerIds.has(peerId)) {
          this.send(socket, { type: 'room:error', code: 'BANNED', message: 'You were removed from this squad room.' });
          return;
        }
        if (room.locked && !room.peers.has(peerId)) {
          this.send(socket, { type: 'room:error', code: 'LOCKED', message: 'Squad room is locked by the host.' });
          return;
        }
        if (room.peers.size >= MAX_PLAYERS_PER_ROOM && !room.peers.has(peerId)) {
          this.send(socket, { type: 'room:error', code: 'FULL', message: `Squad is full (${MAX_PLAYERS_PER_ROOM}/${MAX_PLAYERS_PER_ROOM} operatives).` });
          return;
        }

        this.detachSocket(socket, true);

        const callsign = sanitizeCallsign(msg.callsign, `Operative-${room.peers.size + 1}`);
        const reconnectToken = this.generateToken();
        const peer: SignalingPeerRecord = {
          peerId,
          callsign,
          reconnectToken,
          socket,
          connected: true,
          joinedAt: now,
          lastSeenAt: now,
          rttMs: 0,
        };

        room.peers.set(peerId, peer);
        room.lastActivityAt = now;
        this.socketContext.set(socket, { code, peerId });

        this.send(socket, {
          type: 'room:joined',
          code: room.code,
          peerId,
          hostId: room.hostId,
          hostEpoch: room.hostEpoch,
          reconnectToken,
          bossId: room.bossId,
          inMission: room.inMission,
          peers: this.serializePeers(room),
          iceServers: PUBLIC_STUN_ICE_SERVERS,
        });

        // Prompt the current Host to open a direct WebRTC connection to the joining peer.
        const hostPeer = room.peers.get(room.hostId);
        if (hostPeer && hostPeer.peerId !== peerId) {
          this.send(hostPeer.socket, {
            type: 'signal:peer_joining',
            peerId,
            callsign,
            hostEpoch: room.hostEpoch,
          });
        }
        this.broadcastPeers(room);
        return;
      }

      case 'room:reconnect': {
        const code = normalizeRoomCode(msg.code);
        const room = this.rooms.get(code);
        if (!room) {
          this.send(socket, { type: 'room:error', code: 'NOT_FOUND', message: 'Previous squad room no longer exists.' });
          return;
        }
        const peer = room.peers.get(String(msg.peerId));
        if (!peer || peer.reconnectToken !== msg.reconnectToken) {
          this.send(socket, { type: 'room:error', code: 'INVALID_TOKEN', message: 'Reconnect session expired.' });
          return;
        }

        if (peer.socket && peer.socket !== socket) {
          this.socketContext.delete(peer.socket);
        }
        peer.socket = socket;
        peer.connected = true;
        peer.disconnectedAt = undefined;
        peer.lastSeenAt = now;
        room.lastActivityAt = now;
        this.socketContext.set(socket, { code, peerId: peer.peerId });

        this.send(socket, {
          type: 'room:reconnected',
          code: room.code,
          peerId: peer.peerId,
          hostId: room.hostId,
          hostEpoch: room.hostEpoch,
          bossId: room.bossId,
          inMission: room.inMission,
          peers: this.serializePeers(room),
          iceServers: PUBLIC_STUN_ICE_SERVERS,
        });

        // If reconnecting peer is not host, ask current host to re-establish WebRTC DataChannels.
        if (room.hostId !== peer.peerId) {
          const hostPeer = room.peers.get(room.hostId);
          if (hostPeer) {
            this.send(hostPeer.socket, {
              type: 'signal:peer_joining',
              peerId: peer.peerId,
              callsign: peer.callsign,
              hostEpoch: room.hostEpoch,
            });
          }
        }
        this.broadcastPeers(room);
        return;
      }

      case 'room:leave': {
        this.detachSocket(socket, true);
        return;
      }

      case 'room:meta': {
        const ctx = this.socketContext.get(socket);
        if (!ctx) return;
        const room = this.rooms.get(ctx.code);
        if (!room || room.hostId !== ctx.peerId) return;
        if (msg.bossId) room.bossId = msg.bossId;
        if (typeof msg.inMission === 'boolean') room.inMission = msg.inMission;
        if (typeof msg.locked === 'boolean') room.locked = msg.locked;
        room.lastActivityAt = now;
        this.broadcastPeers(room);
        return;
      }

      case 'room:kick': {
        const ctx = this.socketContext.get(socket);
        if (!ctx) return;
        const room = this.rooms.get(ctx.code);
        if (!room || room.hostId !== ctx.peerId) return;
        const targetId = String(msg.targetPeerId || '');
        if (!targetId || targetId === room.hostId) return;
        const target = room.peers.get(targetId);
        room.bannedPeerIds.add(targetId);
        if (target) {
          this.send(target.socket, { type: 'room:kicked', reason: 'Removed from squad by the host.' });
          if (target.socket) {
            this.socketContext.delete(target.socket);
          }
          room.peers.delete(targetId);
          this.broadcastRoom(room, { type: 'signal:peer_left', peerId: targetId, permanent: true });
          this.broadcastPeers(room);
        }
        return;
      }

      case 'signal:offer':
      case 'signal:answer':
      case 'signal:ice': {
        const ctx = this.socketContext.get(socket);
        if (!ctx) return;
        const room = this.rooms.get(ctx.code);
        if (!room) return;
        // Epoch fencing prevents split-brain WebRTC offers/answers from a stale host.
        if (msg.hostEpoch !== room.hostEpoch) return;
        const target = room.peers.get(String(msg.to || ''));
        if (!target || !target.socket) return;
        room.lastActivityAt = now;

        if (msg.type === 'signal:offer') {
          this.send(target.socket, {
            type: 'signal:offer',
            from: ctx.peerId,
            hostEpoch: room.hostEpoch,
            sdp: msg.sdp,
          });
        } else if (msg.type === 'signal:answer') {
          this.send(target.socket, {
            type: 'signal:answer',
            from: ctx.peerId,
            hostEpoch: room.hostEpoch,
            sdp: msg.sdp,
          });
        } else {
          this.send(target.socket, {
            type: 'signal:ice',
            from: ctx.peerId,
            hostEpoch: room.hostEpoch,
            candidate: msg.candidate,
          });
        }
        return;
      }

      case 'signal:ice_failed': {
        const ctx = this.socketContext.get(socket);
        if (!ctx) return;
        const room = this.rooms.get(ctx.code);
        if (!room || msg.hostEpoch !== room.hostEpoch) return;
        // If >50% of connected non-host peers report the Host is unreachable via direct ICE,
        // migrate Host to another peer with better connectivity.
        if (msg.targetPeerId === room.hostId && ctx.peerId !== room.hostId) {
          room.hostUnreachableReports.add(ctx.peerId);
          const connectedNonHosts = Array.from(room.peers.values()).filter(
            (p) => p.connected && p.peerId !== room.hostId
          );
          if (
            connectedNonHosts.length >= 2 &&
            room.hostUnreachableReports.size > connectedNonHosts.length / 2
          ) {
            this.migrateHost(room, 'Direct P2P to previous host failed for majority of squad', ctx.peerId);
          }
        }
        return;
      }
    }
  }

  public handleDisconnect(socket: SignalingSocket) {
    this.detachSocket(socket, false);
  }

  private detachSocket(socket: SignalingSocket, permanent: boolean) {
    const ctx = this.socketContext.get(socket);
    if (!ctx) return;
    this.socketContext.delete(socket);

    const room = this.rooms.get(ctx.code);
    if (!room) return;
    const peer = room.peers.get(ctx.peerId);
    if (!peer) return;

    const now = this.nowFn();
    peer.socket = null;
    peer.connected = false;
    peer.disconnectedAt = now;

    if (permanent) {
      room.peers.delete(ctx.peerId);
      this.broadcastRoom(room, { type: 'signal:peer_left', peerId: ctx.peerId, permanent: true });
      if (room.peers.size === 0) {
        this.rooms.delete(room.code);
        return;
      }
      if (room.hostId === ctx.peerId) {
        this.migrateHost(room, 'Previous host left the squad');
      } else {
        this.broadcastPeers(room);
      }
    } else {
      // Transient drop: hold peer slot for PEER_RECONNECT_GRACE_MS (host migrates faster at HOST_MIGRATION_GRACE_MS)
      this.broadcastRoom(room, { type: 'signal:peer_left', peerId: ctx.peerId, permanent: false });
      this.broadcastPeers(room);
    }
  }

  public migrateHost(room: SignalingRoomRecord, reason: string, preferredNewHostId?: string): boolean {
    const candidates = Array.from(room.peers.values())
      .filter((p) => p.connected && p.peerId !== room.hostId)
      .sort((a, b) => a.joinedAt - b.joinedAt);

    if (candidates.length === 0) return false;

    const nextHost =
      (preferredNewHostId && candidates.find((c) => c.peerId === preferredNewHostId)) ||
      candidates[0];

    room.hostId = nextHost.peerId;
    room.hostEpoch += 1;
    room.hostUnreachableReports.clear();
    room.lastActivityAt = this.nowFn();

    const peers = this.serializePeers(room);
    this.broadcastRoom(room, {
      type: 'host:migrated',
      hostId: room.hostId,
      hostEpoch: room.hostEpoch,
      reason,
      peers,
    });
    return true;
  }

  /**
   * Periodic sweep called by server.ts interval (and directly in unit tests).
   * Enforces host-migration grace, peer-reconnect grace, and idle room TTLs.
   */
  public sweep() {
    const now = this.nowFn();
    for (const [code, room] of this.rooms.entries()) {
      let changed = false;

      // 1. Check host disconnect grace window -> fast host migration
      const host = room.peers.get(room.hostId);
      if (host && !host.connected && host.disconnectedAt && now - host.disconnectedAt >= HOST_MIGRATION_GRACE_MS) {
        if (this.migrateHost(room, 'Host connection lost')) {
          changed = false; // migrateHost already broadcast
        }
      }

      // 2. Evict peers past reconnect grace (4s in lobby to avoid ghost peers, 20s in active mission)
      const peerGraceMs = room.inMission ? PEER_RECONNECT_GRACE_MS : 4_000;
      for (const [pid, peer] of room.peers.entries()) {
        if (!peer.connected && peer.disconnectedAt && now - peer.disconnectedAt >= peerGraceMs) {
          room.peers.delete(pid);
          this.broadcastRoom(room, { type: 'signal:peer_left', peerId: pid, permanent: true });
          changed = true;
          if (room.hostId === pid) {
            this.migrateHost(room, 'Host timed out');
            changed = false;
          }
        }
      }

      // 3. Reap empty or long-idle rooms
      const connectedCount = Array.from(room.peers.values()).filter((p) => p.connected).length;
      if (
        room.peers.size === 0 ||
        (connectedCount === 0 && now - room.lastActivityAt >= EMPTY_ROOM_TTL_MS) ||
        now - room.lastActivityAt >= IDLE_ROOM_TTL_MS
      ) {
        this.rooms.delete(code);
        continue;
      }

      if (changed) {
        this.broadcastPeers(room);
      }
    }
  }
}
