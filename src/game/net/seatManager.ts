import type { CrewRole, VehicleId } from '../../types/game';
import type { MinigunSlotKey, NetworkPlayer, NetworkVehicle } from '../../types/net';
import { getVehicleById } from '../data';

export interface SeatOperationResult {
  ok: boolean;
  reason?: string;
}

/**
 * Creates a first-class shared multi-crew NetworkVehicle entity with open seats.
 */
export function createNetworkVehicle(params: {
  entityId: string;
  vehicleId: VehicleId;
  ownerPeerId: string;
  skin: string;
  armorUpgradeLevel?: number;
  spawnIndex?: number;
}): NetworkVehicle {
  const spec = getVehicleById(params.vehicleId);
  const armorMult = 1 + (params.armorUpgradeLevel || 0) * 0.15;
  const maxHp = Math.round(spec.maxHp * armorMult);
  const idx = params.spawnIndex ?? 0;
  const laneOffset = idx === 0 ? 0 : (idx % 2 === 1 ? 1 : -1) * Math.ceil(idx / 2) * 28;

  return {
    entityId: params.entityId,
    vehicleId: params.vehicleId,
    ownerPeerId: params.ownerPeerId,
    skin: params.skin || 'Factory Standard',
    hp: maxHp,
    maxHp,
    ammo: spec.maxAmmo,
    maxAmmo: spec.maxAmmo,
    minigunAmmo: { left: 120, back: 120, right: 120 },
    activeMinigunSlot: 'left',
    specialCooldown: 0,
    seats: spec.crewRoles.map(() => null),
    x: laneOffset,
    y: 0,
    z: 780,
    yaw: 0,
    climbPitch: 0,
    grappled: false,
    onTitanSurface: false,
    climbAltitude: 0,
    climbAngle: 0,
    grapplePullProgress: 1,
    turretYaw: 0,
    gunPitch: 0.36,
    steerInput: 0,
    throttleInput: 0,
    speedRatio: 0,
    loaderTurnedAround: false,
    minigunSpin: 0,
  };
}

function detachPlayerFromCurrentSeat(player: NetworkPlayer, vehicles: NetworkVehicle[]) {
  if (!player.vehicleEntityId) return;
  const prev = vehicles.find((v) => v.entityId === player.vehicleEntityId);
  if (prev) {
    for (let i = 0; i < prev.seats.length; i++) {
      if (prev.seats[i] === player.id) {
        prev.seats[i] = null;
      }
    }
  }
}

/**
 * Atomically claims a specific seat inside a shared squad vehicle.
 * Prevents double-occupancy and keeps vehicle crewRoles synchronized.
 */
export function claimVehicleSeat(
  player: NetworkPlayer,
  vehicles: NetworkVehicle[],
  vehicleEntityId: string,
  seatIndex: number
): SeatOperationResult {
  const target = vehicles.find((v) => v.entityId === vehicleEntityId);
  if (!target) {
    return { ok: false, reason: 'Vehicle not found in squad motor pool.' };
  }
  const spec = getVehicleById(target.vehicleId);
  if (seatIndex < 0 || seatIndex >= target.seats.length) {
    return { ok: false, reason: 'Invalid seat index for this vehicle.' };
  }
  const occupant = target.seats[seatIndex];
  if (occupant && occupant !== player.id) {
    return { ok: false, reason: 'Seat is already occupied by a squadmate.' };
  }

  detachPlayerFromCurrentSeat(player, vehicles);
  target.seats[seatIndex] = player.id;
  player.vehicleEntityId = target.entityId;
  player.seatIndex = seatIndex;
  player.vehicleId = target.vehicleId;
  player.crewRole = (spec.crewRoles[seatIndex] || 'Driver') as CrewRole;
  player.onFoot = false;
  player.x = target.x;
  player.y = target.y;
  player.z = target.z;
  player.yaw = target.yaw;
  player.onTitanSurface = target.onTitanSurface;
  player.climbHeight = target.climbAltitude;
  player.climbAngle = target.climbAngle;

  return { ok: true };
}

/**
 * Safely disembarks a player from their current vehicle onto the ground or Titan surface.
 * Crucially preserves the vehicle's grappled/climbing state for any teammates still inside.
 */
