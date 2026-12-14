import type { PeerConnectionStatus } from '../../types/net';

export interface RtcPeerManagerHandlers {
  onSendOffer: (peerId: string, sdp: RTCSessionDescriptionInit) => void;
  onSendAnswer: (peerId: string, sdp: RTCSessionDescriptionInit) => void;
  onSendIce: (peerId: string, candidate: RTCIceCandidateInit) => void;
  onPeerStatus: (peerId: string, status: PeerConnectionStatus) => void;
  onPeerChannelsOpen: (peerId: string) => void;
  onReliableMessage: (peerId: string, rawJson: string) => void;
  onStateMessage: (peerId: string, buffer: ArrayBuffer) => void;
  onIceFailed: (peerId: string, reason: string) => void;
}

interface ManagedPeer {
  peerId: string;
  pc: RTCPeerConnection;
  reliable: RTCDataChannel | null;
  state: RTCDataChannel | null;
  pendingIce: RTCIceCandidateInit[];
  remoteDescSet: boolean;
  status: PeerConnectionStatus;
  openedNotified: boolean;
  connectTimeout: number | null;
}

const DIRECT_ICE_TIMEOUT_MS = 10_000;

/**
 * Direct STUN-only WebRTC Star Peer Manager.
 * - Host maintains up to 9 RTCPeerConnections (1 per remote squadmate).
 * - Non-host peer maintains 1 RTCPeerConnection (to the Room Host).
 * - Each link carries two DataChannels: 'reliable' (ordered) and 'state' (unordered, 0 retransmits).
 * - Zero TURN relay and zero WebSocket gameplay fallback.
 */
export class RtcPeerManager {
  private peers = new Map<string, ManagedPeer>();
  private iceServers: RTCIceServer[];
  private handlers: RtcPeerManagerHandlers;

  constructor(iceServers: RTCIceServer[], handlers: RtcPeerManagerHandlers) {
    this.iceServers = iceServers;
    this.handlers = handlers;
  }

  public setIceServers(iceServers: RTCIceServer[]) {
    this.iceServers = iceServers;
  }

  public getConnectedPeerIds(): string[] {
    const out: string[] = [];
    for (const [id, p] of this.peers.entries()) {
      if (p.reliable?.readyState === 'open') {
        out.push(id);
      }
    }
    return out;
  }

  public getPeerStatus(peerId: string): PeerConnectionStatus {
    return this.peers.get(peerId)?.status ?? 'connecting';
  }

