import * as THREE from 'three';
import type { CharacterAppearance, EnemyType, VehicleId } from '../types/game';
import { ENEMIES, getVehicleById } from './data';
import {
  buildArticulatedFirstPersonRifle,
  buildTankCrewArmsRig,
  type FirstPersonRifleRig,
  type TankCrewArmsRig,
} from './crewArms';
import {
  deriveSkinPalette,
  normalizeCharacterAppearance,
  type LoaderMinigunAmmoMap,
  type LoaderMinigunSlot,
} from './rules';
import type { ProceduralTextureSet } from './textures';

export { buildArticulatedFirstPersonRifle, type FirstPersonRifleRig, type TankCrewArmsRig };

/**
 * Builds a composite 5-10 part procedural THREE.Group for any of the 10 vehicles.
 * Grounded at bottom-center (y = 0).
 */
export function buildVehicleMesh(
  vehicleId: VehicleId,
  textures: ProceduralTextureSet,
  skinTint?: string
): THREE.Group {
  const spec = getVehicleById(vehicleId);
  const group = new THREE.Group();
  group.name = `vehicle_${vehicleId}`;

  const primaryMat = new THREE.MeshStandardMaterial({
    color: skinTint || spec.primaryColor,
    roughness: 0.62,
    metalness: 0.45,
    bumpMap: textures.metalBump,
    bumpScale: 0.08,
  });

  const darkTrimMat = new THREE.MeshStandardMaterial({
    color: '#181c22',
    roughness: 0.85,
    metalness: 0.25,
  });

  const metalChromeMat = new THREE.MeshStandardMaterial({
    color: '#94a3b8',
    roughness: 0.2,
    metalness: 0.9,
  });

  const accentMat = new THREE.MeshStandardMaterial({
    color: spec.accentColor,
    emissive: spec.accentColor,
    emissiveIntensity: 0.55,
    roughness: 0.3,
    metalness: 0.5,
  });

  const glassMat = new THREE.MeshStandardMaterial({
    color: '#7dd3fc',
    roughness: 0.12,
    metalness: 0.85,
  });

  // Contact shadow disc
  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(5.2, 16),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.42, depthWrite: false })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.04;
  group.add(shadow);

  if (vehicleId === 'thunderhawk') {
    // Attack Helicopter
    const fuselage = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.2, 8.8), primaryMat);
    fuselage.position.set(0, 2.6, 0);
    const cockpit = new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.3, 3.0), glassMat);
    cockpit.position.set(0, 2.9, 3.2);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.9, 6.2), primaryMat);
    tail.position.set(0, 2.9, -6.2);
    const wingL = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.3, 1.6), darkTrimMat);
    wingL.position.set(-2.6, 2.4, 0.4);
    const wingR = wingL.clone();
    wingR.position.x = 2.6;
    const podL = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 2.0, 10), accentMat);
    podL.rotation.x = Math.PI / 2;
    podL.position.set(-3.4, 2.0, 0.6);
    const podR = podL.clone();
    podR.position.x = 3.4;

    const rotorHub = new THREE.Group();
    rotorHub.name = 'rotor';
    rotorHub.position.set(0, 4.1, 0);
    const blade1 = new THREE.Mesh(new THREE.BoxGeometry(12.5, 0.12, 0.55), metalChromeMat);
    const blade2 = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.12, 12.5), metalChromeMat);
    rotorHub.add(blade1, blade2);

    const skidL = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.25, 6.5), darkTrimMat);
    skidL.position.set(-1.3, 0.3, 0);
    const skidR = skidL.clone();
    skidR.position.x = 1.3;

    group.add(fuselage, cockpit, tail, wingL, wingR, podL, podR, rotorHub, skidL, skidR);
    return group;
  }

  if (vehicleId === 'siege_walker') {
    // Giant Mechanical Walker
    const legL = new THREE.Mesh(new THREE.BoxGeometry(1.4, 4.2, 1.6), darkTrimMat);
    legL.position.set(-1.8, 2.1, 0);
    const legR = legL.clone();
    legR.position.x = 1.8;
    const torso = new THREE.Mesh(new THREE.BoxGeometry(4.4, 3.6, 3.6), primaryMat);
    torso.position.set(0, 5.6, 0);
    const visor = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.8, 0.4), accentMat);
    visor.position.set(0, 6.1, 1.85);
    const armL = new THREE.Mesh(new THREE.BoxGeometry(1.2, 3.6, 1.4), metalChromeMat);
    armL.position.set(-3.1, 5.0, 0.8);
    const armR = armL.clone();
    armR.position.x = 3.1;
    const cannonL = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.45, 4.2, 10), darkTrimMat);
    cannonL.rotation.x = Math.PI / 2;
    cannonL.position.set(-2.0, 7.8, 1.4);
    const cannonR = cannonL.clone();
    cannonR.position.x = 2.0;
    group.add(legL, legR, torso, visor, armL, armR, cannonL, cannonR);
    return group;
  }

  // Ground/tracked/wheeled heavy vehicles
  const isBuggy = vehicleId === 'viper';
  const hullW = isBuggy ? 3.2 : 4.6;
  const hullH = isBuggy ? 1.4 : 2.1;
  const hullL = isBuggy ? 5.6 : 7.8;

  const hull = new THREE.Mesh(new THREE.BoxGeometry(hullW, hullH, hullL), primaryMat);
  hull.position.set(0, isBuggy ? 1.2 : 1.7, 0);

  // Treads or wheels
  if (isBuggy) {
    const wheelGeo = new THREE.CylinderGeometry(0.85, 0.85, 0.7, 14);
    wheelGeo.rotateZ(Math.PI / 2);
    [
      [-1.85, 0.85, 2.0],
      [1.85, 0.85, 2.0],
      [-1.85, 0.85, -2.0],
      [1.85, 0.85, -2.0],
    ].forEach(([wx, wy, wz]) => {
      const w = new THREE.Mesh(wheelGeo, darkTrimMat);
      w.position.set(wx, wy, wz);
      group.add(w);
    });
  } else {
    const treadL = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.5, hullL + 0.6), darkTrimMat);
    treadL.position.set(-hullW * 0.52, 0.85, 0);
    const treadR = treadL.clone();
    treadR.position.x = hullW * 0.52;
    group.add(treadL, treadR);
  }

  const canopy = new THREE.Mesh(new THREE.BoxGeometry(hullW * 0.6, 0.8, 2.1), glassMat);
  canopy.position.set(0, hull.position.y + hullH * 0.55, hullL * 0.18);
  group.add(hull, canopy);

  // Turret / Specialty rigging
  const turret = new THREE.Group();
  turret.name = 'turret';
  turret.position.set(0, hull.position.y + hullH * 0.62, -0.3);

  const turretBase = new THREE.Mesh(new THREE.BoxGeometry(hullW * 0.58, 1.1, 2.6), primaryMat);
  turret.add(turretBase);

  if (vehicleId === 'drill_dog') {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(1.3, 4.4, 14), metalChromeMat);
    cone.rotation.x = Math.PI / 2;
    cone.position.set(0, -0.4, 4.8);
    cone.name = 'drill';
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.1, 0.18, 8, 16), accentMat);
    ring.position.set(0, -0.4, 3.3);
    turret.add(cone, ring);
  } else if (vehicleId === 'volt_striker') {
    const coilL = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.65, 2.6, 12), accentMat);
    coilL.position.set(-1.1, 1.4, -0.4);
    const coilR = coilL.clone();
    coilR.position.x = 1.1;
    const emitter = new THREE.Mesh(new THREE.SphereGeometry(0.7, 12, 12), accentMat);
    emitter.position.set(0, 1.8, 1.4);
    turret.add(coilL, coilR, emitter);
  } else if (vehicleId === 'inferno_engine') {
    const tankL = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 3.6, 12), accentMat);
    tankL.rotation.x = Math.PI / 2;
    tankL.position.set(-1.3, 0.8, -1.2);
    const tankR = tankL.clone();
    tankR.position.x = 1.3;
    const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.5, 4.2, 10), metalChromeMat);
    nozzle.rotation.x = Math.PI / 2;
    nozzle.position.set(0, 0.2, 2.6);
    turret.add(tankL, tankR, nozzle);
  } else if (vehicleId === 'obliterator') {
    const railL = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.9, 6.8), metalChromeMat);
    railL.position.set(-0.85, 0.4, 2.8);
    const railR = railL.clone();
    railR.position.x = 0.85;
    const plasmaCore = new THREE.Mesh(new THREE.SphereGeometry(0.85, 14, 14), accentMat);
    plasmaCore.position.set(0, 0.4, 1.6);
    turret.add(railL, railR, plasmaCore);
  } else if (vehicleId === 'medicarrier') {
    const medBox = new THREE.Mesh(new THREE.BoxGeometry(3.4, 1.7, 4.2), accentMat);
    medBox.position.set(0, 0.5, -0.5);
    const dish = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.3, 0.6, 12), metalChromeMat);
    dish.position.set(0, 1.7, 0.4);
    turret.add(medBox, dish);
  } else if (vehicleId === 'storm_crawler') {
    const clawL = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 3.6), accentMat);
    clawL.position.set(-2.3, -0.2, 2.4);
    const clawR = clawL.clone();
    clawR.position.x = 2.3;
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.3, 4.4, 10), metalChromeMat);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.3, 2.4);
    turret.add(clawL, clawR, barrel);
  } else {
    // Titan Breaker / Viper standard barrel
    const barrel = new THREE.Mesh(
      new THREE.CylinderGeometry(isBuggy ? 0.18 : 0.38, isBuggy ? 0.22 : 0.48, isBuggy ? 3.2 : 5.8, 12),
      metalChromeMat
    );
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.25, isBuggy ? 2.0 : 3.4);
    const muzzle = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.9, 0.8), accentMat);
    muzzle.position.set(0, 0.25, isBuggy ? 3.5 : 6.1);
    turret.add(barrel, muzzle);
  }

  // Headlights
  const lightBar = new THREE.Mesh(new THREE.BoxGeometry(hullW * 0.7, 0.25, 0.15), accentMat);
  lightBar.position.set(0, hull.position.y + 0.3, hullL * 0.5 + 0.05);
  group.add(turret, lightBar);

  return group;
}

export {
  TITAN_VISUAL_SCALE,
  animateTitanRig,
  buildTitanMesh,
  type TitanAnimatedPart,
  type TitanRig,
} from './titanModels';

interface EnemyTemplateCache {
  bodyMat: THREE.MeshLambertMaterial;
  boneMat: THREE.MeshLambertMaterial;
  mawMat: THREE.MeshBasicMaterial;
  eyeMat: THREE.MeshBasicMaterial;
  thoraxGeo: THREE.SphereGeometry;
  headGeo: THREE.BoxGeometry;
  eyeGeo: THREE.SphereGeometry;
  limbGeo: THREE.BoxGeometry;
  spineGeo: THREE.ConeGeometry;
  jawGeo: THREE.BoxGeometry;
  crestGeo?: THREE.ConeGeometry;
}

const enemyTemplateCache = new Map<EnemyType, EnemyTemplateCache>();

