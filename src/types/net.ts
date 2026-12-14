import type {
  BossId,
  CharacterAppearance,
  CrewRole,
  EnemyType,
  MissionPhase,
  PlayerCosmetics,
  UpgradeKey,
  VehicleId,
} from './game';

export type NetRole = 'solo' | 'host' | 'peer';

export type PeerConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'failed';

export type MinigunSlotKey = 'left' | 'back' | 'right';

export interface NetworkVehicle {
  entityId: string;
  vehicleId: VehicleId;
  ownerPeerId: string;
  skin: string;
  hp: number;
  maxHp: number;
  ammo: number;
  maxAmmo: number;
  minigunAmmo: Record<MinigunSlotKey, number>;
  activeMinigunSlot: MinigunSlotKey;
  specialCooldown: number;
  /** Index corresponds to VEHICLES[vehicleId].crewRoles[seatIndex]. null = open / AI crew */
  seats: Array<string | null>;

  // World & climbing kinematics
  x: number;
  y: number;
  z: number;
  yaw: number;
  climbPitch: number;
  grappled: boolean;
  onTitanSurface: boolean;
  climbAltitude: number;
  climbAngle: number;
  grapplePullProgress: number;

  // Turret & crew station visuals
  turretYaw: number;
  gunPitch: number;
  steerInput: number;
  throttleInput: number;
  speedRatio: number;
  loaderTurnedAround: boolean;
  minigunSpin: number;
}

export interface NetworkPlayer {
  id: string;
  name: string;
  appearance: CharacterAppearance;
  cosmetics: PlayerCosmetics;
  upgrades: Record<UpgradeKey, number>;
  ready: boolean;

  // Multi-crew seating occupancy
  vehicleEntityId: string | null;
  seatIndex: number;
  vehicleId: VehicleId;
  crewRole: CrewRole;
  onFoot: boolean;

  // On-foot / climbing kinematics (used when onFoot === true)
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  onTitanSurface: boolean;
  climbHeight: number;
  climbAngle: number;

  // Vitals & display
  hp: number;
  maxHp: number;
  downed: boolean;
  falling: boolean;
  skinColor: string;
  connectionStatus?: PeerConnectionStatus;
  rttMs?: number;
}

export interface NetworkEnemy {
  id: number;
  type: EnemyType;
  hp: number;
  maxHp: number;
  x: number;
  y: number;
  z: number;
  altitude: number;
  angle: number;
  stunned: boolean;
  ko: boolean;
}

export interface NetworkRoomState {
  code: string;
  hostId: string;
  hostEpoch: number;
  bossId: BossId;
  inMission: boolean;
  locked: boolean;
  players: NetworkPlayer[];
  vehicles: NetworkVehicle[];
  bossHp: number;
  bossMaxHp: number;
  bossArmor: number;
  bossMaxArmor: number;
  skullArmor: number;
  skullMaxArmor: number;
  phase: MissionPhase;
  puzzleNodesActivated: Record<string, boolean>;
  puzzleCharge: number;
  simTime: number;
  titanActionTimer: number;
  titanShaking: boolean;
  bossStunTimer: number;
  bossMarkedTimer: number;
  destroyedBuildingsMask: number;
}

export interface SignalingPeerSummary {
  peerId: string;
  callsign: string;
  connected: boolean;
  joinedAt: number;
  rttMs: number;
}

/**
 * Control-plane messages exchanged over the Node/Express signaling server (/ws).
 * Strictly room codes, peer membership, WebRTC SDP/ICE, and host migration epochs.
 * Zero gameplay packets ever travel through this channel.
 */
export type ClientToSignalingMessage =
  | {
      type: 'room:create';
      peerId: string;
      callsign: string;
      bossId: BossId;
    }
  | {
      type: 'room:join';
      code: string;
      peerId: string;
      callsign: string;
    }
  | {
      type: 'room:reconnect';
      code: string;
      peerId: string;
      reconnectToken: string;
    }
  | {
      type: 'room:leave';
    }
  | {
      type: 'room:meta';
      bossId?: BossId;
      inMission?: boolean;
      locked?: boolean;
    }
  | {
      type: 'room:kick';
      targetPeerId: string;
    }
  | {
      type: 'signal:offer';
      to: string;
      hostEpoch: number;
      sdp: RTCSessionDescriptionInit;
    }
  | {
      type: 'signal:answer';
      to: string;
      hostEpoch: number;
      sdp: RTCSessionDescriptionInit;
    }
  | {
      type: 'signal:ice';
      to: string;
      hostEpoch: number;
      candidate: RTCIceCandidateInit;
    }
  | {
      type: 'signal:ice_failed';
      hostEpoch: number;
      targetPeerId: string;
    }
  | {
      type: 'ping';
      ts: number;
    };

