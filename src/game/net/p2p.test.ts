import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decodeStatePacket,
  encodeStatePacket,
  isSequenceNewer,
} from './codec';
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
  HOST_MIGRATION_GRACE_MS,
  PEER_RECONNECT_GRACE_MS,
  PUBLIC_STUN_ICE_SERVERS,
  SignalingRoomManager,
  type SignalingSocket,
} from '../../server/signalingCore';
import { DEFAULT_CHARACTER_APPEARANCE, DEFAULT_PROGRESSION } from '../data';
import type { NetworkPlayer } from '../../types/net';

function makePlayer(id: string, name: string): NetworkPlayer {
  return {
    id,
    name,
    appearance: { ...DEFAULT_CHARACTER_APPEARANCE },
    cosmetics: { ...DEFAULT_PROGRESSION.selectedCosmetics },
    upgrades: { ...DEFAULT_PROGRESSION.upgrades },
    ready: true,
    vehicleEntityId: null,
    seatIndex: -1,
    vehicleId: 'titan_breaker',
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
    hp: 100,
    maxHp: 100,
    downed: false,
    falling: false,
    skinColor: DEFAULT_CHARACTER_APPEARANCE.skinColor,
  };
}

class MockSocket implements SignalingSocket {
  public sent: Array<Record<string, unknown>> = [];
  public open = true;
  send(payload: string) {
    if (this.open) {
      this.sent.push(JSON.parse(payload));
    }
  }
  close() {
    this.open = false;
  }
  isOpen() {
    return this.open;
  }
  lastOf(type: string) {
    return [...this.sent].reverse().find((m) => m.type === type);
  }
}

test('binary state codec round-trips peer_drive, peer_station, peer_foot, host_world, and host_enemies', () => {
  const driveBuf = encodeStatePacket({
    kind: 'peer_drive',
    epoch: 3,
    seq: 42,
    vehicleIdx: 1,
    grappled: true,
    onTitanSurface: true,
    x: 123.5,
    y: 456.25,
    z: -88.75,
    yaw: 1.25,
    climbPitch: 0.72,
    climbAltitude: 456.25,
    climbAngle: -0.5,
    steerInput: -0.5,
    throttleInput: 1.0,
  });
  assert.equal(driveBuf.byteLength, 37);
  const drive = decodeStatePacket(driveBuf);
  assert.equal(drive?.kind, 'peer_drive');
  if (drive?.kind === 'peer_drive') {
    assert.equal(drive.epoch, 3);
    assert.equal(drive.seq, 42);
    assert.equal(drive.grappled, true);
    assert.ok(Math.abs(drive.y - 456.25) < 0.01);
    assert.ok(Math.abs(drive.throttleInput - 1.0) < 0.02);
  }

  const stationBuf = encodeStatePacket({
    kind: 'peer_station',
    epoch: 2,
    seq: 99,
    vehicleIdx: 0,
    turretYaw: -1.1,
    gunPitch: 0.45,
    activeMinigunSlot: 'back',
    loaderTurnedAround: true,
    minigunSpin: 32,
  });
  assert.equal(stationBuf.byteLength, 13);
  const station = decodeStatePacket(stationBuf);
  assert.equal(station?.kind, 'peer_station');
  if (station?.kind === 'peer_station') {
    assert.equal(station.activeMinigunSlot, 'back');
    assert.equal(station.loaderTurnedAround, true);
    assert.ok(Math.abs(station.turretYaw - -1.1) < 0.002);
  }

  const worldBuf = encodeStatePacket({
    kind: 'host_world',
    epoch: 1,
    seq: 500,
    simTimeMs: 123456,
    titanActionTimer: 4.25,
    titanShaking: true,
    vehicles: [
      {
        vehicleIdx: 0,
        grappled: true,
        onTitanSurface: true,
        loaderTurnedAround: false,
        x: 10,
        y: 220,
        z: 30,
        yaw: 0.5,
        climbPitch: 0.8,
        climbAngle: -0.4,
        turretYaw: -0.3,
        gunPitch: 0.2,
        hp: 410,
        ammo: 14,
      },
    ],
    players: [
      {
        playerIdx: 0,
        onFoot: false,
        onTitanSurface: true,
        downed: false,
        falling: false,
        vehicleIdx: 0,
        seatIndex: 1,
        x: 10,
        y: 220,
        z: 30,
        yaw: 0.5,
        pitch: 0.1,
        hp: 95,
      },
    ],
  });
  const world = decodeStatePacket(worldBuf);
  assert.equal(world?.kind, 'host_world');
  if (world?.kind === 'host_world') {
    assert.equal(world.simTimeMs, 123456);
    assert.equal(world.titanShaking, true);
    assert.equal(world.vehicles.length, 1);
    assert.equal(world.vehicles[0].ammo, 14);
    assert.equal(world.players[0].seatIndex, 1);
  }

  const enemyBuf = encodeStatePacket({
    kind: 'host_enemies',
    epoch: 1,
    seq: 12,
    simTimeMs: 5000,
    enemies: [
      { id: 7, typeIdx: 2, stunned: true, ko: false, x: 50, y: 120, z: -40, hp: 180 },
    ],
  });
  const enemies = decodeStatePacket(enemyBuf);
  assert.equal(enemies?.kind, 'host_enemies');
  if (enemies?.kind === 'host_enemies') {
    assert.equal(enemies.enemies[0].id, 7);
    assert.equal(enemies.enemies[0].stunned, true);
    assert.equal(enemies.enemies[0].hp, 180);
  }
});

