import type { EnemyType } from '../../types/game';
import type {
  BinaryStatePacket,
  HostEnemiesStatePacket,
  HostEnemySample,
  HostWorldPlayerSample,
  HostWorldStatePacket,
  HostWorldVehicleSample,
  MinigunSlotKey,
  PeerDriveStatePacket,
  PeerFootStatePacket,
  PeerStationStatePacket,
} from '../../types/net';

const MSG_PEER_DRIVE = 1;
const MSG_PEER_STATION = 2;
const MSG_PEER_FOOT = 3;
const MSG_HOST_WORLD = 4;
const MSG_HOST_ENEMIES = 5;

export const ENEMY_TYPE_LIST: readonly EnemyType[] = [
  'crawler',
  'stalker',
  'brute',
  'screamer',
  'parasite',
  'guardian',
  'nest_queen',
];

const MINIGUN_SLOTS: readonly MinigunSlotKey[] = ['left', 'back', 'right'];

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function packAngleI16(rad: number): number {
  const wrapped = Math.atan2(Math.sin(rad), Math.cos(rad));
  return Math.round(clamp(wrapped / Math.PI, -1, 1) * 32767);
}

function unpackAngleI16(i16: number): number {
  return (i16 / 32767) * Math.PI;
}

function packUnitI8(val: number): number {
  return Math.round(clamp(val, -1, 1) * 127);
}

function unpackUnitI8(i8: number): number {
  return i8 / 127;
}

export function enemyTypeToIndex(type: EnemyType): number {
  const idx = ENEMY_TYPE_LIST.indexOf(type);
  return idx >= 0 ? idx : 0;
}

export function indexToEnemyType(idx: number): EnemyType {
  return ENEMY_TYPE_LIST[idx] ?? 'crawler';
}

