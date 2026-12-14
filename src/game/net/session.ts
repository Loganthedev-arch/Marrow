import type {
  BossId,
  CharacterAppearance,
  CrewRole,
  MissionPhase,
  PlayerCosmetics,
  RadioMessage,
  RemotePlayerState,
  RoomState,
  UpgradeKey,
  VehicleId,
} from '../../types/game';
import type {
  BinaryStatePacket,
  HostEnemiesStatePacket,
  HostWorldStatePacket,
  MinigunSlotKey,
  NetRole,
  NetworkEnemy,
  NetworkPlayer,
  NetworkRoomState,
  NetworkVehicle,
  PeerConnectionStatus,
  ReliableP2PMessage,
  SignalingPeerSummary,
  SignalingToClientMessage,
} from '../../types/net';
import { DEFAULT_CHARACTER_APPEARANCE, DEFAULT_PROGRESSION, getBossById, getVehicleById } from '../data';
import { getBossScaledStats } from '../rules';
import {
  decodeStatePacket,
  encodeStatePacket,
  enemyTypeToIndex,
  isSequenceNewer,
} from './codec';
import { RtcPeerManager } from './rtcPeerManager';
import {
  applyVehicleMinigunReloaded,
  applyVehicleRepair,
  applyVehicleShellLoaded,
  boardSquadVehicle,
  claimVehicleSeat,
  createNetworkVehicle,
  exitVehicleSeat,
  releaseDepartedPeerSeats,
  vacateAllVehiclesForCranial,
} from './seatManager';
import {
  SignalingClient,
  loadReconnectSession,
  saveReconnectSession,
  type SignalingStatus,
} from './signaling';

export interface LocalPlayerProfile {
  name: string;
  vehicleId: VehicleId;
  appearance: CharacterAppearance;
  cosmetics: PlayerCosmetics;
  upgrades: Record<UpgradeKey, number>;
}

export interface P2PSessionHandlers {
  onSignalingStatus?: (status: SignalingStatus) => void;
  onRoomUpdated: (room: NetworkRoomState | null, legacyRoom: RoomState | null, role: NetRole) => void;
  onMissionLaunched: (room: NetworkRoomState, enemies: NetworkEnemy[], role: NetRole) => void;
  onReturnToHq?: (room: NetworkRoomState) => void;
  onHostPeerStateSynced?: (room: NetworkRoomState) => void;
  onWorldStateFrame: (packet: HostWorldStatePacket, room: NetworkRoomState) => void;
  onEnemiesStateFrame: (packet: HostEnemiesStatePacket) => void;
  onRemoteWeaponFired: (msg: Extract<ReliableP2PMessage, { type: 'weapon:fire' }>) => void;
  onVehicleHit: (vehicleEntityId: string, hp: number, hitImpulse: number) => void;
  onVehicleSpecial: (vehicleEntityId: string, vehicleId: VehicleId) => void;
  onBossSync: (msg: Extract<ReliableP2PMessage, { type: 'boss:sync' }>) => void;
  onPuzzleSync: (nodesActivated: Record<string, boolean>, charge: number, phase: MissionPhase) => void;
  onEnemyDamageFromPeer: (enemyId: number, damage: number) => void;
  onPlayerRescued: (targetId: string, rescuer: string) => void;
  onRadioMessage: (msg: RadioMessage) => void;
  onMigratingChange: (migrating: boolean, reason: string | null) => void;
  onSeatNotice: (notice: string) => void;
  onError: (err: string) => void;
}

export function toLegacyRoomState(room: NetworkRoomState): RoomState {
  const players: RemotePlayerState[] = room.players.map((p) => ({
    id: p.id,
    name: p.name,
    vehicleId: p.vehicleId,
    crewRole: p.crewRole,
    vehicleEntityId: p.vehicleEntityId,
    seatIndex: p.seatIndex,
    x: p.x,
    y: p.y,
    z: p.z,
    yaw: p.yaw,
    pitch: p.pitch,
    onFoot: p.onFoot,
    onTitanSurface: p.onTitanSurface,
    climbHeight: p.climbHeight,
    climbAngle: p.climbAngle,
    hp: p.hp,
    maxHp: p.maxHp,
    downed: p.downed,
    ready: p.ready,
    skinColor: p.skinColor,
    connectionStatus: p.connectionStatus,
    rttMs: p.rttMs,
  }));

  return {
    code: room.code,
    hostId: room.hostId,
    hostEpoch: room.hostEpoch,
    bossId: room.bossId,
    inMission: room.inMission,
    locked: room.locked,
    players,
    vehicles: room.vehicles.map((v) => ({
      entityId: v.entityId,
      vehicleId: v.vehicleId,
      ownerPeerId: v.ownerPeerId,
      seats: [...v.seats],
    })),
    bossHp: room.bossHp,
    bossMaxHp: room.bossMaxHp,
    bossArmor: room.bossArmor,
    bossMaxArmor: room.bossMaxArmor,
    skullArmor: room.skullArmor,
    skullMaxArmor: room.skullMaxArmor,
    phase: room.phase,
    puzzleNodesActivated: { ...room.puzzleNodesActivated },
    puzzleCharge: room.puzzleCharge,
  };
}

/**
 * Coordinates Node/Express signaling + Direct STUN-only WebRTC DataChannels +
 * Host-Authoritative Multi-Crew Simulation + Seamless Host Migration.
 */
export class P2PMultiplayerSession {
  public readonly playerId: string;
  private signaling: SignalingClient;
  private rtc: RtcPeerManager;
  private handlers: P2PSessionHandlers;

  private room: NetworkRoomState | null = null;
  private enemies: NetworkEnemy[] = [];
  private latestCheckpoint: { room: NetworkRoomState; enemies: NetworkEnemy[] } | null = null;
  private signalingPeers: SignalingPeerSummary[] = [];

  private hostEpoch = 0;
  private nextVehicleSeq = 1;
  private outSeq = 0;
  private peerLastSeq = new Map<string, number>();
  private lastHostWorldSeq = -1;
  private lastHostEnemiesSeq = -1;

  private localProfile: LocalPlayerProfile;
  private checkpointTimer: number | null = null;
  private clockPingTimer: number | null = null;
  private migrationClearTimer: number | null = null;
  private rttMs = 0;
  private disposed = false;

  constructor(initialProfile: LocalPlayerProfile, handlers: P2PSessionHandlers) {
    this.handlers = handlers;
    this.localProfile = { ...initialProfile };

    const saved = loadReconnectSession();
    this.playerId = saved?.peerId || `op_${Math.random().toString(36).slice(2, 9)}`;

    this.rtc = new RtcPeerManager([], {
      onSendOffer: (peerId, sdp) => {
        this.signaling.send({ type: 'signal:offer', to: peerId, hostEpoch: this.hostEpoch, sdp });
      },
      onSendAnswer: (peerId, sdp) => {
        this.signaling.send({ type: 'signal:answer', to: peerId, hostEpoch: this.hostEpoch, sdp });
      },
      onSendIce: (peerId, candidate) => {
        this.signaling.send({ type: 'signal:ice', to: peerId, hostEpoch: this.hostEpoch, candidate });
      },
      onPeerStatus: (peerId, status) => this.handlePeerStatusChange(peerId, status),
      onPeerChannelsOpen: (peerId) => this.handlePeerChannelsOpen(peerId),
      onReliableMessage: (peerId, rawJson) => this.handleReliableMessage(peerId, rawJson),
      onStateMessage: (peerId, buf) => this.handleStateMessage(peerId, buf),
      onIceFailed: (peerId, reason) => this.handleIceFailed(peerId, reason),
    });

    this.signaling = new SignalingClient({
      onStatusChange: (status) => this.handlers.onSignalingStatus?.(status),
      onOpen: () => {
        const reconnect = loadReconnectSession();
        if (reconnect && !this.room) {
          this.signaling.send({
            type: 'room:reconnect',
            code: reconnect.code,
            peerId: reconnect.peerId,
            reconnectToken: reconnect.reconnectToken,
          });
        }
      },
      onMessage: (msg) => this.handleSignalingMessage(msg),
    });
  }

  public getSignalingStatus(): SignalingStatus {
    return this.signaling.status;
  }

  public getNetRole(): NetRole {
    if (!this.room) return 'solo';
    return this.room.hostId === this.playerId ? 'host' : 'peer';
  }

  public isHost(): boolean {
    return this.getNetRole() === 'host';
  }

  public getRoom(): NetworkRoomState | null {
    return this.room;
  }

  public getLocalPlayer(): NetworkPlayer | null {
    return this.room?.players.find((p) => p.id === this.playerId) ?? null;
  }