function getEnemyTemplate(type: EnemyType): EnemyTemplateCache {
  const existing = enemyTemplateCache.get(type);
  if (existing) return existing;
  const spec = ENEMIES[type];
  const s = spec.scale;
  const tpl: EnemyTemplateCache = {
    bodyMat: new THREE.MeshLambertMaterial({ color: spec.color, emissive: '#140608', emissiveIntensity: 0.35 }),
    boneMat: new THREE.MeshLambertMaterial({ color: '#44403c', emissive: '#1c1917', emissiveIntensity: 0.25 }),
    mawMat: new THREE.MeshBasicMaterial({ color: '#450a0a' }),
    eyeMat: new THREE.MeshBasicMaterial({ color: spec.emissive }),
    thoraxGeo: new THREE.SphereGeometry(0.95 * s, 8, 6),
    headGeo: new THREE.BoxGeometry(0.78 * s, 0.68 * s, 0.96 * s),
    eyeGeo: new THREE.SphereGeometry(0.16 * s, 5, 5),
    limbGeo: new THREE.BoxGeometry(0.18 * s, 1.45 * s, 0.18 * s),
    spineGeo: new THREE.ConeGeometry(0.22 * s, 1.15 * s, 5),
    jawGeo: new THREE.BoxGeometry(0.56 * s, 0.22 * s, 0.65 * s),
    crestGeo: type === 'nest_queen' || type === 'screamer' ? new THREE.ConeGeometry(0.55 * s, 1.4 * s, 6) : undefined,
  };
  enemyTemplateCache.set(type, tpl);
  return tpl;
}

/**
 * Builds composite horror enemy meshes for all 7 archetypes using shared cached geometries/materials.
 */
export function buildHorrorEnemyMesh(type: EnemyType): THREE.Group {
  const spec = ENEMIES[type];
  const tpl = getEnemyTemplate(type);
  const group = new THREE.Group();
  const s = spec.scale;

  const thorax = new THREE.Mesh(tpl.thoraxGeo, tpl.bodyMat);
  thorax.scale.set(0.95, 0.72, 1.55);
  thorax.position.y = 0.95 * s;

  const head = new THREE.Mesh(tpl.headGeo, tpl.bodyMat);
  head.position.set(0, 1.22 * s, 1.12 * s);

  const maw = new THREE.Mesh(tpl.jawGeo, tpl.mawMat);
  maw.position.set(0, 0.92 * s, 1.32 * s);

  // Cluster of glowing predatory eyes
  const eyeL = new THREE.Mesh(tpl.eyeGeo, tpl.eyeMat);
  eyeL.position.set(-0.22 * s, 1.32 * s, 1.58 * s);
  const eyeR = new THREE.Mesh(tpl.eyeGeo, tpl.eyeMat);
  eyeR.position.set(0.22 * s, 1.32 * s, 1.58 * s);
  const eyeTop = new THREE.Mesh(tpl.eyeGeo, tpl.eyeMat);
  eyeTop.scale.setScalar(0.7);
  eyeTop.position.set(0, 1.50 * s, 1.52 * s);

  // Dorsal bone spikes along the hunched spine
  for (let k = 0; k < 3; k++) {
    const sp = new THREE.Mesh(tpl.spineGeo, tpl.boneMat);
    sp.position.set(0, 1.62 * s - k * 0.1 * s, (0.45 - k * 0.62) * s);
    sp.rotation.x = -0.35 - k * 0.14;
    group.add(sp);
  }

  // Elongated spindly horror limbs
  for (let i = 0; i < 6; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const row = Math.floor(i / 2);
    const zOff = (0.75 - row * 0.75) * s;
    const limb = new THREE.Mesh(tpl.limbGeo, tpl.bodyMat);
    limb.position.set(side * 1.05 * s, 0.58 * s, zOff);
    limb.rotation.z = side * 0.52;
    group.add(limb);
  }

  if (tpl.crestGeo) {
    const crest = new THREE.Mesh(tpl.crestGeo, tpl.eyeMat);
    crest.position.set(0, 1.95 * s, -0.2 * s);
    group.add(crest);
  }

  group.add(thorax, head, maw, eyeL, eyeR, eyeTop);
  return group;
}

export type VehicleSeatKind = 'driver' | 'gunner' | 'loader' | 'mechanic';

export interface VehicleSeatSpec {
  kind: VehicleSeatKind;
  roleName: string;
  inTurret: boolean;
  eyeLocal: THREE.Vector3;
  defaultYawOffset: number;
  defaultPitch: number;
}

export interface LoaderMinigunMount {
  slot: LoaderMinigunSlot;
  group: THREE.Group;
  barrels: THREE.Group;
  basePos: THREE.Vector3;
  eyeLocal: THREE.Vector3;
  defaultYaw: number;
  shoulderL: THREE.Vector3;
  shoulderR: THREE.Vector3;
  leftGripMarker: THREE.Object3D;
  rightGripMarker: THREE.Object3D;
  muzzleFlash: THREE.Mesh;
  // Physical 3D reload mechanisms built directly onto the minigun receiver!
  boltHandle: THREE.Group;
  boltKnobMat: THREE.MeshBasicMaterial;
  boltGripMarker: THREE.Object3D;
  chamberDoor: THREE.Group;
  chamberRingMat: THREE.MeshBasicMaterial;
  ammoBox: THREE.Group;
  ammoGripMarker: THREE.Object3D;
  crankPivot: THREE.Group;
  crankKnobMat: THREE.MeshBasicMaterial;
  crankKnobMarker: THREE.Object3D;
  crankHub: THREE.Object3D;
  crankTurnSegMats: THREE.MeshBasicMaterial[];
  aimPip: THREE.Mesh;
  aimPipMat: THREE.MeshBasicMaterial;
}

export interface VehicleInteriorRig {
  root: THREE.Group;
  hullGroup: THREE.Group;
  turretGroup: THREE.Group;
  gunnerSightGroup: THREE.Group;
  breechGroup: THREE.Group;
  extBarrel: THREE.Mesh;
  loaderMinigunGroup: THREE.Group;
  minigunBarrels: THREE.Group;
  loaderMiniguns: Record<LoaderMinigunSlot, LoaderMinigunMount>;
  crewArms: TankCrewArmsRig;
  seats: VehicleSeatSpec[];
  baseYOffset: number;
  // Dynamic gunshot muzzle-flash lights (illuminate both inside the tank and outside!)
  cannonFlashExtLight: THREE.PointLight;
  cannonFlashIntLight: THREE.PointLight;
  minigunFlashExtLight: THREE.PointLight;
  minigunFlashIntLight: THREE.PointLight;
  // Physical exterior bow winch cables & anchor claws visible when grappled onto a Titan's hide
  grappleCablesGroup: THREE.Group;
  updateAmmoMonitor: (
    ammo: number,
    maxAmmo: number,
    minigunAmmoMap: LoaderMinigunAmmoMap,
    maxMinigunAmmo: number,
    activeMinigunSlot: LoaderMinigunSlot,
    reloadingCannon: boolean,
    cannonReloadProgress: number,
    reloadingMinigun?: boolean,
    minigunReloadStageLabel?: string
  ) => void;
}

function classifyRoleToSeat(roleName: string, idx: number): VehicleSeatKind {
  const r = roleName.toLowerCase();
  if (idx === 0 || r.includes('driver') || r.includes('pilot')) return 'driver';
  if (r.includes('gunner') || r.includes('weapons') || r.includes('drill')) return 'gunner';
  if (r.includes('loader') || r.includes('medic') || r.includes('fuel')) return 'loader';
  return 'mechanic';
}

/**
 * Builds a sealed, light-tight enclosed armored interior for any of the 10 vehicles.
 * Players can only see outside through each seat's dedicated armored slit or gun sight.
 */