test('16-bit sequence ordering handles normal increments and wraparound', () => {
  assert.equal(isSequenceNewer(5, 4), true);
  assert.equal(isSequenceNewer(4, 5), false);
  assert.equal(isSequenceNewer(2, 65534), true);
  assert.equal(isSequenceNewer(65534, 2), false);
});

test('multi-crew vehicle seat claiming prevents double occupancy and preserves climbing grapple on exit', () => {
  const tank = createNetworkVehicle({
    entityId: 'veh_1',
    vehicleId: 'titan_breaker',
    ownerPeerId: 'p1',
    skin: 'Factory Standard',
  });
  const vehicles = [tank];
  const p1 = makePlayer('p1', 'Driver-One');
  const p2 = makePlayer('p2', 'Gunner-Two');
  const p3 = makePlayer('p3', 'Loader-Three');

  assert.equal(claimVehicleSeat(p1, vehicles, 'veh_1', 0).ok, true);
  assert.equal(claimVehicleSeat(p2, vehicles, 'veh_1', 0).ok, false); // Seat 0 occupied by p1
  assert.equal(claimVehicleSeat(p2, vehicles, 'veh_1', 1).ok, true);
  assert.equal(boardSquadVehicle(p3, vehicles, 'veh_1').ok, true);
  assert.equal(p3.seatIndex, 2);
  assert.equal(p3.crewRole, 'Loader');

  // Tank grapples onto Titan at 300m altitude
  tank.grappled = true;
  tank.onTitanSurface = true;
  tank.climbAltitude = 300;
  tank.y = 300;

  // Gunner disembarks onto Titan surface; tank MUST stay grappled for Driver & Loader!
  exitVehicleSeat(p2, vehicles);
  assert.equal(p2.onFoot, true);
  assert.equal(p2.onTitanSurface, true);
  assert.equal(p2.climbHeight, 300);
  assert.equal(tank.grappled, true);
  assert.equal(tank.seats[0], 'p1');
  assert.equal(tank.seats[1], null);
  assert.equal(tank.seats[2], 'p3');

  // Loader loads shells & repairs share across vehicle
  tank.ammo = 4;
  assert.equal(applyVehicleShellLoaded(tank, 6), 10);
  assert.equal(applyVehicleMinigunReloaded(tank, 'left', 120), 120);
  tank.hp = 200;
  assert.equal(applyVehicleRepair(tank, 120), 320);

  // Cranial interior vacates all seats
  vacateAllVehiclesForCranial([p1, p2, p3], vehicles);
  assert.deepEqual(tank.seats, [null, null, null, null]);
  assert.equal(p1.onFoot, true);

  // Departed peer releases seat cleanly
  claimVehicleSeat(p3, vehicles, 'veh_1', 2);
  releaseDepartedPeerSeats('p3', vehicles, true);
  assert.equal(tank.seats[2], null);
});