  public getLocalVehicle(): NetworkVehicle | null {
    const me = this.getLocalPlayer();
    if (!me?.vehicleEntityId || !this.room) return null;
    return this.room.vehicles.find((v) => v.entityId === me.vehicleEntityId) ?? null;
  }

  public updateLocalProfile(profile: Partial<LocalPlayerProfile>) {
    this.localProfile = { ...this.localProfile, ...profile };
    const me = this.getLocalPlayer();
    if (me) {
      me.name = this.localProfile.name;
      me.appearance = this.localProfile.appearance;
      me.cosmetics = this.localProfile.cosmetics;
      me.upgrades = this.localProfile.upgrades;
      me.skinColor = this.localProfile.appearance.skinColor;
    }
  }

  private emitRoomUpdated() {
    this.handlers.onRoomUpdated(
      this.room ? { ...this.room, players: [...this.room.players], vehicles: [...this.room.vehicles] } : null,
      this.room ? toLegacyRoomState(this.room) : null,
      this.getNetRole()
    );
  }

  // ==================== Public Room & Lobby Actions ====================

  public createRoom(profile: LocalPlayerProfile, bossId: BossId) {
    this.localProfile = { ...profile };
    saveReconnectSession(null);
    this.rtc.closeAll();
    if (!this.signaling.isOpen()) {
      this.handlers.onError('Connecting to signaling server... make sure the Node server (`npm run dev`) is running.');
    }
    this.signaling.send({
      type: 'room:create',
      peerId: this.playerId,
      callsign: profile.name || 'Operative-1',
      bossId,
    });
  }

  public joinRoom(code: string, profile: LocalPlayerProfile) {
    const clean = String(code || '').trim();
    if (!clean) {
      this.handlers.onError('Enter a 6-character room code to join.');
      return;
    }
    this.localProfile = { ...profile };
    saveReconnectSession(null);
    this.rtc.closeAll();
    if (!this.signaling.isOpen()) {
      this.handlers.onError('Connecting to signaling server... make sure the Node server (`npm run dev`) is running.');
    }
    this.signaling.send({
      type: 'room:join',
      code: clean,
      peerId: this.playerId,
      callsign: profile.name || 'Operative',
    });
  }

  public returnToHq() {
    if (!this.room || !this.isHost()) return;
    this.room.inMission = false;
    this.room.phase = 'ground_assault';
    this.enemies = [];
    this.signaling.send({ type: 'room:meta', inMission: false });
    this.broadcastReliable({
      type: 'mission:return_hq',
      epoch: this.hostEpoch,
      room: this.room,
    });
    this.emitRoomUpdated();
  }

  public leaveRoom() {
    this.stopTimers();
    this.rtc.closeAll();
    this.signaling.send({ type: 'room:leave' });
    saveReconnectSession(null);
    this.room = null;
    this.enemies = [];
    this.latestCheckpoint = null;
    this.hostEpoch = 0;
    this.emitRoomUpdated();
  }

  public kickPeer(targetPeerId: string) {
    if (!this.isHost()) return;
    this.signaling.send({ type: 'room:kick', targetPeerId });
    this.rtc.closePeer(targetPeerId);
    this.removePeerFromRoom(targetPeerId);
  }

  public setRoomLocked(locked: boolean) {
    if (!this.isHost() || !this.room) return;
    this.room.locked = locked;
    this.signaling.send({ type: 'room:meta', locked });
    this.broadcastFullState();
  }

  public selectBoss(bossId: BossId) {
    if (!this.room || !this.isHost()) return;
    const scaled = getBossScaledStats(bossId, this.room.players.length);
    this.room.bossId = bossId;
    this.room.bossMaxHp = scaled.maxHp;
    this.room.bossHp = scaled.maxHp;
    this.room.bossMaxArmor = scaled.armorHp;
    this.room.bossArmor = scaled.armorHp;
    this.room.skullMaxArmor = scaled.skullArmorHp;
    this.room.skullArmor = scaled.skullArmorHp;
    this.signaling.send({ type: 'room:meta', bossId });
    this.broadcastFullState();
  }

  public spawnOrChangeOwnVehicle(vehicleId: VehicleId, skin: string) {
    if (!this.room) return;
    if (this.isHost()) {
      this.hostSpawnOrChangeVehicle(this.playerId, vehicleId, skin);
    } else {
      this.sendReliableToHost({
        type: 'lobby:spawn_vehicle',
        epoch: this.hostEpoch,
        vehicleId,
        skin,
      });
    }
  }

  public claimSeat(vehicleEntityId: string, seatIndex: number) {
    if (!this.room) return;
    if (this.isHost()) {
      this.hostHandleSeatClaim(this.playerId, vehicleEntityId, seatIndex);
    } else {
      this.sendReliableToHost({
        type: 'seat:claim',
        epoch: this.hostEpoch,
        vehicleEntityId,
        seatIndex,
      });
    }
  }

  public exitVehicle() {
    if (!this.room) return;
    if (this.isHost()) {
      const me = this.getLocalPlayer();
      if (me) {
        exitVehicleSeat(me, this.room.vehicles);
        this.broadcastFullState();
      }
    } else {
      this.sendReliableToHost({ type: 'vehicle:exit', epoch: this.hostEpoch });
    }
  }

  public boardVehicle(vehicleEntityId: string, preferredSeatIndex?: number) {
    if (!this.room) return;
    if (this.isHost()) {
      const me = this.getLocalPlayer();
      if (me) {
        const res = boardSquadVehicle(me, this.room.vehicles, vehicleEntityId, preferredSeatIndex);
        if (!res.ok && res.reason) this.handlers.onSeatNotice(res.reason);
        else this.broadcastFullState();
      }
    } else {
      this.sendReliableToHost({
        type: 'vehicle:board',
        epoch: this.hostEpoch,
        vehicleEntityId,
        preferredSeatIndex,
      });
    }
  }

  public startMission() {
    if (!this.room || !this.isHost()) return;
    const scaled = getBossScaledStats(this.room.bossId, this.room.players.length);
    this.room.inMission = true;
    this.room.phase = 'ground_assault';
    this.room.bossMaxHp = scaled.maxHp;
    this.room.bossHp = scaled.maxHp;
    this.room.bossMaxArmor = scaled.armorHp;
    this.room.bossArmor = scaled.armorHp;
    this.room.skullMaxArmor = scaled.skullArmorHp;
    this.room.skullArmor = scaled.skullArmorHp;
    this.room.puzzleNodesActivated = {};
    this.room.puzzleCharge = 0;
    this.room.simTime = 0;
    this.room.titanActionTimer = 6;
    this.room.titanShaking = false;
    this.room.bossStunTimer = 0;
    this.room.bossMarkedTimer = 0;
    this.room.destroyedBuildingsMask = 0;
    this.enemies = [];

    // Reset vehicles to spawn formation with full HP & ammo
    this.room.vehicles.forEach((v, idx) => {
      const spec = getVehicleById(v.vehicleId);
      const laneOffset = idx === 0 ? 0 : (idx % 2 === 1 ? 1 : -1) * Math.ceil(idx / 2) * 28;
      v.hp = v.maxHp;
      v.ammo = spec.maxAmmo;
      v.maxAmmo = spec.maxAmmo;
      v.minigunAmmo = { left: 120, back: 120, right: 120 };
      v.x = laneOffset;
      v.y = 0;
      v.z = 780;
      v.yaw = 0;
      v.climbPitch = 0;
      v.grappled = false;
      v.onTitanSurface = false;
      v.climbAltitude = 0;
      v.climbAngle = 0;
      v.grapplePullProgress = 1;
      v.turretYaw = 0;
      v.gunPitch = 0.36;
    });

    // Ensure every player is seated or positioned cleanly
    for (const p of this.room.players) {
      p.hp = p.maxHp;
      p.downed = false;
      p.falling = false;
      const veh = p.vehicleEntityId
        ? this.room.vehicles.find((v) => v.entityId === p.vehicleEntityId)
        : null;
      if (veh) {
        p.onFoot = false;
        p.x = veh.x;
        p.y = veh.y;
        p.z = veh.z;
        p.yaw = veh.yaw;
      } else {
        p.onFoot = true;
        p.x = 0;
        p.y = 0;
        p.z = 790;
      }
    }

    this.signaling.send({ type: 'room:meta', inMission: true, bossId: this.room.bossId });
    this.broadcastReliable({
      type: 'mission:launched',
      epoch: this.hostEpoch,
      room: this.room,
      enemies: this.enemies,
    });
    this.handlers.onMissionLaunched(this.room, this.enemies, 'host');
    this.emitRoomUpdated();
  }