export type SignalingToClientMessage =
  | {
      type: 'room:created';
      code: string;
      peerId: string;
      hostId: string;
      hostEpoch: number;
      reconnectToken: string;
      bossId: BossId;
      peers: SignalingPeerSummary[];
      iceServers: RTCIceServer[];
    }
  | {
      type: 'room:joined';
      code: string;
      peerId: string;
      hostId: string;
      hostEpoch: number;
      reconnectToken: string;
      bossId: BossId;
      inMission: boolean;
      peers: SignalingPeerSummary[];
      iceServers: RTCIceServer[];
    }
  | {
      type: 'room:reconnected';
      code: string;
      peerId: string;
      hostId: string;
      hostEpoch: number;
      bossId: BossId;
      inMission: boolean;
      peers: SignalingPeerSummary[];
      iceServers: RTCIceServer[];
    }
  | {
      type: 'room:peers';
      code: string;
      hostId: string;
      hostEpoch: number;
      bossId: BossId;
      inMission: boolean;
      locked: boolean;
      peers: SignalingPeerSummary[];
    }
  | {
      type: 'signal:peer_joining';
      peerId: string;
      callsign: string;
      hostEpoch: number;
    }
  | {
      type: 'signal:peer_left';
      peerId: string;
      permanent: boolean;
    }
  | {
      type: 'signal:offer';
      from: string;
      hostEpoch: number;
      sdp: RTCSessionDescriptionInit;
    }
  | {
      type: 'signal:answer';
      from: string;
      hostEpoch: number;
      sdp: RTCSessionDescriptionInit;
    }
  | {
      type: 'signal:ice';
      from: string;
      hostEpoch: number;
      candidate: RTCIceCandidateInit;
    }
  | {
      type: 'host:migrated';
      hostId: string;
      hostEpoch: number;
      reason: string;
      peers: SignalingPeerSummary[];
    }
  | {
      type: 'room:kicked';
      reason: string;
    }
  | {
      type: 'room:error';
      code?: string;
      message: string;
    }
  | {
      type: 'pong';
      ts: number;
      serverTime: number;
    };

/**
 * Reliable ordered WebRTC DataChannel ('reliable') messages between Host and Peers.
 */
export type ReliableP2PMessage =
  // Handshake & clock sync
  | {
      type: 'peer:hello';
      epoch: number;
      player: Pick<
        NetworkPlayer,
        'id' | 'name' | 'appearance' | 'cosmetics' | 'upgrades' | 'vehicleId' | 'skinColor'
      >;
    }
  | {
      type: 'clock:ping';
      epoch: number;
      clientTs: number;
    }
  | {
      type: 'clock:pong';
      epoch: number;
      clientTs: number;
      hostSimTime: number;
    }
  // Full state sync & periodic host-migration checkpoints
  | {
      type: 'state:full';
      epoch: number;
      room: NetworkRoomState;
      enemies: NetworkEnemy[];
    }
  | {
      type: 'host:checkpoint';
      epoch: number;
      room: NetworkRoomState;
      enemies: NetworkEnemy[];
    }
  // Lobby & multi-crew seating management
  | {
      type: 'lobby:select_boss';
      epoch: number;
      bossId: BossId;
    }
  | {
      type: 'lobby:spawn_vehicle';
      epoch: number;
      vehicleId: VehicleId;
      skin: string;
    }
  | {
      type: 'lobby:set_ready';
      epoch: number;
      ready: boolean;
    }
  | {
      type: 'seat:claim';
      epoch: number;
      vehicleEntityId: string;
      seatIndex: number;
    }
  | {
      type: 'seat:rejected';
      epoch: number;
      reason: string;
    }
  | {
      type: 'vehicle:exit';
      epoch: number;
    }
  | {
      type: 'vehicle:board';
      epoch: number;
      vehicleEntityId: string;
      preferredSeatIndex?: number;
    }
  // Mission lifecycle
  | {
      type: 'mission:launched';
      epoch: number;
      room: NetworkRoomState;
      enemies: NetworkEnemy[];
    }
  | {
      type: 'mission:return_hq';
      epoch: number;
      room: NetworkRoomState;
    }
  // Combat, weapons & shared vehicle stations
  | {
      type: 'weapon:fire';
      epoch: number;
      shooterId: string;
      vehicleEntityId: string | null;
      weaponType: 'heavy_cannon' | 'minigun' | 'rifle' | 'special';
      minigunSlot?: MinigunSlotKey;
      origin: [number, number, number];
      dir: [number, number, number];
      speed: number;
      scale: number;
      colorHex: number;
      damage: number;
      splashRadius: number;
      isSpecial?: boolean;
    }
  | {
      type: 'vehicle:shell_loaded';
      epoch: number;
      vehicleEntityId: string;
      delta: number;
    }
  | {
      type: 'vehicle:minigun_reloaded';
      epoch: number;
      vehicleEntityId: string;
      slot: MinigunSlotKey;
      ammo: number;
    }
  | {
      type: 'vehicle:repair';
      epoch: number;
      vehicleEntityId: string;
      healAmount: number;
    }
  | {
      type: 'vehicle:grapple';
      epoch: number;
      vehicleEntityId: string;
      climbAltitude: number;
      climbAngle: number;
      x: number;
      y: number;
      z: number;
      yaw: number;
    }
  | {
      type: 'vehicle:hit';
      epoch: number;
      vehicleEntityId: string;
      hp: number;
      hitImpulse: number;
    }
  | {
      type: 'vehicle:special';
      epoch: number;
      vehicleEntityId: string;
      vehicleId: VehicleId;
    }
  | {
      type: 'vehicle:sync';
      epoch: number;
      vehicles: NetworkVehicle[];
    }
  // Boss, enemies, puzzles & rescues
  | {
      type: 'boss:damage';
      epoch: number;
      armorDamage: number;
      hpDamage: number;
      skullDamage: number;
      phase?: MissionPhase;
    }
  | {
      type: 'boss:sync';
      epoch: number;
      bossHp: number;
      bossArmor: number;
      skullArmor: number;
      phase: MissionPhase;
      titanShaking: boolean;
      titanAttackWarning: string | null;
      bossStunTimer: number;
      bossMarkedTimer: number;
      destroyedBuildingsMask: number;
    }
  | {
      type: 'enemy:damage';
      epoch: number;
      enemyId: number;
      damage: number;
    }
  | {
      type: 'puzzle:interact';
      epoch: number;
      nodeId: string;
      activated: boolean;
      charge: number;
      phase: MissionPhase;
    }
  | {
      type: 'puzzle:sync';
      epoch: number;
      puzzleNodesActivated: Record<string, boolean>;
      puzzleCharge: number;
      phase: MissionPhase;
    }
  | {
      type: 'rescue:player';
      epoch: number;
      targetId: string;
      rescuer: string;
    }
  | {
      type: 'player:rescued';
      epoch: number;
      targetId: string;
      rescuer: string;
    }
  | {
      type: 'radio:message';
      epoch: number;
      sender: string;
      text: string;
      tone: 'info' | 'alert' | 'critical';
    };