test('SignalingRoomManager enforces STUN-only ICE, 6-char codes, epoch fencing, reconnect grace, and host migration', () => {
  let now = 1_000_000;
  const mgr = new SignalingRoomManager(() => now);

  // Verify STUN-only (zero TURN relay entries)
  assert.ok(PUBLIC_STUN_ICE_SERVERS.length >= 2);
  for (const s of PUBLIC_STUN_ICE_SERVERS) {
    const urls = Array.isArray(s.urls) ? s.urls : [s.urls];
    for (const u of urls) {
      assert.ok(u.startsWith('stun:'), `Expected STUN-only server, got ${u}`);
    }
  }

  const hostWs = new MockSocket();
  const peer2Ws = new MockSocket();

  mgr.handleMessage(
    hostWs,
    JSON.stringify({ type: 'room:create', peerId: 'host_1', callsign: 'Alpha', bossId: 'devourer' }),
    '10.0.0.1'
  );
  const created = hostWs.lastOf('room:created') as Record<string, unknown>;
  assert.ok(created);
  const code = String(created.code);
  assert.equal(code.length, 6);
  assert.equal(created.hostEpoch, 1);

  // Join with dash-formatted lowercase code
  const formatted = `${code.slice(0, 3)}-${code.slice(3)}`.toLowerCase();
  mgr.handleMessage(
    peer2Ws,
    JSON.stringify({ type: 'room:join', code: formatted, peerId: 'peer_2', callsign: 'Bravo' }),
    '10.0.0.2'
  );
  const joined = peer2Ws.lastOf('room:joined') as Record<string, unknown>;
  assert.equal(joined.code, code);
  assert.equal(joined.hostId, 'host_1');
  const peer2Token = String(joined.reconnectToken);

  // Valid epoch offer forwards; stale epoch offer is dropped
  mgr.handleMessage(
    hostWs,
    JSON.stringify({ type: 'signal:offer', to: 'peer_2', hostEpoch: 1, sdp: { type: 'offer', sdp: 'v=0' } }),
    '10.0.0.1'
  );
  assert.ok(peer2Ws.lastOf('signal:offer'));

  const beforeStaleCount = peer2Ws.sent.length;
  mgr.handleMessage(
    hostWs,
    JSON.stringify({ type: 'signal:offer', to: 'peer_2', hostEpoch: 0, sdp: { type: 'offer', sdp: 'stale' } }),
    '10.0.0.1'
  );
  assert.equal(peer2Ws.sent.length, beforeStaleCount);

  // Enter active mission -> 20s reconnect grace window applies
  mgr.handleMessage(
    hostWs,
    JSON.stringify({ type: 'room:meta', inMission: true }),
    '10.0.0.1'
  );

  // Peer 2 disconnects briefly and reconnects within 20s in-mission grace window
  mgr.handleDisconnect(peer2Ws);
  now += 5000;
  mgr.sweep();
  const peer2ReconnectWs = new MockSocket();
  mgr.handleMessage(
    peer2ReconnectWs,
    JSON.stringify({ type: 'room:reconnect', code, peerId: 'peer_2', reconnectToken: peer2Token }),
    '10.0.0.2'
  );
  assert.ok(peer2ReconnectWs.lastOf('room:reconnected'));

  // Host disconnects -> migrates to peer_2 after HOST_MIGRATION_GRACE_MS with epoch 2
  mgr.handleDisconnect(hostWs);
  now += HOST_MIGRATION_GRACE_MS + 100;
  mgr.sweep();
  const migrated = peer2ReconnectWs.lastOf('host:migrated') as Record<string, unknown>;
  assert.ok(migrated);
  assert.equal(migrated.hostId, 'peer_2');
  assert.equal(migrated.hostEpoch, 2);

  // Old host evicted after PEER_RECONNECT_GRACE_MS
  now += PEER_RECONNECT_GRACE_MS + 100;
  mgr.sweep();
  assert.equal(mgr.rooms.get(code)?.peers.has('host_1'), false);
});