  // ==================== Gameplay Sync Methods ====================

  public sendWeaponFire(payload: Omit<Extract<ReliableP2PMessage, { type: 'weapon:fire' }>, 'type' | 'epoch' | 'shooterId'>) {
    if (!this.room) return;
    const msg: Extract<ReliableP2PMessage, { type: 'weapon:fire' }> = {
      type: 'weapon:fire',
      epoch: this.hostEpoch,
      shooterId: this.playerId,
      ...payload,
    };
    if (this.isHost()) {
      this.hostApplyWeaponFire(msg);
    } else {
      this.sendReliableToHost(msg);
    }
  }

  public sendShellLoaded(vehicleEntityId: string, delta = 1) {
    if (!this.room) return;
    if (this.isHost()) {
      const v = this.room.vehicles.find((veh) => veh.entityId === vehicleEntityId);
      if (v) {
        applyVehicleShellLoaded(v, delta);
        this.broadcastVehicleSync();
      }
    } else {
      this.sendReliableToHost({
        type: 'vehicle:shell_loaded',
        epoch: this.hostEpoch,
        vehicleEntityId,
        delta,
      });
    }
  }

  public sendMinigunReloaded(vehicleEntityId: string, slot: MinigunSlotKey, ammo = 120) {
    if (!this.room) return;
    if (this.isHost()) {
      const v = this.room.vehicles.find((veh) => veh.entityId === vehicleEntityId);
      if (v) {
        applyVehicleMinigunReloaded(v, slot, ammo);
        this.broadcastVehicleSync();
      }
    } else {
      this.sendReliableToHost({
        type: 'vehicle:minigun_reloaded',
        epoch: this.hostEpoch,
        vehicleEntityId,
        slot,
        ammo,
      });
    }
  }

  public sendVehicleRepair(vehicleEntityId: string, healAmount: number) {
    if (!this.room) return;
    if (this.isHost()) {
      const v = this.room.vehicles.find((veh) => veh.entityId === vehicleEntityId);
      if (v) {
        applyVehicleRepair(v, healAmount);
        this.broadcastVehicleSync();
      }
    } else {
      this.sendReliableToHost({
        type: 'vehicle:repair',
        epoch: this.hostEpoch,
        vehicleEntityId,
        healAmount,
      });
    }
  }

  public sendVehicleGrapple(vehicleEntityId: string, x: number, y: number, z: number, yaw: number, climbAltitude: number, climbAngle: number) {
    if (!this.room) return;
    if (this.isHost()) {
      const v = this.room.vehicles.find((veh) => veh.entityId === vehicleEntityId);
      if (v) {
        v.grappled = true;
        v.onTitanSurface = true;
        v.x = x;
        v.y = y;
        v.z = z;
        v.yaw = yaw;
        v.climbAltitude = climbAltitude;
        v.climbAngle = climbAngle;
        if (this.room.phase === 'ground_assault') this.room.phase = 'climbing';
        this.broadcastVehicleSync();
      }
    } else {
      this.sendReliableToHost({
        type: 'vehicle:grapple',
        epoch: this.hostEpoch,
        vehicleEntityId,
        climbAltitude,
        climbAngle,
        x,
        y,
        z,
        yaw,
      });
    }
  }

  public sendVehicleSpecial(vehicleEntityId: string, vehicleId: VehicleId) {
    if (!this.room) return;
    if (this.isHost()) {
      this.broadcastReliable({
        type: 'vehicle:special',
        epoch: this.hostEpoch,
        vehicleEntityId,
        vehicleId,
      });
    } else {
      this.sendReliableToHost({
        type: 'vehicle:special',
        epoch: this.hostEpoch,
        vehicleEntityId,
        vehicleId,
      });
    }
  }

  public broadcastVehicleHitFromHost(vehicleEntityId: string, newHp: number, hitImpulse: number) {
    if (!this.room || !this.isHost()) return;
    const v = this.room.vehicles.find((veh) => veh.entityId === vehicleEntityId);
    if (v) v.hp = Math.max(0, Math.round(newHp));
    this.broadcastReliable({
      type: 'vehicle:hit',
      epoch: this.hostEpoch,
      vehicleEntityId,
      hp: Math.max(0, Math.round(newHp)),
      hitImpulse,
    });
  }

  public sendBossDamage(armorDamage: number, hpDamage: number, skullDamage: number, phase?: MissionPhase) {
    if (!this.room) return;
    if (this.isHost()) {
      this.hostApplyBossDamage(armorDamage, hpDamage, skullDamage, phase);
    } else {
      this.sendReliableToHost({
        type: 'boss:damage',
        epoch: this.hostEpoch,
        armorDamage,
        hpDamage,
        skullDamage,
        phase,
      });
    }
  }

  public syncBossStateFromHost(params: {
    bossHp: number;
    bossArmor: number;
    skullArmor: number;
    phase: MissionPhase;
    titanShaking: boolean;
    titanAttackWarning: string | null;
    bossStunTimer: number;
    bossMarkedTimer: number;
    destroyedBuildingsMask: number;
  }) {
    if (!this.room || !this.isHost()) return;
    const prevPhase = this.room.phase;
    this.room.bossHp = params.bossHp;
    this.room.bossArmor = params.bossArmor;
    this.room.skullArmor = params.skullArmor;
    this.room.phase = params.phase;
    this.room.titanShaking = params.titanShaking;
    this.room.bossStunTimer = params.bossStunTimer;
    this.room.bossMarkedTimer = params.bossMarkedTimer;
    this.room.destroyedBuildingsMask = params.destroyedBuildingsMask;

    if (params.phase === 'cranial_interior' && prevPhase !== 'cranial_interior') {
      vacateAllVehiclesForCranial(this.room.players, this.room.vehicles);
      this.broadcastFullState();
    }

    this.broadcastReliable({
      type: 'boss:sync',
      epoch: this.hostEpoch,
      ...params,
    });
  }

  public sendEnemyDamage(enemyId: number, damage: number) {
    if (!this.room || this.isHost()) return;
    this.sendReliableToHost({
      type: 'enemy:damage',
      epoch: this.hostEpoch,
      enemyId,
      damage,
    });
  }

  public sendPuzzleInteract(nodeId: string, activated: boolean, charge: number, phase: MissionPhase) {
    if (!this.room) return;
    if (this.isHost()) {
      this.hostApplyPuzzleInteract(nodeId, activated, charge, phase);
    } else {
      this.sendReliableToHost({
        type: 'puzzle:interact',
        epoch: this.hostEpoch,
        nodeId,
        activated,
        charge,
        phase,
      });
    }
  }

  public sendRescuePlayer(targetId: string, rescuer: string) {
    if (!this.room) return;
    if (this.isHost()) {
      this.hostApplyRescue(targetId, rescuer);
    } else {
      this.sendReliableToHost({
        type: 'rescue:player',
        epoch: this.hostEpoch,
        targetId,
        rescuer,
      });
    }
  }

  public sendRadio(sender: string, text: string, tone: 'info' | 'alert' | 'critical' = 'info') {
    if (!this.room) return;
    const msg: Extract<ReliableP2PMessage, { type: 'radio:message' }> = {
      type: 'radio:message',
      epoch: this.hostEpoch,
      sender,
      text: text.slice(0, 200),
      tone,
    };
    if (this.isHost()) {
      this.broadcastReliable(msg);
      this.handlers.onRadioMessage({
        id: `${Date.now()}_${Math.random()}`,
        sender: msg.sender,
        text: msg.text,
        tone: msg.tone,
        timestamp: Date.now(),
      });
    } else {
      this.sendReliableToHost(msg);
    }
  }

  // ==================== High-Frequency Binary State Channel (20Hz / 12Hz) ====================