  private createManagedPeer(peerId: string): ManagedPeer {
    this.closePeer(peerId);

    const pc = new RTCPeerConnection({
      iceServers: this.iceServers,
      iceTransportPolicy: 'all',
    });

    const entry: ManagedPeer = {
      peerId,
      pc,
      reliable: null,
      state: null,
      pendingIce: [],
      remoteDescSet: false,
      status: 'connecting',
      openedNotified: false,
      connectTimeout: null,
    };

    entry.connectTimeout = window.setTimeout(() => {
      if (entry.status !== 'connected' && this.peers.get(peerId) === entry) {
        this.markFailed(
          entry,
          'Direct P2P connection timed out (strict NAT or firewall blocked STUN hole-punching).'
        );
      }
    }, DIRECT_ICE_TIMEOUT_MS);

    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        this.handlers.onSendIce(peerId, ev.candidate.toJSON());
      }
    };

    pc.oniceconnectionstatechange = () => {
      const st = pc.iceConnectionState;
      if (st === 'connected' || st === 'completed') {
        this.clearTimeout(entry);
        if (entry.status !== 'connected') {
          entry.status = 'connected';
          this.handlers.onPeerStatus(peerId, 'connected');
        }
      } else if (st === 'disconnected') {
        entry.status = 'reconnecting';
        this.handlers.onPeerStatus(peerId, 'reconnecting');
      } else if (st === 'failed') {
        this.markFailed(
          entry,
          'Direct P2P ICE failed — network NAT/firewall blocked direct connection.'
        );
      }
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed') {
        this.markFailed(entry, 'WebRTC peer connection failed.');
      }
    };

    this.peers.set(peerId, entry);
    this.handlers.onPeerStatus(peerId, 'connecting');
    return entry;
  }

  private attachChannel(entry: ManagedPeer, dc: RTCDataChannel) {
    if (dc.label === 'reliable') {
      entry.reliable = dc;
      dc.onopen = () => this.checkChannelsReady(entry);
      dc.onmessage = (ev) => {
        if (typeof ev.data === 'string') {
          this.handlers.onReliableMessage(entry.peerId, ev.data);
        }
      };
      dc.onclose = () => {
        if (this.peers.get(entry.peerId) === entry && entry.status === 'connected') {
          entry.status = 'reconnecting';
          this.handlers.onPeerStatus(entry.peerId, 'reconnecting');
        }
      };
    } else if (dc.label === 'state') {
      entry.state = dc;
      dc.binaryType = 'arraybuffer';
      dc.onopen = () => this.checkChannelsReady(entry);
      dc.onmessage = (ev) => {
        if (ev.data instanceof ArrayBuffer) {
          this.handlers.onStateMessage(entry.peerId, ev.data);
        } else if (ev.data instanceof Blob) {
          ev.data.arrayBuffer().then((buf) => this.handlers.onStateMessage(entry.peerId, buf));
        }
      };
    }
  }

  private checkChannelsReady(entry: ManagedPeer) {
    if (entry.reliable?.readyState === 'open' && !entry.openedNotified) {
      entry.openedNotified = true;
      this.clearTimeout(entry);
      entry.status = 'connected';
      this.handlers.onPeerStatus(entry.peerId, 'connected');
      this.handlers.onPeerChannelsOpen(entry.peerId);
    }
  }

  private markFailed(entry: ManagedPeer, reason: string) {
    if (entry.status === 'failed') return;
    this.clearTimeout(entry);
    entry.status = 'failed';
    this.handlers.onPeerStatus(entry.peerId, 'failed');
    this.handlers.onIceFailed(entry.peerId, reason);
  }

  private clearTimeout(entry: ManagedPeer) {
    if (entry.connectTimeout !== null) {
      clearTimeout(entry.connectTimeout);
      entry.connectTimeout = null;
    }
  }

  /**
   * Called by the Room Host to initiate a WebRTC offer + dual DataChannels to a joining peer.
   */
  public async initiateOffer(peerId: string) {
    const entry = this.createManagedPeer(peerId);

    const reliable = entry.pc.createDataChannel('reliable', { ordered: true });
    const state = entry.pc.createDataChannel('state', {
      ordered: false,
      maxRetransmits: 0,
    });
    this.attachChannel(entry, reliable);
    this.attachChannel(entry, state);

    const offer = await entry.pc.createOffer();
    await entry.pc.setLocalDescription(offer);
    if (entry.pc.localDescription) {
      this.handlers.onSendOffer(peerId, entry.pc.localDescription.toJSON());
    }
  }

  /**
   * Called by a non-Host Peer upon receiving an SDP Offer from the Room Host.
   */
  public async handleOffer(fromPeerId: string, sdp: RTCSessionDescriptionInit) {
    const entry = this.createManagedPeer(fromPeerId);

    entry.pc.ondatachannel = (ev) => {
      this.attachChannel(entry, ev.channel);
    };

    await entry.pc.setRemoteDescription(new RTCSessionDescription(sdp));
    entry.remoteDescSet = true;
    await this.flushPendingIce(entry);

    const answer = await entry.pc.createAnswer();
    await entry.pc.setLocalDescription(answer);
    if (entry.pc.localDescription) {
      this.handlers.onSendAnswer(fromPeerId, entry.pc.localDescription.toJSON());
    }
  }

  /**
   * Called by the Room Host upon receiving an SDP Answer from a joining peer.
   */
  public async handleAnswer(fromPeerId: string, sdp: RTCSessionDescriptionInit) {
    const entry = this.peers.get(fromPeerId);
    if (!entry) return;
    if (entry.pc.signalingState !== 'have-local-offer') return;
    await entry.pc.setRemoteDescription(new RTCSessionDescription(sdp));
    entry.remoteDescSet = true;
    await this.flushPendingIce(entry);
  }

  public async handleIceCandidate(fromPeerId: string, candidate: RTCIceCandidateInit) {
    const entry = this.peers.get(fromPeerId);
    if (!entry) return;
    if (!entry.remoteDescSet) {
      entry.pendingIce.push(candidate);
      return;
    }
    try {
      await entry.pc.addIceCandidate(new RTCIceCandidate(candidate));
    } catch {
      // Ignore late/stale candidate
    }
  }

  private async flushPendingIce(entry: ManagedPeer) {
    while (entry.pendingIce.length > 0) {
      const cand = entry.pendingIce.shift();
      if (!cand) continue;
      try {
        await entry.pc.addIceCandidate(new RTCIceCandidate(cand));
      } catch {
        // Ignore stale candidate
      }
    }
  }

  public sendReliable(peerId: string, rawJson: string): boolean {
    const entry = this.peers.get(peerId);
    if (entry?.reliable && entry.reliable.readyState === 'open') {
      try {
        entry.reliable.send(rawJson);
        return true;
      } catch {
        return false;
      }
    }
    return false;
  }

  public broadcastReliable(rawJson: string, excludePeerId?: string) {
    for (const [id, entry] of this.peers.entries()) {
      if (excludePeerId && id === excludePeerId) continue;
      if (entry.reliable && entry.reliable.readyState === 'open') {
        try {
          entry.reliable.send(rawJson);
        } catch {
          // Ignore closing channel
        }
      }
    }
  }

  public sendState(peerId: string, buffer: ArrayBuffer): boolean {
    const entry = this.peers.get(peerId);
    if (entry?.state && entry.state.readyState === 'open' && entry.state.bufferedAmount < 65536) {
      try {
        entry.state.send(buffer);
        return true;
      } catch {
        return false;
      }
    }
    return false;
  }

  public broadcastState(buffer: ArrayBuffer, excludePeerId?: string) {
    for (const [id, entry] of this.peers.entries()) {
      if (excludePeerId && id === excludePeerId) continue;
      if (entry.state && entry.state.readyState === 'open' && entry.state.bufferedAmount < 65536) {
        try {
          entry.state.send(buffer);
        } catch {
          // Ignore closing channel
        }
      }
    }
  }

  public closePeer(peerId: string) {
    const entry = this.peers.get(peerId);
    if (!entry) return;
    this.clearTimeout(entry);
    try {
      entry.reliable?.close();
      entry.state?.close();
      entry.pc.close();
    } catch {
      // Ignore cleanup errors
    }
    this.peers.delete(peerId);
  }

  public closeAll() {
    for (const id of Array.from(this.peers.keys())) {
      this.closePeer(id);
    }
  }
}