export function encodeStatePacket(packet: BinaryStatePacket): ArrayBuffer {
  switch (packet.kind) {
    case 'peer_drive': {
      // 1+2+2+1+1 + 7*4 + 2 = 37 bytes
      const buf = new ArrayBuffer(37);
      const dv = new DataView(buf);
      let o = 0;
      dv.setUint8(o++, MSG_PEER_DRIVE);
      dv.setUint16(o, packet.epoch & 0xffff, true); o += 2;
      dv.setUint16(o, packet.seq & 0xffff, true); o += 2;
      dv.setUint8(o++, packet.vehicleIdx & 0xff);
      const flags = (packet.grappled ? 1 : 0) | (packet.onTitanSurface ? 2 : 0);
      dv.setUint8(o++, flags);
      dv.setFloat32(o, packet.x, true); o += 4;
      dv.setFloat32(o, packet.y, true); o += 4;
      dv.setFloat32(o, packet.z, true); o += 4;
      dv.setFloat32(o, packet.yaw, true); o += 4;
      dv.setFloat32(o, packet.climbPitch, true); o += 4;
      dv.setFloat32(o, packet.climbAltitude, true); o += 4;
      dv.setFloat32(o, packet.climbAngle, true); o += 4;
      dv.setInt8(o++, packUnitI8(packet.steerInput));
      dv.setInt8(o++, packUnitI8(packet.throttleInput));
      return buf;
    }

    case 'peer_station': {
      // 1+2+2+1+1 + 2+2 + 1+1 = 13 bytes
      const buf = new ArrayBuffer(13);
      const dv = new DataView(buf);
      let o = 0;
      dv.setUint8(o++, MSG_PEER_STATION);
      dv.setUint16(o, packet.epoch & 0xffff, true); o += 2;
      dv.setUint16(o, packet.seq & 0xffff, true); o += 2;
      dv.setUint8(o++, packet.vehicleIdx & 0xff);
      dv.setUint8(o++, packet.loaderTurnedAround ? 1 : 0);
      dv.setInt16(o, packAngleI16(packet.turretYaw), true); o += 2;
      dv.setInt16(o, packAngleI16(packet.gunPitch), true); o += 2;
      dv.setUint8(o++, Math.max(0, MINIGUN_SLOTS.indexOf(packet.activeMinigunSlot)));
      dv.setUint8(o++, Math.round(clamp(packet.minigunSpin, 0, 50) * 5));
      return buf;
    }

    case 'peer_foot': {
      // 1+2+2+1 + 3*4 + 2*2 + 2*4 + 2 = 32 bytes
      const buf = new ArrayBuffer(32);
      const dv = new DataView(buf);
      let o = 0;
      dv.setUint8(o++, MSG_PEER_FOOT);
      dv.setUint16(o, packet.epoch & 0xffff, true); o += 2;
      dv.setUint16(o, packet.seq & 0xffff, true); o += 2;
      const flags =
        (packet.onTitanSurface ? 1 : 0) |
        (packet.downed ? 2 : 0) |
        (packet.falling ? 4 : 0);
      dv.setUint8(o++, flags);
      dv.setFloat32(o, packet.x, true); o += 4;
      dv.setFloat32(o, packet.y, true); o += 4;
      dv.setFloat32(o, packet.z, true); o += 4;
      dv.setInt16(o, packAngleI16(packet.yaw), true); o += 2;
      dv.setInt16(o, packAngleI16(packet.pitch), true); o += 2;
      dv.setFloat32(o, packet.climbAltitude, true); o += 4;
      dv.setFloat32(o, packet.climbAngle, true); o += 4;
      dv.setUint16(o, Math.round(clamp(packet.hp, 0, 65535)), true);
      return buf;
    }

    case 'host_world': {
      // Header: 1+2+2+4+4+1+1+1 = 16 bytes
      // Per vehicle: 1+1+12+10+2+2 = 28 bytes
      // Per player: 1+1+1+1+12+4+2 = 22 bytes
      const vCount = Math.min(20, packet.vehicles.length);
      const pCount = Math.min(20, packet.players.length);
      const buf = new ArrayBuffer(16 + vCount * 28 + pCount * 22);
      const dv = new DataView(buf);
      let o = 0;
      dv.setUint8(o++, MSG_HOST_WORLD);
      dv.setUint16(o, packet.epoch & 0xffff, true); o += 2;
      dv.setUint16(o, packet.seq & 0xffff, true); o += 2;
      dv.setUint32(o, Math.max(0, Math.round(packet.simTimeMs)) >>> 0, true); o += 4;
      dv.setFloat32(o, packet.titanActionTimer, true); o += 4;
      dv.setUint8(o++, packet.titanShaking ? 1 : 0);
      dv.setUint8(o++, vCount);
      dv.setUint8(o++, pCount);

      for (let i = 0; i < vCount; i++) {
        const v = packet.vehicles[i];
        dv.setUint8(o++, v.vehicleIdx & 0xff);
        const vFlags =
          (v.grappled ? 1 : 0) |
          (v.onTitanSurface ? 2 : 0) |
          (v.loaderTurnedAround ? 4 : 0);
        dv.setUint8(o++, vFlags);
        dv.setFloat32(o, v.x, true); o += 4;
        dv.setFloat32(o, v.y, true); o += 4;
        dv.setFloat32(o, v.z, true); o += 4;
        dv.setInt16(o, packAngleI16(v.yaw), true); o += 2;
        dv.setInt16(o, packAngleI16(v.climbPitch), true); o += 2;
        dv.setInt16(o, packAngleI16(v.climbAngle), true); o += 2;
        dv.setInt16(o, packAngleI16(v.turretYaw), true); o += 2;
        dv.setInt16(o, packAngleI16(v.gunPitch), true); o += 2;
        dv.setUint16(o, Math.round(clamp(v.hp, 0, 65535)), true); o += 2;
        dv.setUint16(o, Math.round(clamp(v.ammo, 0, 65535)), true); o += 2;
      }

      for (let i = 0; i < pCount; i++) {
        const p = packet.players[i];
        dv.setUint8(o++, p.playerIdx & 0xff);
        const pFlags =
          (p.onFoot ? 1 : 0) |
          (p.onTitanSurface ? 2 : 0) |
          (p.downed ? 4 : 0) |
          (p.falling ? 8 : 0);
        dv.setUint8(o++, pFlags);
        dv.setUint8(o++, p.vehicleIdx & 0xff);
        dv.setUint8(o++, p.seatIndex & 0xff);
        dv.setFloat32(o, p.x, true); o += 4;
        dv.setFloat32(o, p.y, true); o += 4;
        dv.setFloat32(o, p.z, true); o += 4;
        dv.setInt16(o, packAngleI16(p.yaw), true); o += 2;
        dv.setInt16(o, packAngleI16(p.pitch), true); o += 2;
        dv.setUint16(o, Math.round(clamp(p.hp, 0, 65535)), true); o += 2;
      }

      return buf;
    }

    case 'host_enemies': {
      // Header: 1+2+2+4+1 = 10 bytes
      // Per enemy: 2+1+1+12+2 = 18 bytes
      const count = Math.min(32, packet.enemies.length);
      const buf = new ArrayBuffer(10 + count * 18);
      const dv = new DataView(buf);
      let o = 0;
      dv.setUint8(o++, MSG_HOST_ENEMIES);
      dv.setUint16(o, packet.epoch & 0xffff, true); o += 2;
      dv.setUint16(o, packet.seq & 0xffff, true); o += 2;
      dv.setUint32(o, Math.max(0, Math.round(packet.simTimeMs)) >>> 0, true); o += 4;
      dv.setUint8(o++, count);

      for (let i = 0; i < count; i++) {
        const e = packet.enemies[i];
        dv.setUint16(o, e.id & 0xffff, true); o += 2;
        dv.setUint8(o++, e.typeIdx & 0xff);
        const flags = (e.stunned ? 1 : 0) | (e.ko ? 2 : 0);
        dv.setUint8(o++, flags);
        dv.setFloat32(o, e.x, true); o += 4;
        dv.setFloat32(o, e.y, true); o += 4;
        dv.setFloat32(o, e.z, true); o += 4;
        dv.setUint16(o, Math.round(clamp(e.hp, 0, 65535)), true); o += 2;
      }

      return buf;
    }
  }
}