  public sendPeerLocalState(params: {
    onFoot: boolean;
    vehicleEntityId: string | null;
    seatIndex: number;
    x: number;
    y: number;
    z: number;
    yaw: number;
    pitch: number;
    climbPitch: number;
    grappled: boolean;
    onTitanSurface: boolean;
    climbAltitude: number;
    climbAngle: number;
    turretYaw: number;
    gunPitch: number;
    steerInput: number;
    throttleInput: number;
    activeMinigunSlot: MinigunSlotKey;
    loaderTurnedAround: boolean;
    minigunSpin: number;
    hp: number;
    downed: boolean;
    falling: boolean;
  }) {
    if (!this.room) return;

    // Update local representation inside room
    const me = this.getLocalPlayer();
    if (me) {
      me.hp = params.hp;
      me.downed = params.downed;
      me.falling = params.falling;
      me.onFoot = params.onFoot;
      me.onTitanSurface = params.onTitanSurface;
      me.climbHeight = params.climbAltitude;
      me.climbAngle = params.climbAngle;
      if (params.onFoot) {
        me.x = params.x;
        me.y = params.y;
        me.z = params.z;
        me.yaw = params.yaw;
        me.pitch = params.pitch;
      }
    }

    const vIdx = params.vehicleEntityId
      ? this.room.vehicles.findIndex((v) => v.entityId === params.vehicleEntityId)
      : -1;
    const veh = vIdx >= 0 ? this.room.vehicles[vIdx] : null;

    if (this.isHost()) {
      if (veh && !params.onFoot) {
        if (params.seatIndex === 0) {
          veh.x = params.x;
          veh.y = params.y;
          veh.z = params.z;
          veh.yaw = params.yaw;
          veh.climbPitch = params.climbPitch;
          veh.grappled = params.grappled;
          veh.onTitanSurface = params.onTitanSurface;
          veh.climbAltitude = params.climbAltitude;
          veh.climbAngle = params.climbAngle;
          veh.steerInput = params.steerInput;
          veh.throttleInput = params.throttleInput;
        } else {
          veh.turretYaw = params.turretYaw;
          veh.gunPitch = params.gunPitch;
          veh.activeMinigunSlot = params.activeMinigunSlot;
          veh.loaderTurnedAround = params.loaderTurnedAround;
          veh.minigunSpin = params.minigunSpin;
        }
      }
      return;
    }

    // Peer sends compact binary packet to Host on unreliable 'state' DataChannel
    this.outSeq = (this.outSeq + 1) & 0xffff;
    let packet: BinaryStatePacket;
    if (params.onFoot || vIdx < 0) {
      packet = {
        kind: 'peer_foot',
        epoch: this.hostEpoch,
        seq: this.outSeq,
        onTitanSurface: params.onTitanSurface,
        downed: params.downed,
        falling: params.falling,
        x: params.x,
        y: params.y,
        z: params.z,
        yaw: params.yaw,
        pitch: params.pitch,
        climbAltitude: params.climbAltitude,
        climbAngle: params.climbAngle,
        hp: params.hp,
      };
    } else if (params.seatIndex === 0) {
      packet = {
        kind: 'peer_drive',
        epoch: this.hostEpoch,
        seq: this.outSeq,
        vehicleIdx: vIdx,
        grappled: params.grappled,
        onTitanSurface: params.onTitanSurface,
        x: params.x,
        y: params.y,
        z: params.z,
        yaw: params.yaw,
        climbPitch: params.climbPitch,
        climbAltitude: params.climbAltitude,
        climbAngle: params.climbAngle,
        steerInput: params.steerInput,
        throttleInput: params.throttleInput,
      };
    } else {
      packet = {
        kind: 'peer_station',
        epoch: this.hostEpoch,
        seq: this.outSeq,
        vehicleIdx: vIdx,
        turretYaw: params.turretYaw,
        gunPitch: params.gunPitch,
        activeMinigunSlot: params.activeMinigunSlot,
        loaderTurnedAround: params.loaderTurnedAround,
        minigunSpin: params.minigunSpin,
      };
    }

    this.rtc.sendState(this.room.hostId, encodeStatePacket(packet));
  }

  public broadcastHostWorldFrame(simTimeSeconds: number, titanActionTimer: number, titanShaking: boolean) {
    if (!this.room || !this.isHost()) return;
    this.room.simTime = simTimeSeconds;
    this.room.titanActionTimer = titanActionTimer;
    this.room.titanShaking = titanShaking;

    this.outSeq = (this.outSeq + 1) & 0xffff;
    const packet: HostWorldStatePacket = {
      kind: 'host_world',
      epoch: this.hostEpoch,
      seq: this.outSeq,
      simTimeMs: Math.round(simTimeSeconds * 1000),
      titanActionTimer,
      titanShaking,
      vehicles: this.room.vehicles.map((v, vehicleIdx) => ({
        vehicleIdx,
        grappled: v.grappled,
        onTitanSurface: v.onTitanSurface,
        loaderTurnedAround: v.loaderTurnedAround,
        x: v.x,
        y: v.y,
        z: v.z,
        yaw: v.yaw,
        climbPitch: v.climbPitch,
        climbAngle: v.climbAngle,
        turretYaw: v.turretYaw,
        gunPitch: v.gunPitch,
        hp: v.hp,
        ammo: v.ammo,
      })),
      players: this.room.players.map((p, playerIdx) => {
        const vIdx = p.vehicleEntityId
          ? this.room!.vehicles.findIndex((v) => v.entityId === p.vehicleEntityId)
          : -1;
        return {
          playerIdx,
          onFoot: p.onFoot,
          onTitanSurface: p.onTitanSurface,
          downed: p.downed,
          falling: p.falling,
          vehicleIdx: vIdx >= 0 ? vIdx : 255,
          seatIndex: Math.max(0, p.seatIndex),
          x: p.x,
          y: p.y,
          z: p.z,
          yaw: p.yaw,
          pitch: p.pitch,
          hp: p.hp,
        };
      }),
    };

    this.rtc.broadcastState(encodeStatePacket(packet));
  }

  public broadcastHostEnemiesFrame(simTimeSeconds: number, enemies: NetworkEnemy[]) {
    if (!this.room || !this.isHost()) return;
    this.enemies = enemies;

    this.outSeq = (this.outSeq + 1) & 0xffff;
    const packet: HostEnemiesStatePacket = {
      kind: 'host_enemies',
      epoch: this.hostEpoch,
      seq: this.outSeq,
      simTimeMs: Math.round(simTimeSeconds * 1000),
      enemies: enemies.slice(0, 32).map((e) => ({
        id: e.id,
        typeIdx: enemyTypeToIndex(e.type),
        stunned: e.stunned,
        ko: e.ko,
        x: e.x,
        y: e.y,
        z: e.z,
        hp: e.hp,
      })),
    };

    this.rtc.broadcastState(encodeStatePacket(packet));
  }

  // ==================== Signaling Message Handling ====================

