import * as THREE from 'three';
import {
  LOADER_HOLE_X,
  LOADER_HOLE_Y,
  LOADER_TRAY_X,
  LOADER_TRAY_Y,
  MG_AMMO_TRAY_X,
  MG_AMMO_TRAY_Y,
  MG_CHAMBER_X,
  MG_CHAMBER_Y,
  MG_REQUIRED_CRANK_TURNS,
  computeDriverControlPose,
  computeGunnerAimPose,
  computeLoaderReloadPose,
  computeOnFootRiflePose,
  deriveSkinPalette,
  type LoaderMinigunSlot,
  type LoaderStationState,
  type MinigunReloadState,
} from './rules';

const _dir = new THREE.Vector3();
const _mid = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _quat = new THREE.Quaternion();
const _pA = new THREE.Vector3();
const _pB = new THREE.Vector3();
const _pC = new THREE.Vector3();
const _pD = new THREE.Vector3();

export interface ArticulatedArm {
  root: THREE.Group;
  forearm: THREE.Group;
  hand: THREE.Group;
  thumb: THREE.Mesh;
}

export interface CrewArmMaterials {
  skinMat: THREE.MeshLambertMaterial;
  sleeveMat: THREE.MeshLambertMaterial;
  armorCuffMat: THREE.MeshLambertMaterial;
  gloveMat: THREE.MeshLambertMaterial;
}

export function createCrewArmMaterials(skinColor: string): CrewArmMaterials {
  const palette = deriveSkinPalette(skinColor);
  return {
    skinMat: new THREE.MeshLambertMaterial({
      color: palette.base,
      emissive: palette.shade,
      emissiveIntensity: 0.14,
    }),
    sleeveMat: new THREE.MeshLambertMaterial({
      color: '#282c33',
      emissive: '#0c090a',
      emissiveIntensity: 0.10,
    }),
    armorCuffMat: new THREE.MeshLambertMaterial({
      color: '#464952',
      emissive: '#100d0d',
      emissiveIntensity: 0.08,
    }),
    gloveMat: new THREE.MeshLambertMaterial({
      color: '#1c1d22',
      emissive: '#08080a',
      emissiveIntensity: 0.08,
    }),
  };
}

export function updateCrewArmMaterialsSkin(mats: CrewArmMaterials, skinColor: string): void {
  const palette = deriveSkinPalette(skinColor);
  mats.skinMat.color.set(palette.base);
  mats.skinMat.emissive.set(palette.shade);
}

/**
 * Builds a composite multi-part forearm + cuff + skin-toned wrist + gripping hand + articulated thumb
 * oriented along the +Y axis from wrist (0) toward elbow (+length), so it can be stretched/aimed cleanly
 * between any shoulder anchor and any grip point without per-frame allocations.
 */
export function buildArticulatedArm(
  side: -1 | 1,
  mats: CrewArmMaterials,
  scale = 1
): ArticulatedArm {
  const root = new THREE.Group();

  // Hand centered at root origin (grips directly onto the target handle)
  const hand = new THREE.Group();
  const palm = new THREE.Mesh(new THREE.BoxGeometry(0.088 * scale, 0.095 * scale, 0.052 * scale), mats.skinMat);
  const gloveStrap = new THREE.Mesh(new THREE.BoxGeometry(0.094 * scale, 0.052 * scale, 0.058 * scale), mats.gloveMat);
  gloveStrap.position.set(0, 0.008 * scale, 0);

  // Curled fingers wrapping around handles (exposed skin knuckles & fingertips)
  const fingers = new THREE.Mesh(new THREE.BoxGeometry(0.084 * scale, 0.048 * scale, 0.048 * scale), mats.skinMat);
  fingers.position.set(0, -0.046 * scale, -0.022 * scale);
  fingers.rotation.x = 0.55;

  // Articulated thumb (animates when pressing fire button or gripping)
  const thumb = new THREE.Mesh(new THREE.BoxGeometry(0.032 * scale, 0.055 * scale, 0.032 * scale), mats.skinMat);
  thumb.position.set(-side * 0.048 * scale, -0.02 * scale, -0.014 * scale);
  thumb.rotation.z = side * 0.35;

  // Wrist bridge
  const wrist = new THREE.Mesh(new THREE.CylinderGeometry(0.038 * scale, 0.042 * scale, 0.06 * scale, 8), mats.skinMat);
  wrist.position.set(0, 0.068 * scale, 0);

  hand.add(palm, gloveStrap, fingers, thumb, wrist);
  root.add(hand);

  // Forearm & armored sleeve extending along +Y (length = 1.0 unit so scale.y sets exact shoulder-to-hand distance)
  const forearm = new THREE.Group();
  const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.054 * scale, 0.046 * scale, 0.14, 8), mats.armorCuffMat);
  cuff.position.y = 0.14;
  const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.068 * scale, 0.052 * scale, 0.78, 8), mats.sleeveMat);
  sleeve.position.y = 0.58;
  const elbowPad = new THREE.Mesh(new THREE.BoxGeometry(0.11 * scale, 0.14, 0.11 * scale), mats.armorCuffMat);
  elbowPad.position.y = 0.92;
  forearm.add(cuff, sleeve, elbowPad);
  root.add(forearm);

  return { root, forearm, hand, thumb };
}

/**
 * Positions an ArticulatedArm so its hand sits cleanly at `gripPos` and its forearm reaches smoothly back to `shoulderPos`.
 */
export function aimArmToGrip(
  arm: ArticulatedArm,
  gripPos: THREE.Vector3,
  shoulderPos: THREE.Vector3,
  minLen = 0.35
): void {
  arm.root.position.copy(gripPos);
  _dir.subVectors(shoulderPos, gripPos);
  const len = Math.max(minLen, _dir.length());
  _dir.divideScalar(len);
  _quat.setFromUnitVectors(_up, _dir);
  arm.forearm.quaternion.copy(_quat);
  arm.forearm.scale.set(1, len, 1);
  arm.hand.quaternion.copy(_quat);
}

/**
 * Builds a gleaming brass & red-tipped 180mm tank artillery shell for the Loader's physical reload animation.
 */
function buildArtilleryShell(scale = 1): THREE.Group {
  const g = new THREE.Group();
  const brassMat = new THREE.MeshLambertMaterial({
    color: '#d99a26',
    emissive: '#6e4208',
    emissiveIntensity: 0.45,
  });
  const tipMat = new THREE.MeshLambertMaterial({
    color: '#dc2626',
    emissive: '#7f1d1d',
    emissiveIntensity: 0.45,
  });
  const bandMat = new THREE.MeshLambertMaterial({
    color: '#44403c',
    emissive: '#1c1917',
    emissiveIntensity: 0.3,
  });

  const casing = new THREE.Mesh(new THREE.CylinderGeometry(0.068 * scale, 0.072 * scale, 0.48 * scale, 10), brassMat);
  casing.rotation.x = Math.PI / 2;
  casing.position.z = 0.08 * scale;

  const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.078 * scale, 0.078 * scale, 0.04 * scale, 10), bandMat);
  rim.rotation.x = Math.PI / 2;
  rim.position.z = 0.32 * scale;

  const warhead = new THREE.Mesh(new THREE.ConeGeometry(0.066 * scale, 0.24 * scale, 10), tipMat);
  warhead.rotation.x = -Math.PI / 2;
  warhead.position.z = -0.28 * scale;

  g.add(casing, rim, warhead);
  return g;
}