export function buildVehicleInterior(
  vehicleId: VehicleId,
  textures: ProceduralTextureSet,
  skinColor = '#c89b7e'
): VehicleInteriorRig {
  const spec = getVehicleById(vehicleId);
  const root = new THREE.Group();
  root.name = `interior_${vehicleId}`;

  const baseYOffset = vehicleId === 'siege_walker' ? 3.2 : vehicleId === 'thunderhawk' ? 0.6 : 0;

  const hullGroup = new THREE.Group();
  hullGroup.position.y = baseYOffset;
  root.add(hullGroup);

  // Calibrated PBR armored interior materials with low self-emissive so real cabin lights create bright pools & dark corners!
  const steelMat = new THREE.MeshStandardMaterial({
    color: '#b4bcc6',
    map: textures.interiorSteelAlbedo,
    bumpMap: textures.metalBump,
    bumpScale: 0.09,
    roughness: 0.78,
    metalness: 0.34,
    emissive: '#0c0807',
    emissiveIntensity: 0.07,
  });

  const paintMat = new THREE.MeshStandardMaterial({
    color: '#434a40',
    bumpMap: textures.metalBump,
    bumpScale: 0.06,
    roughness: 0.76,
    metalness: 0.25,
    emissive: '#0a0807',
    emissiveIntensity: 0.06,
  });

  const darkTrimMat = new THREE.MeshStandardMaterial({
    color: '#1b1e24',
    roughness: 0.56,
    metalness: 0.54,
    emissive: '#060507',
    emissiveIntensity: 0.05,
  });
  const grateMat = new THREE.MeshStandardMaterial({
    color: '#25282e',
    roughness: 0.84,
    metalness: 0.36,
    emissive: '#060506',
    emissiveIntensity: 0.05,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: '#c9882a',
    roughness: 0.30,
    metalness: 0.82,
    emissive: '#2c1203',
    emissiveIntensity: 0.12,
  });
  const glowMat = new THREE.MeshBasicMaterial({ color: '#b91c1c' });
  const statusGreenMat = new THREE.MeshBasicMaterial({ color: '#b45309' });

  // Cavernous Armored Floor (X: [-3.2, 3.2], Z: [-4.6, 5.0])
  const floor = new THREE.Mesh(new THREE.BoxGeometry(6.4, 0.14, 9.6), darkTrimMat);
  floor.position.set(0, 0.30, 0.20);
  const catwalk = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.06, 8.8), grateMat);
  catwalk.position.set(0, 0.40, 0.20);
  hullGroup.add(floor, catwalk);

  // Structural armored hull ribs & overhead caged interior ceiling lights along the hull
  // Ribs frame the Loader (Z:[0.55,2.05]) and Mechanic (Z:[2.25,3.75]) slits instead of bisecting them
  const ribGeo = new THREE.BoxGeometry(0.24, 3.26, 0.22);
  for (const rz of [-2.8, -0.6, 0.34, 2.24, 3.6]) {
    const ribL = new THREE.Mesh(ribGeo, darkTrimMat);
    ribL.position.set(-2.92, 2.0, rz);
    hullGroup.add(ribL);
  }
  for (const rz of [-2.8, -0.6, 0.14, 2.04, 3.92]) {
    const ribR = new THREE.Mesh(ribGeo, darkTrimMat);
    ribR.position.set(2.92, 2.0, rz);
    hullGroup.add(ribR);
  }

  // Helper to build a real 3D caged military bulkhead ceiling lamp fixture + PointLight
  const buildCabinLampFixture = (
    parent: THREE.Group,
    pos: THREE.Vector3,
    bulbHex: number,
    lightHex: number,
    intensity: number,
    distance: number
  ) => {
    const fixture = new THREE.Group();
    fixture.position.copy(pos);
    const housing = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.08, 0.22), darkTrimMat);
    housing.position.y = 0.05;
    const bulbMat = new THREE.MeshBasicMaterial({ color: bulbHex });
    const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.055, 0.12), bulbMat);
    bulb.position.y = -0.01;
    // Wire cage guard bars around lamp bulb
    const guardBarL = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.018, 0.018), darkTrimMat);
    guardBarL.position.set(0, -0.045, -0.06);
    const guardBarR = guardBarL.clone();
    guardBarR.position.z = 0.06;
    const guardCross1 = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.05, 0.14), darkTrimMat);
    guardCross1.position.set(-0.14, -0.025, 0);
    const guardCross2 = guardCross1.clone();
    guardCross2.position.x = 0.14;
    fixture.add(housing, bulb, guardBarL, guardBarR, guardCross1, guardCross2);

    const ptLight = new THREE.PointLight(lightHex, intensity, distance, 1.42);
    ptLight.position.set(0, -0.22, 0);
    fixture.add(ptLight);
    parent.add(fixture);
    return ptLight;
  };

  // Compact glowing caged bulkhead sconce lamp mounted right above armored slits so players clearly see interior lights!
  const buildWallSconceFixture = (
    parent: THREE.Group,
    pos: THREE.Vector3,
    rotY: number,
    bulbHex: number
  ) => {
    const sconce = new THREE.Group();
    sconce.position.copy(pos);
    sconce.rotation.y = rotY;
    const basePlate = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.14, 0.06), darkTrimMat);
    const bulb = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.065, 0.065),
      new THREE.MeshBasicMaterial({ color: bulbHex })
    );
    bulb.position.z = 0.04;
    const cageTop = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.02, 0.09), darkTrimMat);
    cageTop.position.set(0, 0.048, 0.04);
    const cageBot = cageTop.clone();
    cageBot.position.y = -0.048;
    const rib1 = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.10, 0.09), darkTrimMat);
    rib1.position.set(-0.10, 0, 0.04);
    const rib2 = rib1.clone();
    rib2.position.x = 0.10;
    sconce.add(basePlate, bulb, cageTop, cageBot, rib1, rib2);
    parent.add(sconce);
  };

  // 3 Interior Hull Ceiling Lights + 4 Caged Wall Sconce Fixtures above Driver & Loader Bays
  buildCabinLampFixture(hullGroup, new THREE.Vector3(-1.45, 3.58, -2.75), 0xffe4b5, 0xffbe76, 13.5, 7.6);
  buildCabinLampFixture(hullGroup, new THREE.Vector3(-0.35, 3.58, 1.15), 0xffcf91, 0xffa04d, 15.0, 8.2);
  buildCabinLampFixture(hullGroup, new THREE.Vector3(0.95, 3.58, 3.25), 0xff9b7a, 0xe85a3c, 11.0, 6.8);

  buildWallSconceFixture(hullGroup, new THREE.Vector3(-1.45, 3.06, -4.34), 0, 0xffd79a);
  buildWallSconceFixture(hullGroup, new THREE.Vector3(-2.86, 3.06, 1.30), Math.PI / 2, 0xffc785);
  buildWallSconceFixture(hullGroup, new THREE.Vector3(0.0, 3.06, 4.64), Math.PI, 0xffb375);
  buildWallSconceFixture(hullGroup, new THREE.Vector3(2.86, 3.06, 1.30), -Math.PI / 2, 0xffc785);

  // Dark Ambient-Occlusion Corner & Crevice Shading Panels (makes hull corners, floor edges & ceiling pockets deeply shaded!)
  const cornerAoMat = new THREE.MeshBasicMaterial({
    map: textures.cornerAoGradient,
    transparent: true,
    opacity: 0.96,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const addAoPlane = (
    w: number,
    h: number,
    pos: [number, number, number],
    rot: [number, number, number]
  ) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), cornerAoMat);
    m.position.set(pos[0], pos[1], pos[2]);
    m.rotation.set(rot[0], rot[1], rot[2]);
    m.renderOrder = 2;
    hullGroup.add(m);
  };
  // 4 Vertical Hull Corners (each corner shades outward 1.25m along both adjacent walls!)
  // Front-Left corner (-3.0, -4.4)
  addAoPlane(1.25, 3.38, [-2.98, 2.0, -3.76], [0, Math.PI / 2, 0]);
  addAoPlane(1.25, 3.38, [-2.36, 2.0, -4.38], [0, 0, 0]);
  // Front-Right corner (+3.0, -4.4)
  addAoPlane(1.25, 3.38, [2.98, 2.0, -3.76], [0, -Math.PI / 2, 0]);
  addAoPlane(1.25, 3.38, [2.36, 2.0, -4.38], [0, Math.PI, 0]);
  // Rear-Left corner (-3.0, +4.8)
  addAoPlane(1.25, 3.38, [-2.98, 2.0, 4.16], [0, Math.PI / 2, Math.PI]);
  addAoPlane(1.25, 3.38, [-2.36, 2.0, 4.78], [0, Math.PI, Math.PI]);
  // Rear-Right corner (+3.0, +4.8)
  addAoPlane(1.25, 3.38, [2.98, 2.0, 4.16], [0, -Math.PI / 2, Math.PI]);
  addAoPlane(1.25, 3.38, [2.36, 2.0, 4.78], [0, 0, Math.PI]);

  // Floor-to-wall perimeter dark shadow creases (all 4 walls at Y=0.39)
  addAoPlane(0.85, 9.2, [-2.56, 0.39, 0.2], [-Math.PI / 2, 0, 0]);
  addAoPlane(0.85, 9.2, [2.56, 0.39, 0.2], [-Math.PI / 2, 0, Math.PI]);
  addAoPlane(0.85, 6.0, [0, 0.39, -3.96], [-Math.PI / 2, 0, -Math.PI / 2]);
  addAoPlane(0.85, 6.0, [0, 0.39, 4.36], [-Math.PI / 2, 0, Math.PI / 2]);

  // Ceiling-to-wall perimeter dark shadow pockets (Y=3.61)
  addAoPlane(0.75, 9.2, [-2.61, 3.61, 0.2], [Math.PI / 2, 0, 0]);
  addAoPlane(0.75, 9.2, [2.61, 3.61, 0.2], [Math.PI / 2, 0, Math.PI]);
  addAoPlane(0.75, 6.0, [0, 3.61, -4.01], [Math.PI / 2, 0, -Math.PI / 2]);
  addAoPlane(0.75, 6.0, [0, 3.61, 4.41], [Math.PI / 2, 0, Math.PI / 2]);

  // Front Armor Wall (Z = -4.51) with wide Driver Vision Slit at X: [-2.45, -0.45], Y: [1.96, 2.66]
  const frontRight = new THREE.Mesh(new THREE.BoxGeometry(3.70, 3.44, 0.22), steelMat);
  frontRight.position.set(1.375, 2.00, -4.51);
  const frontLeftPillar = new THREE.Mesh(new THREE.BoxGeometry(0.80, 3.44, 0.22), steelMat);
  frontLeftPillar.position.set(-2.825, 2.00, -4.51);
  const frontSlitBottom = new THREE.Mesh(new THREE.BoxGeometry(2.08, 1.70, 0.22), steelMat);
  frontSlitBottom.position.set(-1.45, 1.13, -4.51);
  const frontSlitTop = new THREE.Mesh(new THREE.BoxGeometry(2.08, 1.08, 0.22), steelMat);
  frontSlitTop.position.set(-1.45, 3.18, -4.51);

  // Armored Driver Periscope Frame, Multi-Gauge Helm Console & Steering Yoke
  const slitBrow = new THREE.Mesh(new THREE.BoxGeometry(2.14, 0.08, 0.42), darkTrimMat);
  slitBrow.position.set(-1.45, 2.69, -4.34);
  const slitSill = new THREE.Mesh(new THREE.BoxGeometry(2.14, 0.08, 0.42), darkTrimMat);
  slitSill.position.set(-1.45, 1.93, -4.34);
  const driverDash = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.44, 0.56), darkTrimMat);
  driverDash.position.set(-1.45, 1.70, -4.15);
  const dashGaugeL = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.09, 0.04), statusGreenMat);
  dashGaugeL.position.set(-1.86, 1.88, -3.86);
  const dashGaugeC = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.09, 0.04), glowMat);
  dashGaugeC.position.set(-1.45, 1.88, -3.86);
  const dashGaugeR = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.09, 0.04), statusGreenMat);
  dashGaugeR.position.set(-1.04, 1.88, -3.86);
  const yokeStem = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.72, 0.11), darkTrimMat);
  yokeStem.position.set(-1.45, 1.66, -3.66);
  yokeStem.rotation.x = 0.18;
  hullGroup.add(
    frontRight,
    frontLeftPillar,
    frontSlitBottom,
    frontSlitTop,
    slitBrow,
    slitSill,
    driverDash,
    dashGaugeL,
    dashGaugeC,
    dashGaugeR,
    yokeStem
  );

  // Left Armor Wall (X = -3.11) with Loader Side Periscope Slit at Z: [0.55, 2.05], Y: [2.30, 2.86]
  const leftFront = new THREE.Mesh(new THREE.BoxGeometry(0.22, 3.44, 5.20), steelMat);
  leftFront.position.set(-3.11, 2.00, -2.025);
  const leftRear = new THREE.Mesh(new THREE.BoxGeometry(0.22, 3.44, 3.00), steelMat);
  leftRear.position.set(-3.11, 2.00, 3.525);
  const leftSlitBottom = new THREE.Mesh(new THREE.BoxGeometry(0.22, 2.04, 1.56), steelMat);
  leftSlitBottom.position.set(-3.11, 1.30, 1.30);
  const leftSlitTop = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.88, 1.56), steelMat);
  leftSlitTop.position.set(-3.11, 3.28, 1.30);
  const leftSlitRim = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.08, 1.62), darkTrimMat);
  leftSlitRim.position.set(-2.98, 2.28, 1.30);
  hullGroup.add(leftFront, leftRear, leftSlitBottom, leftSlitTop, leftSlitRim);

  // Right Armor Wall (X = +3.11) with TWO distinct armored slits:
  // (1) Loader Right Minigun Slit at Z: [0.35, 1.85], Y: [2.30, 2.86]
  // (2) Mechanic Observation Slit at Z: [2.25, 3.75], Y: [1.90, 2.46]
  const rightFront = new THREE.Mesh(new THREE.BoxGeometry(0.22, 3.44, 4.98), steelMat);
  rightFront.position.set(3.11, 2.00, -2.14);
  const rightMidPillar = new THREE.Mesh(new THREE.BoxGeometry(0.22, 3.44, 0.42), steelMat);
  rightMidPillar.position.set(3.11, 2.00, 2.05);
  const rightRear = new THREE.Mesh(new THREE.BoxGeometry(0.22, 3.44, 1.30), steelMat);
  rightRear.position.set(3.11, 2.00, 4.375);

  const rightLoaderBottom = new THREE.Mesh(new THREE.BoxGeometry(0.22, 2.04, 1.56), steelMat);
  rightLoaderBottom.position.set(3.11, 1.30, 1.10);
  const rightLoaderTop = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.88, 1.56), steelMat);
  rightLoaderTop.position.set(3.11, 3.28, 1.10);
  const rightLoaderRim = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.08, 1.62), darkTrimMat);
  rightLoaderRim.position.set(2.98, 2.28, 1.10);

  const rightSlitBottom = new THREE.Mesh(new THREE.BoxGeometry(0.22, 1.64, 1.56), steelMat);
  rightSlitBottom.position.set(3.11, 1.10, 3.00);
  const rightSlitTop = new THREE.Mesh(new THREE.BoxGeometry(0.22, 1.28, 1.56), steelMat);
  rightSlitTop.position.set(3.11, 3.08, 3.00);
  const rightSlitRim = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.08, 1.62), darkTrimMat);
  rightSlitRim.position.set(2.98, 1.88, 3.00);
  hullGroup.add(
    rightFront,
    rightMidPillar,
    rightRear,
    rightLoaderBottom,
    rightLoaderTop,
    rightLoaderRim,
    rightSlitBottom,
    rightSlitTop,
    rightSlitRim
  );

  // Rear Welded Engine Bulkhead (Z = +4.91) with Loader Back Minigun Slit at X: [-0.75, +0.75], Y: [2.26, 2.82]
  const rearLeft = new THREE.Mesh(new THREE.BoxGeometry(2.46, 3.44, 0.18), steelMat);
  rearLeft.position.set(-1.98, 2.00, 4.91);
  const rearRight = new THREE.Mesh(new THREE.BoxGeometry(2.46, 3.44, 0.18), steelMat);
  rearRight.position.set(1.98, 2.00, 4.91);
  const rearSlitBottom = new THREE.Mesh(new THREE.BoxGeometry(1.56, 1.98, 0.18), steelMat);
  rearSlitBottom.position.set(0, 1.27, 4.91);
  const rearSlitTop = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.88, 0.18), steelMat);
  rearSlitTop.position.set(0, 3.26, 4.91);
  const rearSlitRim = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.08, 0.36), darkTrimMat);
  rearSlitRim.position.set(0, 2.24, 4.78);
  hullGroup.add(rearLeft, rearRight, rearSlitBottom, rearSlitTop, rearSlitRim);

  // Hull Ceiling around wide Turret Ring (X: [-1.75, 1.75], Z: [-1.50, 2.00])
  const roofFront = new THREE.Mesh(new THREE.BoxGeometry(6.4, 0.14, 3.10), darkTrimMat);
  roofFront.position.set(0, 3.70, -3.05);
  const roofRear = new THREE.Mesh(new THREE.BoxGeometry(6.4, 0.14, 3.00), darkTrimMat);
  roofRear.position.set(0, 3.70, 3.50);
  const roofLeft = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.14, 3.50), darkTrimMat);
  roofLeft.position.set(-2.475, 3.70, 0.25);
  const roofRight = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.14, 3.50), darkTrimMat);
  roofRight.position.set(2.475, 3.70, 0.25);
  const turretCollarRing = new THREE.Mesh(
    new THREE.RingGeometry(1.70, 2.85, 28),
    new THREE.MeshLambertMaterial({
      color: '#1b2434',
      emissive: '#0f172a',
      emissiveIntensity: 0.6,
      side: THREE.DoubleSide,
    })
  );
  turretCollarRing.rotation.x = -Math.PI / 2;
  turretCollarRing.position.set(0, 3.66, 0.25);
  hullGroup.add(roofFront, roofRear, roofLeft, roofRight, turretCollarRing);

  // Heavy 180mm Ordnance Shell Rack (mid-left rear)
  const rackFrame = new THREE.Mesh(new THREE.BoxGeometry(0.75, 1.85, 2.15), darkTrimMat);
  rackFrame.position.set(-2.55, 1.35, 3.25);
  hullGroup.add(rackFrame);
  const shellGeo = new THREE.CylinderGeometry(0.11, 0.11, 1.15, 8);
  shellGeo.rotateZ(Math.PI / 2);
  for (let i = 0; i < 6; i++) {
    const shell = new THREE.Mesh(shellGeo, i % 2 === 0 ? brassMat : glowMat);
    shell.position.set(-2.22, 0.90 + Math.floor(i / 3) * 0.44, 2.55 + (i % 3) * 0.65);
    hullGroup.add(shell);
  }

  // Towering Fusion Reactor Core & Diagnostic Console (far rear-right corner, completely clear of Back Minigun screens)
  const engineBlock = new THREE.Mesh(new THREE.BoxGeometry(1.15, 1.85, 1.25), paintMat);
  engineBlock.position.set(2.38, 1.32, 4.20);
  const corePipe = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 2.3, 12), glowMat);
  corePipe.position.set(2.26, 1.65, 4.52);
  const diagScreen = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.62, 0.06), statusGreenMat);
  diagScreen.position.set(2.32, 2.72, 4.78);
  hullGroup.add(engineBlock, corePipe, diagScreen);

  // Crew Seats inside the cavernous hull
  const seatGeo = new THREE.BoxGeometry(0.85, 0.24, 0.85);
  const driverSeat = new THREE.Mesh(seatGeo, paintMat);
  driverSeat.position.set(-1.45, 1.25, -3.05);
  const loaderSeat = new THREE.Mesh(seatGeo, paintMat);
  loaderSeat.position.set(-1.45, 1.60, 1.30);
  const mechSeat = new THREE.Mesh(seatGeo, paintMat);
  mechSeat.position.set(1.45, 1.20, 3.00);
  hullGroup.add(driverSeat, loaderSeat, mechSeat);

  // =========================================================================
  // SEPARATE DIEGETIC AMMO SCREENS IN LOADER SECTION:
  // 1) MAIN CANNON 180MM SCREEN (cannonTex)
  // 2) UNIFIED ALL-3 MINIGUNS BATTERY SCREEN (minigunTex: LEFT / BACK / RIGHT)
  // =========================================================================
  const cannonCanvas = document.createElement('canvas');
  cannonCanvas.width = 320;
  cannonCanvas.height = 190;
  const cannonCtx = cannonCanvas.getContext('2d')!;
  const cannonTex = new THREE.CanvasTexture(cannonCanvas);
  cannonTex.colorSpace = THREE.SRGBColorSpace;

  const minigunCanvas = document.createElement('canvas');
  minigunCanvas.width = 360;
  minigunCanvas.height = 220;
  const minigunCtx = minigunCanvas.getContext('2d')!;
  const minigunTex = new THREE.CanvasTexture(minigunCanvas);
  minigunTex.colorSpace = THREE.SRGBColorSpace;

  let lastCannonMonKey = '';
  let lastMinigunMonKey = '';

  const updateAmmoMonitor = (
    ammo: number,
    maxAmmo: number,
    minigunAmmoMap: LoaderMinigunAmmoMap,
    maxMinigunAmmo: number,
    activeMinigunSlot: LoaderMinigunSlot,
    reloadingCannon: boolean,
    cannonReloadProgress: number,
    reloadingMinigun = false,
    minigunReloadStageLabel = ''
  ) => {
    // --- SCREEN 1: MAIN CANNON ONLY ---
    const cKey = `${ammo}/${maxAmmo}|${reloadingCannon ? 1 : 0}|${reloadingCannon ? Math.round(cannonReloadProgress * 25) : -1}`;
    if (cKey !== lastCannonMonKey) {
      lastCannonMonKey = cKey;
      cannonCtx.fillStyle = '#0a0806';
      cannonCtx.fillRect(0, 0, 320, 190);
      cannonCtx.strokeStyle = ammo <= 3 ? '#ef4444' : '#f59e0b';
      cannonCtx.lineWidth = 5;
      cannonCtx.strokeRect(4, 4, 312, 182);

      cannonCtx.fillStyle = '#fbbf24';
      cannonCtx.font = 'bold 17px monospace';
      cannonCtx.fillText('MAIN CANNON 180MM', 18, 32);

      cannonCtx.fillStyle = '#78716c';
      cannonCtx.font = 'bold 13px monospace';
      cannonCtx.fillText('[T] TURN TO SHELL BREECH', 18, 54);

      cannonCtx.fillStyle = reloadingCannon ? '#fde047' : ammo <= 3 ? '#ef4444' : '#f8fafc';
      cannonCtx.font = 'bold 46px monospace';
      cannonCtx.fillText(
        reloadingCannon ? `LOAD ${Math.round(cannonReloadProgress * 100)}%` : `${ammo}/${maxAmmo}`,
        18,
        118
      );

      const cRatio = reloadingCannon ? cannonReloadProgress : ammo / Math.max(1, maxAmmo);
      cannonCtx.fillStyle = '#1c1917';
      cannonCtx.fillRect(18, 138, 284, 18);
      cannonCtx.fillStyle = ammo <= 3 ? '#ef4444' : '#f59e0b';
      cannonCtx.fillRect(18, 138, Math.round(284 * Math.max(0, Math.min(1, cRatio))), 18);

      cannonCtx.fillStyle = ammo < maxAmmo ? '#fca5a5' : '#86efac';
      cannonCtx.font = 'bold 13px monospace';
      cannonCtx.fillText(ammo === 0 ? 'BREECH EMPTY — LOAD SHELLS' : ammo < maxAmmo ? 'SHELLS AVAILABLE AT BREECH' : 'MAGAZINE FULL', 18, 174);
      cannonTex.needsUpdate = true;
    }

    // --- SCREEN 2: ALL THREE MINIGUNS ON ONE UNIFIED SCREEN (LEFT / BACK / RIGHT) ---
    const mKey = `${minigunAmmoMap.left}|${minigunAmmoMap.back}|${minigunAmmoMap.right}|${maxMinigunAmmo}|${activeMinigunSlot}|${reloadingMinigun ? minigunReloadStageLabel : ''}`;
    if (mKey !== lastMinigunMonKey) {
      lastMinigunMonKey = mKey;
      minigunCtx.fillStyle = '#060a10';
      minigunCtx.fillRect(0, 0, 360, 220);
      minigunCtx.strokeStyle = reloadingMinigun ? '#facc15' : '#38bdf8';
      minigunCtx.lineWidth = 5;
      minigunCtx.strokeRect(4, 4, 352, 212);

      minigunCtx.fillStyle = '#7dd3fc';
      minigunCtx.font = 'bold 17px monospace';
      minigunCtx.fillText('MINIGUN BATTERY (3 GUNS)', 16, 28);

      minigunCtx.fillStyle = '#94a3b8';
      minigunCtx.font = 'bold 12px monospace';
      minigunCtx.fillText(
        reloadingMinigun ? `RELOAD: ${minigunReloadStageLabel}` : '[A/D] SWITCH GUN · [R] RELOAD',
        16,
        47
      );

      const rows: Array<{ slot: LoaderMinigunSlot; label: string; y: number }> = [
        { slot: 'left', label: 'LEFT', y: 60 },
        { slot: 'back', label: 'BACK', y: 112 },
        { slot: 'right', label: 'RIGHT', y: 164 },
      ];

      for (const row of rows) {
        const count = minigunAmmoMap[row.slot];
        const ratio = count / Math.max(1, maxMinigunAmmo);
        const isActive = row.slot === activeMinigunSlot;
        const isLow = count <= 20;

        // Active gun highlight frame
        minigunCtx.fillStyle = isActive ? '#0f1f33' : '#0b1018';
        minigunCtx.fillRect(14, row.y, 332, 44);
        minigunCtx.strokeStyle = isActive ? (reloadingMinigun ? '#facc15' : '#38bdf8') : '#1e293b';
        minigunCtx.lineWidth = isActive ? 3 : 1.5;
        minigunCtx.strokeRect(14, row.y, 332, 44);

        // Gun label & status
        minigunCtx.fillStyle = isActive ? '#f8fafc' : '#94a3b8';
        minigunCtx.font = 'bold 18px monospace';
        minigunCtx.fillText(isActive ? `▶ ${row.label}` : `  ${row.label}`, 22, row.y + 22);

        // Numeric ammo readout
        minigunCtx.fillStyle = isLow ? '#ef4444' : isActive ? '#38bdf8' : '#cbd5e1';
        minigunCtx.font = 'bold 20px monospace';
        minigunCtx.fillText(`${String(count).padStart(3, ' ')}/${maxMinigunAmmo}`, 232, row.y + 22);

        // Bar
        minigunCtx.fillStyle = '#1e293b';
        minigunCtx.fillRect(24, row.y + 30, 312, 8);
        minigunCtx.fillStyle = isLow ? '#ef4444' : isActive ? '#38bdf8' : '#10b981';
        minigunCtx.fillRect(24, row.y + 30, Math.round(312 * Math.max(0, Math.min(1, ratio))), 8);
      }

      minigunTex.needsUpdate = true;
    }
  };
  updateAmmoMonitor(spec.maxAmmo, spec.maxAmmo, { left: 120, back: 120, right: 120 }, 120, 'left', false, 1, false, '');

  const buildMonitorMount = (tex: THREE.CanvasTexture, w: number, h: number, pos: THREE.Vector3, rotY: number) => {
    const g = new THREE.Group();
    g.position.copy(pos);
    g.rotation.order = 'YXZ';
    g.rotation.set(-0.04, rotY, 0);
    const mCase = new THREE.Mesh(new THREE.BoxGeometry(w + 0.04, h + 0.04, 0.05), darkTrimMat);
    const mScreen = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex }));
    mScreen.name = 'ammo_monitor_screen';
    mScreen.position.z = 0.03;
    const mArm = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.28, 0.06), steelMat);
    mArm.position.set(0, -h * 0.5 - 0.14, -0.02);
    g.add(mCase, mScreen, mArm);
    hullGroup.add(g);
    return g;
  };

  // Mount BOTH separate screens cleanly flanking EVERY Loader gun slit (Left, Right, Back):
  // Left Gun Slit (Loader faces -X): Minigun Battery Screen on left-side (Z=2.04), Main Cannon Screen on right-side (Z=0.52)
  buildMonitorMount(minigunTex, 0.44, 0.28, new THREE.Vector3(-2.54, 2.48, 2.02), 2.15);
  buildMonitorMount(cannonTex, 0.40, 0.24, new THREE.Vector3(-2.54, 2.48, 0.54), 1.02);

  // Right Gun Slit (Loader faces +X): Minigun Battery Screen on left-side (Z=0.34), Main Cannon Screen on right-side (Z=1.84)
  buildMonitorMount(minigunTex, 0.44, 0.28, new THREE.Vector3(2.54, 2.48, 0.34), -1.02);
  buildMonitorMount(cannonTex, 0.40, 0.24, new THREE.Vector3(2.54, 2.48, 1.84), -2.15);

  // Back Gun Slit (Loader faces +Z): Minigun Battery Screen on left-side (X=+0.82), Main Cannon Screen on right-side (X=-0.82)
  buildMonitorMount(minigunTex, 0.44, 0.28, new THREE.Vector3(0.84, 2.44, 4.38), -2.62);
  buildMonitorMount(cannonTex, 0.40, 0.24, new THREE.Vector3(-0.84, 2.44, 4.38), 2.62);

  // =========================================================================
  // THREE PINTLE-MOUNTED LOADER ROTARY MINIGUNS: LEFT, BACK, RIGHT
  // With PHYSICAL 3D bolt track, hinged openable feed chamber, spare hull ammo rack,
  // and side-mounted 3D brass rotary crank + 3-turn gearbox arcs directly on each gun!
  // =========================================================================
  const gripRubberMat = new THREE.MeshStandardMaterial({ color: '#17171a', roughness: 0.90, metalness: 0.08 });
  const gunSteelMat = new THREE.MeshStandardMaterial({ color: '#454c57', roughness: 0.42, metalness: 0.72 });
  const boxOliveMat = new THREE.MeshStandardMaterial({ color: '#435935', roughness: 0.72, metalness: 0.22 });
  const accentBasicMat = new THREE.MeshBasicMaterial({ color: spec.accentColor });
  const hazardBasicMat = new THREE.MeshBasicMaterial({ color: '#d97706' });
  const singleBarrelGeo = new THREE.CylinderGeometry(0.019, 0.019, 0.72, 6);
  singleBarrelGeo.rotateX(Math.PI / 2);

  const buildPintleMinigun = (
    slot: LoaderMinigunSlot,
    basePos: THREE.Vector3,
    eyeLocal: THREE.Vector3,
    defaultYaw: number,
    shoulderL: THREE.Vector3,
    shoulderR: THREE.Vector3
  ): LoaderMinigunMount => {
    const g = new THREE.Group();
    g.name = `loader_minigun_${slot}`;
    g.position.copy(basePos);
    g.rotation.order = 'YXZ';
    g.rotation.set(0, defaultYaw, 0);

    // 1) Heavy Pintle Pedestal, Recoil Cradle & Machined Steel Receiver Body
    const miniMount = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.22, 0.16), darkTrimMat);
    miniMount.position.set(0, -0.11, -0.06);
    const miniYoke = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.05, 0.22), gunSteelMat);
    miniYoke.position.set(0, -0.04, -0.14);

    // Split receiver body with real recessed top feed chamber cavity!
    const recvBottom = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.09, 0.54), gunSteelMat);
    recvBottom.position.set(0, -0.01, -0.20);
    const recvSideL = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.10, 0.54), gunSteelMat);
    recvSideL.position.set(-0.085, 0.07, -0.20);
    const recvSideR = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.10, 0.54), gunSteelMat);
    recvSideR.position.set(0.085, 0.07, -0.20);
    const recvFrontCap = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.11, 0.16), darkTrimMat);
    recvFrontCap.position.set(0, 0.07, -0.40);
    const recvRearCap = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.11, 0.10), darkTrimMat);
    recvRearCap.position.set(0, 0.07, 0.02);

    // 2) PHYSICAL TOP-MOUNTED CHARGING BOLT RAIL & SLIDING RED BOLT HANDLE (directly on top-rear of gun!)
    const boltRail = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.035, 0.065), darkTrimMat);
    boltRail.position.set(-0.04, 0.135, -0.04);
    const boltRailSlot = new THREE.Mesh(
      new THREE.BoxGeometry(0.19, 0.02, 0.025),
      new THREE.MeshBasicMaterial({ color: '#050507' })
    );
    boltRailSlot.position.set(-0.04, 0.148, -0.04);

    const boltHandle = new THREE.Group();
    boltHandle.name = `mg_bolt_${slot}`;
    boltHandle.position.set(-0.11, 0.148, -0.04);
    const boltCarrier = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.032, 0.048), gunSteelMat);
    const boltStem = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.06, 8), gunSteelMat);
    boltStem.position.set(0, 0.03, 0);
    const boltKnobMat = new THREE.MeshBasicMaterial({ color: '#dc2626' });
    const boltKnob = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.030, 0.065, 10), boltKnobMat);
    boltKnob.rotation.z = Math.PI / 2;
    boltKnob.position.set(0, 0.056, 0);
    const boltGripMarker = new THREE.Object3D();
    boltGripMarker.position.set(0, 0.056, 0.02);
    boltHandle.add(boltCarrier, boltStem, boltKnob, boltGripMarker);

    // 3) PHYSICAL OPENABLE TOP FEED CHAMBER + HINGED SPRING COVER (cut directly into the gun's top receiver!)
    const chamberCavity = new THREE.Mesh(
      new THREE.BoxGeometry(0.13, 0.06, 0.22),
      new THREE.MeshBasicMaterial({ color: '#030406' })
    );
    chamberCavity.position.set(0, 0.055, -0.18);

    const chamberRingMat = new THREE.MeshBasicMaterial({ color: '#475569' });
    const chamberRing = new THREE.Mesh(new THREE.TorusGeometry(0.088, 0.013, 8, 20), chamberRingMat);
    chamberRing.rotation.x = Math.PI / 2 - 0.35;
    chamberRing.position.set(0, 0.115, -0.18);

    // Hinged spring-loaded top receiver lid (pivots open upward/right as charging bolt is pulled back!)
    const chamberDoor = new THREE.Group();
    chamberDoor.name = `mg_chamber_door_${slot}`;
    chamberDoor.position.set(0.095, 0.125, -0.18);
    const doorPlate = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.024, 0.25), darkTrimMat);
    doorPlate.position.set(-0.095, 0, 0);
    const doorRib = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.016, 0.04), hazardBasicMat);
    doorRib.position.set(-0.095, 0.016, 0.08);
    chamberDoor.add(doorPlate, doorRib);

    // Welded hull-side spare ammo tray directly to the left of the gun + movable 3D Olive/Brass Ammo Box
    const spareTray = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.024, 0.18), gunSteelMat);
    spareTray.position.set(-0.26, -0.10, -0.02);
    const spareTrayLip = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.018, 0.018), hazardBasicMat);
    spareTrayLip.position.set(-0.26, -0.095, 0.075);

    const ammoBox = new THREE.Group();
    ammoBox.name = `mg_ammo_box_${slot}`;
    const boxBody = new THREE.Mesh(new THREE.BoxGeometry(0.135, 0.105, 0.155), boxOliveMat);
    const boxBelt = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.032, 0.165), brassMat);
    boxBelt.position.set(0, 0.046, 0);
    const boxStrap = new THREE.Mesh(new THREE.BoxGeometry(0.145, 0.022, 0.026), darkTrimMat);
    boxStrap.position.set(0, -0.01, 0.07);
    const ammoGripMarker = new THREE.Object3D();
    ammoGripMarker.position.set(0.04, 0.02, 0.06);
    ammoBox.add(boxBody, boxBelt, boxStrap, ammoGripMarker);
    // Seated inside the receiver during normal firing
    ammoBox.position.set(0, 0.075, -0.18);

    const aimPipMat = new THREE.MeshBasicMaterial({ color: '#facc15' });
    const aimPip = new THREE.Mesh(new THREE.RingGeometry(0.016, 0.028, 14), aimPipMat);
    aimPip.rotation.x = -Math.PI / 2 + 0.45;
    aimPip.position.set(0, 0.135, -0.18);
    aimPip.visible = false;

    // 4) PHYSICAL RIGHT-SIDE 3D BRASS ROTARY CRANK & GEARBOX (bolted straight onto right flank of receiver!)
    const crankHousing = new THREE.Group();
    crankHousing.position.set(0.155, 0.025, -0.09);
    // Slight inward yaw angle so the crank sits organically on the right flank of the gun in full 3D perspective!
    crankHousing.rotation.y = 0.58;

    const crankGearDrum = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.085, 0.065, 14), darkTrimMat);
    crankGearDrum.rotation.x = Math.PI / 2;
    crankGearDrum.position.z = -0.015;
    const crankCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.062, 0.04, 12), gunSteelMat);
    crankCollar.rotation.x = Math.PI / 2;
    crankCollar.position.z = 0.02;
    crankHousing.add(crankGearDrum, crankCollar);

    // 3 Physical Ratchet Progress Segments recessed on the crank gearbox bezel
    const crankTurnSegMats: THREE.MeshBasicMaterial[] = [];
    for (let s = 0; s < 3; s++) {
      const segMat = new THREE.MeshBasicMaterial({ color: '#334155' });
      crankTurnSegMats.push(segMat);
      const seg = new THREE.Mesh(
        new THREE.RingGeometry(0.082, 0.100, 14, 1, s * ((Math.PI * 2) / 3) + 0.12, (Math.PI * 2) / 3 - 0.24),
        segMat
      );
      seg.position.z = 0.026;
      crankHousing.add(seg);
    }

    const crankHub = new THREE.Object3D();
    crankHub.position.set(0, 0, 0.045);
    crankHousing.add(crankHub);

    const crankPivot = new THREE.Group();
    crankPivot.name = `mg_crank_${slot}`;
    crankPivot.position.set(0, 0, 0.042);
    const crankAxle = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.025, 0.045, 10), brassMat);
    crankAxle.rotation.x = Math.PI / 2;
    const crankArm = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.115, 0.020), brassMat);
    crankArm.position.set(0, 0.052, 0.022);
    const crankKnobMat = new THREE.MeshBasicMaterial({ color: '#f59e0b' });
    const crankKnob = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.024, 0.075, 10), crankKnobMat);
    crankKnob.rotation.x = Math.PI / 2;
    crankKnob.position.set(0, 0.105, 0.056);
    const crankKnobMarker = new THREE.Object3D();
    crankKnobMarker.position.set(0, 0.105, 0.082);
    crankPivot.add(crankAxle, crankArm, crankKnob, crankKnobMarker);
    crankHousing.add(crankPivot);

    // 5) 4-Barrel Rotary Assembly protruding through armored hull slit
    const barrels = new THREE.Group();
    barrels.position.set(0, 0.03, -0.68);
    for (let b = 0; b < 4; b++) {
      const ba = (b / 4) * Math.PI * 2;
      const brl = new THREE.Mesh(singleBarrelGeo, darkTrimMat);
      brl.position.set(Math.cos(ba) * 0.042, Math.sin(ba) * 0.042, 0);
      barrels.add(brl);
    }
    const barrelClamp = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.065, 10), paintMat);
    barrelClamp.rotation.x = Math.PI / 2;
    barrelClamp.position.z = -0.18;
    const barrelTip = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.058, 0.04, 10), glowMat);
    barrelTip.rotation.x = Math.PI / 2;
    barrelTip.position.z = -0.34;
    barrels.add(barrelClamp, barrelTip);

    // 6) Twin Rear Spade-Grip Handles + Thumb Trigger + Bright Volumetric Muzzle Flash
    const spadeBar = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.036, 0.036), darkTrimMat);
    spadeBar.position.set(0, 0.02, 0.10);
    const spadeGripL = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.15, 8), gripRubberMat);
    spadeGripL.position.set(-0.15, 0.02, 0.12);
    const spadeGripR = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.15, 8), gripRubberMat);
    spadeGripR.position.set(0.15, 0.02, 0.12);
    const thumbTrigger = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.03, 0.03), accentBasicMat);
    thumbTrigger.position.set(0, 0.05, 0.10);

    const leftGripMarker = new THREE.Object3D();
    leftGripMarker.position.set(-0.15, 0.02, 0.14);
    const rightGripMarker = new THREE.Object3D();
    rightGripMarker.position.set(0.15, 0.02, 0.14);

    // Multi-layered glowing muzzle flash cone + core star
    const muzzleFlash = new THREE.Mesh(
      new THREE.ConeGeometry(0.22, 0.72, 7),
      new THREE.MeshBasicMaterial({ color: '#fde68a', transparent: true, opacity: 0.94 })
    );
    muzzleFlash.rotation.x = -Math.PI / 2;
    muzzleFlash.position.set(0, 0.03, -1.16);
    const flashCore = new THREE.Mesh(
      new THREE.SphereGeometry(0.15, 8, 6),
      new THREE.MeshBasicMaterial({ color: '#ffffff' })
    );
    flashCore.position.set(0, -0.24, 0);
    muzzleFlash.add(flashCore);
    muzzleFlash.visible = false;

    g.add(
      miniMount,
      miniYoke,
      recvBottom,
      recvSideL,
      recvSideR,
      recvFrontCap,
      recvRearCap,
      boltRail,
      boltRailSlot,
      boltHandle,
      chamberCavity,
      chamberRing,
      chamberDoor,
      spareTray,
      spareTrayLip,
      ammoBox,
      aimPip,
      crankHousing,
      barrels,
      spadeBar,
      spadeGripL,
      spadeGripR,
      thumbTrigger,
      leftGripMarker,
      rightGripMarker,
      muzzleFlash
    );
    hullGroup.add(g);

    return {
      slot,
      group: g,
      barrels,
      basePos: basePos.clone(),
      eyeLocal: eyeLocal.clone(),
      defaultYaw,
      shoulderL: shoulderL.clone(),
      shoulderR: shoulderR.clone(),
      leftGripMarker,
      rightGripMarker,
      muzzleFlash,
      boltHandle,
      boltKnobMat,
      boltGripMarker,
      chamberDoor,
      chamberRingMat,
      ammoBox,
      ammoGripMarker,
      crankPivot,
      crankKnobMat,
      crankKnobMarker,
      crankHub,
      crankTurnSegMats,
      aimPip,
      aimPipMat,
    };
  };

  const loaderMiniguns: Record<LoaderMinigunSlot, LoaderMinigunMount> = {
    left: buildPintleMinigun(
      'left',
      new THREE.Vector3(-2.42, 2.34, 1.30),
      new THREE.Vector3(-1.45, 2.56, 1.30),
      Math.PI / 2,
      new THREE.Vector3(-1.42, 2.02, 1.72),
      new THREE.Vector3(-1.42, 2.02, 0.88)
    ),
    right: buildPintleMinigun(
      'right',
      new THREE.Vector3(2.42, 2.34, 1.10),
      new THREE.Vector3(1.45, 2.56, 1.10),
      -Math.PI / 2,
      new THREE.Vector3(1.42, 2.02, 0.68),
      new THREE.Vector3(1.42, 2.02, 1.52)
    ),
    back: buildPintleMinigun(
      'back',
      new THREE.Vector3(0.0, 2.30, 4.22),
      new THREE.Vector3(0.0, 2.52, 3.28),
      Math.PI,
      new THREE.Vector3(0.42, 1.98, 3.25),
      new THREE.Vector3(-0.42, 1.98, 3.25)
    ),
  };

  const loaderMinigunGroup = loaderMiniguns.left.group;
  const minigunBarrels = loaderMiniguns.left.barrels;

  // Cavernous Rotating Turret Compartment (Y = 3.70 above floor, 2.50m tall overhead)
  const turretGroup = new THREE.Group();
  turretGroup.position.set(0, 3.70, 0.25);
  hullGroup.add(turretGroup);

  const turretLeft = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.50, 4.60), steelMat);
  turretLeft.position.set(-2.12, 1.25, 0.10);
  const turretRight = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.50, 4.60), steelMat);
  turretRight.position.set(2.12, 1.25, 0.10);
  const turretRear = new THREE.Mesh(new THREE.BoxGeometry(4.42, 2.50, 0.18), steelMat);
  turretRear.position.set(0, 1.25, 2.32);
  const turretRoofLeft = new THREE.Mesh(new THREE.BoxGeometry(2.25, 0.16, 4.60), darkTrimMat);
  turretRoofLeft.position.set(-1.08, 2.50, 0.10);
  // Right turret roof terminates at Z = -0.85 so the pitching optic hood never clips through the roof
  const turretRoofRight = new THREE.Mesh(new THREE.BoxGeometry(2.25, 0.16, 3.25), darkTrimMat);
  turretRoofRight.position.set(1.08, 2.50, 0.775);
  const turretFrontLeft = new THREE.Mesh(new THREE.BoxGeometry(2.35, 2.50, 0.18), steelMat);
  turretFrontLeft.position.set(-1.05, 1.25, -2.12);
  const turretRingBase = new THREE.Mesh(new THREE.BoxGeometry(4.20, 0.16, 0.72), darkTrimMat);
  turretRingBase.position.set(0, -0.02, -1.85);
  const turretStrip = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.06, 0.12), glowMat);
  turretStrip.position.set(0, 2.38, 0.85);
  turretGroup.add(
    turretLeft,
    turretRight,
    turretRear,
    turretRoofLeft,
    turretRoofRight,
    turretFrontLeft,
    turretRingBase,
    turretStrip
  );

  // Gunner Sight Hood + Elevated Mantlet Shield (pivots cleanly around Gunner eye at (1.05, 0.92, -0.55))
  const gunnerSightGroup = new THREE.Group();
  gunnerSightGroup.position.set(1.05, 0.92, -0.55);
  turretGroup.add(gunnerSightGroup);

  // Compact 4-sided armored optic tunnel (Z: [-1.05, -0.15]) leaving clear Y:[-0.36,+0.36], X:[-0.54,+0.54] aperture
  const hoodTop = new THREE.Mesh(new THREE.BoxGeometry(2.45, 1.48, 0.90), darkTrimMat);
  hoodTop.position.set(0, 1.10, -0.60);
  const hoodBottom = new THREE.Mesh(new THREE.BoxGeometry(2.45, 1.20, 0.90), darkTrimMat);
  hoodBottom.position.set(0, -0.96, -0.60);
  const hoodLeft = new THREE.Mesh(new THREE.BoxGeometry(0.90, 2.20, 0.90), darkTrimMat);
  hoodLeft.position.set(-0.99, 0, -0.60);
  const hoodRight = new THREE.Mesh(new THREE.BoxGeometry(0.90, 2.20, 0.90), darkTrimMat);
  hoodRight.position.set(0.99, 0, -0.60);

  // Glowing optical rangefinder tick bars on inner edge of gun sight window
  const opticTickL = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.02, 0.03), glowMat);
  opticTickL.position.set(-0.30, 0, -0.96);
  const opticTickR = opticTickL.clone();
  opticTickR.position.x = 0.30;
  const opticTickB = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.08, 0.03), glowMat);
  opticTickB.position.set(0, -0.20, -0.96);
  const opticTickT = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.08, 0.03), glowMat);
  opticTickT.position.set(0, 0.20, -0.96);

  // Overhead caged dome light inside the rotating turret compartment
  buildCabinLampFixture(turretGroup, new THREE.Vector3(0.45, 2.34, 0.45), 0xffb88c, 0xff844c, 12.0, 6.8);

  // Massive Exterior Gun Barrel extending strictly outside the optical hood (Z <= -1.25)
  const extBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 4.8, 12), paintMat);
  extBarrel.rotation.x = Math.PI / 2;
  extBarrel.position.set(-0.72, -0.26, -3.65);

  // Dynamic Main Cannon Muzzle-Flash PointLights (exterior blast lights outside world + interior spill lights gunner cabin!)
  const cannonFlashExtLight = new THREE.PointLight(0xffb454, 0, 140, 1.25);
  cannonFlashExtLight.position.set(-0.72, -0.26, -6.45);
  const cannonFlashIntLight = new THREE.PointLight(0xffa042, 0, 11.0, 1.35);
  cannonFlashIntLight.position.set(-0.08, -0.04, -0.58);

  // Dynamic Minigun Muzzle-Flash PointLights (repositioned dynamically to whichever of the 3 pintle guns fires!)
  const minigunFlashExtLight = new THREE.PointLight(0xffe6aa, 0, 85, 1.25);
  const minigunFlashIntLight = new THREE.PointLight(0xffbe66, 0, 9.5, 1.35);
  hullGroup.add(minigunFlashExtLight, minigunFlashIntLight);

  gunnerSightGroup.add(
    hoodTop,
    hoodBottom,
    hoodLeft,
    hoodRight,
    opticTickL,
    opticTickR,
    opticTickB,
    opticTickT,
    extBarrel,
    cannonFlashExtLight,
    cannonFlashIntLight
  );

  // Colossal Cannon Breech Block & Recoil Cradle inside turret (visible in Freelook or from hull catwalk)
  const breechGroup = new THREE.Group();
  breechGroup.name = 'fpWeapon';
  breechGroup.position.set(-0.35, 0.78, 0.25);
  const breechBlock = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.88, 2.05), darkTrimMat);
  const cradleTubeL = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 1.85, 8), brassMat);
  cradleTubeL.rotation.x = Math.PI / 2;
  cradleTubeL.position.set(-0.52, -0.22, 0.1);
  const cradleTubeR = cradleTubeL.clone();
  cradleTubeR.position.x = 0.52;
  const breechGlow = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.12, 0.18), glowMat);
  breechGlow.position.set(0.24, 0.24, 1.04);
  breechGroup.add(breechBlock, cradleTubeL, cradleTubeR, breechGlow);
  turretGroup.add(breechGroup);

  // Twin physical exterior grapple winch cables + magnetic harpoon claws visible through Driver windshield when latched onto Titan!
  const grappleCablesGroup = new THREE.Group();
  grappleCablesGroup.name = 'grapple_cables';
  grappleCablesGroup.visible = false;
  const cableMat = new THREE.MeshStandardMaterial({
    color: '#94a3b8',
    metalness: 0.75,
    roughness: 0.32,
    emissive: '#38bdf8',
    emissiveIntensity: 0.28,
  });
  const clawMat = new THREE.MeshStandardMaterial({
    color: '#f59e0b',
    metalness: 0.65,
    roughness: 0.35,
    emissive: '#d97706',
    emissiveIntensity: 0.5,
  });
  const cableLen = 14.5;
  const cableGeo = new THREE.CylinderGeometry(0.055, 0.065, cableLen, 8);
  const clawGeo = new THREE.ConeGeometry(0.24, 0.78, 5);
  for (const cx of [-2.22, -0.68]) {
    const cableAssembly = new THREE.Group();
    cableAssembly.position.set(cx, 1.78, -4.55);
    // Angle slightly down toward -Y so the cables dig right into the Titan's hide directly ahead of the treads!
    cableAssembly.rotation.x = Math.PI / 2 - 0.14;
    const cable = new THREE.Mesh(cableGeo, cableMat);
    cable.position.y = -cableLen * 0.5;
    const claw = new THREE.Mesh(clawGeo, clawMat);
    claw.rotation.x = Math.PI;
    claw.position.y = -cableLen;
    const winchDrum = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.22, 10), darkTrimMat);
    winchDrum.rotation.z = Math.PI / 2;
    cableAssembly.add(winchDrum, cable, claw);
    grappleCablesGroup.add(cableAssembly);
  }
  hullGroup.add(grappleCablesGroup);

  // Build articulated first-person crew arm rigs for all 4 stations (Driver, Gunner, Loader, Mechanic)
  const crewArms = buildTankCrewArmsRig(hullGroup, gunnerSightGroup, loaderMinigunGroup, skinColor, spec.accentColor);

  // Map this vehicle's crewRoles to spacious physical stations inside the tank
  const seats: VehicleSeatSpec[] = spec.crewRoles.map((roleName, idx) => {
    const kind = classifyRoleToSeat(roleName, idx);
    if (kind === 'driver') {
      return {
        kind,
        roleName,
        inTurret: false,
        eyeLocal: new THREE.Vector3(-1.45, 2.27, -3.05),
        defaultYawOffset: 0,
        defaultPitch: 0.06,
      };
    }
    if (kind === 'gunner') {
      return {
        kind,
        roleName,
        inTurret: true,
        eyeLocal: new THREE.Vector3(1.05, 0.92, -0.55),
        defaultYawOffset: 0,
        defaultPitch: 0.34,
      };
    }
    if (kind === 'loader') {
      return {
        kind,
        roleName,
        inTurret: false,
        eyeLocal: new THREE.Vector3(-1.45, 2.56, 1.30),
        defaultYawOffset: Math.PI / 2,
        defaultPitch: 0.06,
      };
    }
    return {
      kind: 'mechanic',
      roleName,
      inTurret: false,
      eyeLocal: new THREE.Vector3(1.45, 2.16, 3.00),
      defaultYawOffset: -Math.PI / 2,
      defaultPitch: 0.06,
    };
  });

  return {
    root,
    hullGroup,
    turretGroup,
    gunnerSightGroup,
    breechGroup,
    extBarrel,
    loaderMinigunGroup,
    minigunBarrels,
    loaderMiniguns,
    crewArms,
    seats,
    baseYOffset,
    cannonFlashExtLight,
    cannonFlashIntLight,
    minigunFlashExtLight,
    minigunFlashIntLight,
    grappleCablesGroup,
    updateAmmoMonitor,
  };
}