  private handleSignalingMessage(msg: SignalingToClientMessage) {
    switch (msg.type) {
      case 'room:created': {
        this.hostEpoch = msg.hostEpoch;
        this.signalingPeers = msg.peers;
        this.rtc.setIceServers(msg.iceServers);
        saveReconnectSession({
          code: msg.code,
          peerId: msg.peerId,
          reconnectToken: msg.reconnectToken,
        });

        const boss = getBossById(msg.bossId);
        const scaled = getBossScaledStats(msg.bossId, 1);
        const hostPlayer = this.makeLocalPlayerRecord();
        const hostVehicle = createNetworkVehicle({
          entityId: `veh_${this.nextVehicleSeq++}`,
          vehicleId: this.localProfile.vehicleId,
          ownerPeerId: this.playerId,
          skin: this.localProfile.cosmetics.vehicleSkin,
          armorUpgradeLevel: this.localProfile.upgrades.armor,
          spawnIndex: 0,
        });
        claimVehicleSeat(hostPlayer, [hostVehicle], hostVehicle.entityId, 0);

        this.room = {
          code: msg.code,
          hostId: msg.hostId,
          hostEpoch: msg.hostEpoch,
          bossId: boss.id,
          inMission: false,
          locked: false,
          players: [hostPlayer],
          vehicles: [hostVehicle],
          bossHp: scaled.maxHp,
          bossMaxHp: scaled.maxHp,
          bossArmor: scaled.armorHp,
          bossMaxArmor: scaled.armorHp,
          skullArmor: scaled.skullArmorHp,
          skullMaxArmor: scaled.skullArmorHp,
          phase: 'ground_assault',
          puzzleNodesActivated: {},
          puzzleCharge: 0,
          simTime: 0,
          titanActionTimer: 6,
          titanShaking: false,
          bossStunTimer: 0,
          bossMarkedTimer: 0,
          destroyedBuildingsMask: 0,
        };
        this.startHostCheckpointTimer();
        this.emitRoomUpdated();
        return;
      }

      case 'room:joined':
      case 'room:reconnected': {
        this.hostEpoch = msg.hostEpoch;
        this.signalingPeers = msg.peers;
        this.rtc.setIceServers(msg.iceServers);
        if (msg.type === 'room:joined') {
          saveReconnectSession({
            code: msg.code,
            peerId: msg.peerId,
            reconnectToken: msg.reconnectToken,
          });
        }
        // Build placeholder room immediately while waiting for Host's direct WebRTC state:full
        if (!this.room || this.room.code !== msg.code) {
          const scaled = getBossScaledStats(msg.bossId, Math.max(1, msg.peers.length));
          this.room = {
            code: msg.code,
            hostId: msg.hostId,
            hostEpoch: msg.hostEpoch,
            bossId: msg.bossId,
            inMission: msg.inMission,
            locked: false,
            players: msg.peers.map((sp) =>
              sp.peerId === this.playerId
                ? this.makeLocalPlayerRecord()
                : this.makePlaceholderPeer(sp)
            ),
            vehicles: [],
            bossHp: scaled.maxHp,
            bossMaxHp: scaled.maxHp,
            bossArmor: scaled.armorHp,
            bossMaxArmor: scaled.armorHp,
            skullArmor: scaled.skullArmorHp,
            skullMaxArmor: scaled.skullArmorHp,
            phase: 'ground_assault',
            puzzleNodesActivated: {},
            puzzleCharge: 0,
            simTime: 0,
            titanActionTimer: 6,
            titanShaking: false,
            bossStunTimer: 0,
            bossMarkedTimer: 0,
            destroyedBuildingsMask: 0,
          };
        } else {
          this.room.hostId = msg.hostId;
          this.room.hostEpoch = msg.hostEpoch;
        }
        if (this.isHost()) {
          this.startHostCheckpointTimer();
        } else {
          this.startPeerClockPingTimer();
        }
        this.emitRoomUpdated();
        return;
      }

      case 'room:peers': {
        this.signalingPeers = msg.peers;
        if (this.room && this.room.code === msg.code) {
          this.room.hostId = msg.hostId;
          this.room.hostEpoch = msg.hostEpoch;
          this.room.locked = msg.locked;
          this.emitRoomUpdated();
        }
        return;
      }

      case 'signal:peer_joining': {
        if (!this.isHost() || msg.hostEpoch !== this.hostEpoch) return;
        void this.rtc.initiateOffer(msg.peerId);
        return;
      }

      case 'signal:peer_left': {
        this.rtc.closePeer(msg.peerId);
        if (msg.permanent) {
          if (this.isHost()) {
            this.removePeerFromRoom(msg.peerId);
          }
        } else if (this.room) {
          const p = this.room.players.find((pl) => pl.id === msg.peerId);
          if (p) {
            p.connectionStatus = 'reconnecting';
            this.emitRoomUpdated();
          }
        }
        return;
      }

      case 'signal:offer': {
        if (msg.hostEpoch !== this.hostEpoch) return;
        void this.rtc.handleOffer(msg.from, msg.sdp);
        return;
      }

      case 'signal:answer': {
        if (msg.hostEpoch !== this.hostEpoch) return;
        void this.rtc.handleAnswer(msg.from, msg.sdp);
        return;
      }

      case 'signal:ice': {
        if (msg.hostEpoch !== this.hostEpoch) return;
        void this.rtc.handleIceCandidate(msg.from, msg.candidate);
        return;
      }

      case 'host:migrated': {
        this.handleHostMigrated(msg.hostId, msg.hostEpoch, msg.reason, msg.peers);
        return;
      }

      case 'room:kicked': {
        this.leaveRoom();
        this.handlers.onError(msg.reason || 'Removed from squad.');
        return;
      }

      case 'room:error': {
        if (msg.code === 'NOT_FOUND' || msg.code === 'INVALID_TOKEN') {
          saveReconnectSession(null);
        }
        this.handlers.onError(msg.message);
        return;
      }
    }
  }

  private handleHostMigrated(
    newHostId: string,
    newEpoch: number,
    reason: string,
    peers: SignalingPeerSummary[]
  ) {
    if (newEpoch <= this.hostEpoch) return;
    this.hostEpoch = newEpoch;
    this.signalingPeers = peers;
    this.stopTimers();
    this.rtc.closeAll();
    this.peerLastSeq.clear();
    this.lastHostWorldSeq = -1;
    this.lastHostEnemiesSeq = -1;

    this.handlers.onMigratingChange(true, reason);

    if (this.latestCheckpoint) {
      this.room = {
        ...this.latestCheckpoint.room,
        hostId: newHostId,
        hostEpoch: newEpoch,
      };
      this.enemies = [...this.latestCheckpoint.enemies];
    } else if (this.room) {
      this.room.hostId = newHostId;
      this.room.hostEpoch = newEpoch;
    }

    if (this.room) {
      const connectedIds = new Set(peers.filter((p) => p.connected).map((p) => p.peerId));
      const departed = this.room.players.filter((p) => !connectedIds.has(p.id));
      for (const d of departed) {
        this.room.vehicles = releaseDepartedPeerSeats(d.id, this.room.vehicles, this.room.inMission);
      }
      this.room.players = this.room.players.filter((p) => connectedIds.has(p.id));
    }

    if (newHostId === this.playerId) {
      // We are the newly elected authoritative Host!
      this.startHostCheckpointTimer();
      for (const peer of peers) {
        if (peer.connected && peer.peerId !== this.playerId) {
          void this.rtc.initiateOffer(peer.peerId);
        }
      }
      this.scheduleMigrationClear();
    } else {
      this.startPeerClockPingTimer();
      this.scheduleMigrationClear();
    }

    this.emitRoomUpdated();
  }

  private scheduleMigrationClear() {
    if (this.migrationClearTimer !== null) clearTimeout(this.migrationClearTimer);
    this.migrationClearTimer = window.setTimeout(() => {
      this.handlers.onMigratingChange(false, null);
      this.migrationClearTimer = null;
    }, 2800);
  }

  // ==================== WebRTC Channel & Event Handling ====================

  private handlePeerStatusChange(peerId: string, status: PeerConnectionStatus) {
    if (!this.room) return;
    const p = this.room.players.find((pl) => pl.id === peerId);
    if (p) {
      p.connectionStatus = status;
      this.emitRoomUpdated();
    }
  }

  private handlePeerChannelsOpen(peerId: string) {
    if (!this.room) return;
    if (this.isHost()) {
      // Push authoritative state immediately upon direct WebRTC open
      this.sendReliableToPeer(peerId, {
        type: 'state:full',
        epoch: this.hostEpoch,
        room: this.room,
        enemies: this.enemies,
      });
    } else if (peerId === this.room.hostId) {
      this.handlers.onMigratingChange(false, null);
      this.sendReliableToHost({
        type: 'peer:hello',
        epoch: this.hostEpoch,
        player: {
          id: this.playerId,
          name: this.localProfile.name,
          appearance: this.localProfile.appearance,
          cosmetics: this.localProfile.cosmetics,
          upgrades: this.localProfile.upgrades,
          vehicleId: this.localProfile.vehicleId,
          skinColor: this.localProfile.appearance.skinColor,
        },
      });
    }
  }

  private handleIceFailed(peerId: string, reason: string) {
    this.signaling.send({
      type: 'signal:ice_failed',
      hostEpoch: this.hostEpoch,
      targetPeerId: peerId,
    });
    if (!this.isHost() && this.room && peerId === this.room.hostId) {
      this.handlers.onError(
        `${reason} Since direct STUN-only P2P is enabled (no relay), try switching squad host or disabling strict NAT/VPN.`
      );
    }
  }