export function exitVehicleSeat(player: NetworkPlayer, vehicles: NetworkVehicle[]): SeatOperationResult {
  if (!player.vehicleEntityId) {
    player.onFoot = true;
    return { ok: true };
  }
  const current = vehicles.find((v) => v.entityId === player.vehicleEntityId);
  detachPlayerFromCurrentSeat(player, vehicles);

  player.vehicleEntityId = null;
  player.seatIndex = -1;
  player.onFoot = true;

  if (current) {
    player.x = current.x + 6;
    player.y = Math.max(0, current.y);
    player.z = current.z;
    player.yaw = current.yaw;
    // If vehicle is currently grappled to the Titan, disembark directly onto Titan surface
    player.onTitanSurface = current.grappled || current.onTitanSurface;
    player.climbHeight = current.grappled ? current.climbAltitude : Math.max(0, current.y);
    player.climbAngle = current.climbAngle;
  }

  return { ok: true };
}

/**
 * Boards a specific squad vehicle into the preferred seat (if open) or first open seat.
 */
export function boardSquadVehicle(
  player: NetworkPlayer,
  vehicles: NetworkVehicle[],
  vehicleEntityId: string,
  preferredSeatIndex?: number
): SeatOperationResult {
  const target = vehicles.find((v) => v.entityId === vehicleEntityId);
  if (!target) {
    return { ok: false, reason: 'Target vehicle does not exist.' };
  }

  if (
    typeof preferredSeatIndex === 'number' &&
    preferredSeatIndex >= 0 &&
    preferredSeatIndex < target.seats.length &&
    (!target.seats[preferredSeatIndex] || target.seats[preferredSeatIndex] === player.id)
  ) {
    return claimVehicleSeat(player, vehicles, vehicleEntityId, preferredSeatIndex);
  }

  const openSeat = target.seats.findIndex((s) => s === null || s === player.id);
  if (openSeat === -1) {
    return { ok: false, reason: 'All crew seats in this vehicle are occupied.' };
  }
  return claimVehicleSeat(player, vehicles, vehicleEntityId, openSeat);
}

/**
 * Vacates all vehicles (e.g., when squad breaches into cranial_interior).
 */
export function vacateAllVehiclesForCranial(players: NetworkPlayer[], vehicles: NetworkVehicle[]) {
  for (const v of vehicles) {
    v.seats = v.seats.map(() => null);
  }
  players.forEach((p, idx) => {
    p.vehicleEntityId = null;
    p.seatIndex = -1;
    p.onFoot = true;
    p.onTitanSurface = false;
    p.climbHeight = 0;
    const angle = (idx / Math.max(1, players.length)) * Math.PI * 2;
    p.x = Math.cos(angle) * 8;
    p.y = 0;
    p.z = 16 + Math.sin(angle) * 6;
  });
}

/**
 * Cleans up seats held by a departed peer.
 * Removes empty unowned vehicles in lobby, while preserving vehicles mid-mission for boarding.
 */
export function releaseDepartedPeerSeats(
  peerId: string,
  vehicles: NetworkVehicle[],
  inMission: boolean
): NetworkVehicle[] {
  for (const v of vehicles) {
    for (let i = 0; i < v.seats.length; i++) {
      if (v.seats[i] === peerId) {
        v.seats[i] = null;
      }
    }
  }
  if (inMission) {
    return vehicles;
  }
  // In lobby, prune vehicles with zero human occupants if their owner left
  return vehicles.filter((v) => v.ownerPeerId !== peerId || v.seats.some((s) => s !== null));
}

export function applyVehicleShellLoaded(vehicle: NetworkVehicle, delta = 1): number {
  const safeDelta = Math.max(1, Math.min(8, Math.round(delta)));
  vehicle.ammo = Math.min(vehicle.maxAmmo, vehicle.ammo + safeDelta);
  return vehicle.ammo;
}

export function applyVehicleMinigunReloaded(
  vehicle: NetworkVehicle,
  slot: MinigunSlotKey,
  ammo = 120
): number {
  vehicle.minigunAmmo[slot] = Math.max(0, Math.min(120, Math.round(ammo)));
  return vehicle.minigunAmmo[slot];
}

export function applyVehicleRepair(vehicle: NetworkVehicle, healAmount: number): number {
  const clamped = Math.max(0, Math.min(260, healAmount));
  vehicle.hp = Math.min(vehicle.maxHp, Math.round(vehicle.hp + clamped));
  return vehicle.hp;
}

export function countVehicleHumanCrew(vehicle: NetworkVehicle): number {
  return vehicle.seats.filter((s) => s !== null).length;
}