export interface ActiveMinigunMountRef {
  slot: LoaderMinigunSlot;
  group: THREE.Group;
  basePos: THREE.Vector3;
  eyeLocal: THREE.Vector3;
  defaultYaw: number;
  shoulderL: THREE.Vector3;
  shoulderR: THREE.Vector3;
  leftGripMarker: THREE.Object3D;
  rightGripMarker: THREE.Object3D;
  muzzleFlash: THREE.Mesh;
  // Physical 3D reload mechanisms built directly onto each pintle minigun!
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

export interface TankCrewArmsRig {
  materials: CrewArmMaterials;
  driverYokePivot: THREE.Group;
  driverArmsGroup: THREE.Group;
  driverLeftArm: ArticulatedArm;
  driverRightArm: ArticulatedArm;
  driverLeftGripLocal: THREE.Vector3;
  driverRightGripLocal: THREE.Vector3;
  driverLeftShoulder: THREE.Vector3;
  driverRightShoulder: THREE.Vector3;

  gunnerControlsGroup: THREE.Group;
  gunnerYokePivot: THREE.Group;
  gunnerFireButton: THREE.Mesh;
  gunnerFireButtonMat: THREE.MeshBasicMaterial;
  gunnerLeftArm: ArticulatedArm;
  gunnerRightArm: ArticulatedArm;
  gunnerMuzzleFlash: THREE.Mesh;

  loaderArmsGroup: THREE.Group;
  loaderLeftArm: ArticulatedArm;
  loaderRightArm: ArticulatedArm;
  loaderHeldShell: THREE.Group;
  loaderBreechGate: THREE.Object3D;
  loaderBreechGlow: THREE.Mesh;
  loaderStationGroup: THREE.Group;
  stationDispenseHit: THREE.Object3D;
  stationShellHit: THREE.Object3D;

  mechanicArmsGroup: THREE.Group;
  mechanicTorchGroup: THREE.Group;
  mechanicSpark: THREE.Mesh;
  mechanicLeftArm: ArticulatedArm;
  mechanicRightArm: ArticulatedArm;