  private handleReliableMessage(fromPeerId: string, rawJson: string) {
    let msg: ReliableP2PMessage;
    try {
      msg = JSON.parse(rawJson) as ReliableP2PMessage;
    } catch {
      return;
    }
    if (!this.room || msg.epoch < this.hostEpoch) return;

    // Host-side authoritative handlers
    if (this.isHost()) {
      switch (msg.type) {
        case 'peer:hello': {
          this.hostRegisterPeer(fromPeerId, msg.player);
          return;
        }
        case 'clock:ping': {
          this.sendReliableToPeer(fromPeerId, {
            type: 'clock:pong',
            epoch: this.hostEpoch,
            clientTs: msg.clientTs,
            hostSimTime: this.room.simTime,
          });
          return;
        }
        case 'lobby:spawn_vehicle': {
          this.hostSpawnOrChangeVehicle(fromPeerId, msg.vehicleId, msg.skin);
          return;
        }
        case 'lobby:set_ready': {
          const p = this.room.players.find((pl) => pl.id === fromPeerId);
          if (p) {
            p.ready = msg.ready;
            this.broadcastFullState();
          }
          return;
        }
        case 'seat:claim': {
          this.hostHandleSeatClaim(fromPeerId, msg.vehicleEntityId, msg.seatIndex);
          return;
        }
        case 'vehicle:exit': {
          const p = this.room.players.find((pl) => pl.id === fromPeerId);
          if (p) {
            exitVehicleSeat(p, this.room.vehicles);
            this.broadcastFullState();
          }
          return;
        }
        case 'vehicle:board': {
          const p = this.room.players.find((pl) => pl.id === fromPeerId);
          if (p) {
            const res = boardSquadVehicle(p, this.room.vehicles, msg.vehicleEntityId, msg.preferredSeatIndex);
            if (!res.ok) {
              this.sendReliableToPeer(fromPeerId, {
                type: 'seat:rejected',
                epoch: this.hostEpoch,
                reason: res.reason || 'Unable to board vehicle.',
              });
            } else {
              this.broadcastFullState();
            }
          }
          return;
        }
        case 'weapon:fire': {
          this.hostApplyWeaponFire({ ...msg, shooterId: fromPeerId });
          return;
        }
        case 'vehicle:shell_loaded': {
          const v = this.room.vehicles.find((veh) => veh.entityId === msg.vehicleEntityId);
          if (v) {
            applyVehicleShellLoaded(v, msg.delta);
            this.broadcastVehicleSync();
          }
          return;
        }
        case 'vehicle:minigun_reloaded': {
          const v = this.room.vehicles.find((veh) => veh.entityId === msg.vehicleEntityId);
          if (v) {
            applyVehicleMinigunReloaded(v, msg.slot, msg.ammo);
            this.broadcastVehicleSync();
          }
          return;
        }
        case 'vehicle:repair': {
          const v = this.room.vehicles.find((veh) => veh.entityId === msg.vehicleEntityId);
          if (v) {
            applyVehicleRepair(v, msg.healAmount);
            this.broadcastVehicleSync();
          }
          return;
        }
        case 'vehicle:grapple': {
          const v = this.room.vehicles.find((veh) => veh.entityId === msg.vehicleEntityId);
          if (v && v.seats[0] === fromPeerId) {
            v.grappled = true;
            v.onTitanSurface = true;
            v.x = msg.x;
            v.y = msg.y;
            v.z = msg.z;
            v.yaw = msg.yaw;
            v.climbAltitude = msg.climbAltitude;
            v.climbAngle = msg.climbAngle;
            if (this.room.phase === 'ground_assault') this.room.phase = 'climbing';
            this.broadcastVehicleSync();
          }
          return;
        }
        case 'vehicle:special': {
          this.handlers.onVehicleSpecial(msg.vehicleEntityId, msg.vehicleId);
          this.broadcastReliable(msg, fromPeerId);
          return;
        }
        case 'boss:damage': {
          this.hostApplyBossDamage(msg.armorDamage, msg.hpDamage, msg.skullDamage, msg.phase);
          return;
        }
        case 'enemy:damage': {
          this.handlers.onEnemyDamageFromPeer(msg.enemyId, Math.max(0, Math.min(2000, msg.damage)));
          return;
        }
        case 'puzzle:interact': {
          this.hostApplyPuzzleInteract(msg.nodeId, msg.activated, msg.charge, msg.phase);
          return;
        }
        case 'rescue:player': {
          this.hostApplyRescue(msg.targetId, msg.rescuer);
          return;
        }
        case 'radio:message': {
          this.broadcastReliable(msg);
          this.handlers.onRadioMessage({
            id: `${Date.now()}_${Math.random()}`,
            sender: msg.sender,
            text: msg.text,
            tone: msg.tone,
            timestamp: Date.now(),
          });
          return;
        }
      }
      return;
    }

    // Peer-side handlers (strictly from current Host)
    if (fromPeerId !== this.room.hostId) return;

    switch (msg.type) {
      case 'clock:pong': {
        this.rttMs = Math.max(1, Math.round(performance.now() - msg.clientTs));
        const me = this.getLocalPlayer();
        if (me) me.rttMs = this.rttMs;
        return;
      }
      case 'state:full': {
        this.room = msg.room;
        this.enemies = msg.enemies;
        this.latestCheckpoint = { room: structuredClone(msg.room), enemies: structuredClone(msg.enemies) };
        this.emitRoomUpdated();
        return;
      }
      case 'host:checkpoint': {
        this.latestCheckpoint = { room: structuredClone(msg.room), enemies: structuredClone(msg.enemies) };
        this.room.vehicles = msg.room.vehicles;
        this.room.players = msg.room.players;
        this.emitRoomUpdated();
        return;
      }
      case 'mission:launched': {
        this.room = msg.room;
        this.enemies = msg.enemies;
        this.latestCheckpoint = { room: structuredClone(msg.room), enemies: structuredClone(msg.enemies) };
        this.handlers.onMissionLaunched(this.room, this.enemies, 'peer');
        this.emitRoomUpdated();
        return;
      }
      case 'mission:return_hq': {
        this.room = msg.room;
        this.enemies = [];
        this.latestCheckpoint = { room: structuredClone(msg.room), enemies: [] };
        this.handlers.onReturnToHq?.(this.room);
        this.emitRoomUpdated();
        return;
      }
      case 'seat:rejected': {
        this.handlers.onSeatNotice(msg.reason);
        return;
      }
      case 'vehicle:sync': {
        this.room.vehicles = msg.vehicles;
        this.emitRoomUpdated();
        return;
      }
      case 'vehicle:hit': {
        const v = this.room.vehicles.find((veh) => veh.entityId === msg.vehicleEntityId);
        if (v) v.hp = msg.hp;
        this.handlers.onVehicleHit(msg.vehicleEntityId, msg.hp, msg.hitImpulse);
        return;
      }
      case 'vehicle:special': {
        this.handlers.onVehicleSpecial(msg.vehicleEntityId, msg.vehicleId);
        return;
      }
      case 'weapon:fire': {
        this.handlers.onRemoteWeaponFired(msg);
        return;
      }
      case 'boss:sync': {
        this.room.bossHp = Math.min(this.room.bossHp, msg.bossHp);
        this.room.bossArmor = Math.min(this.room.bossArmor, msg.bossArmor);
        this.room.skullArmor = Math.min(this.room.skullArmor, msg.skullArmor);
        this.room.phase = msg.phase;
        this.room.titanShaking = msg.titanShaking;
        this.room.bossStunTimer = msg.bossStunTimer;
        this.room.bossMarkedTimer = msg.bossMarkedTimer;
        this.room.destroyedBuildingsMask = msg.destroyedBuildingsMask;
        this.handlers.onBossSync(msg);
        return;
      }
      case 'puzzle:sync': {
        this.room.puzzleNodesActivated = msg.puzzleNodesActivated;
        this.room.puzzleCharge = msg.puzzleCharge;
        this.room.phase = msg.phase;
        this.handlers.onPuzzleSync(msg.puzzleNodesActivated, msg.puzzleCharge, msg.phase);
        return;
      }
      case 'player:rescued': {
        const target = this.room.players.find((p) => p.id === msg.targetId);
        if (target) {
          target.downed = false;
          target.hp = Math.max(40, target.hp);
        }
        this.handlers.onPlayerRescued(msg.targetId, msg.rescuer);
        return;
      }
      case 'radio:message': {
        this.handlers.onRadioMessage({
          id: `${Date.now()}_${Math.random()}`,
          sender: msg.sender,
          text: msg.text,
          tone: msg.tone,
          timestamp: Date.now(),
        });
        return;
      }
    }
  }