export function decodeStatePacket(buffer: ArrayBuffer): BinaryStatePacket | null {
  if (buffer.byteLength < 5) return null;
  const dv = new DataView(buffer);
  let o = 0;
  const msgType = dv.getUint8(o++);
  const epoch = dv.getUint16(o, true); o += 2;
  const seq = dv.getUint16(o, true); o += 2;

  switch (msgType) {
    case MSG_PEER_DRIVE: {
      if (buffer.byteLength < 37) return null;
      const vehicleIdx = dv.getUint8(o++);
      const flags = dv.getUint8(o++);
      const x = dv.getFloat32(o, true); o += 4;
      const y = dv.getFloat32(o, true); o += 4;
      const z = dv.getFloat32(o, true); o += 4;
      const yaw = dv.getFloat32(o, true); o += 4;
      const climbPitch = dv.getFloat32(o, true); o += 4;
      const climbAltitude = dv.getFloat32(o, true); o += 4;
      const climbAngle = dv.getFloat32(o, true); o += 4;
      const steerInput = unpackUnitI8(dv.getInt8(o++));
      const throttleInput = unpackUnitI8(dv.getInt8(o++));
      const packet: PeerDriveStatePacket = {
        kind: 'peer_drive',
        epoch,
        seq,
        vehicleIdx,
        grappled: Boolean(flags & 1),
        onTitanSurface: Boolean(flags & 2),
        x,
        y,
        z,
        yaw,
        climbPitch,
        climbAltitude,
        climbAngle,
        steerInput,
        throttleInput,
      };
      return packet;
    }

    case MSG_PEER_STATION: {
      if (buffer.byteLength < 13) return null;
      const vehicleIdx = dv.getUint8(o++);
      const flags = dv.getUint8(o++);
      const turretYaw = unpackAngleI16(dv.getInt16(o, true)); o += 2;
      const gunPitch = unpackAngleI16(dv.getInt16(o, true)); o += 2;
      const slotIdx = dv.getUint8(o++);
      const minigunSpin = dv.getUint8(o++) / 5;
      const packet: PeerStationStatePacket = {
        kind: 'peer_station',
        epoch,
        seq,
        vehicleIdx,
        loaderTurnedAround: Boolean(flags & 1),
        turretYaw,
        gunPitch,
        activeMinigunSlot: MINIGUN_SLOTS[slotIdx] ?? 'left',
        minigunSpin,
      };
      return packet;
    }

    case MSG_PEER_FOOT: {
      if (buffer.byteLength < 32) return null;
      const flags = dv.getUint8(o++);
      const x = dv.getFloat32(o, true); o += 4;
      const y = dv.getFloat32(o, true); o += 4;
      const z = dv.getFloat32(o, true); o += 4;
      const yaw = unpackAngleI16(dv.getInt16(o, true)); o += 2;
      const pitch = unpackAngleI16(dv.getInt16(o, true)); o += 2;
      const climbAltitude = dv.getFloat32(o, true); o += 4;
      const climbAngle = dv.getFloat32(o, true); o += 4;
      const hp = dv.getUint16(o, true);
      const packet: PeerFootStatePacket = {
        kind: 'peer_foot',
        epoch,
        seq,
        onTitanSurface: Boolean(flags & 1),
        downed: Boolean(flags & 2),
        falling: Boolean(flags & 4),
        x,
        y,
        z,
        yaw,
        pitch,
        climbAltitude,
        climbAngle,
        hp,
      };
      return packet;
    }

    case MSG_HOST_WORLD: {
      if (buffer.byteLength < 16) return null;
      const simTimeMs = dv.getUint32(o, true); o += 4;
      const titanActionTimer = dv.getFloat32(o, true); o += 4;
      const titanShaking = dv.getUint8(o++) === 1;
      const vCount = dv.getUint8(o++);
      const pCount = dv.getUint8(o++);
      if (buffer.byteLength < 16 + vCount * 28 + pCount * 22) return null;

      const vehicles: HostWorldVehicleSample[] = [];
      for (let i = 0; i < vCount; i++) {
        const vehicleIdx = dv.getUint8(o++);
        const vFlags = dv.getUint8(o++);
        const x = dv.getFloat32(o, true); o += 4;
        const y = dv.getFloat32(o, true); o += 4;
        const z = dv.getFloat32(o, true); o += 4;
        const yaw = unpackAngleI16(dv.getInt16(o, true)); o += 2;
        const climbPitch = unpackAngleI16(dv.getInt16(o, true)); o += 2;
        const climbAngle = unpackAngleI16(dv.getInt16(o, true)); o += 2;
        const turretYaw = unpackAngleI16(dv.getInt16(o, true)); o += 2;
        const gunPitch = unpackAngleI16(dv.getInt16(o, true)); o += 2;
        const hp = dv.getUint16(o, true); o += 2;
        const ammo = dv.getUint16(o, true); o += 2;
        vehicles.push({
          vehicleIdx,
          grappled: Boolean(vFlags & 1),
          onTitanSurface: Boolean(vFlags & 2),
          loaderTurnedAround: Boolean(vFlags & 4),
          x,
          y,
          z,
          yaw,
          climbPitch,
          climbAngle,
          turretYaw,
          gunPitch,
          hp,
          ammo,
        });
      }

      const players: HostWorldPlayerSample[] = [];
      for (let i = 0; i < pCount; i++) {
        const playerIdx = dv.getUint8(o++);
        const pFlags = dv.getUint8(o++);
        const vehicleIdx = dv.getUint8(o++);
        const seatIndex = dv.getUint8(o++);
        const x = dv.getFloat32(o, true); o += 4;
        const y = dv.getFloat32(o, true); o += 4;
        const z = dv.getFloat32(o, true); o += 4;
        const yaw = unpackAngleI16(dv.getInt16(o, true)); o += 2;
        const pitch = unpackAngleI16(dv.getInt16(o, true)); o += 2;
        const hp = dv.getUint16(o, true); o += 2;
        players.push({
          playerIdx,
          onFoot: Boolean(pFlags & 1),
          onTitanSurface: Boolean(pFlags & 2),
          downed: Boolean(pFlags & 4),
          falling: Boolean(pFlags & 8),
          vehicleIdx,
          seatIndex,
          x,
          y,
          z,
          yaw,
          pitch,
          hp,
        });
      }

      const packet: HostWorldStatePacket = {
        kind: 'host_world',
        epoch,
        seq,
        simTimeMs,
        titanActionTimer,
        titanShaking,
        vehicles,
        players,
      };
      return packet;
    }

    case MSG_HOST_ENEMIES: {
      if (buffer.byteLength < 10) return null;
      const simTimeMs = dv.getUint32(o, true); o += 4;
      const count = dv.getUint8(o++);
      if (buffer.byteLength < 10 + count * 18) return null;

      const enemies: HostEnemySample[] = [];
      for (let i = 0; i < count; i++) {
        const id = dv.getUint16(o, true); o += 2;
        const typeIdx = dv.getUint8(o++);
        const flags = dv.getUint8(o++);
        const x = dv.getFloat32(o, true); o += 4;
        const y = dv.getFloat32(o, true); o += 4;
        const z = dv.getFloat32(o, true); o += 4;
        const hp = dv.getUint16(o, true); o += 2;
        enemies.push({
          id,
          typeIdx,
          stunned: Boolean(flags & 1),
          ko: Boolean(flags & 2),
          x,
          y,
          z,
          hp,
        });
      }

      const packet: HostEnemiesStatePacket = {
        kind: 'host_enemies',
        epoch,
        seq,
        simTimeMs,
        enemies,
      };
      return packet;
    }

    default:
      return null;
  }
}

/**
 * Checks if incoming 16-bit sequence number is newer than last seen (handles wraparound).
 */
export function isSequenceNewer(seq: number, lastSeq: number): boolean {
  if (lastSeq < 0) return true;
  const diff = (seq - lastSeq) & 0xffff;
  return diff > 0 && diff < 32768;
}