  setSkinColor: (skinColor: string) => void;
  updateAnimations: (params: {
    activeSeatKind: 'driver' | 'gunner' | 'loader' | 'mechanic';
    steerInput: number;
    throttleInput: number;
    speedRatio: number;
    turretYawRate: number;
    gunPitchRate: number;
    gunnerFiring: boolean;
    weaponRecoil: number;
    reloading: boolean;
    reloadProgress: number;
    loaderTurnedAround?: boolean;
    loaderStationState?: LoaderStationState;
    minigunReloadActive?: boolean;
    minigunReloadState?: MinigunReloadState;
    activeMinigunMount?: ActiveMinigunMountRef;
    activeMinigunAmmo?: number;
    maxMinigunAmmo?: number;
    ammo?: number;
    maxAmmo?: number;
    minigunSpin: number;
    repairFlash: number;
    elapsed: number;
    extBarrel: THREE.Object3D | null;
    loaderMinigunGroup: THREE.Group;
    hullGroup: THREE.Group;
  }) => void;
}

/**
 * Builds all 4 articulated first-person crew arm rigs + interactive steering/aiming/loading contraptions
 * inside the enclosed armored vehicle interior.
 */
export function buildTankCrewArmsRig(
  hullGroup: THREE.Group,
  gunnerSightGroup: THREE.Group,
  loaderMinigunGroup: THREE.Group,
  skinColor: string,
  accentColor: string
): TankCrewArmsRig {
  const materials = createCrewArmMaterials(skinColor);
  const darkMetal = new THREE.MeshStandardMaterial({ color: '#1b1e24', roughness: 0.56, metalness: 0.55, emissive: '#070709', emissiveIntensity: 0.06 });
  const gunMetal = new THREE.MeshStandardMaterial({ color: '#454c57', roughness: 0.42, metalness: 0.72, emissive: '#0c0d10', emissiveIntensity: 0.06 });
  const gripRubber = new THREE.MeshStandardMaterial({ color: '#161619', roughness: 0.90, metalness: 0.08 });
  const accentMat = new THREE.MeshBasicMaterial({ color: accentColor });

  // =========================================================================
  // 1. DRIVER STATION — Articulated Steering Contraption + Gripping Two Arms
  // =========================================================================
  const driverYokePivot = new THREE.Group();
  driverYokePivot.name = 'driver_steering_contraption';
  // Positioned right below the front vision slit so BOTH the steering contraption & hands stay cleanly framed even at full lock
  driverYokePivot.position.set(-1.45, 2.06, -3.66);

  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.085, 0.12, 10), gunMetal);
  hub.rotation.x = Math.PI / 2;
  const centerStripe = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.045, 0.075), accentMat);
  centerStripe.position.set(0, 0.045, 0.036);
  const crossBar = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.048, 0.048), gunMetal);
  const topArchL = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.036, 0.04), darkMetal);
  topArchL.position.set(-0.18, 0.078, 0);
  topArchL.rotation.z = -0.35;
  const topArchR = topArchL.clone();
  topArchR.position.x = 0.18;
  topArchR.rotation.z = 0.35;

  // Vertical knurled twin steering handles
  const gripGeo = new THREE.CylinderGeometry(0.032, 0.032, 0.21, 8);
  const gripL = new THREE.Mesh(gripGeo, gripRubber);
  gripL.position.set(-0.26, 0.035, 0.02);
  const gripR = new THREE.Mesh(gripGeo, gripRubber);
  gripR.position.set(0.26, 0.035, 0.02);

  // Subtle status LEDs on steering yoke hub
  const ledL = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.018, 0.018), new THREE.MeshBasicMaterial({ color: '#d97706' }));
  ledL.position.set(-0.06, 0.018, 0.068);
  const ledR = ledL.clone();
  ledR.position.x = 0.06;

  driverYokePivot.add(hub, centerStripe, crossBar, topArchL, topArchR, gripL, gripR, ledL, ledR);
  hullGroup.add(driverYokePivot);

  const driverArmsGroup = new THREE.Group();
  driverArmsGroup.name = 'driver_arms';
  const driverLeftArm = buildArticulatedArm(-1, materials, 1.0);
  const driverRightArm = buildArticulatedArm(1, materials, 1.0);
  driverArmsGroup.add(driverLeftArm.root, driverRightArm.root);
  hullGroup.add(driverArmsGroup);

  const driverLeftGripLocal = new THREE.Vector3(-0.26, 0.035, 0.04);
  const driverRightGripLocal = new THREE.Vector3(0.26, 0.035, 0.04);
  const driverLeftShoulder = new THREE.Vector3(-1.82, 1.72, -2.96);
  const driverRightShoulder = new THREE.Vector3(-1.08, 1.72, -2.96);

  // =========================================================================
  // 2. MAIN GUNNER STATION — Aiming Handles, Red Fire Button & Gripping Arms
  // =========================================================================
  const gunnerControlsGroup = new THREE.Group();
  gunnerControlsGroup.name = 'gunner_aiming_controls';
  // Mounted inside lower rim of gunnerSightGroup so Gunner aims out sight AND sees arms + aiming device + fire button
  gunnerControlsGroup.position.set(0, -0.22, -0.46);

  const gunnerYokePivot = new THREE.Group();
  const gunnerHub = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.075, 0.08), gunMetal);
  const gunnerBar = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.036, 0.04), darkMetal);
  const aimDial = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.025, 10), new THREE.MeshBasicMaterial({ color: '#d97706' }));
  aimDial.rotation.x = Math.PI / 2;
  aimDial.position.set(0, 0.01, 0.04);

  // Left & right Cadillac-gage aiming grips
  const gGripGeo = new THREE.CylinderGeometry(0.026, 0.028, 0.16, 8);
  const gunnerGripL = new THREE.Mesh(gGripGeo, gripRubber);
  gunnerGripL.position.set(-0.24, 0.02, 0.02);
  const gunnerGripR = new THREE.Mesh(gGripGeo, gripRubber);
  gunnerGripR.position.set(0.24, 0.02, 0.02);

  // Prominent RED FIRE BUTTON mounted on top of the right aiming handle (with guard collar)
  const btnCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.03, 0.018, 10), darkMetal);
  btnCollar.position.set(0.24, 0.105, 0.02);
  const gunnerFireButtonMat = new THREE.MeshBasicMaterial({ color: '#ef4444' });
  const gunnerFireButton = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.022, 0.028, 10), gunnerFireButtonMat);
  gunnerFireButton.name = 'gunner_fire_button';
  gunnerFireButton.position.set(0.24, 0.118, 0.02);

  gunnerYokePivot.add(gunnerHub, gunnerBar, aimDial, gunnerGripL, gunnerGripR, btnCollar, gunnerFireButton);
  gunnerControlsGroup.add(gunnerYokePivot);

  const gunnerLeftArm = buildArticulatedArm(-1, materials, 0.78);
  const gunnerRightArm = buildArticulatedArm(1, materials, 0.78);
  gunnerControlsGroup.add(gunnerLeftArm.root, gunnerRightArm.root);
  gunnerSightGroup.add(gunnerControlsGroup);

  // Cannon muzzle flash visible outside the barrel tip on shot
  const gunnerMuzzleFlash = new THREE.Mesh(
    new THREE.ConeGeometry(0.45, 1.35, 7),
    new THREE.MeshBasicMaterial({ color: '#fb923c', transparent: true, opacity: 0.9 })
  );
  gunnerMuzzleFlash.rotation.x = -Math.PI / 2;
  gunnerMuzzleFlash.position.set(-0.72, -0.26, -6.3);
  gunnerMuzzleFlash.visible = false;
  gunnerSightGroup.add(gunnerMuzzleFlash);

  // =========================================================================
  // 3. LOADER STATION — 3-Minigun Dual-Grip Arms (spade grips built per-gun in models.ts)
  // =========================================================================
  void loaderMinigunGroup;

  // Front minigun-facing Loader arms (dynamically grips Left, Back, or Right minigun!)
  const loaderArmsGroup = new THREE.Group();
  loaderArmsGroup.name = 'loader_arms';
  const loaderLeftArm = buildArticulatedArm(-1, materials, 0.95);
  const loaderRightArm = buildArticulatedArm(1, materials, 0.95);
  loaderArmsGroup.add(loaderLeftArm.root, loaderRightArm.root);
  hullGroup.add(loaderArmsGroup);

  // =========================================================================
  // 3B. REAR CANNON BREECH & RED-BUTTON SHELL DISPENSER STATION (180° BEHIND LOADER!)
  // Mounted at (-0.22, 2.48, 1.30), rotated -PI/2 so local +Z faces Loader eyes at (-1.45, 2.56, 1.30)
  // =========================================================================
  const loaderStationGroup = new THREE.Group();
  loaderStationGroup.name = 'loader_rear_station';
  loaderStationGroup.position.set(-0.22, 2.48, 1.30);
  loaderStationGroup.rotation.y = -Math.PI / 2;
  hullGroup.add(loaderStationGroup);

  const bulkheadMat = new THREE.MeshStandardMaterial({ color: '#2b3038', roughness: 0.76, metalness: 0.38, emissive: '#0a0b0e', emissiveIntensity: 0.08 });
  const plateMat = new THREE.MeshStandardMaterial({ color: '#424a56', roughness: 0.50, metalness: 0.62, emissive: '#0d0f13', emissiveIntensity: 0.08 });
  const hazardMat = new THREE.MeshBasicMaterial({ color: '#d97706' });

  // Heavy riveted steel structural columns & hydraulic feed pipes welded floor-to-turret inside the tank hull (NO pop-up screen!)
  const colLeft = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.30, 0.16), darkMetal);
  colLeft.position.set(-0.78, -0.15, -0.08);
  const colRight = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.30, 0.16), darkMetal);
  colRight.position.set(0.78, -0.15, -0.08);
  const crossBeamTop = new THREE.Mesh(new THREE.BoxGeometry(1.70, 0.14, 0.18), bulkheadMat);
  crossBeamTop.position.set(0, 0.46, -0.08);
  const crossBeamBot = new THREE.Mesh(new THREE.BoxGeometry(1.70, 0.16, 0.18), bulkheadMat);
  crossBeamBot.position.set(0, -0.46, -0.08);
  const breechFeedPipeL = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.85, 8), plateMat);
  breechFeedPipeL.position.set(LOADER_HOLE_X - 0.14, 0.72, -0.06);
  const breechFeedPipeR = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.85, 8), plateMat);
  breechFeedPipeR.position.set(LOADER_HOLE_X + 0.14, 0.72, -0.06);
  const hydraulicStrut = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.68, 0.14), bulkheadMat);
  hydraulicStrut.position.set(LOADER_TRAY_X, -0.04, -0.08);
  const breechMountPedestal = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.78, 0.16), bulkheadMat);
  breechMountPedestal.position.set(LOADER_HOLE_X, 0.02, -0.10);
  loaderStationGroup.add(
    colLeft,
    colRight,
    crossBeamTop,
    crossBeamBot,
    breechFeedPipeL,
    breechFeedPipeR,
    hydraulicStrut,
    breechMountPedestal
  );

  // LEFT SIDE: Bolted Red Mechanical Dispense Push-Button + Physical Dispense Progress LEDs + Hydraulic Shell Chute
  const btnHousing = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.30, 0.10), plateMat);
  btnHousing.position.set(LOADER_TRAY_X, 0.16, -0.02);
  const btnCollarStation = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.125, 0.05, 16), darkMetal);
  btnCollarStation.rotation.x = Math.PI / 2;
  btnCollarStation.position.set(LOADER_TRAY_X, 0.16, 0.035);
  const stationDispenseBtnMat = new THREE.MeshBasicMaterial({ color: '#ef4444' });
  const stationDispenseBtn = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.095, 0.055, 16), stationDispenseBtnMat);
  stationDispenseBtn.name = 'loader_dispense_button';
  stationDispenseBtn.rotation.x = Math.PI / 2;
  stationDispenseBtn.position.set(LOADER_TRAY_X, 0.16, 0.065);

  // Invisible generous raycast target for holding the red button effortlessly
  const stationDispenseHit = new THREE.Mesh(
    new THREE.SphereGeometry(0.18, 10, 8),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })
  );
  stationDispenseHit.name = 'loader_dispense_hit';
  stationDispenseHit.position.set(LOADER_TRAY_X, 0.16, 0.07);

  // 5 small physical iron-mounted indicator LEDs above the red button (shows hold-to-dispense progress directly on the metal switchbox!)
  const dispenseLedMats: THREE.MeshBasicMaterial[] = [];
  for (let i = 0; i < 5; i++) {
    const ledMat = new THREE.MeshBasicMaterial({ color: '#1e293b' });
    dispenseLedMats.push(ledMat);
    const led = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.022, 0.022), ledMat);
    led.position.set(LOADER_TRAY_X - 0.11 + i * 0.055, 0.335, 0.035);
    loaderStationGroup.add(led);
  }

  // Hydraulic Shell Dispenser Chute & Steel Cradle Tray right below the red button
  const chuteFrame = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.24, 0.16), darkMetal);
  chuteFrame.position.set(LOADER_TRAY_X, LOADER_TRAY_Y, -0.02);
  const chuteDarkSlot = new THREE.Mesh(
    new THREE.BoxGeometry(0.30, 0.17, 0.04),
    new THREE.MeshBasicMaterial({ color: '#050507' })
  );
  chuteDarkSlot.position.set(LOADER_TRAY_X, LOADER_TRAY_Y, 0.05);
  const cradleShelf = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.035, 0.26), plateMat);
  cradleShelf.position.set(LOADER_TRAY_X, LOADER_TRAY_Y - 0.11, 0.12);
  const cradleStripe = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.02, 0.02), hazardMat);
  cradleStripe.position.set(LOADER_TRAY_X, LOADER_TRAY_Y - 0.11, 0.25);

  loaderStationGroup.add(
    btnHousing,
    btnCollarStation,
    stationDispenseBtn,
    stationDispenseHit,
    chuteFrame,
    chuteDarkSlot,
    cradleShelf,
    cradleStripe
  );

  // RIGHT SIDE: Massive Main Cannon Breech Block & Circular Loading Hole (bolted directly to turret pedestal)
  const breechHousing = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.30, 0.18, 12), plateMat);
  breechHousing.rotation.x = Math.PI / 2;
  breechHousing.position.set(LOADER_HOLE_X, LOADER_HOLE_Y, -0.04);

  // Deep pitch-black circular breech opening with warm interior depth ring
  const breechBore = new THREE.Mesh(
    new THREE.CylinderGeometry(0.122, 0.122, 0.08, 20),
    new THREE.MeshBasicMaterial({ color: '#030305' })
  );
  breechBore.rotation.x = Math.PI / 2;
  breechBore.position.set(LOADER_HOLE_X, LOADER_HOLE_Y, 0.025);

  const loaderBreechGlowMat = new THREE.MeshBasicMaterial({ color: '#f97316' });
  const loaderBreechGlow = new THREE.Mesh(new THREE.TorusGeometry(0.082, 0.014, 8, 20), loaderBreechGlowMat);
  loaderBreechGlow.position.set(LOADER_HOLE_X, LOADER_HOLE_Y, 0.056);

  // Precision outer alignment ring (Amber = aim here, Emerald = ALIGNED, Crimson = rim clank / impact!)
  const stationHoleRingMat = new THREE.MeshBasicMaterial({ color: '#d97706' });
  const stationHoleRing = new THREE.Mesh(new THREE.TorusGeometry(0.138, 0.02, 10, 24), stationHoleRingMat);
  stationHoleRing.name = 'loader_breech_hole_ring';
  stationHoleRing.position.set(LOADER_HOLE_X, LOADER_HOLE_Y, 0.055);

  // Sliding circular armored breech plug that slides aside once shell is dispensed and seals shut on lock-in
  const loaderBreechGate = new THREE.Group();
  const gateDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.142, 0.142, 0.036, 20), darkMetal);
  gateDisc.rotation.x = Math.PI / 2;
  const gateLatch = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.036, 0.044), plateMat);
  loaderBreechGate.add(gateDisc, gateLatch);
  loaderBreechGate.position.set(LOADER_HOLE_X, LOADER_HOLE_Y, 0.075);

  // Projected nose aim crosshair ring on the breech plane so 2D hole alignment reads crisply!
  const aimPipMat = new THREE.MeshBasicMaterial({ color: '#facc15' });
  const stationAimPip = new THREE.Mesh(new THREE.RingGeometry(0.022, 0.036, 16), aimPipMat);
  stationAimPip.position.set(LOADER_TRAY_X, LOADER_TRAY_Y, 0.068);
  stationAimPip.visible = false;

  // Physical 180mm shell dispensed from chute and aimed in 2D by the Loader's two arms
  const loaderHeldShell = buildArtilleryShell(0.82);
  loaderHeldShell.name = 'loader_station_shell';
  loaderHeldShell.visible = false;

  // Generous invisible grab hit target parented to the dispensed shell
  const stationShellHit = new THREE.Mesh(
    new THREE.SphereGeometry(0.22, 10, 8),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })
  );
  stationShellHit.name = 'loader_shell_hit';
  loaderHeldShell.add(stationShellHit);

  // Articulated two-arm rig dedicated to the turned-around Rear Loading Station
  const stationArmsGroup = new THREE.Group();
  stationArmsGroup.name = 'loader_station_arms';
  const stationLeftArm = buildArticulatedArm(-1, materials, 0.88);
  const stationRightArm = buildArticulatedArm(1, materials, 0.88);
  stationArmsGroup.add(stationLeftArm.root, stationRightArm.root);
  stationArmsGroup.visible = false;

  loaderStationGroup.add(
    breechHousing,
    breechBore,
    loaderBreechGlow,
    stationHoleRing,
    loaderBreechGate,
    stationAimPip,
    loaderHeldShell,
    stationArmsGroup
  );

  // (Minigun reload bolt, hinged top chamber, spare ammo tray, and side brass crank are built
  //  physically in 3D directly on every pintle minigun in models.ts — ZERO flat overlay layout!)

  // =========================================================================
  // 4. MECHANIC STATION — Plasma Repair Torch & Two Gripping Arms
  // =========================================================================
  const mechanicArmsGroup = new THREE.Group();
  mechanicArmsGroup.name = 'mechanic_arms';
  const mechanicTorchGroup = new THREE.Group();
  mechanicTorchGroup.position.set(2.15, 1.92, 3.00);
  const torchBody = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.05, 0.44, 8), gunMetal);
  torchBody.rotation.z = Math.PI / 2;
  const torchNozzle = new THREE.Mesh(new THREE.ConeGeometry(0.036, 0.14, 8), accentMat);
  torchNozzle.rotation.z = -Math.PI / 2;
  torchNozzle.position.set(0.26, 0, 0);
  const mechanicSpark = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.09, 0),
    new THREE.MeshBasicMaterial({ color: '#fbbf24' })
  );
  mechanicSpark.position.set(0.38, 0, 0);
  mechanicSpark.visible = false;
  mechanicTorchGroup.add(torchBody, torchNozzle, mechanicSpark);
  mechanicArmsGroup.add(mechanicTorchGroup);

  const mechanicLeftArm = buildArticulatedArm(-1, materials, 0.9);
  const mechanicRightArm = buildArticulatedArm(1, materials, 0.9);
  mechanicArmsGroup.add(mechanicLeftArm.root, mechanicRightArm.root);
  hullGroup.add(mechanicArmsGroup);

  // Pre-allocated anchor vectors for Gunner, Loader (front & rear station), and Mechanic (zero GC inside update!)
  const gunnerShoulderL = new THREE.Vector3(-0.46, -0.44, 0.24);
  const gunnerShoulderR = new THREE.Vector3(0.46, -0.44, 0.24);
  const gunnerGripTargetL = new THREE.Vector3(-0.24, 0.02, 0.04);
  const gunnerGripTargetR = new THREE.Vector3(0.24, 0.02, 0.04);

  const loaderShoulderL = new THREE.Vector3(-1.42, 2.02, 1.72);
  const loaderShoulderR = new THREE.Vector3(-1.42, 2.02, 0.96);

  const stationShoulderL = new THREE.Vector3(-0.38, -0.52, 0.98);
  const stationShoulderR = new THREE.Vector3(0.38, -0.52, 0.98);

  const mechShoulderL = new THREE.Vector3(1.42, 1.72, 2.66);
  const mechShoulderR = new THREE.Vector3(1.42, 1.72, 3.34);

  return {
    materials,
    driverYokePivot,
    driverArmsGroup,
    driverLeftArm,
    driverRightArm,
    driverLeftGripLocal,
    driverRightGripLocal,
    driverLeftShoulder,
    driverRightShoulder,

    gunnerControlsGroup,
    gunnerYokePivot,
    gunnerFireButton,
    gunnerFireButtonMat,
    gunnerLeftArm,
    gunnerRightArm,
    gunnerMuzzleFlash,

    loaderArmsGroup,
    loaderLeftArm,
    loaderRightArm,
    loaderHeldShell,
    loaderBreechGate,
    loaderBreechGlow,
    loaderStationGroup,
    stationDispenseHit,
    stationShellHit,

    mechanicArmsGroup,
    mechanicTorchGroup,
    mechanicSpark,
    mechanicLeftArm,
    mechanicRightArm,

    setSkinColor(newSkin: string) {
      updateCrewArmMaterialsSkin(materials, newSkin);
    },

    updateAnimations(params) {
      const {
        activeSeatKind,
        steerInput,
        throttleInput,
        speedRatio,
        turretYawRate,
        gunPitchRate,
        gunnerFiring,
        weaponRecoil,
        reloading,
        reloadProgress,
        loaderTurnedAround = false,
        loaderStationState,
        minigunReloadActive = false,
        minigunReloadState,
        activeMinigunMount,
        activeMinigunAmmo = 120,
        maxMinigunAmmo = 120,
        ammo = 18,
        maxAmmo = 18,
        minigunSpin,
        repairFlash,
        elapsed,
        extBarrel,
        loaderMinigunGroup: mgGroup,
        hullGroup: hull,
      } = params;

      // Show only the active crew station's first-person arms so seats stay clean & uncluttered
      driverArmsGroup.visible = activeSeatKind === 'driver';
      gunnerControlsGroup.visible = activeSeatKind === 'gunner';
      // Loader uses the EXACT same physical hull arms both when manning the gun AND when physically reloading it!
      loaderArmsGroup.visible = activeSeatKind === 'loader' && !loaderTurnedAround;
      stationArmsGroup.visible = activeSeatKind === 'loader' && loaderTurnedAround;
      mechanicArmsGroup.visible = activeSeatKind === 'mechanic';

      // --- 1. DRIVER STEERING & DRIVING ANIMATION ---
      const dPose = computeDriverControlPose(steerInput, throttleInput, speedRatio, elapsed);
      driverYokePivot.rotation.set(dPose.columnPitch, 0, dPose.yokeRoll * 0.82);
      driverYokePivot.position.set(
        -1.45 + dPose.rumbleX,
        2.06 + dPose.rumbleY,
        -3.66 - dPose.throttleLean
      );
      driverYokePivot.updateMatrix();
      if (driverArmsGroup.visible) {
        _pA.copy(driverLeftGripLocal).applyMatrix4(driverYokePivot.matrix);
        _pB.copy(driverRightGripLocal).applyMatrix4(driverYokePivot.matrix);
        aimArmToGrip(driverLeftArm, _pA, driverLeftShoulder);
        aimArmToGrip(driverRightArm, _pB, driverRightShoulder);
      }

      // --- 2. MAIN GUNNER AIMING DEVICE, FIRE BUTTON & RECOIL ANIMATION ---
      const gPose = computeGunnerAimPose(turretYawRate, gunPitchRate, gunnerFiring, weaponRecoil);
      gunnerYokePivot.rotation.set(gPose.handlePitch + gPose.recoilPitch * 0.4, 0, gPose.handleRoll);
      gunnerControlsGroup.position.set(0, -0.22 + gPose.recoilPitch * 0.08, -0.46 + gPose.recoilKickZ);
      gunnerFireButton.position.y = 0.118 - gPose.fireButtonPress * 0.016;
      gunnerFireButtonMat.color.setHex(gPose.fireButtonPress > 0.5 ? 0xfbbf24 : 0xef4444);
      gunnerRightArm.thumb.position.y = -0.02 * 0.78 + gPose.thumbPressY;
      gunnerMuzzleFlash.visible = weaponRecoil > 0.78;
      if (extBarrel) {
        extBarrel.position.z = -3.65 + weaponRecoil * 0.58;
      }
      if (gunnerControlsGroup.visible) {
        gunnerYokePivot.updateMatrix();
        _pA.copy(gunnerGripTargetL).applyMatrix4(gunnerYokePivot.matrix);
        _pB.copy(gunnerGripTargetR).applyMatrix4(gunnerYokePivot.matrix);
        aimArmToGrip(gunnerLeftArm, _pA, gunnerShoulderL, 0.28);
        aimArmToGrip(gunnerRightArm, _pB, gunnerShoulderR, 0.28);
      }

      // --- 3A. LOADER ACTIVE PINTLE MINIGUN (LEFT, BACK, OR RIGHT) — PHYSICAL 3D BOLT, CHAMBER, CRANK & ARMS! ---
      const lPose = computeLoaderReloadPose(
        reloading && !loaderTurnedAround && !minigunReloadActive,
        reloadProgress,
        minigunSpin,
        elapsed
      );
      const activeMg = activeMinigunMount;
      const mgPulse = 0.5 + 0.5 * Math.sin(elapsed * 7.5);
      if (activeMg) {
        const kickDirX = Math.sin(activeMg.defaultYaw);
        const kickDirZ = Math.cos(activeMg.defaultYaw);
        activeMg.group.position.set(
          activeMg.basePos.x + kickDirX * lPose.minigunKickZ,
          activeMg.basePos.y + lPose.minigunVibY,
          activeMg.basePos.z + kickDirZ * lPose.minigunKickZ
        );
        activeMg.muzzleFlash.visible =
          !loaderTurnedAround && !minigunReloadActive && minigunSpin > 20 && Math.sin(elapsed * 70) > -0.55;
        if (activeMg.muzzleFlash.visible) {
          const flScale = 0.95 + Math.abs(Math.sin(elapsed * 95)) * 0.55;
          activeMg.muzzleFlash.scale.set(flScale, flScale, flScale);
        }
        activeMg.group.visible = true;

        const isPhysicalReload = activeSeatKind === 'loader' && !loaderTurnedAround && minigunReloadActive && !!minigunReloadState;
        if (isPhysicalReload && minigunReloadState) {
          const mg = minigunReloadState;
          const mStage = mg.stage;
          const boltPull = mg.boltPull;
          const mClank = mg.rimClankTimer > 0.04;
          const mHitShake = mg.hitShakeIntensity > 0.22;

          // 1) Physical 3D top-mounted charging bolt slides right & slightly back along the receiver rail
          activeMg.boltHandle.position.set(-0.11 + boltPull * 0.15, 0.148, -0.04 + boltPull * 0.025);
          activeMg.boltKnobMat.color.setHex(
            mStage === 'chamber_held' || mStage === 'aim_ammo'
              ? 0x22c55e
              : mStage === 'cock_chamber' && mgPulse > 0.45
                ? 0xff2a2a
                : 0xdc2626
          );

          // 2) Physical 3D hinged spring-loaded top receiver cover swings open upward/right as boltPull -> 1!
          activeMg.chamberDoor.rotation.z = -boltPull * 1.52;

          // 3) Receiver feed chamber collar indicator color
          if (mStage === 'crank_feed' || mStage === 'complete' || (mStage === 'aim_ammo' && mg.aligned)) {
            activeMg.chamberRingMat.color.setHex(0x22c55e);
          } else if (mClank || (mStage === 'aim_ammo' && mHitShake)) {
            activeMg.chamberRingMat.color.setHex(0xef4444);
          } else if (mStage === 'chamber_held' || mStage === 'aim_ammo') {
            activeMg.chamberRingMat.color.setHex(0xfacc15);
          } else {
            activeMg.chamberRingMat.color.setHex(0x475569);
          }

          // 4) Physical 3D olive-and-brass ammo box moves smoothly from welded left hull tray into the real gun's top receiver!
          if (mStage === 'aim_ammo') {
            // Map logical 2D coordinates onto the real 3D gun's local coordinates (tray at (-0.26, -0.04, -0.02) -> chamber at (0, 0.075, -0.18))
            const nx = (mg.ammoX - MG_AMMO_TRAY_X) / Math.max(0.01, MG_CHAMBER_X - MG_AMMO_TRAY_X);
            const ny = (mg.ammoY - MG_AMMO_TRAY_Y) / Math.max(0.01, MG_CHAMBER_Y - MG_AMMO_TRAY_Y);
            const sx = mg.hitShakeIntensity * Math.sin(elapsed * 42) * 0.012;
            const sy = mg.hitShakeIntensity * Math.cos(elapsed * 37) * 0.010;
            const boxX = -0.26 + nx * 0.26 + sx;
            const boxY = -0.02 + ny * 0.22 - mg.dropDepth * 0.125 + sy;
            const boxZ = -0.02 - ny * 0.16;
            activeMg.ammoBox.position.set(boxX, boxY, boxZ);
            activeMg.ammoBox.rotation.set(0, 0, sx * 2.2);

            activeMg.aimPip.visible = true;
            activeMg.aimPip.position.set(boxX, 0.125, boxZ);
            activeMg.aimPipMat.color.setHex(mg.aligned ? 0x4ade80 : mClank || mHitShake ? 0xef4444 : 0xfacc15);
          } else if (mStage === 'crank_feed' || mStage === 'complete') {
            // Seated flush inside the real minigun receiver!
            activeMg.ammoBox.position.set(0, 0.075, -0.18);
            activeMg.ammoBox.rotation.set(0, 0, 0);
            activeMg.aimPip.visible = false;
          } else {
            // Resting on the welded left hull spare tray right beside the gun
            activeMg.ammoBox.position.set(
              -0.26,
              -0.035 + (mStage === 'chamber_held' ? Math.sin(elapsed * 5.2) * 0.008 : 0),
              -0.02
            );
            activeMg.ammoBox.rotation.set(0, 0.18, 0);
            activeMg.aimPip.visible = false;
          }

          // 5) Physical 3D right-side brass rotary crank & 3-turn ratchet arcs right on the gun's gearbox!
          const turns = mg.crankTurns;
          activeMg.crankPivot.rotation.z = -mg.crankAngle;
          activeMg.crankKnobMat.color.setHex(
            mStage === 'complete'
              ? 0x22c55e
              : mStage === 'crank_feed'
                ? mgPulse > 0.45
                  ? 0x38bdf8
                  : 0xf59e0b
                : 0xb45309
          );
          for (let s = 0; s < MG_REQUIRED_CRANK_TURNS; s++) {
            const filled = turns >= s + 0.98;
            const activeSeg = mStage === 'crank_feed' && turns >= s && turns < s + 0.98;
            activeMg.crankTurnSegMats[s].color.setHex(filled ? 0x22c55e : activeSeg ? 0x38bdf8 : 0x334155);
          }

          // 6) Drive Loader's real articulated hull arms directly to the physical 3D gun parts!
          if (loaderArmsGroup.visible) {
            activeMg.group.updateMatrixWorld(true);
            hull.updateMatrixWorld(true);

            if (mStage === 'cock_chamber') {
              // Left hand steadies left spade grip while right hand pulls the top charging bolt back/right!
              activeMg.leftGripMarker.getWorldPosition(_pA);
              hull.worldToLocal(_pA);
              activeMg.boltGripMarker.getWorldPosition(_pB);
              hull.worldToLocal(_pB);
            } else if (mStage === 'chamber_held' || mStage === 'aim_ammo') {
              // Left hand lifts the 3D ammo box from the left tray into the open top chamber while right hand holds the bolt open!
              activeMg.ammoGripMarker.getWorldPosition(_pA);
              hull.worldToLocal(_pA);
              activeMg.boltGripMarker.getWorldPosition(_pB);
              hull.worldToLocal(_pB);
            } else if (mStage === 'crank_feed') {
              // Left hand steadies the gun's left spade grip while right hand physically cranks the 3D side brass handle!
              activeMg.leftGripMarker.getWorldPosition(_pA);
              hull.worldToLocal(_pA);
              activeMg.crankKnobMarker.getWorldPosition(_pB);
              hull.worldToLocal(_pB);
            } else {
              activeMg.leftGripMarker.getWorldPosition(_pA);
              hull.worldToLocal(_pA);
              activeMg.rightGripMarker.getWorldPosition(_pB);
              hull.worldToLocal(_pB);
            }
            aimArmToGrip(loaderLeftArm, _pA, activeMg.shoulderL);
            aimArmToGrip(loaderRightArm, _pB, activeMg.shoulderR);
          }
        } else {
          // Normal gunnery mode: bolt closed, top lid shut, ammo box seated in receiver, crank idle on right side!
          activeMg.boltHandle.position.set(-0.11, 0.148, -0.04);
          activeMg.boltKnobMat.color.setHex(0xb91c1c);
          activeMg.chamberDoor.rotation.z = 0;
          activeMg.chamberRingMat.color.setHex(0x334155);
          activeMg.ammoBox.position.set(0, 0.075, -0.18);
          activeMg.ammoBox.rotation.set(0, 0, 0);
          activeMg.aimPip.visible = false;
          activeMg.crankKnobMat.color.setHex(0xd97706);
          for (let s = 0; s < activeMg.crankTurnSegMats.length; s++) {
            activeMg.crankTurnSegMats[s].color.setHex(0x1e293b);
          }

          if (loaderArmsGroup.visible) {
            activeMg.group.updateMatrixWorld(true);
            hull.updateMatrixWorld(true);
            activeMg.leftGripMarker.getWorldPosition(_pA);
            hull.worldToLocal(_pA);
            activeMg.rightGripMarker.getWorldPosition(_pB);
            hull.worldToLocal(_pB);
            aimArmToGrip(loaderLeftArm, _pA, activeMg.shoulderL);
            aimArmToGrip(loaderRightArm, _pB, activeMg.shoulderR);
          }
        }
      } else {
        void mgGroup;
      }

      // --- 3B. LOADER REAR MAIN CANNON STATION (PERMANENT TANK BULKHEAD BREECH — ZERO POP-UP SCREEN!) ---
      void ammo;
      void maxAmmo;
      void activeMinigunAmmo;
      void maxMinigunAmmo;
      const st = loaderStationState;

      const stage = st?.stage ?? 'await_button';
      const btnHeld = st?.dispenseButtonHeld ?? false;
      const btnPress = btnHeld ? 1 : (st?.buttonPressTimer ?? 0);
      const dispProg = st?.dispenseProgress ?? 0;
      const pulse = 0.5 + 0.5 * Math.sin(elapsed * 6.5);

      stationDispenseBtn.position.z = 0.065 - btnPress * 0.034;
      if (btnHeld) {
        stationDispenseBtnMat.color.setHex(0xfbbf24);
      } else if (stage === 'await_button' || stage === 'shell_locked') {
        stationDispenseBtnMat.color.setHex(pulse > 0.45 ? 0xff2a2a : 0xdc2626);
      } else {
        stationDispenseBtnMat.color.setHex(0x7f1d1d);
      }
      // Physical indicator LEDs mounted right on the iron push-button switchbox
      for (let i = 0; i < dispenseLedMats.length; i++) {
        const thresh = (i + 1) / dispenseLedMats.length;
        if (stage === 'shell_ready' || stage === 'aiming_shell' || stage === 'shell_locked') {
          dispenseLedMats[i].color.setHex(0x22c55e);
        } else if (stage === 'dispensing' && dispProg >= thresh - 0.14) {
          dispenseLedMats[i].color.setHex(0xfbbf24);
        } else {
          dispenseLedMats[i].color.setHex(0x1e293b);
        }
      }

      const gateOpen =
        stage === 'dispensing'
          ? (st?.dispenseProgress ?? 0)
          : stage === 'shell_ready' || stage === 'aiming_shell'
            ? 1
            : stage === 'shell_locked'
              ? Math.max(0, ((st?.lockTimer ?? 0) - 0.45) / 0.27)
              : 0;
      loaderBreechGate.scale.y = Math.max(0.05, 1 - gateOpen * 0.92);
      loaderBreechGate.position.y = LOADER_HOLE_Y - gateOpen * 0.145;
      loaderBreechGate.visible = gateOpen < 0.96;
      loaderBreechGlow.visible = gateOpen > 0.15;

      const isClank = (st?.rimClankTimer ?? 0) > 0.04;
      const isHitShake = (st?.hitShakeIntensity ?? 0) > 0.22;
      if (stage === 'shell_locked' || (stage === 'aiming_shell' && st?.aligned)) {
        stationHoleRingMat.color.setHex(0x22c55e);
        loaderBreechGlowMat.color.setHex(0x4ade80);
      } else if (isClank || (stage === 'aiming_shell' && isHitShake)) {
        stationHoleRingMat.color.setHex(0xef4444);
        loaderBreechGlowMat.color.setHex(0xf87171);
      } else {
        stationHoleRingMat.color.setHex(0xd97706);
        loaderBreechGlowMat.color.setHex(0xf97316);
      }

      if (stage === 'dispensing') {
        const dp = st?.dispenseProgress ?? 0;
        loaderHeldShell.visible = dp > 0.06;
        loaderHeldShell.position.set(LOADER_TRAY_X, LOADER_TRAY_Y, -0.08 + dp * 0.28);
        loaderHeldShell.rotation.set(0.08, -0.55, 0);
        stationAimPip.visible = false;
      } else if (stage === 'shell_ready') {
        loaderHeldShell.visible = true;
        loaderHeldShell.position.set(LOADER_TRAY_X, LOADER_TRAY_Y + Math.sin(elapsed * 4.5) * 0.008, 0.20);
        loaderHeldShell.rotation.set(0.08, -0.55, 0);
        stationAimPip.visible = false;
      } else if (stage === 'aiming_shell' && st) {
        const depth = st.insertDepth;
        const clankKick = isClank ? Math.sin(elapsed * 70) * 0.028 : 0;
        const shakeX = st.hitShakeIntensity * Math.sin(elapsed * 42) * 0.014;
        const shakeY = st.hitShakeIntensity * Math.cos(elapsed * 37) * 0.012;

        loaderHeldShell.visible = depth < 0.96;
        const shellZ = 0.34 - depth * 0.34 + clankKick;
        loaderHeldShell.position.set(st.shellX + shakeX, st.shellY + shakeY, shellZ);
        loaderHeldShell.rotation.set(-0.14 * (1 - depth), -0.22 * (1 - depth), shakeX * 2.5);

        stationAimPip.visible = true;
        stationAimPip.position.set(st.shellX + shakeX, st.shellY + shakeY, 0.072);
        aimPipMat.color.setHex(st.aligned ? 0x4ade80 : isClank || isHitShake ? 0xef4444 : 0xfacc15);
      } else {
        loaderHeldShell.visible = false;
        stationAimPip.visible = false;
      }

      if (stationArmsGroup.visible) {
        if (btnHeld || btnPress > 0.12) {
          // Left hand stays pressed onto the red dispense button while holding!
          _pC.set(LOADER_TRAY_X, 0.14, 0.08 + (1 - btnPress) * 0.14);
          _pD.set(0.18, -0.26, 0.56);
        } else if (stage === 'aiming_shell' && st) {
          const sz = loaderHeldShell.position.z;
          const sx = loaderHeldShell.position.x;
          const sy = loaderHeldShell.position.y;
          _pC.set(sx - 0.09, sy - 0.05, sz + 0.06);
          _pD.set(sx + 0.09, sy - 0.05, sz + 0.10);
        } else if (stage === 'shell_ready' || stage === 'dispensing') {
          _pC.set(LOADER_TRAY_X - 0.10, LOADER_TRAY_Y - 0.10, 0.36);
          _pD.set(LOADER_TRAY_X + 0.14, LOADER_TRAY_Y - 0.10, 0.42);
        } else {
          _pC.set(-0.34, -0.26, 0.54);
          _pD.set(0.28, -0.26, 0.54);
        }
        aimArmToGrip(stationLeftArm, _pC, stationShoulderL, 0.28);
        aimArmToGrip(stationRightArm, _pD, stationShoulderR, 0.28);
      }

      // --- 4. MECHANIC REPAIR TORCH ANIMATION ---
      if (mechanicArmsGroup.visible) {
        const weldSwing = repairFlash > 0 ? Math.sin(elapsed * 28) * 0.18 : Math.sin(elapsed * 2.2) * 0.02;
        mechanicTorchGroup.position.set(2.15 + (repairFlash > 0 ? 0.08 : 0), 1.92 + weldSwing * 0.25, 3.00 + weldSwing);
        mechanicTorchGroup.rotation.y = weldSwing * 0.8;
        mechanicSpark.visible = repairFlash > 0 && Math.sin(elapsed * 55) > -0.2;
        _pA.set(mechanicTorchGroup.position.x - 0.14, mechanicTorchGroup.position.y - 0.02, mechanicTorchGroup.position.z - 0.06);
        _pB.set(mechanicTorchGroup.position.x + 0.04, mechanicTorchGroup.position.y - 0.02, mechanicTorchGroup.position.z + 0.06);
        aimArmToGrip(mechanicLeftArm, _pA, mechShoulderL);
        aimArmToGrip(mechanicRightArm, _pB, mechShoulderR);
      }
    },
  };
}