  private handleStateMessage(fromPeerId: string, buffer: ArrayBuffer) {
    if (!this.room) return;
    const packet = decodeStatePacket(buffer);
    if (!packet || packet.epoch < this.hostEpoch) return;

    if (this.isHost()) {
      const lastSeq = this.peerLastSeq.get(fromPeerId) ?? -1;
      if (!isSequenceNewer(packet.seq, lastSeq)) return;
      this.peerLastSeq.set(fromPeerId, packet.seq);

      const player = this.room.players.find((p) => p.id === fromPeerId);
      if (!player) return;

      if (packet.kind === 'peer_drive') {
        const v = this.room.vehicles[packet.vehicleIdx];
        if (!v || v.seats[0] !== fromPeerId) return;
        v.x = packet.x;
        v.y = packet.y;
        v.z = packet.z;
        v.yaw = packet.yaw;
        v.climbPitch = packet.climbPitch;
        v.grappled = packet.grappled;
        v.onTitanSurface = packet.onTitanSurface;
        v.climbAltitude = packet.climbAltitude;
        v.climbAngle = packet.climbAngle;
        v.steerInput = packet.steerInput;
        v.throttleInput = packet.throttleInput;
        this.handlers.onHostPeerStateSynced?.(this.room);
      } else if (packet.kind === 'peer_station') {
        const v = this.room.vehicles[packet.vehicleIdx];
        if (!v || !v.seats.includes(fromPeerId)) return;
        const seatIdx = v.seats.indexOf(fromPeerId);
        if (seatIdx === 1) {
          v.turretYaw = packet.turretYaw;
          v.gunPitch = packet.gunPitch;
        } else if (seatIdx === 2) {
          v.activeMinigunSlot = packet.activeMinigunSlot;
          v.loaderTurnedAround = packet.loaderTurnedAround;
          v.minigunSpin = packet.minigunSpin;
        }
        this.handlers.onHostPeerStateSynced?.(this.room);
      } else if (packet.kind === 'peer_foot') {
        player.onFoot = true;
        player.onTitanSurface = packet.onTitanSurface;
        player.downed = packet.downed;
        player.falling = packet.falling;
        player.x = packet.x;
        player.y = packet.y;
        player.z = packet.z;
        player.yaw = packet.yaw;
        player.pitch = packet.pitch;
        player.climbHeight = packet.climbAltitude;
        player.climbAngle = packet.climbAngle;
        player.hp = packet.hp;
        this.handlers.onHostPeerStateSynced?.(this.room);
      }
      return;
    }

    // Peer receiving Host binary world / enemy state
    if (fromPeerId !== this.room.hostId) return;

    if (packet.kind === 'host_world') {
      if (!isSequenceNewer(packet.seq, this.lastHostWorldSeq)) return;
      this.lastHostWorldSeq = packet.seq;
      this.room.simTime = packet.simTimeMs / 1000;
      this.room.titanActionTimer = packet.titanActionTimer;
      this.room.titanShaking = packet.titanShaking;

      for (const vs of packet.vehicles) {
        const v = this.room.vehicles[vs.vehicleIdx];
        if (!v) continue;
        // Preserve local Driver prediction for our own driven vehicle, accept Host for everything else
        const iAmDriver = v.seats[0] === this.playerId;
        if (!iAmDriver) {
          v.x = vs.x;
          v.y = vs.y;
          v.z = vs.z;
          v.yaw = vs.yaw;
          v.climbPitch = vs.climbPitch;
          v.climbAngle = vs.climbAngle;
          v.grappled = vs.grappled;
          v.onTitanSurface = vs.onTitanSurface;
        }
        const iAmGunner = v.seats[1] === this.playerId;
        if (!iAmGunner) {
          v.turretYaw = vs.turretYaw;
          v.gunPitch = vs.gunPitch;
        }
        v.loaderTurnedAround = vs.loaderTurnedAround;
        v.hp = vs.hp;
        v.ammo = vs.ammo;
      }

      for (const ps of packet.players) {
        const p = this.room.players[ps.playerIdx];
        if (!p || p.id === this.playerId) continue;
        p.onFoot = ps.onFoot;
        p.onTitanSurface = ps.onTitanSurface;
        p.downed = ps.downed;
        p.falling = ps.falling;
        p.x = ps.x;
        p.y = ps.y;
        p.z = ps.z;
        p.yaw = ps.yaw;
        p.pitch = ps.pitch;
        p.hp = ps.hp;
      }

      this.handlers.onWorldStateFrame(packet, this.room);
    } else if (packet.kind === 'host_enemies') {
      if (!isSequenceNewer(packet.seq, this.lastHostEnemiesSeq)) return;
      this.lastHostEnemiesSeq = packet.seq;
      this.handlers.onEnemiesStateFrame(packet);
    }
  }

  // ==================== Host Authoritative Mutations ====================

  private hostRegisterPeer(
    peerId: string,
    info: Extract<ReliableP2PMessage, { type: 'peer:hello' }>['player']
  ) {
    if (!this.room) return;
    let existing = this.room.players.find((p) => p.id === peerId);
    if (!existing) {
      const armorMult = 1 + (info.upgrades?.armor || 0) * 0.15;
      const maxHp = Math.round(100 * armorMult);
      existing = {
        id: peerId,
        name: info.name,
        appearance: info.appearance,
        cosmetics: info.cosmetics,
        upgrades: info.upgrades,
        ready: true,
        vehicleEntityId: null,
        seatIndex: -1,
        vehicleId: info.vehicleId,
        crewRole: 'Main Gunner',
        onFoot: false,
        x: 0,
        y: 0,
        z: 780,
        yaw: 0,
        pitch: 0,
        onTitanSurface: false,
        climbHeight: 0,
        climbAngle: 0,
        hp: maxHp,
        maxHp,
        downed: false,
        falling: false,
        skinColor: info.skinColor,
        connectionStatus: 'connected',
      };
      this.room.players.push(existing);

      // By default, seat the joining player into an open crew seat on the Host's vehicle if available
      // so multi-crew works out-of-the-box; otherwise spawn their own vehicle!
      const hostVehicle = this.room.vehicles[0];
      if (hostVehicle && hostVehicle.seats.some((s) => s === null)) {
        boardSquadVehicle(existing, this.room.vehicles, hostVehicle.entityId);
      } else {
        const veh = createNetworkVehicle({
          entityId: `veh_${this.nextVehicleSeq++}`,
          vehicleId: info.vehicleId,
          ownerPeerId: peerId,
          skin: info.cosmetics.vehicleSkin,
          armorUpgradeLevel: info.upgrades.armor,
          spawnIndex: this.room.vehicles.length,
        });
        this.room.vehicles.push(veh);
        claimVehicleSeat(existing, this.room.vehicles, veh.entityId, 0);
      }
    } else {
      existing.name = info.name;
      existing.appearance = info.appearance;
      existing.cosmetics = info.cosmetics;
      existing.upgrades = info.upgrades;
      existing.skinColor = info.skinColor;
      existing.connectionStatus = 'connected';
    }

    // Re-scale boss stats while still in lobby
    if (!this.room.inMission) {
      const scaled = getBossScaledStats(this.room.bossId, this.room.players.length);
      this.room.bossMaxHp = scaled.maxHp;
      this.room.bossHp = scaled.maxHp;
      this.room.bossMaxArmor = scaled.armorHp;
      this.room.bossArmor = scaled.armorHp;
      this.room.skullMaxArmor = scaled.skullArmorHp;
      this.room.skullArmor = scaled.skullArmorHp;
    }

    this.broadcastFullState();
  }

  private hostSpawnOrChangeVehicle(peerId: string, vehicleId: VehicleId, skin: string) {
    if (!this.room) return;
    const player = this.room.players.find((p) => p.id === peerId);
    if (!player) return;

    // If this peer already owns an empty or solo-occupied vehicle in lobby, swap its type in place
    const owned = this.room.vehicles.find(
      (v) =>
        v.ownerPeerId === peerId &&
        v.seats.every((s) => s === null || s === peerId)
    );
    if (owned && !this.room.inMission) {
      const idx = this.room.vehicles.indexOf(owned);
      const replaced = createNetworkVehicle({
        entityId: owned.entityId,
        vehicleId,
        ownerPeerId: peerId,
        skin,
        armorUpgradeLevel: player.upgrades.armor,
        spawnIndex: idx,
      });
      this.room.vehicles[idx] = replaced;
      claimVehicleSeat(player, this.room.vehicles, replaced.entityId, 0);
    } else {
      const created = createNetworkVehicle({
        entityId: `veh_${this.nextVehicleSeq++}`,
        vehicleId,
        ownerPeerId: peerId,
        skin,
        armorUpgradeLevel: player.upgrades.armor,
        spawnIndex: this.room.vehicles.length,
      });
      this.room.vehicles.push(created);
      claimVehicleSeat(player, this.room.vehicles, created.entityId, 0);
    }

    // Prune any completely empty non-host vehicles in lobby
    if (!this.room.inMission && this.room.vehicles.length > 1) {
      this.room.vehicles = this.room.vehicles.filter(
        (v, idx) => idx === 0 || v.seats.some((s) => s !== null)
      );
    }
    this.broadcastFullState();
  }

  private hostHandleSeatClaim(peerId: string, vehicleEntityId: string, seatIndex: number) {
    if (!this.room) return;
    const player = this.room.players.find((p) => p.id === peerId);
    if (!player) return;

    const res = claimVehicleSeat(player, this.room.vehicles, vehicleEntityId, seatIndex);
    if (!res.ok) {
      if (peerId === this.playerId) {
        this.handlers.onSeatNotice(res.reason || 'Seat unavailable.');
      } else {
        this.sendReliableToPeer(peerId, {
          type: 'seat:rejected',
          epoch: this.hostEpoch,
          reason: res.reason || 'Seat unavailable.',
        });
      }
      return;
    }

    if (!this.room.inMission && this.room.vehicles.length > 1) {
      this.room.vehicles = this.room.vehicles.filter(
        (v, idx) => idx === 0 || v.seats.some((s) => s !== null)
      );
    }
    this.broadcastFullState();
  }