/**
 * Unreliable/unordered binary state frames over the 'state' WebRTC DataChannel.
 */
export interface PeerDriveStatePacket {
  kind: 'peer_drive';
  epoch: number;
  seq: number;
  vehicleIdx: number;
  grappled: boolean;
  onTitanSurface: boolean;
  x: number;
  y: number;
  z: number;
  yaw: number;
  climbPitch: number;
  climbAltitude: number;
  climbAngle: number;
  steerInput: number;
  throttleInput: number;
}

export interface PeerStationStatePacket {
  kind: 'peer_station';
  epoch: number;
  seq: number;
  vehicleIdx: number;
  turretYaw: number;
  gunPitch: number;
  activeMinigunSlot: MinigunSlotKey;
  loaderTurnedAround: boolean;
  minigunSpin: number;
}

export interface PeerFootStatePacket {
  kind: 'peer_foot';
  epoch: number;
  seq: number;
  onTitanSurface: boolean;
  downed: boolean;
  falling: boolean;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  climbAltitude: number;
  climbAngle: number;
  hp: number;
}

export interface HostWorldVehicleSample {
  vehicleIdx: number;
  grappled: boolean;
  onTitanSurface: boolean;
  loaderTurnedAround: boolean;
  x: number;
  y: number;
  z: number;
  yaw: number;
  climbPitch: number;
  climbAngle: number;
  turretYaw: number;
  gunPitch: number;
  hp: number;
  ammo: number;
}

export interface HostWorldPlayerSample {
  playerIdx: number;
  onFoot: boolean;
  onTitanSurface: boolean;
  downed: boolean;
  falling: boolean;
  vehicleIdx: number; // 255 = none
  seatIndex: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  hp: number;
}

export interface HostWorldStatePacket {
  kind: 'host_world';
  epoch: number;
  seq: number;
  simTimeMs: number;
  titanActionTimer: number;
  titanShaking: boolean;
  vehicles: HostWorldVehicleSample[];
  players: HostWorldPlayerSample[];
}

export interface HostEnemySample {
  id: number;
  typeIdx: number;
  stunned: boolean;
  ko: boolean;
  x: number;
  y: number;
  z: number;
  hp: number;
}

export interface HostEnemiesStatePacket {
  kind: 'host_enemies';
  epoch: number;
  seq: number;
  simTimeMs: number;
  enemies: HostEnemySample[];
}

export type BinaryStatePacket =
  | PeerDriveStatePacket
  | PeerStationStatePacket
  | PeerFootStatePacket
  | HostWorldStatePacket
  | HostEnemiesStatePacket;