export interface FirstPersonRifleRig {
  root: THREE.Group;
  weaponPivot: THREE.Group;
  magGroup: THREE.Group;
  muzzleFlash: THREE.Mesh;
  leftArm: ArticulatedArm;
  rightArm: ArticulatedArm;
  materials: CrewArmMaterials;
  setSkinColor: (skinColor: string) => void;
  updateAnimation: (params: {
    moveRatio: number;
    climbing: boolean;
    recoil: number;
    reloading: boolean;
    reloadProgress: number;
    elapsed: number;
  }) => void;
}

/**
 * Builds an upgraded articulated first-person operative rifle & two full skin-matched arms
 * with walking bob, climbing motion, recoil kick + muzzle flash, and physical magazine reload.
 */
export function buildArticulatedFirstPersonRifle(
  accentColor: string,
  skinColor = '#c89b7e'
): FirstPersonRifleRig {
  const root = new THREE.Group();
  root.name = 'fp_rifle';

  const materials = createCrewArmMaterials(skinColor);
  const bodyMat = new THREE.MeshStandardMaterial({ color: '#1b1d22', roughness: 0.62, metalness: 0.45 });
  const trimMat = new THREE.MeshLambertMaterial({ color: '#383c44', emissive: '#111216', emissiveIntensity: 0.3 });
  const glowMat = new THREE.MeshBasicMaterial({ color: accentColor });

  const weaponPivot = new THREE.Group();
  weaponPivot.name = 'fpWeapon';
  weaponPivot.position.set(0.28, -0.32, -0.78);

  const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.125, 0.56), bodyMat);
  const shroud = new THREE.Mesh(new THREE.BoxGeometry(0.105, 0.09, 0.28), trimMat);
  shroud.position.set(0, 0.01, -0.22);
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, 0.46, 8), bodyMat);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.025, -0.46);
  const sight = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.036, 0.16), glowMat);
  sight.position.set(0, 0.082, 0.02);
  const pistolGrip = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.14, 0.068), trimMat);
  pistolGrip.position.set(0, -0.10, 0.16);
  pistolGrip.rotation.x = 0.25;

  // Removable curved tactical magazine (drops out & slaps back in during reload!)
  const magGroup = new THREE.Group();
  magGroup.position.set(0, -0.13, -0.06);
  const magBody = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.18, 0.082), trimMat);
  magBody.rotation.x = -0.14;
  const magBand = new THREE.Mesh(new THREE.BoxGeometry(0.062, 0.028, 0.086), glowMat);
  magBand.position.y = -0.055;
  magGroup.add(magBody, magBand);

  // Muzzle flash star + dynamic rifle muzzle flash PointLight (illuminates rifle, hands & surroundings on shot!)
  const muzzleFlash = new THREE.Mesh(
    new THREE.ConeGeometry(0.11, 0.34, 6),
    new THREE.MeshBasicMaterial({ color: '#fde68a', transparent: true, opacity: 0.94 })
  );
  muzzleFlash.rotation.x = -Math.PI / 2;
  muzzleFlash.position.set(0, 0.025, -0.78);
  muzzleFlash.visible = false;

  const rifleFlashLight = new THREE.PointLight(0xffb454, 0, 18, 1.6);
  rifleFlashLight.position.set(0, 0.04, -0.85);

  weaponPivot.add(receiver, shroud, barrel, sight, pistolGrip, magGroup, muzzleFlash, rifleFlashLight);

  // Two full articulated arms (right arm on pistol grip/trigger, left arm cradling handguard & swapping magazine)
  const leftArm = buildArticulatedArm(-1, materials, 0.92);
  const rightArm = buildArticulatedArm(1, materials, 0.92);
  weaponPivot.add(leftArm.root, rightArm.root);
  root.add(weaponPivot);

  const rightGrip = new THREE.Vector3(0.01, -0.10, 0.17);
  const rightShoulder = new THREE.Vector3(0.32, -0.34, 0.62);
  const leftForegripBase = new THREE.Vector3(-0.04, -0.05, -0.22);
  const leftShoulder = new THREE.Vector3(-0.56, -0.34, 0.56);

  return {
    root,
    weaponPivot,
    magGroup,
    muzzleFlash,
    leftArm,
    rightArm,
    materials,
    setSkinColor(newSkin: string) {
      updateCrewArmMaterialsSkin(materials, newSkin);
    },
    updateAnimation({ moveRatio, climbing, recoil, reloading, reloadProgress, elapsed }) {
      const pose = computeOnFootRiflePose(moveRatio, climbing, recoil, reloading, reloadProgress, elapsed);

      weaponPivot.position.set(
        0.28 + pose.bobX,
        -0.32 - pose.bobY - (climbing ? 0.05 : 0),
        -0.78 + pose.recoilZ
      );
      weaponPivot.rotation.set(
        pose.recoilPitch + (climbing ? 0.22 : 0),
        -pose.bobX * 0.4,
        pose.reloadTiltZ
      );

      magGroup.position.y = -0.13 + pose.magDropY;
      muzzleFlash.visible = recoil > 0.66;
      rifleFlashLight.intensity = recoil > 0.45 ? (recoil - 0.45) * 42 : 0;

      aimArmToGrip(rightArm, rightGrip, rightShoulder, 0.35);
      _pA.set(
        leftForegripBase.x,
        leftForegripBase.y + pose.leftHandOffsetY,
        leftForegripBase.z + pose.leftHandOffsetZ
      );
      aimArmToGrip(leftArm, _pA, leftShoulder, 0.42);
    },
  };
}