/**
 * Builds a compact first-person operative rifle & skin-matched hands viewmodel for on-foot & cranial combat.
 */
export function buildFirstPersonRifle(accentColor: string, skinColor = '#c89b7e'): THREE.Group {
  const group = new THREE.Group();
  group.name = 'fp_rifle';

  const bodyMat = new THREE.MeshStandardMaterial({ color: '#18191c', roughness: 0.68, metalness: 0.4 });
  const glowMat = new THREE.MeshBasicMaterial({ color: accentColor });
  const skinMat = new THREE.MeshLambertMaterial({ color: skinColor, emissive: '#140c09', emissiveIntensity: 0.25 });
  const sleeveMat = new THREE.MeshLambertMaterial({ color: '#1c1d1f' });

  const weapon = new THREE.Group();
  weapon.name = 'fpWeapon';

  const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.12, 0.52), bodyMat);
  receiver.position.set(0.34, -0.34, -0.82);
  const barrel = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.045, 0.42), bodyMat);
  barrel.position.set(0.34, -0.31, -1.2);
  const sight = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.03, 0.14), glowMat);
  sight.position.set(0.34, -0.265, -0.82);

  // Operative trigger hand & foregrip hand matching customized skin color
  const rightHand = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.14), skinMat);
  rightHand.position.set(0.34, -0.42, -0.62);
  const rightSleeve = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.11, 0.24), sleeveMat);
  rightSleeve.position.set(0.37, -0.48, -0.44);
  const leftHand = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.075, 0.13), skinMat);
  leftHand.position.set(0.27, -0.41, -0.94);

  weapon.add(receiver, barrel, sight, rightHand, rightSleeve, leftHand);
  group.add(weapon);
  return group;
}