  private hostApplyWeaponFire(msg: Extract<ReliableP2PMessage, { type: 'weapon:fire' }>) {
    if (!this.room) return;
    if (msg.vehicleEntityId) {
      const veh = this.room.vehicles.find((v) => v.entityId === msg.vehicleEntityId);
      if (veh) {
        if (msg.weaponType === 'heavy_cannon') {
          if (veh.ammo <= 0) return;
          veh.ammo = Math.max(0, veh.ammo - 1);
        } else if (msg.weaponType === 'minigun' && msg.minigunSlot) {
          if (veh.minigunAmmo[msg.minigunSlot] <= 0) return;
          veh.minigunAmmo[msg.minigunSlot] = Math.max(0, veh.minigunAmmo[msg.minigunSlot] - 1);
        }
      }
    }
    this.broadcastReliable(msg, msg.shooterId);
    if (msg.shooterId !== this.playerId) {
      this.handlers.onRemoteWeaponFired(msg);
    }
    this.broadcastVehicleSync();
  }

  private hostApplyBossDamage(
    armorDamage: number,
    hpDamage: number,
    skullDamage: number,
    phase?: MissionPhase
  ) {
    if (!this.room) return;
    // Sanity bounds per single impact
    const safeArmor = Math.max(0, Math.min(3500, Math.round(armorDamage)));
    const safeHp = Math.max(0, Math.min(3500, Math.round(hpDamage)));
    const safeSkull = Math.max(0, Math.min(2500, Math.round(skullDamage)));

    this.room.bossArmor = Math.max(0, this.room.bossArmor - safeArmor);
    this.room.bossHp = Math.max(0, this.room.bossHp - safeHp);
    this.room.skullArmor = Math.max(0, this.room.skullArmor - safeSkull);
    if (phase) this.room.phase = phase;

    const syncMsg: Extract<ReliableP2PMessage, { type: 'boss:sync' }> = {
      type: 'boss:sync',
      epoch: this.hostEpoch,
      bossHp: this.room.bossHp,
      bossArmor: this.room.bossArmor,
      skullArmor: this.room.skullArmor,
      phase: this.room.phase,
      titanShaking: this.room.titanShaking,
      titanAttackWarning: null,
      bossStunTimer: this.room.bossStunTimer,
      bossMarkedTimer: this.room.bossMarkedTimer,
      destroyedBuildingsMask: this.room.destroyedBuildingsMask,
    };
    this.broadcastReliable(syncMsg);
    this.handlers.onBossSync(syncMsg);
  }

  private hostApplyPuzzleInteract(
    nodeId: string,
    activated: boolean,
    charge: number,
    phase: MissionPhase
  ) {
    if (!this.room) return;
    if (nodeId) {
      this.room.puzzleNodesActivated[nodeId] = Boolean(activated);
    }
    this.room.puzzleCharge = Math.max(this.room.puzzleCharge, Math.min(1, charge));
    if (phase) this.room.phase = phase;

    this.broadcastReliable({
      type: 'puzzle:sync',
      epoch: this.hostEpoch,
      puzzleNodesActivated: this.room.puzzleNodesActivated,
      puzzleCharge: this.room.puzzleCharge,
      phase: this.room.phase,
    });
    this.handlers.onPuzzleSync(this.room.puzzleNodesActivated, this.room.puzzleCharge, this.room.phase);
  }

  private hostApplyRescue(targetId: string, rescuer: string) {
    if (!this.room) return;
    const target = this.room.players.find((p) => p.id === targetId);
    if (!target) return;
    target.downed = false;
    target.hp = Math.max(45, target.hp);
    this.broadcastReliable({
      type: 'player:rescued',
      epoch: this.hostEpoch,
      targetId: target.id,
      rescuer,
    });
    this.handlers.onPlayerRescued(target.id, rescuer);
    this.emitRoomUpdated();
  }

  private removePeerFromRoom(peerId: string) {
    if (!this.room) return;
    this.room.vehicles = releaseDepartedPeerSeats(peerId, this.room.vehicles, this.room.inMission);
    this.room.players = this.room.players.filter((p) => p.id !== peerId);
    this.peerLastSeq.delete(peerId);
    this.broadcastFullState();
  }

  // ==================== Helpers & Timers ====================

  private makeLocalPlayerRecord(): NetworkPlayer {
    const armorMult = 1 + (this.localProfile.upgrades.armor || 0) * 0.15;
    const maxHp = Math.round(100 * armorMult);
    return {
      id: this.playerId,
      name: this.localProfile.name || 'Operative-1',
      appearance: this.localProfile.appearance,
      cosmetics: this.localProfile.cosmetics,
      upgrades: this.localProfile.upgrades,
      ready: true,
      vehicleEntityId: null,
      seatIndex: -1,
      vehicleId: this.localProfile.vehicleId,
      crewRole: 'Driver',
      onFoot: false,
      x: 0,
      y: 0,
      z: 780,
      yaw: 0,
      pitch: 0,
      onTitanSurface: false,
      climbHeight: 0,
      climbAngle: 0,
      hp: maxHp,
      maxHp,
      downed: false,
      falling: false,
      skinColor: this.localProfile.appearance.skinColor,
      connectionStatus: 'connected',
      rttMs: 0,
    };
  }

  private makePlaceholderPeer(sp: SignalingPeerSummary): NetworkPlayer {
    return {
      id: sp.peerId,
      name: sp.callsign,
      appearance: { ...DEFAULT_CHARACTER_APPEARANCE },
      cosmetics: { ...DEFAULT_PROGRESSION.selectedCosmetics },
      upgrades: { ...DEFAULT_PROGRESSION.upgrades },
      ready: true,
      vehicleEntityId: null,
      seatIndex: -1,
      vehicleId: 'titan_breaker',
      crewRole: 'Main Gunner' as CrewRole,
      onFoot: false,
      x: 0,
      y: 0,
      z: 780,
      yaw: 0,
      pitch: 0,
      onTitanSurface: false,
      climbHeight: 0,
      climbAngle: 0,
      hp: 100,
      maxHp: 100,
      downed: false,
      falling: false,
      skinColor: DEFAULT_CHARACTER_APPEARANCE.skinColor,
      connectionStatus: 'connecting',
      rttMs: sp.rttMs,
    };
  }

  private broadcastFullState() {
    if (!this.room || !this.isHost()) return;
    this.broadcastReliable({
      type: 'state:full',
      epoch: this.hostEpoch,
      room: this.room,
      enemies: this.enemies,
    });
    this.emitRoomUpdated();
  }

  private broadcastVehicleSync() {
    if (!this.room || !this.isHost()) return;
    this.broadcastReliable({
      type: 'vehicle:sync',
      epoch: this.hostEpoch,
      vehicles: this.room.vehicles,
    });
    this.emitRoomUpdated();
  }

  private sendReliableToPeer(peerId: string, msg: ReliableP2PMessage) {
    this.rtc.sendReliable(peerId, JSON.stringify(msg));
  }

  private sendReliableToHost(msg: ReliableP2PMessage) {
    if (!this.room || this.isHost()) return;
    this.rtc.sendReliable(this.room.hostId, JSON.stringify(msg));
  }

  private broadcastReliable(msg: ReliableP2PMessage, excludePeerId?: string) {
    this.rtc.broadcastReliable(JSON.stringify(msg), excludePeerId);
  }

  private startHostCheckpointTimer() {
    this.stopTimers();
    this.checkpointTimer = window.setInterval(() => {
      if (!this.room || !this.isHost()) return;
      this.broadcastReliable({
        type: 'host:checkpoint',
        epoch: this.hostEpoch,
        room: this.room,
        enemies: this.enemies,
      });
    }, 2500);
  }

  private startPeerClockPingTimer() {
    this.stopTimers();
    this.clockPingTimer = window.setInterval(() => {
      if (!this.room || this.isHost()) return;
      this.sendReliableToHost({
        type: 'clock:ping',
        epoch: this.hostEpoch,
        clientTs: performance.now(),
      });
    }, 5000);
  }

  private stopTimers() {
    if (this.checkpointTimer !== null) {
      clearInterval(this.checkpointTimer);
      this.checkpointTimer = null;
    }
    if (this.clockPingTimer !== null) {
      clearInterval(this.clockPingTimer);
      this.clockPingTimer = null;
    }
    if (this.migrationClearTimer !== null) {
      clearTimeout(this.migrationClearTimer);
      this.migrationClearTimer = null;
    }
  }

  public dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.stopTimers();
    this.rtc.closeAll();
    this.signaling.dispose();
  }
}