function createOperativeFaceTexture(appearance: CharacterAppearance): THREE.CanvasTexture {
  const palette = deriveSkinPalette(appearance.skinColor);
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  // Base skin fill with harsh top-down horror chiaroscuro shading
  ctx.fillStyle = palette.base;
  ctx.fillRect(0, 0, 256, 256);
  const topShadow = ctx.createLinearGradient(0, 0, 0, 95);
  topShadow.addColorStop(0, 'rgba(0,0,0,0.45)');
  topShadow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = topShadow;
  ctx.fillRect(0, 0, 256, 95);

  // Cheekbone hollow shading
  ctx.fillStyle = palette.shade;
  ctx.globalAlpha = appearance.faceStyle === 'sunken' ? 0.65 : 0.32;
  ctx.beginPath();
  ctx.ellipse(54, 154, 24, 38, 0.22, 0, Math.PI * 2);
  ctx.ellipse(202, 154, 24, 38, -0.22, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;

  // Face style details
  if (appearance.faceStyle === 'stubble') {
    ctx.fillStyle = 'rgba(20, 18, 18, 0.36)';
    ctx.fillRect(46, 166, 164, 78);
    for (let i = 0; i < 240; i++) {
      ctx.fillStyle = 'rgba(10, 10, 12, 0.45)';
      ctx.fillRect(52 + Math.random() * 152, 166 + Math.random() * 76, 2, 2);
    }
  } else if (appearance.faceStyle === 'bearded') {
    ctx.fillStyle = appearance.hairColor;
    ctx.beginPath();
    ctx.moveTo(36, 150);
    ctx.lineTo(220, 150);
    ctx.lineTo(212, 248);
    ctx.lineTo(44, 248);
    ctx.closePath();
    ctx.fill();
  } else if (appearance.faceStyle === 'warpaint') {
    ctx.fillStyle = '#18181b';
    ctx.fillRect(24, 108, 208, 34);
    ctx.fillStyle = '#7f1d1d';
    ctx.fillRect(36, 146, 56, 12);
    ctx.fillRect(164, 146, 56, 12);
  }

  // Dark tired under-eye sockets
  ctx.fillStyle = 'rgba(12, 8, 10, 0.46)';
  ctx.beginPath();
  ctx.ellipse(86, 118, 28, appearance.eyeStyle === 'haunted' ? 20 : 14, 0, 0, Math.PI * 2);
  ctx.ellipse(170, 118, 28, appearance.eyeStyle === 'haunted' ? 20 : 14, 0, 0, Math.PI * 2);
  ctx.fill();

  // Eyebrows (stern, knitted)
  ctx.strokeStyle = appearance.hairColor;
  ctx.lineWidth = 10;
  ctx.lineCap = 'square';
  ctx.beginPath();
  ctx.moveTo(56, 92);
  ctx.lineTo(114, 104);
  ctx.moveTo(200, 92);
  ctx.lineTo(142, 104);
  ctx.stroke();

  // Eyes
  const eyeH = appearance.eyeStyle === 'narrow' ? 11 : appearance.eyeStyle === 'haunted' ? 24 : 17;
  const drawEye = (cx: number, isCyber: boolean) => {
    if (isCyber) {
      ctx.fillStyle = '#18181b';
      ctx.fillRect(cx - 22, 114 - eyeH / 2, 44, eyeH);
      ctx.fillStyle = '#dc2626';
      ctx.beginPath();
      ctx.arc(cx, 114, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fca5a5';
      ctx.beginPath();
      ctx.arc(cx, 114, 3, 0, Math.PI * 2);
      ctx.fill();
      return;
    }
    ctx.fillStyle = appearance.eyeStyle === 'haunted' ? '#e7d5d5' : '#d6d3d1';
    ctx.fillRect(cx - 21, 114 - eyeH / 2, 42, eyeH);
    ctx.fillStyle = appearance.eyeColor;
    ctx.beginPath();
    ctx.arc(cx, 114, Math.min(8, eyeH * 0.42), 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#09090b';
    ctx.beginPath();
    ctx.arc(cx, 114, 4, 0, Math.PI * 2);
    ctx.fill();
  };
  drawEye(86, false);
  drawEye(170, appearance.eyeStyle === 'cyber_scar');

  // Nose shadow
  ctx.strokeStyle = palette.deepShade;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(128, 108);
  ctx.lineTo(120, 158);
  ctx.lineTo(138, 158);
  ctx.stroke();

  // Grim hardened mouth
  ctx.strokeStyle = '#3b1512';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.moveTo(96, 196);
  ctx.quadraticCurveTo(128, 188, 160, 198);
  ctx.stroke();

  // Battle scars
  if (appearance.faceStyle === 'scarred' || appearance.eyeStyle === 'cyber_scar') {
    ctx.strokeStyle = '#7f1d1d';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(154, 74);
    ctx.lineTo(180, 126);
    ctx.lineTo(170, 168);
    ctx.stroke();
    ctx.strokeStyle = '#fca5a5';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(156, 76);
    ctx.lineTo(182, 126);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Builds a physical multi-part 3D operative reflecting the player's customized
 * head shape, face style, eyes, hair style & color, and skin color.
 */
export function buildCustomizedOperativeMesh(
  rawAppearance: Partial<CharacterAppearance> | null | undefined,
  accentColor = '#b91c1c'
): THREE.Group {
  const appearance = normalizeCharacterAppearance(rawAppearance);
  const palette = deriveSkinPalette(appearance.skinColor);
  const root = new THREE.Group();
  root.name = 'customized_operative';

  const armorMat = new THREE.MeshStandardMaterial({ color: '#1b1d20', roughness: 0.72, metalness: 0.35 });
  const undersuitMat = new THREE.MeshLambertMaterial({ color: '#111214' });
  const accentMat = new THREE.MeshStandardMaterial({
    color: accentColor,
    emissive: accentColor,
    emissiveIntensity: 0.45,
    roughness: 0.45,
  });
  const skinMat = new THREE.MeshLambertMaterial({ color: palette.base });
  const neckMat = new THREE.MeshLambertMaterial({ color: palette.neck });
  const hairMat = new THREE.MeshLambertMaterial({ color: appearance.hairColor });

  // Ground contact shadow
  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(0.75, 16),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.5, depthWrite: false })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.02;
  root.add(shadow);

  // Heavy boots & armored greaves
  const bootGeo = new THREE.BoxGeometry(0.24, 0.22, 0.36);
  const legGeo = new THREE.BoxGeometry(0.23, 0.68, 0.25);
  for (const side of [-1, 1]) {
    const boot = new THREE.Mesh(bootGeo, armorMat);
    boot.position.set(side * 0.2, 0.11, 0.04);
    const leg = new THREE.Mesh(legGeo, undersuitMat);
    leg.position.set(side * 0.2, 0.56, 0);
    const knee = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.18, 0.28), armorMat);
    knee.position.set(side * 0.2, 0.6, 0.03);
    root.add(boot, leg, knee);
  }

  // Torso plate carrier, collar guard & shoulder pauldrons
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.84, 0.42), armorMat);
  torso.position.set(0, 1.32, 0);
  const chestPlate = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.48, 0.47), undersuitMat);
  chestPlate.position.set(0, 1.38, 0.02);
  const collar = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.14, 0.44), armorMat);
  collar.position.set(0, 1.76, -0.02);
  const chestLight = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.05, 0.05), accentMat);
  chestLight.position.set(0.16, 1.54, 0.26);
  root.add(torso, chestPlate, collar, chestLight);

  // Arms, shoulder pauldrons & skin-toned hands
  for (const side of [-1, 1]) {
    const pauldron = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.24, 0.34), armorMat);
    pauldron.position.set(side * 0.49, 1.62, 0);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.62, 0.21), undersuitMat);
    arm.position.set(side * 0.49, 1.24, 0.03);
    const hand = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.16, 0.16), skinMat);
    hand.position.set(side * 0.49, 0.88, 0.06);
    root.add(pauldron, arm, hand);
  }

  // Slung rifle at right hip/hand
  const rifle = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.14, 0.88), armorMat);
  rifle.position.set(0.49, 0.94, 0.32);
  rifle.rotation.x = 0.22;
  const rifleAccent = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.03, 0.18), accentMat);
  rifleAccent.position.set(0.49, 1.0, 0.42);
  root.add(rifle, rifleAccent);

  // Neck
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.16, 0.22, 10), neckMat);
  neck.position.set(0, 1.84, 0);
  root.add(neck);

  // Head group shaped dynamically by headShape
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 2.12, 0);
  const shapeDims: Record<CharacterAppearance['headShape'], { sx: number; sy: number; sz: number; jawW: number }> = {
    chiseled: { sx: 0.98, sy: 1.04, sz: 1.0, jawW: 0.36 },
    broad: { sx: 1.16, sy: 0.98, sz: 1.04, jawW: 0.46 },
    gaunt: { sx: 0.84, sy: 1.14, sz: 0.96, jawW: 0.30 },
    oval: { sx: 1.0, sy: 1.0, sz: 1.0, jawW: 0.38 },
    heavy: { sx: 1.12, sy: 1.06, sz: 1.1, jawW: 0.48 },
  };
  const dim = shapeDims[appearance.headShape];

  const cranium = new THREE.Mesh(new THREE.BoxGeometry(0.44 * dim.sx, 0.48 * dim.sy, 0.44 * dim.sz), skinMat);
  headGroup.add(cranium);

  // Sculpted jawline/chin block
  const jaw = new THREE.Mesh(new THREE.BoxGeometry(dim.jawW, 0.16 * dim.sy, 0.40 * dim.sz), skinMat);
  jaw.position.set(0, -0.19 * dim.sy, 0.02);
  headGroup.add(jaw);

  // Ears & tactical comms earpiece on left ear
  const earGeo = new THREE.BoxGeometry(0.06, 0.14, 0.08);
  const earL = new THREE.Mesh(earGeo, skinMat);
  earL.position.set(-0.23 * dim.sx, -0.02, 0);
  const earR = new THREE.Mesh(earGeo, skinMat);
  earR.position.set(0.23 * dim.sx, -0.02, 0);
  const commMic = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.10, 0.18), armorMat);
  commMic.position.set(-0.26 * dim.sx, -0.06, 0.09);
  headGroup.add(earL, earR, commMic);

  // Live customized Face Plate (face style, eyes, eye color, scars, warpaint)
  const faceTex = createOperativeFaceTexture(appearance);
  const facePlate = new THREE.Mesh(
    new THREE.PlaneGeometry(0.44 * dim.sx, 0.48 * dim.sy),
    new THREE.MeshBasicMaterial({ map: faceTex })
  );
  facePlate.name = 'operative_face_plate';
  facePlate.position.set(0, 0, 0.223 * dim.sz);
  headGroup.add(facePlate);

  // Optional 3D beard mass for bearded face style
  if (appearance.faceStyle === 'bearded') {
    const beard = new THREE.Mesh(new THREE.BoxGeometry(dim.jawW + 0.03, 0.19 * dim.sy, 0.24), hairMat);
    beard.position.set(0, -0.20 * dim.sy, 0.13 * dim.sz);
    headGroup.add(beard);
  }

  // 3D Sculpted Hair matching hairStyle & hairColor
  const topY = 0.24 * dim.sy;
  const hw = 0.46 * dim.sx;
  const hd = 0.46 * dim.sz;
  if (appearance.hairStyle === 'buzz') {
    const buzz = new THREE.Mesh(new THREE.BoxGeometry(hw, 0.11, hd), hairMat);
    buzz.position.set(0, topY + 0.02, -0.01);
    const backBuzz = new THREE.Mesh(new THREE.BoxGeometry(hw * 0.98, 0.28 * dim.sy, 0.12), hairMat);
    backBuzz.position.set(0, 0.08 * dim.sy, -0.21 * dim.sz);
    headGroup.add(buzz, backBuzz);
  } else if (appearance.hairStyle === 'swept') {
    const crown = new THREE.Mesh(new THREE.BoxGeometry(hw * 1.06, 0.17, hd * 1.12), hairMat);
    crown.position.set(0, topY + 0.05, -0.04);
    crown.rotation.x = -0.14;
    const sideL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.22, hd * 0.95), hairMat);
    sideL.position.set(-hw * 0.5, 0.10, -0.04);
    const sideR = sideL.clone();
    sideR.position.x = hw * 0.5;
    const backSweep = new THREE.Mesh(new THREE.BoxGeometry(hw * 1.02, 0.34, 0.16), hairMat);
    backSweep.position.set(0, 0.05, -0.23 * dim.sz);
    headGroup.add(crown, sideL, sideR, backSweep);
  } else if (appearance.hairStyle === 'mohawk') {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.26, hd * 1.18), hairMat);
    fin.position.set(0, topY + 0.10, -0.03);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.34, 0.14), hairMat);
    tail.position.set(0, 0.05, -0.24 * dim.sz);
    headGroup.add(fin, tail);
  } else if (appearance.hairStyle === 'long_shag') {
    const topHair = new THREE.Mesh(new THREE.BoxGeometry(hw * 1.12, 0.18, hd * 1.14), hairMat);
    topHair.position.set(0, topY + 0.04, -0.02);
    const backLong = new THREE.Mesh(new THREE.BoxGeometry(hw * 1.14, 0.62, 0.18), hairMat);
    backLong.position.set(0, -0.08, -0.23 * dim.sz);
    const lockL = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.54, 0.24), hairMat);
    lockL.position.set(-hw * 0.52, -0.05, -0.04);
    const lockR = lockL.clone();
    lockR.position.x = hw * 0.52;
    headGroup.add(topHair, backLong, lockL, lockR);
  } else if (appearance.hairStyle === 'undercut') {
    const topCap = new THREE.Mesh(new THREE.BoxGeometry(hw * 0.88, 0.19, hd * 1.06), hairMat);
    topCap.position.set(0.03, topY + 0.06, 0.02);
    topCap.rotation.z = -0.08;
    const fringe = new THREE.Mesh(new THREE.BoxGeometry(hw * 0.72, 0.09, 0.14), hairMat);
    fringe.position.set(0.05, topY - 0.03, 0.22 * dim.sz);
    headGroup.add(topCap, fringe);
  }

  root.add(headGroup);
  return root;
}

