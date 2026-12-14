import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type {
  BossId,
  CharacterAppearance,
  EnemyType,
  MissionHudSnapshot,
  MissionPhase,
  ProgressionData,
  PuzzleState,
  RemotePlayerState,
  VehicleId,
} from '../types/game';
import type {
  HostEnemiesStatePacket,
  HostWorldStatePacket,
  MinigunSlotKey,
  NetRole,
  NetworkEnemy,
  NetworkRoomState,
  ReliableP2PMessage,
} from '../types/net';
import { indexToEnemyType } from './net/codec';
import { soundEngine } from './audio';
import { ENEMIES, getBossById, getVehicleById } from './data';
import {
  TITAN_VISUAL_SCALE,
  animateTitanRig,
  buildArticulatedFirstPersonRifle,
  buildCustomizedOperativeMesh,
  buildHorrorEnemyMesh,
  buildTitanMesh,
  buildVehicleInterior,
  buildVehicleMesh,
  type FirstPersonRifleRig,
  type TitanRig,
  type VehicleInteriorRig,
  type VehicleSeatSpec,
} from './models';
import {
  LOADER_HOLE_X,
  LOADER_HOLE_Y,
  LOADER_TRAY_X,
  LOADER_TRAY_Y,
  MG_REQUIRED_CRANK_TURNS,
  advancePuzzleCharge,
  applyTankHitToLoader,
  applyTankHitToMinigunReload,
  calculateWeaponDamage,
  canSeatDriveVehicle,
  computeScalingProfile,
  computeTitanSurfaceAttachment,
  createLoaderMinigunAmmoMap,
  createLoaderStationState,
  createMinigunReloadState,
  createPuzzleState,
  cycleLoaderMinigunSlot,
  dragLoaderStationShell,
  dragMinigunAmmoBox,
  dragMinigunBolt,
  dragMinigunCrank,
  getBossScaledStats,
  getSeatWeaponConfig,
  grabMinigunAmmoBox,
  interactPuzzleNode,
  normalizeCharacterAppearance,
  releaseMinigunAmmoBox,
  setLoaderDispenseButtonHeld,
  setMinigunChamberHeld,
  stepClimbingGrip,
  stepGrappleReelIn,
  stepLoaderStation,
  stepMinigunReload,
  stepMuzzleFlash,
  stepSurfaceCrawlerTowardTarget,
  type LoaderMinigunAmmoMap,
  type LoaderMinigunSlot,
  type LoaderStationState,
  type MinigunReloadState,
  type SeatWeaponConfig,
  type TitanSurfaceSample,
} from './rules';
import { createProceduralTextures, type ProceduralTextureSet } from './textures';

export type GraphicsQuality = 'performance' | 'balanced';

type EngineMode = 'title' | 'hq' | 'customize' | 'mission';

interface BuildingEntity {
  index: number;
  x: number;
  z: number;
  width: number;
  height: number;
  destroyed: boolean;
  collapseProgress: number;
}

interface ProjectileEntity {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  color: THREE.Color;
  scale: number;
  isPlayer: boolean;
  isSpecial: boolean;
  damage: number;
  splashRadius: number;
}

interface EnemyEntity {
  id: number;
  type: EnemyType;
  mesh: THREE.Group;
  hp: number;
  maxHp: number;
  altitude: number;
  angle: number;
  x: number;
  y: number;
  z: number;
  attackWindup: number;
  stunTimer: number;
  koTimer: number;
  spawnTimer: number;
  emergeProgress: number;
  surfaceRadius?: number;
  surfaceRefreshTimer?: number;
}

interface ParticleSlot {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  size: number;
  color: THREE.Color;
}

export interface EngineCallbacks {
  onHudUpdate: (hud: MissionHudSnapshot) => void;
  onHqStationNear: (station: string | null) => void;
  onMissionEnd: (victory: boolean, snapshot: MissionHudSnapshot) => void;
  onBossDamageNetwork?: (armorDmg: number, hpDmg: number, skullDmg: number, phase: MissionPhase) => void;
  onPuzzleNetwork?: (nodeId: string, activated: boolean, charge: number, phase: MissionPhase) => void;
  onPlayerSyncNetwork?: (state: Partial<RemotePlayerState>) => void;
  // P2P WebRTC & Multi-Crew Callbacks
  onPeerStateFrame?: (state: {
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
  }) => void;
  onHostWorldBroadcast?: (simTimeSeconds: number, titanActionTimer: number, titanShaking: boolean) => void;
  onHostEnemiesBroadcast?: (simTimeSeconds: number, enemies: NetworkEnemy[]) => void;
  onHostBossSync?: (params: {
    bossHp: number;
    bossArmor: number;
    skullArmor: number;
    phase: MissionPhase;
    titanShaking: boolean;
    titanAttackWarning: string | null;
    bossStunTimer: number;
    bossMarkedTimer: number;
    destroyedBuildingsMask: number;
  }) => void;
  onHostVehicleHit?: (vehicleEntityId: string, newHp: number, hitImpulse: number) => void;
  onWeaponFireNetwork?: (payload: Omit<Extract<ReliableP2PMessage, { type: 'weapon:fire' }>, 'type' | 'epoch' | 'shooterId'>) => void;
  onShellLoadedNetwork?: (vehicleEntityId: string, delta: number) => void;
  onMinigunReloadedNetwork?: (vehicleEntityId: string, slot: MinigunSlotKey, ammo: number) => void;
  onVehicleRepairNetwork?: (vehicleEntityId: string, healAmount: number) => void;
  onVehicleGrappleNetwork?: (vehicleEntityId: string, x: number, y: number, z: number, yaw: number, climbAlt: number, climbAng: number) => void;
  onVehicleSpecialNetwork?: (vehicleEntityId: string, vehicleId: VehicleId) => void;
  onEnemyDamageNetwork?: (enemyId: number, damage: number) => void;
  onSeatClaimNetwork?: (vehicleEntityId: string, seatIndex: number) => void;
  onVehicleExitNetwork?: () => void;
  onVehicleBoardNetwork?: (vehicleEntityId: string) => void;
  onRescuePlayerNetwork?: (targetId: string) => void;
}

const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _mat = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _euler = new THREE.Euler();
const _color = new THREE.Color();

export class ColossalEngine {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private textures: ProceduralTextureSet;
  private isSoftwareGl: boolean;
  private callbacks: EngineCallbacks;

  private mode: EngineMode = 'title';
  private graphicsQuality: GraphicsQuality = 'performance';
  private adaptiveScale = 1;
  private frameAvgMs = 16.6;
  private slowFrameStreak = 0;
  private forceRenderOnce = true;
  private paused = false;
  private disposed = false;
  private frameId = 0;
  private lastTime = performance.now();
  private hudThrottle = 0;
  private syncThrottle = 0;

  // Lighting
  private hemiLight: THREE.HemisphereLight;
  private keyLight: THREE.DirectionalLight;

  // Scene groups
  private worldGroup = new THREE.Group();
  private hqGroup = new THREE.Group();
  private cranialGroup = new THREE.Group();
  private customizeGroup = new THREE.Group();

  // Actors & first-person viewmodels
  private titanRig: TitanRig | null = null;
  private playerVehicleGroup: THREE.Group | null = null;
  private playerOperativeGroup: THREE.Group;
  private vehicleInteriorRig: VehicleInteriorRig | null = null;
  private fpRifleRig: FirstPersonRifleRig;
  private fpRifleGroup: THREE.Group;
  private weaponRecoil = 0;
  private cannonFlashIntensity = 0;
  private minigunFlashIntensity = 0;
  private animSteer = 0;
  private animThrottle = 0;
  private animSpeedRatio = 0;
  private prevTurretYaw = 0;
  private prevGunPitch = 0;
  private repairFlashTimer = 0;
  private parkedVehiclePos = new THREE.Vector3(0, 0, 440);
  private hqShowcaseVehicle: THREE.Group | null = null;
  private hqShowcaseOperative: THREE.Group | null = null;
  private customizeOperativeMesh: THREE.Group | null = null;
  private customizeYaw = 0.22;
  private customizeCloseUp = false;
  private characterAppearance: CharacterAppearance;
  private remoteMeshes = new Map<string, THREE.Group>();
  private remotePlayerMeta = new Map<
    string,
    {
      onFoot: boolean;
      vehicleId: VehicleId;
      skinColor: string;
      targetX: number;
      targetY: number;
      targetZ: number;
      targetYaw: number;
    }
  >();
  private remoteVehicleMeshes = new Map<
    string,
    {
      mesh: THREE.Group;
      vehicleId: VehicleId;
      targetX: number;
      targetY: number;
      targetZ: number;
      targetYaw: number;
      targetPitch: number;
    }
  >();

  // P2P Multiplayer & Multi-Crew state
  private netRole: NetRole = 'solo';
  private localPeerId = '';
  private localVehicleEntityId: string | null = null;
  private networkRoom: NetworkRoomState | null = null;
  private netMigrating = false;
  private hostWorldBroadcastThrottle = 0;
  private hostEnemyBroadcastThrottle = 0;
  private destroyedBuildingsMask = 0;
  private sharedCrewTargetPos = new THREE.Vector3();
  private sharedCrewTargetYaw = 0;
  private sharedCrewTargetPitch = 0;
  private hasSharedCrewTarget = false;

  // Pooled effects & instanced environment
  private particleCount = 160;
  private particles: ParticleSlot[] = [];
  private particleMesh: THREE.InstancedMesh;
  private projectileCount = 40;
  private projectiles: ProjectileEntity[] = [];
  private projectileMesh: THREE.InstancedMesh;
  private buildingInst: THREE.InstancedMesh | null = null;
  private cloudInst: THREE.InstancedMesh | null = null;
  private buildings: BuildingEntity[] = [];
  private enemies: EnemyEntity[] = [];
  private nextEnemyId = 1;
  private puzzleNodeMeshes = new Map<string, THREE.Mesh>();
  private brainCoreMesh: THREE.Mesh | null = null;

  // Input state
  private keys = new Set<string>();
  private justPressed = new Set<string>();
  private mouseDown = false;
  private rightMouseDown = false;
  private freelookToggle = false;
  private yaw = 0;
  private pitch = 0.14;
  private vehicleYaw = 0;
  private turretYaw = 0;
  private gunPitch = 0.62;
  private headYaw = 0;
  private headPitch = 0.18;
  private pointerLocked = false;

  // Player & Mission state
  private selectedBossId: BossId = 'devourer';
  private selectedVehicleId: VehicleId = 'titan_breaker';
  private progression: ProgressionData;
  private squadCount = 1;
  private playerPos = new THREE.Vector3(0, 0, 175);
  private playerVel = new THREE.Vector3();
  private hqPos = new THREE.Vector3(0, 0, 26);

  private phase: MissionPhase = 'ground_assault';
  private bossHp = 10000;
  private bossMaxHp = 10000;
  private bossArmor = 3600;
  private bossMaxArmor = 3600;
  private skullArmor = 1600;
  private skullMaxArmor = 1600;
  private bossStunTimer = 0;
  private bossMarkedTimer = 0;
  private titanStepTimer = 0;
  private titanActionTimer = 6;
  private titanShaking = false;
  private titanShakeTimer = 0;
  private titanAttackWarning: string | null = null;
  private collapseTimer = 0;

  private playerHp = 100;
  private playerMaxHp = 100;
  private stamina = 100;
  private grip = 100;
  private downed = false;
  private fallingWarning = false;
  private inVehicle = true;
  private vehicleHp = 520;
  private vehicleMaxHp = 520;
  private ammo = 18;
  private maxAmmo = 18;
  private activeMinigunSlot: LoaderMinigunSlot = 'left';
  private maxMinigunAmmo = 120;
  private minigunAmmoMap: LoaderMinigunAmmoMap = createLoaderMinigunAmmoMap(120);
  private minigunSpin = 0;
  private reloading = false;
  private reloadTimer = 0;
  private loaderTurnedAround = false;
  private loaderTurnBlend = 0;
  private loaderStation: LoaderStationState = createLoaderStationState();
  private minigunReloadActive = false;
  private minigunReload: MinigunReloadState = createMinigunReloadState();
  private mgLeftMouseDown = false;
  private mgDraggingBolt = false;
  private mgDraggingCrank = false;
  private mgPrevCrankAngle = 0;
  private loaderEyeCurrent = new THREE.Vector3(-1.45, 2.56, 1.30);
  private loaderReloadEye = new THREE.Vector3();
  private loaderPointerRaycaster = new THREE.Raycaster();
  private loaderPointerNdc = new THREE.Vector2();
  private lastMouseX = 0;
  private lastMouseY = 0;
  private hasLastMouse = false;
  private fireCooldown = 0;
  private minigunCooldown = 0;
  private specialCooldown = 0;
  private activeRoleIndex = 0;

  // Climbing & grapple state
  private vehicleGrappled = false;
  private climbPitch = 0;
  private onTitanSurface = false;
  private climbAltitude = 0;
  private climbAngle = 0;
  private grapplePullProgress = 1;
  private grappleStartPos = new THREE.Vector3();
  private titanSurfacePos = new THREE.Vector3();
  private titanSurfaceRaycaster = new THREE.Raycaster();
  private titanRayOrigin = new THREE.Vector3();
  private titanRayDir = new THREE.Vector3();
  private titanWorldNormal = new THREE.Vector3();
  private titanNormalMatrix = new THREE.Matrix3();
  private rescueTimer = 0;
  private enemySpawnWaveTimer = 3.0;

  // Stats
  private enemiesKilled = 0;
  private damageDealt = 0;
  private elapsedSeconds = 0;
  private score = 0;
  private outcome: 'none' | 'victory' | 'defeat' = 'none';
  private hitstop = 0;
  private trauma = 0;

  private puzzle: PuzzleState | null = null;
  private aiFireTimer = 0;

  // HQ stations
  private readonly hqStations = [
    { id: 'garage', label: 'Vehicle Garage [E]', x: -16, z: -4 },
    { id: 'missions', label: 'Titan Command Screen [E]', x: 0, z: -18 },
    { id: 'upgrades', label: 'Ordnance & Upgrade Bay [E]', x: 16, z: -4 },
    { id: 'cosmetics', label: 'Armory & Skins [E]', x: -16, z: 12 },
    { id: 'trophies', label: 'Trophy Hall [E]', x: 16, z: 12 },
    { id: 'lobby', label: 'Multiplayer Squad Console [E]', x: 0, z: 4 },
  ];

  constructor(
    container: HTMLElement,
    progression: ProgressionData,
    callbacks: EngineCallbacks,
    initialBossId: BossId = 'devourer'
  ) {
    this.container = container;
    this.progression = progression;
    this.characterAppearance = normalizeCharacterAppearance(progression.characterAppearance);
    this.callbacks = callbacks;
    this.selectedBossId = initialBossId;

    this.isSoftwareGl = (() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.9;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(
      64,
      (container.clientWidth || window.innerWidth) / (container.clientHeight || window.innerHeight),
      0.12,
      12000
    );

    const maxAniso = Math.min(this.renderer.capabilities.getMaxAnisotropy(), 4);
    this.textures = createProceduralTextures(maxAniso);

    // Oppressive overcast horror lighting instead of bright sunny daylight
    this.hemiLight = new THREE.HemisphereLight(0x52454a, 0x090708, 0.52);
    this.keyLight = new THREE.DirectionalLight(0xc2b2a3, 1.38);
    this.keyLight.position.set(320, 680, 380);
    if (!this.isSoftwareGl) {
      this.keyLight.shadow.mapSize.set(512, 512);
      this.keyLight.shadow.camera.near = 20;
      this.keyLight.shadow.camera.far = 1600;
      const d = 360;
      this.keyLight.shadow.camera.left = -d;
      this.keyLight.shadow.camera.right = d;
      this.keyLight.shadow.camera.top = d;
      this.keyLight.shadow.camera.bottom = -d;
      this.keyLight.shadow.bias = -0.0005;
    }
    this.applyGraphicsSettings();

    this.scene.add(this.hemiLight, this.keyLight, this.camera);
    this.scene.add(this.worldGroup, this.hqGroup, this.cranialGroup, this.customizeGroup);
    this.customizeGroup.visible = false;

    // Build customized 3D operative mesh & skin-matched first-person weapon rig
    this.playerOperativeGroup = buildCustomizedOperativeMesh(this.characterAppearance, '#b91c1c');
    this.playerOperativeGroup.visible = false;
    this.scene.add(this.playerOperativeGroup);

    this.fpRifleRig = buildArticulatedFirstPersonRifle('#b91c1c', this.characterAppearance.skinColor);
    this.fpRifleGroup = this.fpRifleRig.root;
    this.fpRifleGroup.visible = false;
    this.camera.add(this.fpRifleGroup);

    // Build pooled particle system
    const pGeo = new THREE.DodecahedronGeometry(0.6, 0);
    const pMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.particleMesh = new THREE.InstancedMesh(pGeo, pMat, this.particleCount);
    this.particleMesh.frustumCulled = false;
    for (let i = 0; i < this.particleCount; i++) {
      this.particles.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        life: 0,
        maxLife: 1,
        size: 1,
        color: new THREE.Color(0xffffff),
      });
      _mat.makeScale(0, 0, 0);
      this.particleMesh.setMatrixAt(i, _mat);
      this.particleMesh.setColorAt(i, this.particles[i].color);
    }
    this.scene.add(this.particleMesh);

    // Build pooled instanced projectiles (single draw call)
    const projGeo = new THREE.SphereGeometry(0.9, 8, 6);
    const projMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.projectileMesh = new THREE.InstancedMesh(projGeo, projMat, this.projectileCount);
    this.projectileMesh.frustumCulled = false;
    for (let i = 0; i < this.projectileCount; i++) {
      const c = new THREE.Color(0xf59e0b);
      this.projectiles.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        life: 0,
        color: c,
        scale: 1,
        isPlayer: true,
        isSpecial: false,
        damage: 55,
        splashRadius: 0,
      });
      _mat.makeScale(0, 0, 0);
      this.projectileMesh.setMatrixAt(i, _mat);
      this.projectileMesh.setColorAt(i, c);
    }
    this.scene.add(this.projectileMesh);

    this.buildHqScene();
    this.buildCustomizeStage();
    this.setupTitleVista();

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.bindEvents();
    this.lastTime = performance.now();
    this.scheduleNextFrame();
  }

  private buildOperativeMesh(accentColor: string): THREE.Group {
    const g = new THREE.Group();
    const armorMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.55, metalness: 0.4 });
    const visorMat = new THREE.MeshStandardMaterial({ color: accentColor, emissive: accentColor, emissiveIntensity: 0.9 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.3, 0.55), armorMat);
    body.position.y = 1.25;
    const legs = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.85, 0.5), armorMat);
    legs.position.y = 0.42;
    const helmet = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.55, 0.6), armorMat);
    helmet.position.y = 2.15;
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.18, 0.15), visorMat);
    visor.position.set(0, 2.18, 0.28);
    const rifle = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.22, 1.2), visorMat);
    rifle.position.set(0.55, 1.35, 0.45);
    g.add(legs, body, helmet, visor, rifle);
    return g;
  }

  private bindEvents() {
    window.addEventListener('resize', this.onResize);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    document.addEventListener('visibilitychange', this.onBlur);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
    this.renderer.domElement.addEventListener('mousedown', this.onMouseDown);
    this.renderer.domElement.addEventListener('contextmenu', this.onContextMenu);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('mousemove', this.onMouseMove);
    this.renderer.domElement.addEventListener('webglcontextlost', (e) => e.preventDefault());
  }

  private onContextMenu = (e: MouseEvent) => {
    e.preventDefault();
  };

  private onResize = () => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.applyGraphicsSettings();
    this.renderer.setSize(w, h);
    this.forceRenderOnce = true;
  };

  private onKeyDown = (e: KeyboardEvent) => {
    const code = e.code;
    if ((code === 'Tab' || code === 'Space') && this.mode === 'mission') {
      e.preventDefault();
    }
    if (!this.keys.has(code)) {
      this.justPressed.add(code);
    }
    this.keys.add(code);

    // Instant pickup: holding [Space] while holding the minigun chamber open with Left Click picks up the ammo box
    if (
      code === 'Space' &&
      this.mode === 'mission' &&
      this.inVehicle &&
      this.getActiveSeat()?.kind === 'loader' &&
      this.minigunReloadActive &&
      this.mgLeftMouseDown &&
      this.minigunReload.stage === 'chamber_held'
    ) {
      this.minigunReload = grabMinigunAmmoBox(this.minigunReload);
      this.forceRenderOnce = true;
    }
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);

    // Releasing [Space] while carrying the ammo box either seats it into the open chamber or drops it back to the rack
    if (
      e.code === 'Space' &&
      this.mode === 'mission' &&
      this.inVehicle &&
      this.getActiveSeat()?.kind === 'loader' &&
      this.minigunReloadActive &&
      this.minigunReload.stage === 'aim_ammo'
    ) {
      const rel = releaseMinigunAmmoBox(this.minigunReload);
      this.minigunReload = rel.state;
      if (rel.justDroppedAmmo || rel.clankedRim) {
        soundEngine.playImpact(false);
      }
      if (rel.justDroppedAmmo && this.mgLeftMouseDown) {
        this.mgDraggingCrank = true;
        const hub = this.getMinigunCrankScreenCenter();
        this.mgPrevCrankAngle = Math.atan2(this.lastMouseY - hub.y, this.lastMouseX - hub.x);
      }
      this.forceRenderOnce = true;
    }
  };

  private onBlur = () => {
    this.keys.clear();
    this.justPressed.clear();
    this.mouseDown = false;
    this.rightMouseDown = false;
    this.mgLeftMouseDown = false;
    this.mgDraggingBolt = false;
    this.mgDraggingCrank = false;
    if (this.loaderStation.dispenseButtonHeld) {
      this.loaderStation = setLoaderDispenseButtonHeld(this.loaderStation, false).state;
    }
  };

  private onPointerLockChange = () => {
    this.pointerLocked = document.pointerLockElement === this.renderer.domElement;
  };

  private completeRearShellLoad() {
    this.reloading = false;
    this.reloadTimer = 0;
    // Main Cannon shell breech refills ONLY the Main Cannon ammo (miniguns use their own mechanical crank reload!)
    this.ammo = Math.min(this.maxAmmo, this.ammo + 6);
    this.trauma = Math.min(1, this.trauma + 0.14);
    soundEngine.playPuzzleChime(false);
    this.forceRenderOnce = true;
    if (this.netRole !== 'solo' && this.localVehicleEntityId) {
      this.callbacks.onShellLoadedNetwork?.(this.localVehicleEntityId, 6);
    }
  }

  private completeActiveMinigunReload() {
    this.minigunAmmoMap[this.activeMinigunSlot] = this.maxMinigunAmmo;
    this.mgLeftMouseDown = false;
    this.mgDraggingBolt = false;
    this.mgDraggingCrank = false;
    this.trauma = Math.min(1, this.trauma + 0.12);
    soundEngine.playPuzzleChime(false);
    this.forceRenderOnce = true;
    if (this.netRole !== 'solo' && this.localVehicleEntityId) {
      this.callbacks.onMinigunReloadedNetwork?.(
        this.localVehicleEntityId,
        this.activeMinigunSlot,
        this.maxMinigunAmmo
      );
    }
  }

  private isChamberHoldInputActive(): boolean {
    return this.mgLeftMouseDown;
  }

  private getMinigunCrankScreenCenter(): { x: number; y: number } {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (!this.vehicleInteriorRig) {
      return { x: rect.left + rect.width * 0.72, y: rect.top + rect.height * 0.56 };
    }
    this.camera.updateMatrixWorld();
    this.vehicleInteriorRig.root.updateMatrixWorld(true);
    this.vehicleInteriorRig.loaderMiniguns[this.activeMinigunSlot].crankHub.getWorldPosition(_v1);
    _v1.project(this.camera);
    return {
      x: rect.left + (_v1.x * 0.5 + 0.5) * rect.width,
      y: rect.top + (-_v1.y * 0.5 + 0.5) * rect.height,
    };
  }

  private exitLoaderLoadingStation(resetStation = false) {
    this.loaderTurnedAround = false;
    this.minigunReloadActive = false;
    this.mgLeftMouseDown = false;
    this.mgDraggingBolt = false;
    this.mgDraggingCrank = false;
    if (this.loaderStation.dispenseButtonHeld) {
      this.loaderStation = setLoaderDispenseButtonHeld(this.loaderStation, false).state;
    }
    if (resetStation) {
      this.loaderTurnBlend = 0;
      this.loaderStation = createLoaderStationState();
      this.minigunReload = createMinigunReloadState();
    } else {
      if (this.loaderStation.stage === 'aiming_shell') {
        this.loaderStation = {
          ...this.loaderStation,
          stage: 'shell_ready',
          shellX: LOADER_TRAY_X,
          shellY: LOADER_TRAY_Y,
          aligned: false,
          insertDepth: 0,
        };
      }
      if (this.minigunReload.stage !== 'complete') {
        this.minigunReload = createMinigunReloadState();
      }
    }
    this.forceRenderOnce = true;
  }

  private toggleLoaderCannonStation() {
    if (!this.inVehicle || this.getActiveSeat()?.kind !== 'loader') return;
    if (this.loaderTurnedAround) {
      this.exitLoaderLoadingStation(false);
    } else {
      this.minigunReloadActive = false;
      this.mgLeftMouseDown = false;
      this.mgDraggingBolt = false;
      this.mgDraggingCrank = false;
      this.loaderTurnedAround = true;
      this.mouseDown = false;
      this.reloading = false;
      if (this.loaderStation.stage === 'shell_locked') {
        this.loaderStation = createLoaderStationState();
      }
      document.exitPointerLock?.();
      this.forceRenderOnce = true;
    }
  }

  private toggleLoaderMinigunReload() {
    if (!this.inVehicle || this.getActiveSeat()?.kind !== 'loader') return;
    if (this.loaderTurnedAround) {
      // Pressing [R] while turned around returns cleanly to the active minigun
      this.exitLoaderLoadingStation(false);
      return;
    }
    if (this.minigunReloadActive) {
      this.minigunReloadActive = false;
      this.mgLeftMouseDown = false;
      this.mgDraggingBolt = false;
      this.mgDraggingCrank = false;
      this.minigunReload = createMinigunReloadState();
      this.forceRenderOnce = true;
    } else {
      this.minigunReloadActive = true;
      this.mgLeftMouseDown = false;
      this.mgDraggingBolt = false;
      this.mgDraggingCrank = false;
      this.mouseDown = false;
      this.minigunReload = createMinigunReloadState();
      document.exitPointerLock?.();
      this.forceRenderOnce = true;
    }
  }

  private switchLoaderMinigun(dir: -1 | 1) {
    if (!this.inVehicle || this.getActiveSeat()?.kind !== 'loader') return;
    if (this.loaderTurnedAround || this.minigunReloadActive) return;
    this.activeMinigunSlot = cycleLoaderMinigunSlot(this.activeMinigunSlot, dir);
    const mount = this.vehicleInteriorRig?.loaderMiniguns[this.activeMinigunSlot];
    if (mount) {
      this.headYaw = mount.defaultYaw;
      this.headPitch = 0.06;
    }
    soundEngine.playImpact(false);
    this.forceRenderOnce = true;
  }

  private onMouseDown = (e: MouseEvent) => {
    this.lastMouseX = e.clientX;
    this.lastMouseY = e.clientY;
    this.hasLastMouse = true;

    const isLoaderActive =
      this.mode === 'mission' &&
      !this.paused &&
      this.outcome === 'none' &&
      this.inVehicle &&
      this.getActiveSeat()?.kind === 'loader' &&
      Boolean(this.vehicleInteriorRig);

    if (e.button === 0) {
      // A. Loader Turned Around at Rear Main Cannon Breech: HOLD red dispense button -> drag & aim 180mm shell into hole
      if (isLoaderActive && this.loaderTurnedAround && this.vehicleInteriorRig) {
        const rect = this.renderer.domElement.getBoundingClientRect();
        const normX = (e.clientX - rect.left) / Math.max(1, rect.width);
        const normY = (e.clientY - rect.top) / Math.max(1, rect.height);
        this.loaderPointerNdc.set(normX * 2 - 1, -(normY * 2 - 1));
        this.camera.updateMatrixWorld();
        this.vehicleInteriorRig.root.updateMatrixWorld(true);
        this.loaderPointerRaycaster.setFromCamera(this.loaderPointerNdc, this.camera);

        const crew = this.vehicleInteriorRig.crewArms;
        // 1. Check HOLD-TO-DISPENSE RED BUTTON (3D raycast + generous upper-left fallback)
        const btnHits = this.loaderPointerRaycaster.intersectObject(crew.stationDispenseHit, false);
        if (
          (this.loaderStation.stage === 'await_button' ||
            this.loaderStation.stage === 'dispensing' ||
            this.loaderStation.stage === 'shell_locked') &&
          (btnHits.length > 0 || (normX >= 0.12 && normX <= 0.45 && normY >= 0.20 && normY <= 0.55))
        ) {
          const holdRes = setLoaderDispenseButtonHeld(this.loaderStation, true);
          this.loaderStation = holdRes.state;
          soundEngine.playImpact(false);
          this.forceRenderOnce = true;
          return;
        }

        // 2. Check DISPENSED SHELL grab for 2D aiming into the breech hole
        if (this.loaderStation.stage === 'shell_ready') {
          const shellHits = this.loaderPointerRaycaster.intersectObject(crew.stationShellHit, false);
          if (shellHits.length > 0 || (normX >= 0.10 && normX <= 0.48 && normY >= 0.48 && normY <= 0.92)) {
            this.loaderStation = {
              ...this.loaderStation,
              stage: 'aiming_shell',
              shellX: LOADER_TRAY_X,
              shellY: LOADER_TRAY_Y,
              aligned: false,
              insertDepth: 0,
            };
            this.forceRenderOnce = true;
            return;
          }
        }
        return;
      }

      // B. In-Situ Minigun Reload: Hold LEFT CLICK to cock & hold chamber open -> Hold [SPACE] & move mouse to carry ammo box -> Crank 3 turns
      if (isLoaderActive && this.minigunReloadActive && this.vehicleInteriorRig) {
        this.mgLeftMouseDown = true;
        const mg = this.minigunReload;

        // Step 1: Hold Left Click & drag right to pull the charging bolt back and hold the chamber open
        if (mg.stage === 'cock_chamber') {
          this.mgDraggingBolt = true;
          soundEngine.playImpact(false);
          this.forceRenderOnce = true;
          return;
        }

        // Step 3: Hold Left Click & circle around the side brass crank 3 full turns
        if (mg.stage === 'crank_feed') {
          this.mgDraggingCrank = true;
          const hub = this.getMinigunCrankScreenCenter();
          this.mgPrevCrankAngle = Math.atan2(e.clientY - hub.y, e.clientX - hub.x);
          this.forceRenderOnce = true;
          return;
        }

        return;
      }

      this.mouseDown = true;
      if (this.mode === 'mission' && !this.paused && this.outcome === 'none' && !this.isSoftwareGl) {
        try {
          this.renderer.domElement.requestPointerLock?.();
        } catch {
          // Pointer lock optional
        }
      }
    } else if (e.button === 2) {
      this.rightMouseDown = true;
    }
  };

  private onMouseUp = (e: MouseEvent) => {
    if (e.button === 0) {
      this.mouseDown = false;

      // Release Hold-to-Dispense button on Rear Cannon Breech Station
      if (this.loaderTurnedAround && this.loaderStation.dispenseButtonHeld) {
        const relRes = setLoaderDispenseButtonHeld(this.loaderStation, false);
        this.loaderStation = relRes.state;
        if (relRes.aborted) {
          // Released early before shell finished dispensing -> mechanical retract clank!
          soundEngine.playImpact(false);
        }
        this.forceRenderOnce = true;
      }

      if (this.loaderTurnedAround && this.loaderStation.stage === 'aiming_shell') {
        if (this.loaderStation.aligned && this.loaderStation.insertDepth >= 0.42) {
          this.loaderStation = {
            ...this.loaderStation,
            stage: 'shell_locked',
            shellX: LOADER_HOLE_X,
            shellY: LOADER_HOLE_Y,
            aligned: true,
            insertDepth: 1,
            lockTimer: 0.72,
          };
          this.completeRearShellLoad();
        } else {
          // Released misaligned -> clank off armored rim and drop back to tray
          this.loaderStation = {
            ...this.loaderStation,
            stage: 'shell_ready',
            shellX: LOADER_TRAY_X,
            shellY: LOADER_TRAY_Y,
            aligned: false,
            insertDepth: 0,
            rimClankTimer: 0.36,
          };
          soundEngine.playImpact(false);
          this.forceRenderOnce = true;
        }
      }

      // In-Situ Minigun Reload mouse-up handling: releasing Left Click releases the spring-loaded chamber!
      if (this.minigunReloadActive) {
        this.mgLeftMouseDown = false;
        this.mgDraggingBolt = false;
        this.mgDraggingCrank = false;
        if (this.minigunReload.stage === 'chamber_held' || this.minigunReload.stage === 'aim_ammo') {
          const slamRes = setMinigunChamberHeld(this.minigunReload, false);
          this.minigunReload = slamRes.state;
          if (slamRes.slammedShut) {
            soundEngine.playImpact(false);
          }
        }
        this.forceRenderOnce = true;
      }
    } else if (e.button === 2) {
      this.rightMouseDown = false;
    } else {
      this.mouseDown = false;
      this.rightMouseDown = false;
      this.mgLeftMouseDown = false;
      this.mgDraggingBolt = false;
      this.mgDraggingCrank = false;
    }
  };

  private onMouseMove = (e: MouseEvent) => {
    const dx = this.pointerLocked
      ? e.movementX
      : e.movementX !== 0
        ? e.movementX
        : this.hasLastMouse
          ? e.clientX - this.lastMouseX
          : 0;
    const dy = this.pointerLocked
      ? e.movementY
      : e.movementY !== 0
        ? e.movementY
        : this.hasLastMouse
          ? e.clientY - this.lastMouseY
          : 0;
    this.lastMouseX = e.clientX;
    this.lastMouseY = e.clientY;
    this.hasLastMouse = true;

    if (this.paused || this.mode === 'title') return;
    if (this.mode === 'customize') {
      if (this.mouseDown || this.rightMouseDown) {
        this.customizeYaw += dx * 0.009;
        this.forceRenderOnce = true;
      }
      return;
    }

    // Loader Turned Around at Rear Cannon Breech: mouse drags & aims the 180mm shell in 2D toward the breech hole
    if (this.mode === 'mission' && this.inVehicle && this.getActiveSeat()?.kind === 'loader' && this.loaderTurnedAround) {
      if (this.loaderStation.stage === 'aiming_shell') {
        this.loaderStation = dragLoaderStationShell(this.loaderStation, dx, dy, window.innerHeight);
        this.forceRenderOnce = true;
      }
      return;
    }

    // In-Situ Minigun Mechanical Reload: Left-Click pulls & holds bolt open -> Hold [Space] + move mouse carries ammo box -> Left-Click cranks 3 turns
    if (this.mode === 'mission' && this.inVehicle && this.getActiveSeat()?.kind === 'loader' && this.minigunReloadActive) {
      if (this.mgDraggingBolt && this.minigunReload.stage === 'cock_chamber') {
        const res = dragMinigunBolt(this.minigunReload, dx, window.innerWidth);
        this.minigunReload = res.state;
        if (res.justCocked) {
          soundEngine.playImpact(false);
          this.mgDraggingBolt = false;
          if (this.keys.has('Space')) {
            this.minigunReload = grabMinigunAmmoBox(this.minigunReload);
          }
        }
        this.forceRenderOnce = true;
      } else if (this.minigunReload.stage === 'aim_ammo') {
        this.minigunReload = dragMinigunAmmoBox(this.minigunReload, dx, dy, window.innerHeight);
        this.forceRenderOnce = true;
      } else if (this.mgDraggingCrank && this.minigunReload.stage === 'crank_feed') {
        const hub = this.getMinigunCrankScreenCenter();
        const currAngle = Math.atan2(e.clientY - hub.y, e.clientX - hub.x);
        const res = dragMinigunCrank(this.minigunReload, this.mgPrevCrankAngle, currAngle);
        this.minigunReload = res.state;
        this.mgPrevCrankAngle = currAngle;
        if (res.tickedTurn) {
          soundEngine.playImpact(false);
        }
        if (res.justCompleted) {
          this.completeActiveMinigunReload();
        }
        this.forceRenderOnce = true;
      }
      return;
    }

    if (this.pointerLocked || this.mouseDown || this.rightMouseDown) {
      if (this.mode === 'mission' && this.inVehicle) {
        const seat = this.getActiveSeat();
        const isFreelook = this.rightMouseDown || this.freelookToggle;
        if (seat?.kind === 'gunner' && !isFreelook) {
          this.turretYaw -= dx * 0.0028;
          this.gunPitch = THREE.MathUtils.clamp(this.gunPitch - dy * 0.0022, -0.35, 1.25);
        } else {
          this.headYaw -= dx * 0.0028;
          this.headPitch = THREE.MathUtils.clamp(this.headPitch - dy * 0.0022, -1.25, 1.35);
        }
      } else {
        this.yaw -= dx * 0.0028;
        this.pitch = THREE.MathUtils.clamp(this.pitch - dy * 0.0022, -0.95, 1.35);
      }
    }
  };

  public setGraphicsQuality(quality: GraphicsQuality) {
    this.graphicsQuality = quality;
    this.adaptiveScale = 1;
    this.slowFrameStreak = 0;
    this.frameAvgMs = 16.6;
    this.applyGraphicsSettings();
    this.forceRenderOnce = true;
  }

  public getGraphicsQuality(): GraphicsQuality {
    return this.graphicsQuality;
  }

  private applyGraphicsSettings() {
    if (this.isSoftwareGl) {
      this.renderer.setPixelRatio(1);
      this.renderer.shadowMap.enabled = false;
      this.keyLight.castShadow = false;
      return;
    }
    const baseCap = this.graphicsQuality === 'performance' ? 1.0 : 1.5;
    const targetDpr = Math.max(0.75, Math.min(window.devicePixelRatio, baseCap) * this.adaptiveScale);
    this.renderer.setPixelRatio(targetDpr);
    const enableShadows = this.graphicsQuality === 'balanced' && this.adaptiveScale >= 0.99;
    this.renderer.shadowMap.enabled = enableShadows;
    this.renderer.shadowMap.needsUpdate = enableShadows;
    this.keyLight.castShadow = enableShadows;
  }

  public setPaused(paused: boolean) {
    this.paused = paused;
    this.forceRenderOnce = true;
    if (paused) {
      this.keys.clear();
      this.mouseDown = false;
      document.exitPointerLock?.();
      soundEngine.stopAtmosphere();
    } else if (this.mode === 'mission') {
      soundEngine.startAtmosphere();
    }
  }

  public updateProgression(prog: ProgressionData) {
    this.progression = prog;
    if (prog.characterAppearance) {
      this.updateCharacterAppearance(prog.characterAppearance);
    }
  }

  public updateCharacterAppearance(rawAppearance: CharacterAppearance) {
    this.characterAppearance = normalizeCharacterAppearance(rawAppearance);

    // Rebuild physical 3D operative in the Customization Chamber
    if (this.customizeOperativeMesh) {
      this.customizeGroup.remove(this.customizeOperativeMesh);
      this.disposeObject3D(this.customizeOperativeMesh);
    }
    this.customizeOperativeMesh = buildCustomizedOperativeMesh(this.characterAppearance, '#b91c1c');
    this.customizeOperativeMesh.position.set(0.86, 0.24, 0);
    this.customizeOperativeMesh.rotation.y = this.customizeYaw;
    this.customizeGroup.add(this.customizeOperativeMesh);

    // Rebuild Armory showcase operative inside HQ
    if (this.hqShowcaseOperative) {
      this.hqGroup.remove(this.hqShowcaseOperative);
      this.disposeObject3D(this.hqShowcaseOperative);
    }
    this.hqShowcaseOperative = buildCustomizedOperativeMesh(this.characterAppearance, '#b91c1c');
    this.hqShowcaseOperative.position.set(-16, 0.4, 12);
    this.hqShowcaseOperative.rotation.y = Math.PI * 0.35;
    this.hqGroup.add(this.hqShowcaseOperative);

    // Rebuild physical operative model & skin-matched first-person rifle hands
    const prevOpVisible = this.playerOperativeGroup.visible;
    this.scene.remove(this.playerOperativeGroup);
    this.disposeObject3D(this.playerOperativeGroup);
    this.playerOperativeGroup = buildCustomizedOperativeMesh(this.characterAppearance, '#b91c1c');
    this.playerOperativeGroup.visible = prevOpVisible;
    this.scene.add(this.playerOperativeGroup);

    this.fpRifleRig.setSkinColor(this.characterAppearance.skinColor);
    this.vehicleInteriorRig?.crewArms.setSkinColor(this.characterAppearance.skinColor);

    this.forceRenderOnce = true;
  }

  public enterCustomize(appearance?: CharacterAppearance) {
    this.mode = 'customize';
    this.paused = false;
    this.camera.up.set(0, 1, 0);
    document.exitPointerLock?.();
    soundEngine.stopAtmosphere();

    this.worldGroup.visible = false;
    this.hqGroup.visible = false;
    this.cranialGroup.visible = false;
    this.customizeGroup.visible = true;
    this.playerOperativeGroup.visible = false;
    if (this.vehicleInteriorRig) this.vehicleInteriorRig.root.visible = false;
    this.fpRifleGroup.visible = false;
    this.clearProjectiles();

    this.scene.background = new THREE.Color('#070609');
    this.scene.fog = new THREE.FogExp2('#070609', 0.055);
    this.customizeYaw = 0.22;
    this.customizeCloseUp = false;
    this.updateCharacterAppearance(appearance ?? this.characterAppearance);
    this.forceRenderOnce = true;
  }

  public rotateCustomizePreview(deltaYaw: number) {
    this.customizeYaw += deltaYaw;
    if (this.customizeOperativeMesh) {
      this.customizeOperativeMesh.rotation.y = this.customizeYaw;
    }
    this.forceRenderOnce = true;
  }

  public setCustomizeZoom(closeUp: boolean) {
    this.customizeCloseUp = closeUp;
    this.forceRenderOnce = true;
  }

  public updateSquadCount(count: number) {
    this.squadCount = Math.max(1, Math.min(10, count));
  }

  public setNetMigrating(migrating: boolean) {
    this.netMigrating = migrating;
  }

  public syncNetworkRoom(room: NetworkRoomState | null, selfId: string, role: NetRole) {
    this.netRole = role;
    this.localPeerId = selfId;
    this.networkRoom = room;

    if (!room) {
      this.localVehicleEntityId = null;
      this.hasSharedCrewTarget = false;
      this.clearRemoteMeshes();
      return;
    }

    this.squadCount = Math.max(1, Math.min(10, room.players.length));

    // Synchronize local operative's shared vehicle & seat occupancy
    const me = room.players.find((p) => p.id === selfId);
    if (me) {
      const prevVehicleEntityId = this.localVehicleEntityId;
      const prevVehicleId = this.selectedVehicleId;
      this.localVehicleEntityId = me.vehicleEntityId;

      if (me.vehicleEntityId && !me.onFoot) {
        const veh = room.vehicles.find((v) => v.entityId === me.vehicleEntityId);
        if (veh) {
          const vehicleChanged = veh.vehicleId !== prevVehicleId || prevVehicleEntityId !== veh.entityId;
          this.selectedVehicleId = veh.vehicleId;
          this.inVehicle = true;
          this.vehicleHp = veh.hp;
          this.vehicleMaxHp = veh.maxHp;
          this.ammo = veh.ammo;
          this.maxAmmo = veh.maxAmmo;
          this.minigunAmmoMap = { ...veh.minigunAmmo };

          if (this.mode === 'mission' && vehicleChanged) {
            this.rebuildActiveVehicleInterior(veh.vehicleId);
            this.playerPos.set(veh.x, veh.y, veh.z);
            this.vehicleYaw = veh.yaw;
            this.climbPitch = veh.climbPitch;
            this.vehicleGrappled = veh.grappled;
            this.onTitanSurface = veh.onTitanSurface;
            this.climbAltitude = veh.climbAltitude;
            this.climbAngle = veh.climbAngle;
            this.sharedCrewTargetPos.set(veh.x, veh.y, veh.z);
            this.sharedCrewTargetYaw = veh.yaw;
            this.sharedCrewTargetPitch = veh.climbPitch;
            this.hasSharedCrewTarget = true;
          }

          if (me.seatIndex >= 0 && me.seatIndex !== this.activeRoleIndex) {
            this.applyLocalSeatIndex(me.seatIndex);
          }
        }
      } else if (this.mode === 'mission' && me.onFoot && this.inVehicle) {
        this.inVehicle = false;
        this.exitLoaderLoadingStation(true);
        this.camera.up.set(0, 1, 0);
        if (this.vehicleInteriorRig) this.vehicleInteriorRig.root.visible = false;
        this.playerPos.set(me.x, me.y, me.z);
        this.yaw = me.yaw;
        this.onTitanSurface = me.onTitanSurface;
        this.climbAltitude = me.climbHeight;
        this.climbAngle = me.climbAngle;
      }
    }

    // Reconcile remote squad vehicle meshes (hide the exterior of the vehicle we are currently riding inside)
    const seenVehicles = new Set<string>();
    for (const v of room.vehicles) {
      seenVehicles.add(v.entityId);
      const isLocalInteriorVehicle = this.inVehicle && this.localVehicleEntityId === v.entityId;
      let entry = this.remoteVehicleMeshes.get(v.entityId);
      if (!entry || entry.vehicleId !== v.vehicleId) {
        if (entry) {
          this.scene.remove(entry.mesh);
          this.disposeObject3D(entry.mesh);
        }
        const mesh = buildVehicleMesh(v.vehicleId, this.textures, v.skin);
        mesh.position.set(v.x, v.y, v.z);
        mesh.rotation.order = 'YXZ';
        mesh.rotation.set(v.climbPitch, v.yaw, 0);
        this.scene.add(mesh);
        entry = {
          mesh,
          vehicleId: v.vehicleId,
          targetX: v.x,
          targetY: v.y,
          targetZ: v.z,
          targetYaw: v.yaw,
          targetPitch: v.climbPitch,
        };
        this.remoteVehicleMeshes.set(v.entityId, entry);
      }
      entry.targetX = v.x;
      entry.targetY = v.y;
      entry.targetZ = v.z;
      entry.targetYaw = v.yaw;
      entry.targetPitch = v.climbPitch;
      entry.mesh.visible = this.mode === 'mission' && !isLocalInteriorVehicle && this.phase !== 'cranial_interior' && this.phase !== 'core_defense';
    }
    for (const [vid, entry] of this.remoteVehicleMeshes.entries()) {
      if (!seenVehicles.has(vid)) {
        this.scene.remove(entry.mesh);
        this.disposeObject3D(entry.mesh);
        this.remoteVehicleMeshes.delete(vid);
      }
    }

    // Reconcile remote on-foot operative meshes (seated operatives render inside their shared vehicle mesh)
    const seenPlayers = new Set<string>();
    for (const p of room.players) {
      if (p.id === selfId) continue;
      seenPlayers.add(p.id);
      const prevMeta = this.remotePlayerMeta.get(p.id);
      let mesh = this.remoteMeshes.get(p.id);
      if (!mesh || !prevMeta || prevMeta.skinColor !== p.skinColor) {
        if (mesh) {
          this.scene.remove(mesh);
          this.disposeObject3D(mesh);
        }
        mesh = buildCustomizedOperativeMesh(p.appearance, p.skinColor);
        mesh.position.set(p.x, p.y, p.z);
        this.scene.add(mesh);
        this.remoteMeshes.set(p.id, mesh);
      }
      this.remotePlayerMeta.set(p.id, {
        onFoot: p.onFoot,
        vehicleId: p.vehicleId,
        skinColor: p.skinColor,
        targetX: p.x,
        targetY: p.y,
        targetZ: p.z,
        targetYaw: p.yaw,
      });
      mesh.visible = this.mode === 'mission' && p.onFoot;
    }
    for (const [id, mesh] of this.remoteMeshes.entries()) {
      if (!seenPlayers.has(id)) {
        this.scene.remove(mesh);
        this.disposeObject3D(mesh);
        this.remoteMeshes.delete(id);
        this.remotePlayerMeta.delete(id);
      }
    }
  }

  private clearRemoteMeshes() {
    for (const mesh of this.remoteMeshes.values()) {
      this.scene.remove(mesh);
      this.disposeObject3D(mesh);
    }
    this.remoteMeshes.clear();
    this.remotePlayerMeta.clear();
    for (const entry of this.remoteVehicleMeshes.values()) {
      this.scene.remove(entry.mesh);
      this.disposeObject3D(entry.mesh);
    }
    this.remoteVehicleMeshes.clear();
  }

  private rebuildActiveVehicleInterior(vehicleId: VehicleId) {
    if (this.vehicleInteriorRig) {
      this.worldGroup.remove(this.vehicleInteriorRig.root);
      this.disposeObject3D(this.vehicleInteriorRig.root);
      this.vehicleInteriorRig = null;
    }
    const spec = getVehicleById(vehicleId);
    this.vehicleInteriorRig = buildVehicleInterior(
      vehicleId,
      this.textures,
      this.characterAppearance.skinColor
    );
    this.worldGroup.add(this.vehicleInteriorRig.root);
    this.vehicleInteriorRig.root.visible = this.inVehicle && this.phase !== 'cranial_interior' && this.phase !== 'core_defense';
    this.maxAmmo = spec.maxAmmo;
  }

  public syncRemotePlayers(players: RemotePlayerState[], selfId: string) {
    // Legacy compatibility helper for non-room callers
    const seen = new Set<string>();
    for (const p of players) {
      if (p.id === selfId) continue;
      seen.add(p.id);
      const prevMeta = this.remotePlayerMeta.get(p.id);
      let mesh = this.remoteMeshes.get(p.id);
      if (!mesh || !prevMeta || prevMeta.onFoot !== p.onFoot || prevMeta.vehicleId !== p.vehicleId) {
        if (mesh) {
          this.scene.remove(mesh);
          this.disposeObject3D(mesh);
        }
        mesh = p.onFoot ? this.buildOperativeMesh(p.skinColor) : buildVehicleMesh(p.vehicleId, this.textures, p.skinColor);
        mesh.position.set(p.x, p.y, p.z);
        this.scene.add(mesh);
        this.remoteMeshes.set(p.id, mesh);
      }
      this.remotePlayerMeta.set(p.id, {
        onFoot: p.onFoot,
        vehicleId: p.vehicleId,
        skinColor: p.skinColor,
        targetX: p.x,
        targetY: p.y,
        targetZ: p.z,
        targetYaw: p.yaw,
      });
      mesh.visible = this.mode === 'mission';
    }
    for (const [id, mesh] of this.remoteMeshes.entries()) {
      if (!seen.has(id)) {
        this.scene.remove(mesh);
        this.disposeObject3D(mesh);
        this.remoteMeshes.delete(id);
        this.remotePlayerMeta.delete(id);
      }
    }
  }

  public applyHostPeerState(room: NetworkRoomState) {
    if (this.mode !== 'mission') return;
    this.networkRoom = room;
    for (const veh of room.vehicles) {
      const isMyVehicle = this.inVehicle && this.localVehicleEntityId === veh.entityId;
      if (isMyVehicle) {
        const iAmDriver = veh.seats[0] === this.localPeerId;
        if (!iAmDriver) {
          this.sharedCrewTargetPos.set(veh.x, veh.y, veh.z);
          this.sharedCrewTargetYaw = veh.yaw;
          this.sharedCrewTargetPitch = veh.climbPitch;
          this.hasSharedCrewTarget = true;
          this.vehicleGrappled = veh.grappled;
          this.onTitanSurface = veh.onTitanSurface;
          this.climbAltitude = veh.climbAltitude;
          this.climbAngle = veh.climbAngle;
        }
        const iAmGunner = veh.seats[1] === this.localPeerId;
        if (!iAmGunner) {
          this.turretYaw = veh.turretYaw;
          this.gunPitch = veh.gunPitch;
        }
      }
      const entry = this.remoteVehicleMeshes.get(veh.entityId);
      if (entry) {
        entry.targetX = veh.x;
        entry.targetY = veh.y;
        entry.targetZ = veh.z;
        entry.targetYaw = veh.yaw;
        entry.targetPitch = veh.climbPitch;
      }
    }
    for (const p of room.players) {
      if (p.id === this.localPeerId) continue;
      const meta = this.remotePlayerMeta.get(p.id);
      const mesh = this.remoteMeshes.get(p.id);
      if (meta && mesh) {
        meta.onFoot = p.onFoot;
        meta.targetX = p.x;
        meta.targetY = p.y;
        meta.targetZ = p.z;
        meta.targetYaw = p.yaw;
        mesh.visible = this.mode === 'mission' && p.onFoot;
      }
    }
  }

  public applyHostWorldFrame(packet: HostWorldStatePacket, room: NetworkRoomState) {
    if (this.mode !== 'mission') return;
    this.networkRoom = room;
    this.titanActionTimer = packet.titanActionTimer;
    this.titanShaking = packet.titanShaking;

    for (const vs of packet.vehicles) {
      const veh = room.vehicles[vs.vehicleIdx];
      if (!veh) continue;

      const isMyVehicle = this.inVehicle && this.localVehicleEntityId === veh.entityId;
      if (isMyVehicle) {
        const iAmDriver = veh.seats[0] === this.localPeerId;
        if (!iAmDriver) {
          this.sharedCrewTargetPos.set(vs.x, vs.y, vs.z);
          this.sharedCrewTargetYaw = vs.yaw;
          this.sharedCrewTargetPitch = vs.climbPitch;
          this.hasSharedCrewTarget = true;
          this.vehicleGrappled = vs.grappled;
          this.onTitanSurface = vs.onTitanSurface;
          this.climbAltitude = vs.y;
          this.climbAngle = vs.climbAngle;
        }
        const iAmGunner = veh.seats[1] === this.localPeerId;
        if (!iAmGunner) {
          this.turretYaw = vs.turretYaw;
          this.gunPitch = vs.gunPitch;
        }
        this.vehicleHp = vs.hp;
        this.ammo = vs.ammo;
      }

      const entry = this.remoteVehicleMeshes.get(veh.entityId);
      if (entry) {
        entry.targetX = vs.x;
        entry.targetY = vs.y;
        entry.targetZ = vs.z;
        entry.targetYaw = vs.yaw;
        entry.targetPitch = vs.climbPitch;
      }
    }

    for (const ps of packet.players) {
      const p = room.players[ps.playerIdx];
      if (!p || p.id === this.localPeerId) continue;
      const meta = this.remotePlayerMeta.get(p.id);
      const mesh = this.remoteMeshes.get(p.id);
      if (meta && mesh) {
        meta.onFoot = ps.onFoot;
        meta.targetX = ps.x;
        meta.targetY = ps.y;
        meta.targetZ = ps.z;
        meta.targetYaw = ps.yaw;
        mesh.visible = this.mode === 'mission' && ps.onFoot;
      }
    }
  }

  public applyHostEnemiesFrame(packet: HostEnemiesStatePacket) {
    if (this.mode !== 'mission' || this.netRole !== 'peer') return;
    const seenIds = new Set<number>();
    const isCranial = this.phase === 'cranial_interior' || this.phase === 'core_defense';
    const scaleTarget = isCranial ? 1 : 2.6;

    for (const sample of packet.enemies) {
      seenIds.add(sample.id);
      let ent = this.enemies.find((e) => e.id === sample.id);
      if (!ent) {
        const type = indexToEnemyType(sample.typeIdx);
        const mesh = buildHorrorEnemyMesh(type);
        mesh.position.set(sample.x, sample.y, sample.z);
        mesh.scale.setScalar(scaleTarget);
        this.scene.add(mesh);
        ent = {
          id: sample.id,
          type,
          mesh,
          hp: sample.hp,
          maxHp: ENEMIES[type].hp,
          altitude: sample.y,
          angle: Math.atan2(sample.x, sample.z),
          x: sample.x,
          y: sample.y,
          z: sample.z,
          attackWindup: 0,
          stunTimer: sample.stunned ? 1 : 0,
          koTimer: sample.ko ? 0.25 : 0,
          spawnTimer: 5,
          emergeProgress: scaleTarget,
        };
        this.enemies.push(ent);
      } else {
        ent.hp = sample.hp;
        ent.x = sample.x;
        ent.y = sample.y;
        ent.z = sample.z;
        ent.stunTimer = sample.stunned ? 0.5 : 0;
        if (sample.ko && ent.koTimer <= 0) ent.koTimer = 0.35;
      }
    }

    for (let i = this.enemies.length - 1; i >= 0; i--) {
      if (!seenIds.has(this.enemies[i].id)) {
        this.scene.remove(this.enemies[i].mesh);
        this.enemies.splice(i, 1);
      }
    }
  }

  public spawnRemoteWeaponFire(msg: Extract<ReliableP2PMessage, { type: 'weapon:fire' }>) {
    if (this.mode !== 'mission') return;
    _v1.set(msg.origin[0], msg.origin[1], msg.origin[2]);
    _v2.set(msg.dir[0], msg.dir[1], msg.dir[2]).normalize();
    this.fireProjectile(
      _v1,
      _v2,
      msg.speed,
      msg.colorHex,
      true,
      Boolean(msg.isSpecial),
      msg.scale,
      msg.damage,
      msg.splashRadius
    );
    if (msg.vehicleEntityId && msg.vehicleEntityId === this.localVehicleEntityId) {
      if (msg.weaponType === 'heavy_cannon') {
        this.cannonFlashIntensity = 1;
        this.weaponRecoil = Math.max(this.weaponRecoil, 0.7);
        this.trauma = Math.min(1, this.trauma + 0.14);
        soundEngine.playWeaponFire('cannon');
      } else if (msg.weaponType === 'minigun') {
        this.minigunFlashIntensity = 1;
        this.minigunSpin = 28;
        soundEngine.playWeaponFire('rapid');
      }
    }
  }

  public applyRemoteVehicleHit(vehicleEntityId: string, hp: number, hitImpulse: number) {
    if (this.mode !== 'mission') return;
    if (this.inVehicle && this.localVehicleEntityId === vehicleEntityId) {
      this.vehicleHp = Math.max(0, hp);
      this.trauma = Math.min(1, this.trauma + Math.min(0.45, hitImpulse * 0.3));
      // Propagate authentic hull-impact shell jolts to our Loader crewmate!
      this.loaderStation = applyTankHitToLoader(
        this.loaderStation,
        hitImpulse,
        this.elapsedSeconds * 17.3 + hitImpulse * 10
      );
      this.minigunReload = applyTankHitToMinigunReload(
        this.minigunReload,
        hitImpulse,
        this.elapsedSeconds * 19.7 + hitImpulse * 10
      );
      soundEngine.playImpact(hitImpulse > 0.6);
    }
  }

  public applyRemoteVehicleSpecial(vehicleEntityId: string, vehicleId: VehicleId) {
    if (this.mode !== 'mission') return;
    if (vehicleId === 'volt_striker') {
      this.bossStunTimer = 4.0;
      this.titanShaking = false;
      for (const e of this.enemies) e.stunTimer = 4.5;
      soundEngine.playWeaponFire('electric');
    } else if (vehicleId === 'viper') {
      this.bossMarkedTimer = 10;
    } else if (vehicleId === 'medicarrier' && vehicleEntityId === this.localVehicleEntityId) {
      this.vehicleHp = Math.min(this.vehicleMaxHp, this.vehicleHp + 160);
      this.playerHp = this.playerMaxHp;
      soundEngine.playPuzzleChime(true);
    }
  }

  public applyRemoteEnemyDamage(enemyId: number, damage: number) {
    if (this.netRole !== 'host' || this.mode !== 'mission') return;
    const target = this.enemies.find((e) => e.id === enemyId);
    if (!target || target.koTimer > 0) return;
    target.hp -= damage;
    if (target.hp <= 0) {
      target.koTimer = 0.35;
      this.enemiesKilled++;
    }
  }

  public applyPlayerRescued(targetId: string) {
    if (targetId === this.localPeerId) {
      this.downed = false;
      this.fallingWarning = false;
      this.playerHp = Math.max(45, this.playerHp);
      soundEngine.playPuzzleChime(true);
    }
  }

  public applyNetworkBossSyncFull(msg: Extract<ReliableP2PMessage, { type: 'boss:sync' }>) {
    if (this.mode !== 'mission') return;
    this.bossHp = Math.min(this.bossHp, msg.bossHp);
    this.bossArmor = Math.min(this.bossArmor, msg.bossArmor);
    this.skullArmor = Math.min(this.skullArmor, msg.skullArmor);
    this.titanShaking = msg.titanShaking;
    this.titanAttackWarning = msg.titanAttackWarning;
    this.bossStunTimer = Math.max(this.bossStunTimer, msg.bossStunTimer);
    this.bossMarkedTimer = Math.max(this.bossMarkedTimer, msg.bossMarkedTimer);
    this.destroyedBuildingsMask = msg.destroyedBuildingsMask;
    for (let i = 0; i < Math.min(30, this.buildings.length); i++) {
      if ((msg.destroyedBuildingsMask & (1 << i)) !== 0) {
        this.buildings[i].destroyed = true;
      }
    }
    if (msg.phase === 'cranial_interior' && this.phase !== 'cranial_interior' && this.phase !== 'core_defense') {
      this.enterCranialInterior();
    } else if (msg.phase === 'titan_collapse' && this.phase !== 'titan_collapse') {
      this.triggerTitanCollapse();
    }
  }

  public applyNetworkBossSync(bossHp: number, bossArmor: number, skullArmor: number, phase: MissionPhase) {
    if (this.mode !== 'mission') return;
    this.bossHp = Math.min(this.bossHp, bossHp);
    this.bossArmor = Math.min(this.bossArmor, bossArmor);
    this.skullArmor = Math.min(this.skullArmor, skullArmor);
    if (phase === 'cranial_interior' && this.phase !== 'cranial_interior') {
      this.enterCranialInterior();
    }
  }

  public applyNetworkPuzzleSync(nodesActivated: Record<string, boolean>, charge: number, phase?: MissionPhase) {
    if (!this.puzzle) return;
    for (const node of this.puzzle.nodes) {
      if (nodesActivated[node.id]) {
        node.activated = true;
        node.progress = 1;
        const mesh = this.puzzleNodeMeshes.get(node.id);
        if (mesh) {
          const mat = mesh.material as THREE.MeshLambertMaterial;
          mat.color.setHex(0x10b981);
          mat.emissive.setHex(0x059669);
        }
      }
    }
    this.puzzle.chargeProgress = Math.max(this.puzzle.chargeProgress, charge);
    if (phase === 'core_defense' && this.phase === 'cranial_interior') {
      this.phase = 'core_defense';
    }
    if (this.puzzle.chargeProgress >= 1 && !this.puzzle.completed) {
      this.puzzle.completed = true;
      this.triggerTitanCollapse();
    }
  }

  private updateRemoteEntities(dt: number) {
    const smooth = Math.min(1, dt * 12);
    for (const [id, meta] of this.remotePlayerMeta.entries()) {
      const mesh = this.remoteMeshes.get(id);
      if (!mesh || !mesh.visible) continue;
      mesh.position.x = THREE.MathUtils.lerp(mesh.position.x, meta.targetX, smooth);
      mesh.position.y = THREE.MathUtils.lerp(mesh.position.y, meta.targetY, smooth);
      mesh.position.z = THREE.MathUtils.lerp(mesh.position.z, meta.targetZ, smooth);
      const dyaw = Math.atan2(Math.sin(meta.targetYaw - mesh.rotation.y), Math.cos(meta.targetYaw - mesh.rotation.y));
      mesh.rotation.y += dyaw * smooth;
    }

    for (const entry of this.remoteVehicleMeshes.values()) {
      if (!entry.mesh.visible) continue;
      entry.mesh.position.x = THREE.MathUtils.lerp(entry.mesh.position.x, entry.targetX, smooth);
      entry.mesh.position.y = THREE.MathUtils.lerp(entry.mesh.position.y, entry.targetY, smooth);
      entry.mesh.position.z = THREE.MathUtils.lerp(entry.mesh.position.z, entry.targetZ, smooth);
      const dyaw = Math.atan2(
        Math.sin(entry.targetYaw - entry.mesh.rotation.y),
        Math.cos(entry.targetYaw - entry.mesh.rotation.y)
      );
      entry.mesh.rotation.y += dyaw * smooth;
      entry.mesh.rotation.x = THREE.MathUtils.lerp(entry.mesh.rotation.x, entry.targetPitch, smooth);
    }

    // Smooth non-driver crewmate inside a shared moving/climbing vehicle
    if (this.netRole !== 'solo' && this.inVehicle && this.hasSharedCrewTarget && this.localVehicleEntityId && this.networkRoom) {
      const veh = this.networkRoom.vehicles.find((v) => v.entityId === this.localVehicleEntityId);
      const iAmDriver = veh ? veh.seats[0] === this.localPeerId : true;
      if (!iAmDriver) {
        const crewSmooth = Math.min(1, dt * 16);
        this.playerPos.lerp(this.sharedCrewTargetPos, crewSmooth);
        const dyaw = Math.atan2(
          Math.sin(this.sharedCrewTargetYaw - this.vehicleYaw),
          Math.cos(this.sharedCrewTargetYaw - this.vehicleYaw)
        );
        this.vehicleYaw += dyaw * crewSmooth;
        this.climbPitch = THREE.MathUtils.lerp(this.climbPitch, this.sharedCrewTargetPitch, crewSmooth);
      }
    }
  }

  private getActiveSeat(): VehicleSeatSpec | null {
    if (!this.vehicleInteriorRig || this.vehicleInteriorRig.seats.length === 0) return null;
    return this.vehicleInteriorRig.seats[this.activeRoleIndex] ?? this.vehicleInteriorRig.seats[0];
  }

  private applyLocalSeatIndex(roleIdx: number) {
    const vehicle = getVehicleById(this.selectedVehicleId);
    if (roleIdx < 0 || roleIdx >= vehicle.crewRoles.length) return;
    this.activeRoleIndex = roleIdx;
    this.exitLoaderLoadingStation(true);
    this.freelookToggle = false;
    const seat = this.vehicleInteriorRig?.seats[roleIdx];
    if (seat) {
      if (seat.kind === 'loader' && this.vehicleInteriorRig) {
        const mount = this.vehicleInteriorRig.loaderMiniguns[this.activeMinigunSlot];
        this.loaderEyeCurrent.copy(mount.eyeLocal);
        this.headYaw = mount.defaultYaw;
        this.headPitch = 0.06;
      } else {
        this.headYaw = seat.defaultYawOffset;
        this.headPitch = seat.defaultPitch;
      }
    }
    this.forceRenderOnce = true;
  }

  public switchRole(roleIdx: number) {
    const vehicle = getVehicleById(this.selectedVehicleId);
    if (roleIdx < 0 || roleIdx >= vehicle.crewRoles.length) return;
    if (this.netRole !== 'solo' && this.localVehicleEntityId && this.callbacks.onSeatClaimNetwork) {
      this.callbacks.onSeatClaimNetwork(this.localVehicleEntityId, roleIdx);
      return;
    }
    this.applyLocalSeatIndex(roleIdx);
  }

  public triggerReload() {
    if (this.mode !== 'mission') return;
    // In Loader seat, [R] opens/closes the active Minigun Mechanical Reload (cock & hold -> drop ammo -> 3-turn crank)!
    // (Use [T] in Loader seat to turn around 180° to the Rear Main Cannon Breech Station.)
    if (this.inVehicle && this.getActiveSeat()?.kind === 'loader') {
      this.toggleLoaderMinigunReload();
      return;
    }
    if (this.reloading) return;
    const allMinigunsFull =
      this.minigunAmmoMap.left >= this.maxMinigunAmmo &&
      this.minigunAmmoMap.back >= this.maxMinigunAmmo &&
      this.minigunAmmoMap.right >= this.maxMinigunAmmo;
    if (this.inVehicle && this.ammo >= this.maxAmmo && allMinigunsFull) return;
    this.reloading = true;
    this.reloadTimer = 0;
  }

  public triggerRepair() {
    if (this.mode !== 'mission') return;
    this.repairFlashTimer = 1.25;
    const repairMult = 1 + (this.progression.upgrades.repairSpeed || 0) * 0.18;
    const seatBonus = this.inVehicle && this.getActiveSeat()?.kind === 'mechanic' ? 1.5 : 1.0;
    if (this.inVehicle) {
      const healAmount = 85 * repairMult * seatBonus;
      this.vehicleHp = Math.min(this.vehicleMaxHp, this.vehicleHp + healAmount);
      if (this.netRole !== 'solo' && this.localVehicleEntityId) {
        this.callbacks.onVehicleRepairNetwork?.(this.localVehicleEntityId, healAmount);
      }
    } else {
      this.playerHp = Math.min(this.playerMaxHp, this.playerHp + 35 * repairMult);
    }
    this.spawnBurst(this.playerPos, 0x10b981, 10, 8);
    soundEngine.playPuzzleChime(false);
  }

  private findNearestBoardableVehicle(): { entityId: string; name: string; openRole: string } | null {
    if (!this.networkRoom) return null;
    let best: { entityId: string; name: string; openRole: string; dist: number } | null = null;
    for (const v of this.networkRoom.vehicles) {
      const openIdx = v.seats.findIndex((s) => s === null);
      if (openIdx === -1) continue;
      const dist = Math.hypot(this.playerPos.x - v.x, this.playerPos.y - v.y, this.playerPos.z - v.z);
      if (dist <= 28 && (!best || dist < best.dist)) {
        const spec = getVehicleById(v.vehicleId);
        best = {
          entityId: v.entityId,
          name: spec.name,
          openRole: spec.crewRoles[openIdx] || `Seat ${openIdx + 1}`,
          dist,
        };
      }
    }
    return best ? { entityId: best.entityId, name: best.name, openRole: best.openRole } : null;
  }

  public toggleVehicleExit() {
    if (this.mode !== 'mission' || this.phase === 'cranial_interior' || this.phase === 'core_defense') return;
    this.exitLoaderLoadingStation(true);

    if (this.netRole !== 'solo' && this.networkRoom) {
      if (this.inVehicle) {
        this.callbacks.onVehicleExitNetwork?.();
      } else {
        const nearby = this.findNearestBoardableVehicle();
        if (nearby) {
          this.callbacks.onVehicleBoardNetwork?.(nearby.entityId);
        }
      }
      return;
    }

    this.inVehicle = !this.inVehicle;
    this.camera.up.set(0, 1, 0);
    if (!this.inVehicle) {
      this.vehicleGrappled = false;
      this.climbPitch = 0;
      this.onTitanSurface = false;
      this.parkedVehiclePos.copy(this.playerPos);
      if (this.playerVehicleGroup) {
        this.playerVehicleGroup.position.copy(this.parkedVehiclePos);
        this.playerVehicleGroup.rotation.y = this.vehicleYaw;
        this.playerVehicleGroup.visible = true;
      }
      if (this.vehicleInteriorRig) {
        this.vehicleInteriorRig.root.visible = false;
      }
      this.yaw = this.vehicleYaw;
      this.pitch = 0.14;
      this.playerPos.x += 6;
      this.playerPos.y = Math.max(0, this.playerPos.y);
    } else {
      this.playerPos.copy(this.parkedVehiclePos);
      this.onTitanSurface = false;
      this.vehicleGrappled = false;
      this.climbPitch = 0;
      this.climbAltitude = 0;
      this.freelookToggle = false;
      const seat = this.getActiveSeat();
      if (seat) {
        this.headYaw = seat.defaultYawOffset;
        this.headPitch = seat.defaultPitch;
      }
    }
  }

  public enterHeadquarters(vehicleId: VehicleId, bossId: BossId) {
    this.selectedVehicleId = vehicleId;
    this.selectedBossId = bossId;
    this.mode = 'hq';
    this.paused = false;
    this.camera.up.set(0, 1, 0);
    document.exitPointerLock?.();
    soundEngine.stopAtmosphere();

    this.worldGroup.visible = false;
    this.cranialGroup.visible = false;
    this.customizeGroup.visible = false;
    this.hqGroup.visible = true;
    this.playerOperativeGroup.visible = false;
    if (this.vehicleInteriorRig) this.vehicleInteriorRig.root.visible = false;
    this.fpRifleGroup.visible = false;

    this.scene.background = new THREE.Color('#070608');
    this.scene.fog = new THREE.FogExp2('#070608', 0.014);
    this.hqPos.set(0, 0, 26);
    this.yaw = 0;
    this.pitch = 0.06;

    this.refreshHqShowcaseVehicle(vehicleId);
    this.clearProjectiles();
    this.forceRenderOnce = true;
  }

  public refreshHqShowcaseVehicle(vehicleId: VehicleId) {
    this.selectedVehicleId = vehicleId;
    if (this.hqShowcaseVehicle) {
      this.hqGroup.remove(this.hqShowcaseVehicle);
      this.disposeObject3D(this.hqShowcaseVehicle);
    }
    this.hqShowcaseVehicle = buildVehicleMesh(vehicleId, this.textures);
    this.hqShowcaseVehicle.position.set(-16, 0.2, -4);
    this.hqShowcaseVehicle.rotation.y = Math.PI / 5;
    this.hqGroup.add(this.hqShowcaseVehicle);
    this.forceRenderOnce = true;
  }

  private clearProjectiles() {
    _mat.makeScale(0, 0, 0);
    for (let i = 0; i < this.projectileCount; i++) {
      this.projectiles[i].active = false;
      this.projectileMesh.setMatrixAt(i, _mat);
    }
    this.projectileMesh.instanceMatrix.needsUpdate = true;
  }

  private disposeObject3D(root: THREE.Object3D) {
    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      if (mesh.material) {
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) {
          const basic = m as THREE.MeshBasicMaterial;
          if ((mesh.name === 'ammo_monitor_screen' || mesh.name === 'operative_face_plate') && basic.map) {
            basic.map.dispose();
          }
          m.dispose();
        }
      }
    });
  }

  public startTitleVista(bossId: BossId = this.selectedBossId || 'devourer') {
    this.selectedBossId = bossId;
    this.mode = 'title';
    this.paused = false;
    this.clearProjectiles();
    this.buildMissionWorld(bossId, this.selectedVehicleId || 'titan_breaker');
    this.worldGroup.visible = true;
    this.hqGroup.visible = false;
    this.cranialGroup.visible = false;
    this.customizeGroup.visible = false;
    this.playerOperativeGroup.visible = false;
    if (this.vehicleInteriorRig) this.vehicleInteriorRig.root.visible = false;
    this.fpRifleGroup.visible = false;
    if (this.playerVehicleGroup) this.playerVehicleGroup.visible = true;
    this.forceRenderOnce = true;
  }

  public startMission(bossId: BossId, vehicleId: VehicleId, squadCount: number) {
    this.selectedBossId = bossId;
    this.selectedVehicleId = vehicleId;
    this.squadCount = Math.max(1, Math.min(10, squadCount));
    this.mode = 'mission';
    this.paused = false;
    this.outcome = 'none';

    this.clearProjectiles();
    this.buildMissionWorld(bossId, vehicleId);
    this.worldGroup.visible = true;
    this.hqGroup.visible = false;
    this.cranialGroup.visible = false;
    this.customizeGroup.visible = false;

    const scaled = getBossScaledStats(bossId, this.squadCount);
    this.bossHp = scaled.maxHp;
    this.bossMaxHp = scaled.maxHp;
    this.bossArmor = scaled.armorHp;
    this.bossMaxArmor = scaled.armorHp;
    this.skullArmor = scaled.skullArmorHp;
    this.skullMaxArmor = scaled.skullArmorHp;

    const vehicle = getVehicleById(vehicleId);
    const armorMult = 1 + (this.progression.upgrades.armor || 0) * 0.15;
    const fuelMult = 1 + (this.progression.upgrades.fuelCapacity || 0) * 0.15;

    this.vehicleMaxHp = Math.round(vehicle.maxHp * armorMult);
    this.vehicleHp = this.vehicleMaxHp;
    this.playerMaxHp = Math.round(100 * armorMult);
    this.playerHp = this.playerMaxHp;
    this.stamina = Math.round(100 * fuelMult);
    this.grip = Math.round(100 * fuelMult);
    this.maxAmmo = vehicle.maxAmmo;
    this.ammo = vehicle.maxAmmo;
    this.activeMinigunSlot = 'left';
    this.maxMinigunAmmo = 120;
    this.minigunAmmoMap = createLoaderMinigunAmmoMap(120);
    this.minigunSpin = 0;
    this.reloading = false;
    this.reloadTimer = 0;
    this.loaderTurnedAround = false;
    this.loaderTurnBlend = 0;
    this.loaderStation = createLoaderStationState();
    this.minigunReloadActive = false;
    this.minigunReload = createMinigunReloadState();
    this.mgLeftMouseDown = false;
    this.mgDraggingBolt = false;
    this.mgDraggingCrank = false;
    this.loaderEyeCurrent.set(-1.45, 2.56, 1.30);
    this.fireCooldown = 0;
    this.minigunCooldown = 0;
    this.specialCooldown = 0;
    this.activeRoleIndex = 0;

    this.phase = 'ground_assault';
    this.inVehicle = true;
    this.vehicleGrappled = false;
    this.climbPitch = 0;
    this.onTitanSurface = false;
    this.climbAltitude = 0;
    this.climbAngle = 0;
    this.grapplePullProgress = 1;
    this.enemySpawnWaveTimer = 3.5;
    this.downed = false;
    this.fallingWarning = false;
    this.enemiesKilled = 0;
    this.damageDealt = 0;
    this.elapsedSeconds = 0;
    this.score = 0;
    this.titanShaking = false;
    this.titanAttackWarning = null;
    this.puzzle = null;

    this.camera.up.set(0, 1, 0);
    this.playerPos.set(0, 0, 780);
    this.parkedVehiclePos.set(0, 0, 780);
    this.playerVel.set(0, 0, 0);
    this.weaponRecoil = 0;
    this.cannonFlashIntensity = 0;
    this.minigunFlashIntensity = 0;
    this.yaw = 0;
    this.pitch = 0.28;
    this.vehicleYaw = 0;
    this.turretYaw = 0;
    this.gunPitch = 0.36;
    this.freelookToggle = false;
    this.rightMouseDown = false;
    const seat0 = this.vehicleInteriorRig?.seats[0];
    this.headYaw = seat0?.defaultYawOffset ?? 0;
    this.headPitch = seat0?.defaultPitch ?? 0.06;
    this.animSteer = 0;
    this.animThrottle = 0;
    this.animSpeedRatio = 0;
    this.prevTurretYaw = 0;
    this.prevGunPitch = this.gunPitch;
    this.repairFlashTimer = 0;
    this.vehicleInteriorRig?.updateAmmoMonitor(
      this.ammo,
      this.maxAmmo,
      this.minigunAmmoMap,
      this.maxMinigunAmmo,
      this.activeMinigunSlot,
      false,
      1,
      false
    );

    this.clearEnemies();
    this.spawnTitanEnemies(6, false);
    soundEngine.startAtmosphere();
    soundEngine.playTitanRoar();
    this.callbacks.onHudUpdate(
      this.buildHudSnapshot(getBossById(bossId), vehicle, computeScalingProfile(this.squadCount))
    );
  }

  private clearGroup(g: THREE.Group) {
    while (g.children.length > 0) {
      const child = g.children[0];
      g.remove(child);
      child.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.geometry) {
          mesh.geometry.dispose();
        }
        if (mesh.material) {
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          for (const m of mats) {
            const basic = m as THREE.MeshBasicMaterial;
            if ((mesh.name === 'ammo_monitor_screen' || mesh.name === 'operative_face_plate') && basic.map) {
              basic.map.dispose();
            }
            m.dispose();
          }
        }
      });
    }
  }

  private clearEnemies() {
    for (const e of this.enemies) {
      this.scene.remove(e.mesh);
    }
    this.enemies = [];
  }

  private setupTitleVista() {
    this.buildMissionWorld(this.selectedBossId || 'devourer', 'titan_breaker');
  }

  private buildCustomizeStage() {
    this.clearGroup(this.customizeGroup);
    this.customizeOperativeMesh = null;

    const chamberFloor = new THREE.Mesh(
      new THREE.CircleGeometry(10, 24),
      new THREE.MeshLambertMaterial({ map: this.textures.groundGrid, color: '#3f3f46' })
    );
    chamberFloor.rotation.x = -Math.PI / 2;
    this.customizeGroup.add(chamberFloor);

    // Dark riveted bulkhead backdrop wall behind operative
    const backBulkhead = new THREE.Mesh(
      new THREE.BoxGeometry(11, 6, 0.4),
      new THREE.MeshLambertMaterial({ map: this.textures.interiorSteelAlbedo, color: '#6b645e' })
    );
    backBulkhead.position.set(0.8, 2.8, -2.1);
    this.customizeGroup.add(backBulkhead);

    // Industrial steel turntable pedestal
    const pedestal = new THREE.Mesh(
      new THREE.CylinderGeometry(0.95, 1.15, 0.24, 18),
      new THREE.MeshStandardMaterial({ color: '#18181b', roughness: 0.78, metalness: 0.45 })
    );
    pedestal.position.set(0.86, 0.12, 0);
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.98, 1.08, 24),
      new THREE.MeshBasicMaterial({ color: '#991b1b', side: THREE.DoubleSide })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(0.86, 0.25, 0);
    this.customizeGroup.add(pedestal, ring);

    // Overhead gritty cold-key spot + bunker bulkhead light + subtle crimson rim light
    const keySpot = new THREE.PointLight(0xe5ddd5, 2.6, 12);
    keySpot.position.set(0.2, 3.1, 2.4);
    const wallLight = new THREE.PointLight(0xc2a895, 2.2, 12);
    wallLight.position.set(0.8, 3.8, -0.4);
    const crimsonRim = new THREE.PointLight(0x991b1b, 2.1, 9);
    crimsonRim.position.set(2.4, 2.3, -1.2);
    this.customizeGroup.add(keySpot, wallLight, crimsonRim);

    this.customizeOperativeMesh = buildCustomizedOperativeMesh(this.characterAppearance, '#b91c1c');
    this.customizeOperativeMesh.position.set(0.86, 0.24, 0);
    this.customizeOperativeMesh.rotation.y = this.customizeYaw;
    this.customizeGroup.add(this.customizeOperativeMesh);
  }

  private buildHqScene() {
    this.clearGroup(this.hqGroup);
    this.hqShowcaseOperative = null;

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(90, 90),
      new THREE.MeshLambertMaterial({
        map: this.textures.groundGrid,
      })
    );
    floor.rotation.x = -Math.PI / 2;
    this.hqGroup.add(floor);

    // Gritty weathered hangar walls
    const wallMat = new THREE.MeshLambertMaterial({ map: this.textures.interiorSteelAlbedo, color: '#27272a' });
    const backWall = new THREE.Mesh(new THREE.BoxGeometry(90, 28, 2), wallMat);
    backWall.position.set(0, 14, -36);
    const leftWall = new THREE.Mesh(new THREE.BoxGeometry(2, 28, 90), wallMat);
    leftWall.position.set(-36, 14, 0);
    const rightWall = new THREE.Mesh(new THREE.BoxGeometry(2, 28, 90), wallMat);
    rightWall.position.set(36, 14, 0);
    this.hqGroup.add(backWall, leftWall, rightWall);

    // Giant Titan Extinction Monitor on back wall
    const screenFrame = new THREE.Mesh(
      new THREE.BoxGeometry(28, 13, 0.8),
      new THREE.MeshLambertMaterial({ color: '#09090b' })
    );
    screenFrame.position.set(0, 10, -24);
    const screenGlow = new THREE.Mesh(
      new THREE.PlaneGeometry(25, 11),
      new THREE.MeshBasicMaterial({ map: this.textures.hqScreen })
    );
    screenGlow.position.set(0, 10, -23.5);
    this.hqGroup.add(screenFrame, screenGlow);

    // Station pedestals with ominous crimson beacons
    const padGeo = new THREE.CylinderGeometry(3.2, 3.6, 0.4, 16);
    const padMat = new THREE.MeshLambertMaterial({ color: '#18181b' });
    const beaconGeo = new THREE.BoxGeometry(1.1, 2.2, 0.6);
    const beaconMat = new THREE.MeshBasicMaterial({ color: '#991b1b' });
    for (const st of this.hqStations) {
      const pad = new THREE.Mesh(padGeo, padMat);
      pad.position.set(st.x, 0.2, st.z);
      const beacon = new THREE.Mesh(beaconGeo, beaconMat);
      beacon.position.set(st.x, 1.4, st.z - 2.6);
      this.hqGroup.add(pad, beacon);
    }

    // Physical customized operative standing at the Armory station
    this.hqShowcaseOperative = buildCustomizedOperativeMesh(this.characterAppearance, '#b91c1c');
    this.hqShowcaseOperative.position.set(-16, 0.4, 12);
    this.hqShowcaseOperative.rotation.y = Math.PI * 0.35;
    this.hqGroup.add(this.hqShowcaseOperative);

    // Trophy pedestals
    const pedGeo = new THREE.CylinderGeometry(0.9, 1.1, 1.6, 10);
    const pedMat = new THREE.MeshLambertMaterial({ color: '#27272a' });
    const relicGeo = new THREE.OctahedronGeometry(0.65, 0);
    const relicMat = new THREE.MeshStandardMaterial({
      color: '#b45309',
      emissive: '#7c2d12',
      emissiveIntensity: 0.55,
      metalness: 0.85,
      roughness: 0.35,
    });
    for (let i = 0; i < 5; i++) {
      const ped = new THREE.Mesh(pedGeo, pedMat);
      ped.position.set(22, 0.8, -8 + i * 5);
      const relic = new THREE.Mesh(relicGeo, relicMat);
      relic.position.set(22, 2.3, -8 + i * 5);
      this.hqGroup.add(ped, relic);
    }
  }

  private buildMissionWorld(bossId: BossId, vehicleId: VehicleId) {
    this.clearGroup(this.worldGroup);
    this.buildings = [];
    this.buildingInst = null;
    this.cloudInst = null;

    const boss = getBossById(bossId);
    this.scene.background = new THREE.Color(boss.skyColor);
    this.scene.fog = new THREE.FogExp2(boss.fogColor, 0.00019);

    // Scorched dark asphalt ground extending to ash-choked horizon (scaled for 2x colossal Titans)
    const groundMat = new THREE.MeshLambertMaterial({
      color: '#78716c',
      map: this.textures.groundGrid,
      emissive: boss.groundColor,
      emissiveIntensity: 0.34,
    });
    const ground = new THREE.Mesh(new THREE.CircleGeometry(5600, 32), groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.worldGroup.add(ground);

    // Natural perimeter mountain ridge ring
    const ridgeGeo = new THREE.ConeGeometry(420, 760, 6);
    const ridgeMat = new THREE.MeshLambertMaterial({ color: boss.fogColor });
    const ridgeInst = new THREE.InstancedMesh(ridgeGeo, ridgeMat, 28);
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * Math.PI * 2;
      const dist = 3500 + (i % 3) * 320;
      _v1.set(Math.cos(a) * dist, 320, Math.sin(a) * dist);
      _euler.set(0, a, 0);
      _quat.setFromEuler(_euler);
      _scale.set(1.2, 0.8 + (i % 4) * 0.35, 1.2);
      _mat.compose(_v1, _quat, _scale);
      ridgeInst.setMatrixAt(i, _mat);
    }
    ridgeInst.computeBoundingSphere();
    this.worldGroup.add(ridgeInst);

    // Reference Spire (828m Burj Khalifa) silhouetted in dark soot — now dwarfed 4x by the 2x colossal Titans!
    const spireMat = new THREE.MeshLambertMaterial({ color: '#1f2329' });
    const spireBase = new THREE.Mesh(new THREE.CylinderGeometry(18, 44, 828, 8), spireMat);
    spireBase.position.set(-880, 414, -360);
    this.worldGroup.add(spireBase);

    // Instanced charred skyscrapers (single draw call for all skyline structures)
    const bldgGeo = new THREE.BoxGeometry(1, 1, 1);
    const bldgMat = new THREE.MeshLambertMaterial({
      color: '#a8a29e',
      map: this.textures.buildingAlbedo,
    });
    const buildingSlots: Array<{ x: number; z: number; w: number; h: number }> = [];
    for (let i = 0; i < 32; i++) {
      const angle = (i / 32) * Math.PI * 2;
      const radius = 560 + (i % 4) * 210;
      const bx = Math.cos(angle) * radius;
      const bz = Math.sin(angle) * radius;
      if (Math.abs(bx) < 260 && bz > -80) continue;
      buildingSlots.push({
        x: bx,
        z: bz,
        w: 32 + (i % 3) * 14,
        h: 95 + (i % 5) * 58,
      });
    }
    const bldgInst = new THREE.InstancedMesh(bldgGeo, bldgMat, buildingSlots.length);
    bldgInst.frustumCulled = false;
    _quat.identity();
    for (let i = 0; i < buildingSlots.length; i++) {
      const slot = buildingSlots[i];
      _v1.set(slot.x, slot.h / 2, slot.z);
      _scale.set(slot.w, slot.h, slot.w);
      _mat.compose(_v1, _quat, _scale);
      bldgInst.setMatrixAt(i, _mat);
      this.buildings.push({
        index: i,
        x: slot.x,
        z: slot.z,
        width: slot.w,
        height: slot.h,
        destroyed: false,
        collapseProgress: 0,
      });
    }
    bldgInst.instanceMatrix.needsUpdate = true;
    this.buildingInst = bldgInst;
    this.worldGroup.add(bldgInst);

    // Dark ominous ash-storm clouds choking the sky around the 2x colossal Titan
    const cloudGeo = new THREE.SphereGeometry(1, 8, 6);
    const cloudMat = new THREE.MeshLambertMaterial({
      color: '#1b181d',
      emissive: '#0c080a',
      emissiveIntensity: 0.35,
      transparent: true,
      opacity: 0.76,
      depthWrite: false,
    });
    const cloudTransforms: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number }> = [];
    for (let c = 0; c < 44; c++) {
      const isHigh = c >= 22;
      const a = ((c % 22) / 22) * Math.PI * 2 + (isHigh ? 0.14 : 0);
      const baseR = isHigh ? 580 + (c % 5) * 320 : 660 + (c % 4) * 340;
      const cx = Math.cos(a) * baseR;
      const cz = Math.sin(a) * baseR;
      const cy = isHigh ? 1750 + (c % 4) * 145 : 740 + (c % 3) * 105;
      // Leave clear sight avenue along central approach so Titan legs/torso remain dramatic
      if (!isHigh && Math.abs(cx) < 340 && cz > 140) continue;
      for (let lobe = 0; lobe < 3; lobe++) {
        cloudTransforms.push({
          x: cx + (lobe - 1) * 125,
          y: cy + (lobe === 1 ? 26 : -8),
          z: cz + ((lobe % 2) * 68 - 32),
          sx: 170 + ((c + lobe) % 4) * 48,
          sy: 34 + ((c + lobe) % 3) * 14,
          sz: 125 + ((c * 2 + lobe) % 4) * 42,
        });
      }
    }
    const cloudInst = new THREE.InstancedMesh(cloudGeo, cloudMat, cloudTransforms.length);
    cloudInst.frustumCulled = false;
    _quat.identity();
    for (let i = 0; i < cloudTransforms.length; i++) {
      const t = cloudTransforms[i];
      _v1.set(t.x, t.y, t.z);
      _scale.set(t.sx, t.sy, t.sz);
      _mat.compose(_v1, _quat, _scale);
      cloudInst.setMatrixAt(i, _mat);
    }
    cloudInst.instanceMatrix.needsUpdate = true;
    this.cloudInst = cloudInst;
    this.worldGroup.add(cloudInst);

    // Build the 2x Colossal Titan at origin
    this.titanRig = buildTitanMesh(boss, this.textures);
    this.titanRig.root.position.set(0, 0, 0);
    this.worldGroup.add(this.titanRig.root);

    // Build player's selected vehicle (shown when parked/disembarked or on title)
    if (this.playerVehicleGroup) {
      this.worldGroup.remove(this.playerVehicleGroup);
    }
    this.playerVehicleGroup = buildVehicleMesh(vehicleId, this.textures);
    this.playerVehicleGroup.position.set(0, 0, 780);
    this.worldGroup.add(this.playerVehicleGroup);

    // Build sealed enclosed multi-seat interior compartment with skin-matched crew arms
    this.vehicleInteriorRig = buildVehicleInterior(vehicleId, this.textures, this.characterAppearance.skinColor);
    this.vehicleInteriorRig.root.visible = this.mode === 'mission' && this.inVehicle;
    this.worldGroup.add(this.vehicleInteriorRig.root);

    this.forceRenderOnce = true;
  }

  private buildCranialArena(bossId: BossId) {
    this.clearGroup(this.cranialGroup);
    this.puzzleNodeMeshes.clear();
    const boss = getBossById(bossId);

    this.scene.background = new THREE.Color('#19050b');
    this.scene.fog = new THREE.FogExp2('#240812', 0.015);

    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(46, 24),
      new THREE.MeshLambertMaterial({
        color: '#ffffff',
        map: this.textures.organicAlbedo,
      })
    );
    floor.rotation.x = -Math.PI / 2;
    this.cranialGroup.add(floor);

    // Organic cranial rib walls
    const ribGeo = new THREE.CylinderGeometry(1.8, 2.8, 28, 7);
    const ribMat = new THREE.MeshLambertMaterial({ color: '#5c1424' });
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      const rib = new THREE.Mesh(ribGeo, ribMat);
      rib.position.set(Math.cos(a) * 34, 12, Math.sin(a) * 34);
      rib.rotation.z = Math.cos(a) * 0.3;
      rib.rotation.x = -Math.sin(a) * 0.3;
      this.cranialGroup.add(rib);
    }

    // Central pulsating Brain Core
    const core = new THREE.Mesh(
      new THREE.IcosahedronGeometry(4.8, 1),
      new THREE.MeshStandardMaterial({
        color: boss.accentColor,
        emissive: boss.accentColor,
        emissiveIntensity: 1.5,
        roughness: 0.25,
      })
    );
    core.position.set(0, 5.8, -6);
    this.cranialGroup.add(core);
    this.brainCoreMesh = core;

    // Puzzle nodes
    const scaling = computeScalingProfile(this.squadCount);
    this.puzzle = createPuzzleState(boss, scaling);
    const pylonGeo = new THREE.CylinderGeometry(0.9, 1.3, 3.2, 8);
    for (const node of this.puzzle.nodes) {
      const pylon = new THREE.Mesh(
        pylonGeo,
        new THREE.MeshLambertMaterial({
          color: '#f59e0b',
          emissive: '#d97706',
          emissiveIntensity: 1.1,
        })
      );
      pylon.position.set(node.x, node.y, node.z);
      this.cranialGroup.add(pylon);
      this.puzzleNodeMeshes.set(node.id, pylon);
    }
  }

  private enterCranialInterior() {
    this.phase = 'cranial_interior';
    this.inVehicle = false;
    this.vehicleGrappled = false;
    this.climbPitch = 0;
    this.onTitanSurface = false;
    this.camera.up.set(0, 1, 0);
    this.worldGroup.visible = false;
    this.cranialGroup.visible = true;
    this.buildCranialArena(this.selectedBossId);
    this.playerPos.set(0, 0, 24);
    this.yaw = 0;
    this.pitch = 0.06;
    this.clearEnemies();
    this.spawnCranialEnemies(5);
    soundEngine.playTitanRoar();
  }

  private triggerTitanCollapse() {
    this.phase = 'titan_collapse';
    this.collapseTimer = 0;
    this.camera.up.set(0, 1, 0);
    this.worldGroup.visible = true;
    this.cranialGroup.visible = false;
    if (this.vehicleInteriorRig) this.vehicleInteriorRig.root.visible = false;
    this.fpRifleGroup.visible = false;
    const boss = getBossById(this.selectedBossId);
    this.scene.background = new THREE.Color(boss.skyColor);
    this.scene.fog = new THREE.FogExp2(boss.fogColor, 0.00019);
    this.clearEnemies();
    soundEngine.playTitanRoar();
    soundEngine.playImpact(true);
    this.trauma = 1.0;
  }

  /**
   * Raycasts directly onto the active Titan's real 3D body meshes so grappled vehicles,
   * climbing operatives, and crawling surface monsters attach FLUSH onto the monster's skin with zero floating!
   */
  private sampleTitanSurface(
    altitude: number,
    angle: number,
    titanH: number,
    surfaceClearance: number,
    probeAhead = false,
    allowAngleSnap = false
  ): { sample: TitanSurfaceSample; snappedAngle: number } {
    const climbMeshes = this.titanRig?.climbMeshes;
    if (!this.titanRig || !climbMeshes || climbMeshes.length === 0) {
      return {
        sample: computeTitanSurfaceAttachment({
          altitude,
          angle,
          titanHeight: titanH,
          surfaceClearance,
        }),
        snappedAngle: angle,
      };
    }

    this.titanRig.root.updateMatrixWorld(true);
    const probeR = Math.max(1200, titanH * 0.48);

    const castRadial = (ang: number, alt: number): THREE.Intersection | null => {
      const sinA = Math.sin(ang);
      const cosA = Math.cos(ang);
      this.titanRayOrigin.set(sinA * probeR, alt, cosA * probeR);
      this.titanRayDir.set(-sinA, 0, -cosA);
      this.titanSurfaceRaycaster.set(this.titanRayOrigin, this.titanRayDir);
      this.titanSurfaceRaycaster.far = probeR + 180;
      const hits = this.titanSurfaceRaycaster.intersectObjects(climbMeshes, false);
      return hits.length > 0 ? hits[0] : null;
    };

    let resolvedAngle = angle;
    let hit = castRadial(angle, altitude);

    // If aiming into the empty gap between bipedal legs, automatically snap onto the nearest solid leg/tentacle!
    if (!hit && allowAngleSnap) {
      const preferPos = angle >= 0 ? 1 : -1;
      const offsets = [
        0.16 * preferPos,
        -0.16 * preferPos,
        0.34 * preferPos,
        -0.34 * preferPos,
        0.54 * preferPos,
        -0.54 * preferPos,
        0.78 * preferPos,
        -0.78 * preferPos,
        1.05 * preferPos,
        -1.05 * preferPos,
      ];
      for (let i = 0; i < offsets.length; i++) {
        const testAng = angle + offsets[i];
        const testHit = castRadial(testAng, altitude);
        if (testHit) {
          hit = testHit;
          resolvedAngle = testAng;
          break;
        }
      }
    }

    let hitNormalObj: { x: number; y: number; z: number } | null = null;
    if (hit && hit.face) {
      this.titanNormalMatrix.getNormalMatrix(hit.object.matrixWorld);
      this.titanWorldNormal.copy(hit.face.normal).applyMatrix3(this.titanNormalMatrix).normalize();
      hitNormalObj = this.titanWorldNormal;
    }

    let aheadHitRadius: number | null = null;
    const aheadStepY = 24;
    if (probeAhead && hit) {
      const aheadHit = castRadial(resolvedAngle, Math.min(titanH * 0.94, altitude + aheadStepY));
      if (aheadHit) {
        aheadHitRadius = Math.hypot(aheadHit.point.x, aheadHit.point.z);
      }
    }

    const sample = computeTitanSurfaceAttachment({
      altitude,
      angle: resolvedAngle,
      titanHeight: titanH,
      surfaceClearance,
      hitPoint: hit ? hit.point : null,
      hitNormal: hitNormalObj,
      aheadHitRadius,
      aheadStepY,
    });

    return { sample, snappedAngle: resolvedAngle };
  }

  private spawnTitanEnemies(count: number, aroundVehicle = false) {
    const boss = getBossById(this.selectedBossId);
    const titanH = boss.heightMeters * TITAN_VISUAL_SCALE;
    const refAlt = Math.max(90, this.playerPos.y);
    for (let i = 0; i < count; i++) {
      const type = boss.enemyTypes[Math.floor(Math.random() * boss.enemyTypes.length)];
      const spec = ENEMIES[type];
      const mesh = buildHorrorEnemyMesh(type);

      // Half emerge ABOVE the vehicle to crawl DOWN; half emerge BELOW to crawl UP
      const fromAbove = i % 2 === 0;
      let alt: number;
      let angle: number;
      if (aroundVehicle) {
        alt = fromAbove
          ? Math.min(titanH * 0.92, refAlt + 28 + Math.random() * 68)
          : Math.max(32, refAlt - (24 + Math.random() * 55));
        const flankOffset = (Math.random() - 0.5) * 0.22;
        angle = this.climbAngle + flankOffset;
      } else {
        alt = 240 + Math.random() * (titanH * 0.64);
        angle = (Math.random() - 0.5) * 0.9;
      }

      const surf = this.sampleTitanSurface(alt, angle, titanH, 2.0, false, true);
      const e: EnemyEntity = {
        id: this.nextEnemyId++,
        type,
        mesh,
        hp: spec.hp,
        maxHp: spec.hp,
        altitude: alt,
        angle: surf.snappedAngle,
        x: surf.sample.x,
        y: surf.sample.y,
        z: surf.sample.z,
        attackWindup: 0,
        stunTimer: 0,
        koTimer: 0,
        spawnTimer: 6,
        emergeProgress: 0.25,
        surfaceRadius: surf.sample.radius,
        surfaceRefreshTimer: 0.2 + (i % 4) * 0.08,
      };
      mesh.position.set(e.x, e.y, e.z);
      mesh.scale.setScalar(0.25);
      this.scene.add(mesh);
      this.enemies.push(e);

      _v1.set(e.x, e.y, e.z);
      this.spawnBurst(_v1, 0x84cc16, 6, 12);
    }
  }

  private spawnCranialEnemies(count: number) {
    const boss = getBossById(this.selectedBossId);
    for (let i = 0; i < count; i++) {
      const type = i === 0 ? 'guardian' : boss.enemyTypes[i % boss.enemyTypes.length];
      const spec = ENEMIES[type];
      const mesh = buildHorrorEnemyMesh(type);
      const a = (i / count) * Math.PI * 2;
      const r = 18 + Math.random() * 10;
      const e: EnemyEntity = {
        id: this.nextEnemyId++,
        type,
        mesh,
        hp: spec.hp,
        maxHp: spec.hp,
        altitude: 0,
        angle: a,
        x: Math.cos(a) * r,
        y: 0,
        z: Math.sin(a) * r,
        attackWindup: 0,
        stunTimer: 0,
        koTimer: 0,
        spawnTimer: 7,
        emergeProgress: 1,
      };
      mesh.position.set(e.x, 0, e.z);
      this.scene.add(mesh);
      this.enemies.push(e);
    }
  }

  private spawnBurst(origin: THREE.Vector3, colorHex: number, count: number, speed: number) {
    let spawned = 0;
    for (let i = 0; i < this.particleCount && spawned < count; i++) {
      const p = this.particles[i];
      if (!p.active) {
        p.active = true;
        p.pos.copy(origin);
        p.vel.set(
          (Math.random() - 0.5) * speed,
          Math.random() * speed * 0.8 + 2,
          (Math.random() - 0.5) * speed
        );
        p.maxLife = 0.35 + Math.random() * 0.45;
        p.life = p.maxLife;
        p.size = 0.6 + Math.random() * 1.4;
        p.color.setHex(colorHex);
        spawned++;
      }
    }
  }

  private fireProjectile(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    speed: number,
    color: number,
    isPlayer: boolean,
    isSpecial: boolean,
    scale = 1,
    damage = 55,
    splashRadius = 0
  ) {
    for (let i = 0; i < this.projectileCount; i++) {
      const proj = this.projectiles[i];
      if (!proj.active) {
        proj.active = true;
        proj.pos.copy(origin);
        proj.vel.copy(dir).multiplyScalar(speed);
        proj.life = 2.6;
        proj.color.setHex(color);
        proj.scale = scale;
        proj.isPlayer = isPlayer;
        proj.isSpecial = isSpecial;
        proj.damage = damage;
        proj.splashRadius = splashRadius;
        _quat.identity();
        _scale.setScalar(scale);
        _mat.compose(origin, _quat, _scale);
        this.projectileMesh.setMatrixAt(i, _mat);
        this.projectileMesh.setColorAt(i, proj.color);
        this.projectileMesh.instanceMatrix.needsUpdate = true;
        if (this.projectileMesh.instanceColor) this.projectileMesh.instanceColor.needsUpdate = true;
        break;
      }
    }
  }

  private scheduleNextFrame() {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      this.afterDraw(() => {
        if (!this.disposed) this.tick();
      });
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  }

  private afterDraw(cb: () => void) {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick = () => {
    if (this.disposed) return;
    const now = performance.now();
    const rawDt = (now - this.lastTime) / 1000;
    this.lastTime = now;
    const dt = Math.min(rawDt, this.isSoftwareGl ? 0.14 : 0.05);

    // Auto-adaptive framerate guard on real GPUs
    if (!this.isSoftwareGl && !this.paused && this.mode === 'mission') {
      const ms = Math.min(rawDt * 1000, 100);
      this.frameAvgMs = this.frameAvgMs * 0.92 + ms * 0.08;
      if (this.frameAvgMs > 28) {
        this.slowFrameStreak++;
        if (this.slowFrameStreak > 45) {
          this.slowFrameStreak = 0;
          if (this.graphicsQuality === 'balanced') {
            this.graphicsQuality = 'performance';
            this.applyGraphicsSettings();
          } else if (this.adaptiveScale > 0.78) {
            this.adaptiveScale = 0.75;
            this.applyGraphicsSettings();
          }
        }
      } else if (this.slowFrameStreak > 0) {
        this.slowFrameStreak--;
      }
    }

    if (this.paused && !this.isSoftwareGl && !this.forceRenderOnce) {
      this.justPressed.clear();
      this.scheduleNextFrame();
      return;
    }

    if (this.hitstop > 0) {
      this.hitstop = Math.max(0, this.hitstop - dt);
    } else if (!this.paused) {
      if (this.mode === 'title') {
        this.updateTitleMode(dt, now * 0.001);
      } else if (this.mode === 'hq') {
        this.updateHqMode(dt, now * 0.001);
      } else if (this.mode === 'customize') {
        this.updateCustomizeMode(dt, now * 0.001);
      } else if (this.mode === 'mission') {
        this.updateMissionMode(dt, now * 0.001);
      }
    }

    this.updateParticles(dt);
    this.trauma = Math.max(0, this.trauma - dt * 1.4);

    if (this.trauma > 0) {
      const shake = this.trauma * this.trauma * 1.6;
      this.camera.position.x += (Math.random() - 0.5) * shake;
      this.camera.position.y += (Math.random() - 0.5) * shake;
    }

    this.justPressed.clear();
    this.forceRenderOnce = false;
    this.renderer.render(this.scene, this.camera);
    this.scheduleNextFrame();
  };

  private updateTitleMode(dt: number, elapsed: number) {
    const angle = elapsed * 0.11;
    const camDist = 3350;
    this.camera.position.set(Math.sin(angle) * camDist, 1280 + Math.sin(elapsed * 0.3) * 70, Math.cos(angle) * camDist);
    this.camera.lookAt(0, 1780, 0);
    if (this.cloudInst) {
      this.cloudInst.rotation.y += dt * 0.008;
    }
    if (this.titanRig) {
      animateTitanRig(this.titanRig, elapsed, dt, true);
    }
    this.animateVehicleIdle(dt);
  }

  private updateCustomizeMode(_dt: number, elapsed: number) {
    if (this.customizeOperativeMesh) {
      this.customizeOperativeMesh.rotation.y = this.customizeYaw + Math.sin(elapsed * 0.5) * 0.06;
      this.customizeOperativeMesh.position.y = 0.24 + Math.sin(elapsed * 1.9) * 0.012;
    }
    if (this.customizeCloseUp) {
      this.camera.position.set(0.55, 2.38, 1.38);
      this.camera.lookAt(0.86, 2.32, 0);
    } else {
      this.camera.position.set(0.22, 1.88, 3.15);
      this.camera.lookAt(0.74, 1.56, 0);
    }
  }

  private animateVehicleIdle(dt: number) {
    if (!this.playerVehicleGroup) return;
    const rotor = this.playerVehicleGroup.getObjectByName('rotor');
    if (rotor) rotor.rotation.y += dt * 14;
    const drill = this.playerVehicleGroup.getObjectByName('drill');
    if (drill) drill.rotation.z += dt * 9;
  }

  private updateHqMode(dt: number, elapsed: number) {
    const moveFwd = (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) - (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0);
    const moveSide = (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) - (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0);

    if (this.keys.has('KeyQ') || this.keys.has('BracketLeft')) this.yaw += dt * 1.8;
    if (this.keys.has('BracketRight')) this.yaw -= dt * 1.8;

    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);
    const cosP = Math.cos(this.pitch);
    const speed = 16;
    const dx = (-sinY * moveFwd + cosY * moveSide) * speed * dt;
    const dz = (-cosY * moveFwd - sinY * moveSide) * speed * dt;
    this.hqPos.x = THREE.MathUtils.clamp(this.hqPos.x + dx, -30, 30);
    this.hqPos.z = THREE.MathUtils.clamp(this.hqPos.z + dz, -20, 30);

    this.playerOperativeGroup.visible = false;
    if (this.vehicleInteriorRig) this.vehicleInteriorRig.root.visible = false;
    this.fpRifleGroup.visible = false;

    if (this.hqShowcaseVehicle) {
      this.hqShowcaseVehicle.rotation.y = elapsed * 0.35;
    }

    // First-person eye-level HQ camera
    const eyeY = 2.05 + (moveFwd !== 0 || moveSide !== 0 ? Math.sin(elapsed * 9) * 0.05 : 0);
    this.camera.position.set(this.hqPos.x, eyeY, this.hqPos.z);
    this.camera.lookAt(
      this.hqPos.x - sinY * cosP * 20,
      eyeY + Math.sin(this.pitch) * 20,
      this.hqPos.z - cosY * cosP * 20
    );

    // Check nearest HQ station
    let nearest: string | null = null;
    let bestDist = 7.5;
    for (const st of this.hqStations) {
      const dist = Math.hypot(this.hqPos.x - st.x, this.hqPos.z - st.z);
      if (dist < bestDist) {
        bestDist = dist;
        nearest = st.id;
      }
    }
    this.callbacks.onHqStationNear(nearest);
    if (nearest && this.justPressed.has('KeyE')) {
      window.dispatchEvent(new CustomEvent('colossal:open_station', { detail: nearest }));
    }
  }

  private updateMissionMode(dt: number, elapsed: number) {
    if (this.outcome !== 'none') return;

    this.elapsedSeconds += dt;
    const boss = getBossById(this.selectedBossId);
    const vehicle = getVehicleById(this.selectedVehicleId);
    const scaling = computeScalingProfile(this.squadCount);

    // Role / physical seat hotkeys 1-4 & Tab cycle
    if (this.justPressed.has('Digit1')) this.switchRole(0);
    if (this.justPressed.has('Digit2')) this.switchRole(1);
    if (this.justPressed.has('Digit3')) this.switchRole(2);
    if (this.justPressed.has('Digit4')) this.switchRole(3);
    if (this.justPressed.has('Tab') && this.inVehicle) {
      this.switchRole((this.activeRoleIndex + 1) % vehicle.crewRoles.length);
    }
    if (this.justPressed.has('KeyC') && this.inVehicle) {
      this.freelookToggle = !this.freelookToggle;
      if (this.freelookToggle && this.getActiveSeat()?.kind === 'gunner') {
        this.headYaw = 0;
        this.headPitch = 0.05;
      }
    }
    if (this.justPressed.has('KeyX') && this.inVehicle) {
      this.freelookToggle = false;
      const seat = this.getActiveSeat();
      if (seat) {
        this.headYaw = seat.defaultYawOffset;
        this.headPitch = seat.defaultPitch;
      }
    }
    if (this.justPressed.has('KeyT') && this.inVehicle && this.getActiveSeat()?.kind === 'loader') {
      this.toggleLoaderCannonStation();
    }
    if (
      this.inVehicle &&
      this.getActiveSeat()?.kind === 'loader' &&
      !this.loaderTurnedAround &&
      !this.minigunReloadActive
    ) {
      if (this.justPressed.has('KeyA') || this.justPressed.has('ArrowLeft')) {
        this.switchLoaderMinigun(-1);
      } else if (this.justPressed.has('KeyD') || this.justPressed.has('ArrowRight')) {
        this.switchLoaderMinigun(1);
      }
    }
    if (this.justPressed.has('KeyR')) this.triggerReload();
    if (this.justPressed.has('KeyV')) this.triggerRepair();
    if (this.justPressed.has('KeyF')) this.toggleVehicleExit();

    // Update sound tension by height
    const titanH = boss.heightMeters * TITAN_VISUAL_SCALE;
    soundEngine.updateAltitudeTension(
      this.climbAltitude / titanH,
      this.phase === 'cranial_interior' || this.phase === 'core_defense'
    );

    // Gently drift atmospheric clouds
    if (this.cloudInst && this.phase !== 'cranial_interior' && this.phase !== 'core_defense') {
      this.cloudInst.rotation.y += dt * 0.006;
    }

    // Reloading & AI Crew Scaling (Loader seat uses manual shell & mechanical minigun reloads; non-Loader seats retain auto-reload scaling)
    const activeMgAmmo = this.minigunAmmoMap[this.activeMinigunSlot];
    if (this.reloading) {
      const loaderBonus = this.inVehicle && this.getActiveSeat()?.kind === 'loader' ? 1.75 : 1.0;
      const reloadMult =
        (1 + (this.progression.upgrades.reloadSpeed || 0) * 0.12 + scaling.autoReloadRate * 0.25) * loaderBonus;
      this.reloadTimer += dt * reloadMult;
      if (this.reloadTimer >= vehicle.reloadTime) {
        this.reloading = false;
        this.ammo = this.maxAmmo;
        this.minigunAmmoMap = createLoaderMinigunAmmoMap(this.maxMinigunAmmo);
      }
    } else if (
      (this.ammo <= 0 || activeMgAmmo <= 0) &&
      scaling.autoReloadRate > 0 &&
      !(this.inVehicle && this.getActiveSeat()?.kind === 'loader')
    ) {
      this.triggerReload();
    }

    // Auto-repair from AI crew when scaled
    if (scaling.autoRepairRate > 0 && this.inVehicle && this.vehicleHp < this.vehicleMaxHp) {
      this.vehicleHp = Math.min(this.vehicleMaxHp, this.vehicleHp + dt * 4.5 * scaling.autoRepairRate);
    }

    // AI Crew auto-defense fires ONLY at nearby crawling horror monsters (never at the Titan)
    if (scaling.aiCrewCount > 0 && this.inVehicle && this.enemies.length > 0 && this.getActiveSeat()?.kind !== 'gunner') {
      this.aiFireTimer += dt;
      if (this.aiFireTimer >= 2.2) {
        this.aiFireTimer = 0;
        let nearest: EnemyEntity | null = null;
        let bestD = 260;
        for (const e of this.enemies) {
          if (e.koTimer > 0) continue;
          const d = Math.hypot(e.x - this.playerPos.x, e.y - this.playerPos.y, e.z - this.playerPos.z);
          if (d < bestD) {
            bestD = d;
            nearest = e;
          }
        }
        if (nearest) {
          _v1.copy(this.playerPos);
          _v1.y += 5;
          _v2.set(nearest.x - _v1.x, nearest.y - _v1.y, nearest.z - _v1.z).normalize();
          this.fireProjectile(_v1, _v2, 340, 0x38bdf8, true, false, 0.85, 65, 8);
        }
      }
    }

    this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    this.minigunCooldown = Math.max(0, this.minigunCooldown - dt);
    this.specialCooldown = Math.max(0, this.specialCooldown - dt);
    this.bossStunTimer = Math.max(0, this.bossStunTimer - dt);
    this.bossMarkedTimer = Math.max(0, this.bossMarkedTimer - dt);

    // Collapse sequence
    if (this.phase === 'titan_collapse') {
      this.collapseTimer += dt;
      if (this.titanRig) {
        this.titanRig.root.rotation.x = THREE.MathUtils.lerp(0, Math.PI / 2.2, Math.min(1, this.collapseTimer / 3.4));
        this.titanRig.root.position.y = THREE.MathUtils.lerp(0, -240, Math.min(1, this.collapseTimer / 3.4));
      }
      if (Math.random() < 0.35) {
        _v1.set((Math.random() - 0.5) * 260, 260 + Math.random() * 800, (Math.random() - 0.5) * 200);
        this.spawnBurst(_v1, 0xf97316, 12, 65);
      }
      this.camera.position.set(0, 520, 1280);
      this.camera.lookAt(0, 440, 0);
      if (this.collapseTimer >= 3.8) {
        this.finishMission(true);
      }
      return;
    }

    // Handle cranial interior phase vs outside Titan phase
    if (this.phase === 'cranial_interior' || this.phase === 'core_defense') {
      this.updateCranialGameplay(dt, elapsed, scaling);
    } else {
      this.updateOutdoorGameplay(dt, elapsed, boss, vehicle, scaling);
    }

    this.updateProjectiles(dt, boss);
    this.updateEnemies(dt, elapsed, scaling);
    this.updateRemoteEntities(dt);

    // Throttle HUD React updates to ~10Hz
    this.hudThrottle += dt;
    if (this.hudThrottle >= 0.1) {
      this.hudThrottle = 0;
      this.callbacks.onHudUpdate(this.buildHudSnapshot(boss, vehicle, scaling));
    }

    // 20Hz P2P binary state frame (Peer -> Host input or Host local update)
    this.syncThrottle += dt;
    if (this.syncThrottle >= 0.05) {
      this.syncThrottle = 0;
      if (this.callbacks.onPeerStateFrame) {
        this.callbacks.onPeerStateFrame({
          onFoot: !this.inVehicle,
          vehicleEntityId: this.localVehicleEntityId,
          seatIndex: this.activeRoleIndex,
          x: this.playerPos.x,
          y: this.playerPos.y,
          z: this.playerPos.z,
          yaw: this.inVehicle ? this.vehicleYaw : this.yaw,
          pitch: this.pitch,
          climbPitch: this.climbPitch,
          grappled: this.vehicleGrappled,
          onTitanSurface: this.onTitanSurface,
          climbAltitude: this.climbAltitude,
          climbAngle: this.climbAngle,
          turretYaw: this.turretYaw,
          gunPitch: this.gunPitch,
          steerInput: this.animSteer,
          throttleInput: this.animThrottle,
          activeMinigunSlot: this.activeMinigunSlot,
          loaderTurnedAround: this.loaderTurnedAround,
          minigunSpin: this.minigunSpin,
          hp: this.playerHp,
          downed: this.downed,
          falling: this.fallingWarning,
        });
      }
      if (this.callbacks.onPlayerSyncNetwork) {
        this.callbacks.onPlayerSyncNetwork({
          x: this.playerPos.x,
          y: this.playerPos.y,
          z: this.playerPos.z,
          yaw: this.inVehicle ? this.vehicleYaw : this.yaw,
          onFoot: !this.inVehicle,
          climbHeight: this.climbAltitude,
          hp: this.playerHp,
          downed: this.downed,
          vehicleId: this.selectedVehicleId,
          crewRole: vehicle.crewRoles[this.activeRoleIndex] || 'Driver',
        });
      }
    }

    // Host authoritative binary broadcasts (20Hz world + 12Hz enemies)
    if (this.netRole === 'host') {
      this.hostWorldBroadcastThrottle += dt;
      if (this.hostWorldBroadcastThrottle >= 0.05) {
        this.hostWorldBroadcastThrottle = 0;
        this.callbacks.onHostWorldBroadcast?.(
          this.elapsedSeconds,
          this.titanActionTimer,
          this.titanShaking
        );
      }

      this.hostEnemyBroadcastThrottle += dt;
      if (this.hostEnemyBroadcastThrottle >= 0.083) {
        this.hostEnemyBroadcastThrottle = 0;
        this.callbacks.onHostEnemiesBroadcast?.(
          this.elapsedSeconds,
          this.enemies.map((e) => ({
            id: e.id,
            type: e.type,
            hp: Math.max(0, Math.round(e.hp)),
            maxHp: e.maxHp,
            x: e.x,
            y: e.y,
            z: e.z,
            altitude: e.altitude,
            angle: e.angle,
            stunned: e.stunTimer > 0,
            ko: e.koTimer > 0,
          }))
        );
      }
    }
  }

  private emitHostBossSnapshot() {
    if (this.netRole !== 'host') return;
    this.callbacks.onHostBossSync?.({
      bossHp: Math.round(this.bossHp),
      bossArmor: Math.round(this.bossArmor),
      skullArmor: Math.round(this.skullArmor),
      phase: this.phase,
      titanShaking: this.titanShaking,
      titanAttackWarning: this.titanAttackWarning,
      bossStunTimer: this.bossStunTimer,
      bossMarkedTimer: this.bossMarkedTimer,
      destroyedBuildingsMask: this.destroyedBuildingsMask,
    });
  }

  private updateOutdoorGameplay(
    dt: number,
    elapsed: number,
    boss: ReturnType<typeof getBossById>,
    vehicle: ReturnType<typeof getVehicleById>,
    scaling: ReturnType<typeof computeScalingProfile>
  ) {
    const moveFwd = (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) - (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0);
    const moveSide = (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) - (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0);
    const engineMult = 1 + (this.progression.upgrades.enginePower || 0) * 0.1;

    // Keyboard look/turret turn fallback ([ / ])
    const turnDir = (this.keys.has('BracketLeft') ? 1 : 0) - (this.keys.has('BracketRight') ? 1 : 0);
    if (turnDir !== 0) {
      if (this.inVehicle) {
        const seat = this.getActiveSeat();
        const isFreelook = this.rightMouseDown || this.freelookToggle;
        if (seat?.kind === 'gunner' && !isFreelook) {
          this.turretYaw += turnDir * dt * 1.6;
        } else {
          this.headYaw += turnDir * dt * 1.6;
        }
      } else {
        this.yaw += turnDir * dt * 1.6;
      }
    }

    // Titan animation & periodic attacks (Host-authoritative in multiplayer)
    const titanH = boss.heightMeters * TITAN_VISUAL_SCALE;
    if (this.titanRig && this.bossStunTimer <= 0) {
      this.titanStepTimer += dt;
      animateTitanRig(this.titanRig, elapsed, dt, false);
      this.titanRig.skullPlate.visible = this.skullArmor > 0;

      if (this.netRole !== 'peer') {
        if (this.titanStepTimer > 5.5) {
          this.titanStepTimer = 0;
          soundEngine.playTitanFootstep();
          this.trauma = Math.min(1, this.trauma + 0.32);
          // Destroy nearby building
          const intactIdx = this.buildings.findIndex((b) => !b.destroyed);
          if (intactIdx >= 0) {
            this.buildings[intactIdx].destroyed = true;
            if (intactIdx < 30) {
              this.destroyedBuildingsMask |= 1 << intactIdx;
            }
            this.emitHostBossSnapshot();
          }
        }

        // Titan attack & shake warnings
        this.titanActionTimer -= dt;
        const anyClimber =
          this.onTitanSurface ||
          Boolean(this.networkRoom?.vehicles.some((v) => v.grappled || v.onTitanSurface)) ||
          Boolean(this.networkRoom?.players.some((p) => p.onTitanSurface));

        if (this.titanActionTimer <= 1.6 && this.titanActionTimer > 0) {
          const nextWarn = anyClimber
            ? 'TITAN SHAKING — HOLD SHIFT TO BRACE!'
            : 'INCOMING TITAN SLAM — EVADE!';
          if (this.titanAttackWarning !== nextWarn) {
            this.titanAttackWarning = nextWarn;
            this.emitHostBossSnapshot();
          }
        }
        if (this.titanActionTimer <= 0) {
          this.titanActionTimer = 8.5;
          this.titanAttackWarning = null;
          if (anyClimber) {
            this.titanShaking = true;
            this.titanShakeTimer = 2.6;
            soundEngine.playWarningAlarm();
          } else {
            // Ground shockwave
            const dist = Math.hypot(this.playerPos.x, this.playerPos.z);
            if (dist < 235) {
              this.applyPlayerDamage(this.inVehicle ? 48 : 26);
            }
            _v1.set(0, 6, 40);
            this.spawnBurst(_v1, 0xf97316, 18, 35);
            soundEngine.playImpact(true);
            this.trauma = 0.65;
          }
          this.emitHostBossSnapshot();
        }
      }
    }

    // Collapse damaged instanced buildings
    if (this.buildingInst) {
      let bldgDirty = false;
      for (const b of this.buildings) {
        if (b.destroyed && b.collapseProgress < 1) {
          b.collapseProgress = Math.min(1, b.collapseProgress + dt * 0.8);
          _v1.set(b.x, (b.height / 2) * (1 - b.collapseProgress * 0.85), b.z);
          _euler.set(0, 0, b.collapseProgress * 0.45);
          _quat.setFromEuler(_euler);
          _scale.set(b.width, b.height, b.width);
          _mat.compose(_v1, _quat, _scale);
          this.buildingInst.setMatrixAt(b.index, _mat);
          bldgDirty = true;
        }
      }
      if (bldgDirty) {
        this.buildingInst.instanceMatrix.needsUpdate = true;
      }
    }

    // Titan shake grip test
    if (this.titanShaking) {
      if (this.netRole !== 'peer') {
        this.titanShakeTimer -= dt;
      }
      const brace = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
      const gripRes = stepClimbingGrip({
        currentGrip: this.grip,
        maxGrip: 100,
        titanShaking: true,
        holdingBrace: brace,
        dt,
        hasClimbingVehicle: this.inVehicle && Boolean(vehicle.canClimb),
      });
      this.grip = gripRes.grip;
      if (gripRes.knockedOff && this.onTitanSurface && !this.inVehicle) {
        this.onTitanSurface = false;
        this.fallingWarning = true;
        this.rescueTimer = 3.5;
        soundEngine.playWarningAlarm();
      }
      if (this.netRole !== 'peer' && this.titanShakeTimer <= 0) {
        this.titanShaking = false;
        this.emitHostBossSnapshot();
      }
    } else {
      this.grip = Math.min(100, this.grip + dt * 16);
    }

    // Periodic monster waves emerging from Titan body pores (Host-authoritative in multiplayer)
    if (this.netRole !== 'peer') {
      this.enemySpawnWaveTimer -= dt;
      if (this.enemySpawnWaveTimer <= 0) {
        this.enemySpawnWaveTimer = this.vehicleGrappled ? 4.2 : 6.5;
        if (this.enemies.length < 14) {
          this.spawnTitanEnemies(this.vehicleGrappled ? 3 : 2, this.vehicleGrappled || this.onTitanSurface);
        }
      }
    }

    // Revive downed teammate within 12m with [E]
    if (this.netRole !== 'solo' && !this.downed && this.networkRoom && this.justPressed.has('KeyE')) {
      const downedMate = this.networkRoom.players.find(
        (p) =>
          p.id !== this.localPeerId &&
          p.downed &&
          Math.hypot(p.x - this.playerPos.x, p.y - this.playerPos.y, p.z - this.playerPos.z) < 12
      );
      if (downedMate) {
        this.callbacks.onRescuePlayerNetwork?.(downedMate.id);
        soundEngine.playPuzzleChime(true);
      }
    }

    // Falling rescue window!
    if (this.fallingWarning) {
      this.rescueTimer -= dt;
      this.climbAltitude = Math.max(0, this.climbAltitude - dt * 55);
      this.playerPos.y = this.climbAltitude;
      if (this.justPressed.has('KeyE') || this.justPressed.has('Space')) {
        // Emergency grapple catch!
        this.fallingWarning = false;
        this.onTitanSurface = true;
        this.grip = 65;
        soundEngine.playPuzzleChime(false);
      } else if (this.rescueTimer <= 0 || this.climbAltitude <= 0) {
        this.fallingWarning = false;
        this.climbAltitude = 0;
        this.playerPos.y = 0;
        this.applyPlayerDamage(42);
      }
    } else if (this.inVehicle) {
      const seat = this.getActiveSeat();
      const seatKind = seat?.kind ?? 'driver';
      const canDrive = canSeatDriveVehicle(seatKind);
      const driveFwd = canDrive ? moveFwd : 0;
      const driveSide = canDrive ? moveSide : 0;
      const distToTitan = Math.hypot(this.playerPos.x, this.playerPos.z);

      const grappleRange = Math.max(880, titanH * 0.26);

      // Grapple onto Titan [E] or Breach Skull at Head [E] (Driver-controlled in shared vehicle)
      if (this.justPressed.has('KeyE')) {
        if (!this.vehicleGrappled && canDrive && distToTitan < grappleRange) {
          this.vehicleGrappled = true;
          this.onTitanSurface = true;
          this.phase = 'climbing';
          this.grappleStartPos.copy(this.playerPos);
          this.grapplePullProgress = 0;
          const rawAngle = Math.atan2(this.playerPos.x, this.playerPos.z);
          this.climbAltitude = Math.max(95, this.playerPos.y + 65);
          const lock = this.sampleTitanSurface(this.climbAltitude, rawAngle, titanH, 2.2, true, true);
          this.climbAngle = lock.snappedAngle;
          this.titanSurfacePos.set(lock.sample.x, lock.sample.y, lock.sample.z);
          this.vehicleYaw = Math.atan2(lock.sample.nx, lock.sample.nz);
          this.spawnBurst(this.titanSurfacePos, 0x38bdf8, 22, 34);
          soundEngine.playImpact(true);
          if (this.netRole !== 'peer') {
            this.spawnTitanEnemies(6, true);
          }
          if (this.netRole !== 'solo' && this.localVehicleEntityId) {
            this.callbacks.onVehicleGrappleNetwork?.(
              this.localVehicleEntityId,
              this.titanSurfacePos.x,
              this.titanSurfacePos.y,
              this.titanSurfacePos.z,
              this.vehicleYaw,
              this.climbAltitude,
              this.climbAngle
            );
          }
        } else if (this.vehicleGrappled && this.climbAltitude >= titanH * 0.85) {
          this.enterCranialInterior();
          if (this.netRole === 'host') {
            this.emitHostBossSnapshot();
          } else if (this.netRole === 'peer') {
            this.callbacks.onBossDamageNetwork?.(0, 0, 0, 'cranial_interior');
          }
          return;
        }
      }

      const isSharedPassenger = this.netRole !== 'solo' && !canDrive;

      if (isSharedPassenger) {
        // Non-driver crewmates track the Driver's streamed transform smoothly via updateRemoteEntities()
        if (this.vehicleGrappled) {
          this.phase = this.climbAltitude >= titanH * 0.85 ? 'skull_breach' : 'climbing';
        }
      } else if (this.vehicleGrappled) {
        // Only the Driver seat can drive UP & DOWN the 2x colossal Titan toward its head
        const climbSpeed = Math.max(175, vehicle.speed * 7.8) * engineMult;
        this.climbAltitude = THREE.MathUtils.clamp(
          this.climbAltitude + driveFwd * climbSpeed * dt,
          45,
          titanH * 0.90
        );
        this.climbAngle += driveSide * dt * 0.34;

        // Raycast directly onto the Titan's actual 3D body surface so treads sit FLUSH on the hide (zero floating!)
        const surface = this.sampleTitanSurface(this.climbAltitude, this.climbAngle, titanH, 2.2, true, true);
        // Smoothly pull angle toward the real leg/torso mesh if steering across a leg gap
        const dSnap = Math.atan2(
          Math.sin(surface.snappedAngle - this.climbAngle),
          Math.cos(surface.snappedAngle - this.climbAngle)
        );
        this.climbAngle += dSnap * Math.min(1, dt * 7);
        this.titanSurfacePos.set(surface.sample.x, surface.sample.y, surface.sample.z);

        // Align tank yaw to the real outward surface normal so the belly presses perpendicular & flush against the leg/torso
        const targetYaw = Math.atan2(surface.sample.nx, surface.sample.nz);
        const yawDiff = Math.atan2(Math.sin(targetYaw - this.vehicleYaw), Math.cos(targetYaw - this.vehicleYaw));
        this.vehicleYaw += yawDiff * Math.min(1, dt * 10);

        if (this.grapplePullProgress < 1) {
          this.grapplePullProgress = stepGrappleReelIn(this.grapplePullProgress, dt, 0.42);
          const ease = 1 - Math.pow(1 - this.grapplePullProgress, 3);
          this.playerPos.lerpVectors(this.grappleStartPos, this.titanSurfacePos, ease);
          if (this.grapplePullProgress >= 1) {
            this.trauma = Math.min(1, this.trauma + 0.32);
            this.spawnBurst(this.titanSurfacePos, 0xfbbf24, 14, 18);
          }
        } else {
          this.playerPos.x = THREE.MathUtils.damp(this.playerPos.x, this.titanSurfacePos.x, 14, dt);
          this.playerPos.y = THREE.MathUtils.damp(this.playerPos.y, this.titanSurfacePos.y, 16, dt);
          this.playerPos.z = THREE.MathUtils.damp(this.playerPos.z, this.titanSurfacePos.z, 14, dt);
        }

        this.climbPitch = THREE.MathUtils.damp(this.climbPitch, surface.sample.pitch, 9, dt);
        this.phase = this.climbAltitude >= titanH * 0.85 ? 'skull_breach' : 'climbing';
      } else {
        // Only the Driver seat can steer or drive the vehicle on the ground
        const steerRate = 1.45 * engineMult;
        this.vehicleYaw -= driveSide * steerRate * dt;

        const spd = vehicle.speed * 3.4 * engineMult;
        const sinV = Math.sin(this.vehicleYaw);
        const cosV = Math.cos(this.vehicleYaw);
        const vx = -sinV * driveFwd * spd;
        const vz = -cosV * driveFwd * spd;

        const nextX = THREE.MathUtils.clamp(this.playerPos.x + vx * dt, -2200, 2200);
        const nextZ = THREE.MathUtils.clamp(this.playerPos.z + vz * dt, -2200, 2200);
        const nextDist = Math.hypot(nextX, nextZ);
        const groundStopR = 395;
        if (nextDist < groundStopR && !vehicle.canFly) {
          // Stop cleanly right at the 2x colossal Titan's massive feet/ankles so player grapples onto it with [E]
          this.playerPos.x = (nextX / Math.max(1, nextDist)) * groundStopR;
          this.playerPos.z = (nextZ / Math.max(1, nextDist)) * groundStopR;
        } else {
          this.playerPos.x = nextX;
          this.playerPos.z = nextZ;
        }

        if (vehicle.canFly) {
          const flyUp = canDrive ? (this.keys.has('Space') ? 1 : 0) - (this.keys.has('ControlLeft') ? 1 : 0) : 0;
          this.playerPos.y = THREE.MathUtils.clamp(this.playerPos.y + flyUp * 115 * dt, 2, titanH + 80);
          this.climbAltitude = this.playerPos.y;
        } else {
          this.playerPos.y = THREE.MathUtils.damp(this.playerPos.y, 0, 5, dt);
          this.climbAltitude = this.playerPos.y;
        }
        this.climbPitch = THREE.MathUtils.damp(this.climbPitch, 0, 8, dt);
      }

      if (this.playerVehicleGroup) {
        this.playerVehicleGroup.visible = false;
        this.playerVehicleGroup.position.copy(this.playerPos);
        this.playerVehicleGroup.rotation.order = 'YXZ';
        this.playerVehicleGroup.rotation.set(this.climbPitch, this.vehicleYaw, 0);
      }
      this.parkedVehiclePos.copy(this.playerPos);
      this.playerOperativeGroup.visible = false;
      if (this.vehicleInteriorRig) this.vehicleInteriorRig.root.visible = true;
      this.fpRifleGroup.visible = false;
      this.animateVehicleIdle(dt);

      // Special ability [Q] (only Gunner/Loader, not Driver)
      if (this.justPressed.has('KeyQ') && this.specialCooldown <= 0 && seatKind !== 'driver') {
        this.activateVehicleSpecial(vehicle, boss);
      }

      // Per-seat shooting policy: Driver & Mechanic cannot shoot; Main Gunner shoots large cannon; Loader shoots active pintle minigun (only when manning gun!)
      const weaponCfg = getSeatWeaponConfig(seatKind, vehicle);
      const fireInput =
        weaponCfg.canShoot &&
        !(seatKind === 'loader' && (this.loaderTurnedAround || this.minigunReloadActive)) &&
        (this.mouseDown || this.keys.has('Space') || this.justPressed.has('Space'));
      const cooldownReady =
        weaponCfg.weaponType === 'minigun' ? this.minigunCooldown <= 0 : this.fireCooldown <= 0;
      if (fireInput && cooldownReady && !this.reloading) {
        const hasAmmo = weaponCfg.consumesMainAmmo
          ? this.ammo > 0
          : this.minigunAmmoMap[this.activeMinigunSlot] > 0;
        if (hasAmmo) {
          this.fireVehicleWeapon(vehicle, weaponCfg);
        }
      }
    } else {
      // On-foot operative movement + climbing (first-person)!
      if (this.playerVehicleGroup) {
        this.playerVehicleGroup.visible = true;
        this.playerVehicleGroup.position.copy(this.parkedVehiclePos);
        this.playerVehicleGroup.rotation.order = 'YXZ';
        this.playerVehicleGroup.rotation.set(this.climbPitch, this.vehicleYaw, 0);
      }
      this.playerOperativeGroup.visible = false;
      if (this.vehicleInteriorRig) this.vehicleInteriorRig.root.visible = false;
      this.fpRifleGroup.visible = true;

      const distToTitan = Math.hypot(this.playerPos.x, this.playerPos.z);
      const footGrappleRange = Math.max(620, titanH * 0.2);

      // Grapple onto Titan [E]
      if (this.justPressed.has('KeyE')) {
        if (!this.onTitanSurface && distToTitan < footGrappleRange) {
          this.onTitanSurface = true;
          this.phase = 'climbing';
          const rawAngle = Math.atan2(this.playerPos.x, this.playerPos.z);
          this.climbAltitude = Math.max(45, this.playerPos.y + 32);
          const lock = this.sampleTitanSurface(this.climbAltitude, rawAngle, titanH, 1.4, false, true);
          this.climbAngle = lock.snappedAngle;
          this.playerPos.set(lock.sample.x, lock.sample.y, lock.sample.z);
          soundEngine.playImpact(false);
        } else if (this.onTitanSurface && this.climbAltitude >= titanH * 0.85) {
          if (this.skullArmor <= 0) {
            this.enterCranialInterior();
            return;
          } else {
            // Melee/breach charge on skull plate
            this.skullArmor = Math.max(0, this.skullArmor - 420);
            this.spawnBurst(this.playerPos, 0xfbbf24, 15, 25);
            soundEngine.playImpact(true);
            if (this.skullArmor <= 0) {
              this.enterCranialInterior();
              return;
            }
          }
        }
      }

      if (this.onTitanSurface) {
        const climbSpeed = 148 * engineMult;
        this.climbAltitude = THREE.MathUtils.clamp(
          this.climbAltitude + moveFwd * climbSpeed * dt,
          16,
          titanH * 0.94
        );
        this.climbAngle += moveSide * dt * 0.55;
        const surf = this.sampleTitanSurface(this.climbAltitude, this.climbAngle, titanH, 1.4, false, true);
        const dSnap = Math.atan2(
          Math.sin(surf.snappedAngle - this.climbAngle),
          Math.cos(surf.snappedAngle - this.climbAngle)
        );
        this.climbAngle += dSnap * Math.min(1, dt * 7);
        this.playerPos.x = THREE.MathUtils.damp(this.playerPos.x, surf.sample.x, 14, dt);
        this.playerPos.y = THREE.MathUtils.damp(this.playerPos.y, surf.sample.y, 16, dt);
        this.playerPos.z = THREE.MathUtils.damp(this.playerPos.z, surf.sample.z, 14, dt);
        if (this.climbAltitude >= titanH * 0.85) {
          this.phase = 'skull_breach';
        } else {
          this.phase = 'climbing';
        }
      } else {
        const runSpeed = 28 * engineMult;
        const sinY = Math.sin(this.yaw);
        const cosY = Math.cos(this.yaw);
        this.playerPos.x = THREE.MathUtils.clamp(this.playerPos.x + (-sinY * moveFwd + cosY * moveSide) * runSpeed * dt, -2200, 2200);
        this.playerPos.z = THREE.MathUtils.clamp(this.playerPos.z + (-cosY * moveFwd - sinY * moveSide) * runSpeed * dt, -2200, 2200);
        this.playerPos.y = 0;
      }

      // Operative rifle fire aligned to first-person reticle
      if ((this.mouseDown || this.keys.has('Space') || this.justPressed.has('Space')) && this.fireCooldown <= 0) {
        this.fireCooldown = 0.18;
        this.weaponRecoil = 1;
        const cosP = Math.cos(this.pitch);
        _v1.set(this.playerPos.x, this.playerPos.y + 1.55, this.playerPos.z);
        _v2.set(-Math.sin(this.yaw) * cosP, Math.sin(this.pitch), -Math.cos(this.yaw) * cosP).normalize();
        this.fireProjectile(_v1, _v2, 340, 0xfbbf24, true, false, 0.65);
        soundEngine.playWeaponFire('rifle');
      }
    }

    // Update viewmodel recoil, spinning minigun, Loader rear loading station, articulated crew arms & physical seat camera
    this.weaponRecoil = Math.max(0, this.weaponRecoil - dt * 5.2);
    this.minigunSpin = Math.max(0, this.minigunSpin - dt * 18);
    this.repairFlashTimer = Math.max(0, this.repairFlashTimer - dt);

    const reloadProg = this.reloading ? Math.min(1, this.reloadTimer / vehicle.reloadTime) : 0;

    if (this.inVehicle && this.vehicleInteriorRig) {
      const rig = this.vehicleInteriorRig;
      const seat = this.getActiveSeat();
      const seatKind = seat?.kind ?? 'driver';
      const canDriveNow = canSeatDriveVehicle(seatKind);

      // Step Loader Main Cannon Rear Breech Station & Minigun Mechanical Reload Workbench
      const isLoaderRearActive = seatKind === 'loader' && this.loaderTurnedAround;
      const isMinigunReloadNow = seatKind === 'loader' && this.minigunReloadActive;
      this.loaderTurnBlend = THREE.MathUtils.damp(this.loaderTurnBlend, isLoaderRearActive ? 1 : 0, 9.5, dt);
      const activeMgMount = rig.loaderMiniguns[this.activeMinigunSlot];

      if (seatKind === 'loader') {
        const tankShakingNow = this.titanShaking || this.trauma > 0.22;

        // 1. Main Cannon Rear Breech (Hold-to-Dispense + 2D Shell Aim)
        const stStep = stepLoaderStation(this.loaderStation, dt, elapsed, tankShakingNow);
        this.loaderStation = stStep.state;
        if (stStep.justDispensedShell || stStep.justClankedRim) {
          soundEngine.playImpact(false);
        }
        if (stStep.justLoadedShell) {
          this.completeRearShellLoad();
        }

        // 2. In-Situ Minigun Reload (Hold Left Click to cock & hold chamber -> Hold [Space] + move mouse for ammo -> Crank 3 turns)
        if (isMinigunReloadNow) {
          const chamberHeld = this.isChamberHoldInputActive();
          if (
            (this.minigunReload.stage === 'chamber_held' || this.minigunReload.stage === 'aim_ammo') &&
            !chamberHeld
          ) {
            const slamRes = setMinigunChamberHeld(this.minigunReload, false);
            this.minigunReload = slamRes.state;
            if (slamRes.slammedShut) {
              soundEngine.playImpact(false);
            }
          } else if (this.minigunReload.stage === 'chamber_held' && chamberHeld && this.keys.has('Space')) {
            this.minigunReload = grabMinigunAmmoBox(this.minigunReload);
          } else if (this.minigunReload.stage === 'aim_ammo' && !this.keys.has('Space')) {
            const rel = releaseMinigunAmmoBox(this.minigunReload);
            this.minigunReload = rel.state;
            if (rel.justDroppedAmmo || rel.clankedRim) {
              soundEngine.playImpact(false);
            }
            if (rel.justDroppedAmmo && this.mgLeftMouseDown) {
              this.mgDraggingCrank = true;
              const hub = this.getMinigunCrankScreenCenter();
              this.mgPrevCrankAngle = Math.atan2(this.lastMouseY - hub.y, this.lastMouseX - hub.x);
            }
          }
          const mgStep = stepMinigunReload(
            this.minigunReload,
            dt,
            elapsed,
            tankShakingNow,
            this.mgDraggingBolt
          );
          this.minigunReload = mgStep.state;
          if (mgStep.justDroppedAmmo || mgStep.justClankedRim) {
            soundEngine.playImpact(false);
          }
          if (mgStep.justDroppedAmmo && this.mgLeftMouseDown) {
            this.mgDraggingCrank = true;
            const hub = this.getMinigunCrankScreenCenter();
            this.mgPrevCrankAngle = Math.atan2(this.lastMouseY - hub.y, this.lastMouseX - hub.x);
          }
        }
      }

      // Smooth damped driving/steering & gunner aim velocity for tactile arm animations
      const targetSteer = canDriveNow ? moveSide : 0;
      const targetThrottle = canDriveNow ? moveFwd : 0;
      this.animSteer = THREE.MathUtils.damp(this.animSteer, targetSteer, 11, dt);
      this.animThrottle = THREE.MathUtils.damp(this.animThrottle, targetThrottle, 9, dt);
      this.animSpeedRatio = THREE.MathUtils.damp(
        this.animSpeedRatio,
        Math.min(1, Math.hypot(targetSteer, targetThrottle)),
        6,
        dt
      );

      const safeDt = Math.max(0.008, dt);
      const turretYawRate = (this.turretYaw - this.prevTurretYaw) / safeDt;
      const gunPitchRate = (this.gunPitch - this.prevGunPitch) / safeDt;
      this.prevTurretYaw = this.turretYaw;
      this.prevGunPitch = this.gunPitch;

      rig.root.rotation.order = 'YXZ';
      rig.root.position.copy(this.playerPos);
      rig.root.rotation.set(this.climbPitch, this.vehicleYaw, 0);
      rig.grappleCablesGroup.visible = this.vehicleGrappled;
      if (this.vehicleGrappled) {
        rig.grappleCablesGroup.position.y = Math.sin(elapsed * 28) * 0.012;
      }
      rig.turretGroup.rotation.y = this.turretYaw;
      rig.gunnerSightGroup.rotation.x = this.gunPitch;
      rig.breechGroup.rotation.x = this.gunPitch * 0.35;
      rig.breechGroup.position.z = 0.25 + this.weaponRecoil * 0.48;

      // Aim & spin the currently manned Loader pintle minigun (Left / Back / Right)
      activeMgMount.barrels.rotation.z += this.minigunSpin * dt;
      if (seatKind === 'loader' && !isLoaderRearActive) {
        if (isMinigunReloadNow) {
          // Level the real mounted pintle gun cleanly so the in-situ reload collar sits flush on the receiver
          activeMgMount.group.rotation.y = activeMgMount.defaultYaw;
          activeMgMount.group.rotation.x = 0.04;
        } else {
          const dYaw = Math.atan2(
            Math.sin(this.headYaw - activeMgMount.defaultYaw),
            Math.cos(this.headYaw - activeMgMount.defaultYaw)
          );
          activeMgMount.group.rotation.y = activeMgMount.defaultYaw + THREE.MathUtils.clamp(dYaw, -0.5, 0.5);
          activeMgMount.group.rotation.x = THREE.MathUtils.clamp(this.headPitch, -0.25, 0.55);
        }
      }

      const mgReloadLabel = isMinigunReloadNow
        ? this.minigunReload.stage === 'cock_chamber'
          ? 'HOLD LMB + DRAG'
          : this.minigunReload.stage === 'chamber_held'
            ? 'HOLD SPACE + MOVE'
            : this.minigunReload.stage === 'aim_ammo'
              ? 'AIM INTO CHAMBER'
              : this.minigunReload.stage === 'crank_feed'
                ? `CRANK ${Math.floor(this.minigunReload.crankTurns)}/${MG_REQUIRED_CRANK_TURNS}`
                : 'BELT LOADED!'
        : undefined;

      rig.updateAmmoMonitor(
        this.ammo,
        this.maxAmmo,
        this.minigunAmmoMap,
        this.maxMinigunAmmo,
        this.activeMinigunSlot,
        this.reloading || (isLoaderRearActive && this.loaderStation.stage === 'aiming_shell'),
        isLoaderRearActive ? this.loaderStation.insertDepth : this.reloading ? reloadProg : 1,
        isMinigunReloadNow,
        mgReloadLabel
      );

      const gunnerFiring =
        seatKind === 'gunner' && (this.mouseDown || this.keys.has('Space') || this.justPressed.has('Space'));

      rig.crewArms.updateAnimations({
        activeSeatKind: seatKind,
        steerInput: this.animSteer,
        throttleInput: this.animThrottle,
        speedRatio: this.animSpeedRatio,
        turretYawRate,
        gunPitchRate,
        gunnerFiring,
        weaponRecoil: this.weaponRecoil,
        reloading: this.reloading,
        reloadProgress: reloadProg,
        loaderTurnedAround: seatKind === 'loader' && this.loaderTurnBlend > 0.45,
        loaderStationState: this.loaderStation,
        minigunReloadActive: isMinigunReloadNow,
        minigunReloadState: this.minigunReload,
        activeMinigunMount: activeMgMount,
        activeMinigunAmmo: this.minigunAmmoMap[this.activeMinigunSlot],
        maxMinigunAmmo: this.maxMinigunAmmo,
        ammo: this.ammo,
        maxAmmo: this.maxAmmo,
        minigunSpin: this.minigunSpin,
        repairFlash: this.repairFlashTimer,
        elapsed,
        extBarrel: rig.extBarrel,
        loaderMinigunGroup: activeMgMount.group,
        hullGroup: rig.hullGroup,
      });

      rig.root.updateMatrixWorld(true);

      // Dynamic Gunshot Muzzle Flash Lighting (illuminates both interior cabin/arms and exterior ground/crawlers!)
      this.cannonFlashIntensity = stepMuzzleFlash(this.cannonFlashIntensity, dt, 7.5);
      this.minigunFlashIntensity = stepMuzzleFlash(this.minigunFlashIntensity, dt, 11.5);
      const cannonFlicker = this.cannonFlashIntensity > 0.01 ? 0.92 + Math.sin(elapsed * 95) * 0.08 : 0;
      rig.cannonFlashExtLight.intensity = this.cannonFlashIntensity * 650 * cannonFlicker;
      rig.cannonFlashIntLight.intensity = this.cannonFlashIntensity * 115 * cannonFlicker;

      _v1.set(0, 0.03, -1.35);
      activeMgMount.group.localToWorld(_v1);
      rig.hullGroup.worldToLocal(_v1);
      rig.minigunFlashExtLight.position.copy(_v1);

      _v1.set(0, 0.22, -0.12);
      activeMgMount.group.localToWorld(_v1);
      rig.hullGroup.worldToLocal(_v1);
      rig.minigunFlashIntLight.position.copy(_v1);

      const mgFlicker = this.minigunFlashIntensity > 0.01 ? 0.88 + Math.abs(Math.sin(elapsed * 115)) * 0.22 : 0;
      rig.minigunFlashExtLight.intensity = this.minigunFlashIntensity * 260 * mgFlicker;
      rig.minigunFlashIntLight.intensity = this.minigunFlashIntensity * 78 * mgFlicker;

      const isFreelook = this.rightMouseDown || this.freelookToggle;

      if (seat && seat.inTurret) {
        if (!isFreelook) {
          this.setCameraFromLocal(rig.turretGroup, seat.eyeLocal, 0, this.gunPitch);
        } else {
          _v1.set(seat.eyeLocal.x - 0.35, seat.eyeLocal.y, seat.eyeLocal.z + 0.78);
          this.setCameraFromLocal(rig.turretGroup, _v1, this.headYaw, this.headPitch);
        }
      } else if (seat) {
        if (seatKind === 'loader') {
          const targetEye = isLoaderRearActive ? rig.loaderMiniguns.left.eyeLocal : activeMgMount.eyeLocal;
          this.loaderEyeCurrent.x = THREE.MathUtils.damp(this.loaderEyeCurrent.x, targetEye.x, 12, dt);
          this.loaderEyeCurrent.y = THREE.MathUtils.damp(this.loaderEyeCurrent.y, targetEye.y, 12, dt);
          this.loaderEyeCurrent.z = THREE.MathUtils.damp(this.loaderEyeCurrent.z, targetEye.z, 12, dt);

          if (this.loaderTurnBlend > 0.005) {
            // Smooth shortest-arc turn to Rear Cannon Breech Station (-PI/2)
            const hitShake = this.loaderStation.hitShakeIntensity;
            const shakeYaw = hitShake * Math.sin(elapsed * 33) * 0.032;
            const shakePitch = hitShake * Math.cos(elapsed * 29) * 0.025;
            const targetRearYaw = -Math.PI / 2;
            const deltaRear = Math.atan2(
              Math.sin(targetRearYaw - this.headYaw),
              Math.cos(targetRearYaw - this.headYaw)
            );
            const camYaw = this.headYaw + deltaRear * this.loaderTurnBlend + shakeYaw;
            const camPitch = THREE.MathUtils.lerp(this.headPitch, -0.04, this.loaderTurnBlend) + shakePitch;
            this.setCameraFromLocal(rig.hullGroup, this.loaderEyeCurrent, camYaw, camPitch);
          } else if (isMinigunReloadNow) {
            // Subtle lean over the real 3D pintle minigun keeping both flanking wall monitors 100% uncropped!
            const hitShake = this.minigunReload.hitShakeIntensity;
            const shakeYaw = hitShake * Math.sin(elapsed * 35) * 0.03;
            const shakePitch = hitShake * Math.cos(elapsed * 31) * 0.024;
            this.loaderReloadEye.set(
              this.loaderEyeCurrent.x - Math.sin(activeMgMount.defaultYaw) * 0.09,
              this.loaderEyeCurrent.y + 0.01,
              this.loaderEyeCurrent.z - Math.cos(activeMgMount.defaultYaw) * 0.09
            );
            this.setCameraFromLocal(
              rig.hullGroup,
              this.loaderReloadEye,
              activeMgMount.defaultYaw + shakeYaw,
              -0.17 + shakePitch
            );
          } else {
            this.setCameraFromLocal(rig.hullGroup, this.loaderEyeCurrent, this.headYaw, this.headPitch);
          }
        } else {
          this.setCameraFromLocal(rig.hullGroup, seat.eyeLocal, this.headYaw, this.headPitch);
        }
      }
    } else {
      this.cannonFlashIntensity = 0;
      this.minigunFlashIntensity = 0;
      if (this.vehicleInteriorRig) {
        this.vehicleInteriorRig.cannonFlashExtLight.intensity = 0;
        this.vehicleInteriorRig.cannonFlashIntLight.intensity = 0;
        this.vehicleInteriorRig.minigunFlashExtLight.intensity = 0;
        this.vehicleInteriorRig.minigunFlashIntLight.intensity = 0;
      }
      this.camera.up.set(0, 1, 0);
      const moveRatio = Math.min(1, Math.hypot(moveFwd, moveSide));
      this.fpRifleRig.updateAnimation({
        moveRatio,
        climbing: this.onTitanSurface,
        recoil: this.weaponRecoil,
        reloading: this.reloading,
        reloadProgress: reloadProg,
        elapsed,
      });

      // First-person operative eye camera (on ground or climbing Titan)
      const sinY = Math.sin(this.yaw);
      const cosY = Math.cos(this.yaw);
      const cosP = Math.cos(this.pitch);
      const eyeY = 1.85;
      const climbOutX = !this.inVehicle && this.onTitanSurface ? Math.sin(this.climbAngle) * 2.4 : 0;
      const climbOutZ = !this.inVehicle && this.onTitanSurface ? Math.cos(this.climbAngle) * 2.4 : 0;

      this.camera.position.set(
        this.playerPos.x + climbOutX,
        this.playerPos.y + eyeY,
        this.playerPos.z + climbOutZ
      );
      this.camera.lookAt(
        this.camera.position.x - sinY * cosP * 80,
        this.camera.position.y + Math.sin(this.pitch) * 80,
        this.camera.position.z - cosY * cosP * 80
      );
    }

    // Trigger head breach if Titan HP is below 25% and player is near head
    if (this.bossHp <= 0 && this.phase !== 'cranial_interior') {
      this.bossHp = Math.round(this.bossMaxHp * 0.15);
      this.enterCranialInterior();
    }
    void scaling;
  }

  private setCameraFromLocal(parent: THREE.Object3D, eyeLocal: THREE.Vector3, lookYawLocal: number, lookPitchLocal: number) {
    const cosP = Math.cos(lookPitchLocal);
    _v1.copy(eyeLocal);
    parent.localToWorld(_v1);
    _v2.set(
      eyeLocal.x - Math.sin(lookYawLocal) * cosP * 40,
      eyeLocal.y + Math.sin(lookPitchLocal) * 40,
      eyeLocal.z - Math.cos(lookYawLocal) * cosP * 40
    );
    parent.localToWorld(_v2);
    parent.getWorldQuaternion(_quat);
    this.camera.up.set(0, 1, 0).applyQuaternion(_quat);
    this.camera.position.copy(_v1);
    this.camera.lookAt(_v2);
  }

  private updateCranialGameplay(
    dt: number,
    elapsed: number,
    scaling: ReturnType<typeof computeScalingProfile>
  ) {
    this.playerOperativeGroup.visible = false;
    if (this.vehicleInteriorRig) this.vehicleInteriorRig.root.visible = false;
    this.fpRifleGroup.visible = true;

    const moveFwd = (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) - (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0);
    const moveSide = (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) - (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0);
    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);
    const cosP = Math.cos(this.pitch);
    const speed = 20;

    this.playerPos.x = THREE.MathUtils.clamp(this.playerPos.x + (-sinY * moveFwd + cosY * moveSide) * speed * dt, -30, 30);
    this.playerPos.z = THREE.MathUtils.clamp(this.playerPos.z + (-cosY * moveFwd - sinY * moveSide) * speed * dt, -30, 30);
    this.playerPos.y = 0;

    // Pulse brain core
    if (this.brainCoreMesh) {
      const pulse = 1 + Math.sin(elapsed * 4.5) * 0.12;
      this.brainCoreMesh.scale.setScalar(pulse);
    }

    // Operative rifle fire inside skull
    if ((this.mouseDown || this.keys.has('Space') || this.justPressed.has('Space')) && this.fireCooldown <= 0) {
      this.fireCooldown = 0.18;
      this.weaponRecoil = 1;
      _v1.set(this.playerPos.x, 1.55, this.playerPos.z);
      _v2.set(-sinY * cosP, Math.sin(this.pitch), -cosY * cosP).normalize();
      this.fireProjectile(_v1, _v2, 190, 0x38bdf8, true, false, 0.5);
      soundEngine.playWeaponFire('rifle');
    }

    this.weaponRecoil = Math.max(0, this.weaponRecoil - dt * 5.2);
    const cranialMoveRatio = Math.min(1, Math.hypot(moveFwd, moveSide));
    const cranialReloadProg = this.reloading
      ? Math.min(1, this.reloadTimer / getVehicleById(this.selectedVehicleId).reloadTime)
      : 0;
    this.fpRifleRig.updateAnimation({
      moveRatio: cranialMoveRatio,
      climbing: false,
      recoil: this.weaponRecoil,
      reloading: this.reloading,
      reloadProgress: cranialReloadProg,
      elapsed,
    });

    // Interact with puzzle nodes [E]
    if (this.puzzle && this.justPressed.has('KeyE')) {
      for (const node of this.puzzle.nodes) {
        const dist = Math.hypot(this.playerPos.x - node.x, this.playerPos.z - node.z);
        if (dist < 6.5) {
          const res = interactPuzzleNode(this.puzzle, node.id, scaling);
          this.puzzle = res.puzzle;
          if (res.activatedNow) {
            soundEngine.playPuzzleChime(res.allNodesReady);
            const mesh = this.puzzleNodeMeshes.get(node.id);
            if (mesh) {
              const mat = mesh.material as THREE.MeshLambertMaterial;
              mat.color.setHex(0x10b981);
              mat.emissive.setHex(0x059669);
            }
            this.callbacks.onPuzzleNetwork?.(node.id, true, this.puzzle.chargeProgress, this.phase);
          }
          if (res.allNodesReady) {
            this.phase = 'core_defense';
            this.spawnCranialEnemies(4);
          }
          break;
        }
      }
    }

    // Advance core charge during core_defense
    if (this.puzzle && this.phase === 'core_defense') {
      const distToCore = Math.hypot(this.playerPos.x, this.playerPos.z + 6);
      this.puzzle = advancePuzzleCharge(this.puzzle, dt, scaling, distToCore < 22);
      if (this.puzzle.completed) {
        this.callbacks.onPuzzleNetwork?.('core', true, 1, 'titan_collapse');
        this.triggerTitanCollapse();
        return;
      }
    }

    // First-person camera inside Titan skull
    const headBob = moveFwd !== 0 || moveSide !== 0 ? Math.sin(elapsed * 10) * 0.05 : 0;
    this.camera.position.set(this.playerPos.x, 1.85 + headBob, this.playerPos.z);
    this.camera.lookAt(
      this.playerPos.x - sinY * cosP * 30,
      1.85 + headBob + Math.sin(this.pitch) * 30,
      this.playerPos.z - cosY * cosP * 30
    );
  }

  private fireVehicleWeapon(vehicle: ReturnType<typeof getVehicleById>, weaponCfg: SeatWeaponConfig) {
    if (!weaponCfg.canShoot || !this.vehicleInteriorRig) return;

    const rig = this.vehicleInteriorRig;
    rig.root.updateMatrixWorld(true);

    if (weaponCfg.weaponType === 'heavy_cannon') {
      this.fireCooldown = weaponCfg.cooldown;
      this.ammo = Math.max(0, this.ammo - 1);
      this.weaponRecoil = 1;
      this.cannonFlashIntensity = 1;
      // Fire large cannon shot directly along the Gunner Sight line from outside the barrel tip
      _v1.set(-0.72, -0.26, -6.2);
      rig.gunnerSightGroup.localToWorld(_v1);
      this.camera.getWorldDirection(_v2).normalize();
      const colorHex = _color.set(vehicle.accentColor).getHex();
      this.fireProjectile(
        _v1,
        _v2,
        weaponCfg.projectileSpeed,
        colorHex,
        true,
        false,
        weaponCfg.projectileScale,
        weaponCfg.damage,
        weaponCfg.splashRadius
      );
      if (this.netRole !== 'solo') {
        this.callbacks.onWeaponFireNetwork?.({
          vehicleEntityId: this.localVehicleEntityId,
          weaponType: 'heavy_cannon',
          origin: [_v1.x, _v1.y, _v1.z],
          dir: [_v2.x, _v2.y, _v2.z],
          speed: weaponCfg.projectileSpeed,
          scale: weaponCfg.projectileScale,
          colorHex,
          damage: weaponCfg.damage,
          splashRadius: weaponCfg.splashRadius,
        });
      }
      const soundKind =
        vehicle.id === 'volt_striker'
          ? 'electric'
          : vehicle.id === 'obliterator'
            ? 'plasma'
            : 'cannon';
      soundEngine.playWeaponFire(soundKind);
      return;
    }

    if (weaponCfg.weaponType === 'minigun') {
      const mount = rig.loaderMiniguns[this.activeMinigunSlot];
      this.minigunCooldown = weaponCfg.cooldown;
      this.minigunAmmoMap[this.activeMinigunSlot] = Math.max(
        0,
        this.minigunAmmoMap[this.activeMinigunSlot] - 1
      );
      this.minigunSpin = 34;
      this.minigunFlashIntensity = 1;
      // Fire small rapid minigun tracer from the active Loader pintle minigun barrel tip (Left / Back / Right)
      _v1.set(0, 0.03, -0.96);
      mount.group.localToWorld(_v1);
      this.camera.getWorldDirection(_v2).normalize();
      this.fireProjectile(
        _v1,
        _v2,
        320,
        0x38bdf8,
        true,
        false,
        0.48,
        weaponCfg.damage,
        0
      );
      if (this.netRole !== 'solo') {
        this.callbacks.onWeaponFireNetwork?.({
          vehicleEntityId: this.localVehicleEntityId,
          weaponType: 'minigun',
          minigunSlot: this.activeMinigunSlot,
          origin: [_v1.x, _v1.y, _v1.z],
          dir: [_v2.x, _v2.y, _v2.z],
          speed: 320,
          scale: 0.48,
          colorHex: 0x38bdf8,
          damage: weaponCfg.damage,
          splashRadius: 0,
        });
      }
      soundEngine.playWeaponFire('rapid');
    }
  }

  private activateVehicleSpecial(vehicle: ReturnType<typeof getVehicleById>, boss: ReturnType<typeof getBossById>) {
    const titanH = boss.heightMeters * TITAN_VISUAL_SCALE;
    this.specialCooldown = 8;
    if (this.netRole !== 'solo' && this.localVehicleEntityId) {
      this.callbacks.onVehicleSpecialNetwork?.(this.localVehicleEntityId, vehicle.id);
    }
    if (vehicle.healPower) {
      this.vehicleHp = Math.min(this.vehicleMaxHp, this.vehicleHp + 160);
      this.playerHp = this.playerMaxHp;
      this.ammo = this.maxAmmo;
      this.minigunAmmoMap = createLoaderMinigunAmmoMap(this.maxMinigunAmmo);
      this.spawnBurst(this.playerPos, 0x10b981, 18, 18);
      soundEngine.playPuzzleChime(true);
      return;
    }

    if (vehicle.stunPower) {
      this.bossStunTimer = 4.0;
      this.titanShaking = false;
      for (const e of this.enemies) e.stunTimer = 4.5;
      soundEngine.playWeaponFire('electric');
      this.spawnBurst(this.playerPos, 0x22d3ee, 20, 28);
      return;
    }

    if (vehicle.id === 'viper') {
      this.bossMarkedTimer = 10;
      _v1.set(0, 420, 75);
      this.spawnBurst(_v1, 0xa3e635, 16, 25);
      return;
    }

    if (vehicle.id === 'thunderhawk') {
      this.playerPos.y = Math.min(titanH * 0.9, this.playerPos.y + 320);
      this.climbAltitude = this.playerPos.y;
      return;
    }

    // High-power anti-swarm salvo
    _v1.copy(this.playerPos);
    _v1.y += 5;
    this.camera.getWorldDirection(_v2).normalize();
    const colorHex = _color.set(vehicle.accentColor).getHex();
    this.fireProjectile(_v1, _v2, 480, colorHex, true, true, 3.0, 420, 32);
    if (this.netRole !== 'solo') {
      this.callbacks.onWeaponFireNetwork?.({
        vehicleEntityId: this.localVehicleEntityId,
        weaponType: 'special',
        origin: [_v1.x, _v1.y, _v1.z],
        dir: [_v2.x, _v2.y, _v2.z],
        speed: 480,
        scale: 3.0,
        colorHex,
        damage: 420,
        splashRadius: 32,
        isSpecial: true,
      });
    }
    soundEngine.playWeaponFire(vehicle.id === 'obliterator' ? 'plasma' : 'cannon');
    this.trauma = 0.4;
  }

  private updateProjectiles(dt: number, boss: ReturnType<typeof getBossById>) {
    const titanH = boss.heightMeters * TITAN_VISUAL_SCALE;
    const vehicle = getVehicleById(this.selectedVehicleId);
    let dirty = false;

    const applyMonsterHit = (e: EnemyEntity, dmg: number) => {
      if (this.netRole === 'peer') {
        this.callbacks.onEnemyDamageNetwork?.(e.id, dmg);
      }
      e.hp -= dmg;
      this.damageDealt += dmg;
      this.score += Math.round(dmg * 0.4);
      if (e.hp <= 0 && e.koTimer <= 0) {
        e.koTimer = 0.35;
        this.enemiesKilled++;
        this.score += 140;
      }
    };

    for (let i = 0; i < this.projectileCount; i++) {
      const proj = this.projectiles[i];
      if (!proj.active) continue;
      dirty = true;
      proj.life -= dt;
      proj.pos.addScaledVector(proj.vel, dt);

      if (proj.life <= 0) {
        proj.active = false;
        _mat.makeScale(0, 0, 0);
        this.projectileMesh.setMatrixAt(i, _mat);
        continue;
      }

      let deactivate = false;

      if (proj.isPlayer) {
        // Check enemy hits first
        let hitEnemy = false;
        for (const e of this.enemies) {
          if (e.koTimer > 0) continue;
          const dist = Math.hypot(proj.pos.x - e.x, proj.pos.y - e.y, proj.pos.z - e.z);
          if (dist < (5.5 + proj.scale * 1.4) * ENEMIES[e.type].scale) {
            applyMonsterHit(e, proj.damage);
            hitEnemy = true;
            deactivate = true;
            break;
          }
        }

        // Splash blast if Main Gunner heavy shot detonates near monster cluster or Titan hide
        const radial = Math.hypot(proj.pos.x, proj.pos.z);
        const hitTitanHide =
          this.phase !== 'cranial_interior' &&
          this.phase !== 'core_defense' &&
          radial < 168 &&
          proj.pos.y >= 0 &&
          proj.pos.y <= titanH;

        if (hitTitanHide && !hitEnemy) {
          const hittingSkull = proj.pos.y >= titanH * 0.82;
          const hittingWeakPoint = this.bossMarkedTimer > 0 || (proj.pos.y >= titanH * 0.45 && proj.pos.y <= titanH * 0.65);
          const dmgRes = calculateWeaponDamage({
            vehicle,
            upgrades: this.progression.upgrades,
            bossArmorRemaining: this.bossArmor,
            skullArmorRemaining: this.skullArmor,
            hittingWeakPoint,
            hittingSkull,
            crewEfficiency: 1,
            isSpecial: proj.isSpecial,
          });
          // Scale down chip damage from rapid minigun vs heavy cannon
          const scaleFactor = proj.splashRadius > 0 ? 1 : 0.18;
          const armorDmg = Math.round(dmgRes.armorDamage * scaleFactor);
          const hpDmg = Math.round(dmgRes.hpDamage * scaleFactor);
          const skullDmg = Math.round(dmgRes.skullDamage * scaleFactor);
          if (armorDmg + hpDmg + skullDmg > 0) {
            this.damageDealt += armorDmg + hpDmg + skullDmg;
            if (this.netRole !== 'peer') {
              this.bossArmor = Math.max(0, this.bossArmor - armorDmg);
              this.bossHp = Math.max(0, this.bossHp - hpDmg);
              this.skullArmor = Math.max(0, this.skullArmor - skullDmg);
            }
            if (this.netRole !== 'solo') {
              this.callbacks.onBossDamageNetwork?.(armorDmg, hpDmg, skullDmg, this.phase);
            }
          }
        }

        if (hitEnemy || hitTitanHide) {
          if (proj.splashRadius > 0) {
            for (const other of this.enemies) {
              if (other.koTimer > 0) continue;
              const d = Math.hypot(proj.pos.x - other.x, proj.pos.y - other.y, proj.pos.z - other.z);
              if (d <= proj.splashRadius) {
                applyMonsterHit(other, Math.round(proj.damage * 0.65));
              }
            }
            this.spawnBurst(proj.pos, 0xf97316, 16, 28);
            soundEngine.playImpact(true);
            this.hitstop = 0.03;
          } else {
            this.spawnBurst(proj.pos, hitEnemy ? 0xef4444 : 0x94a3b8, 6, 12);
            soundEngine.playImpact(false);
          }
          deactivate = true;
        }
      }

      if (deactivate) {
        proj.active = false;
        _mat.makeScale(0, 0, 0);
      } else {
        _quat.identity();
        _scale.setScalar(proj.scale);
        _mat.compose(proj.pos, _quat, _scale);
      }
      this.projectileMesh.setMatrixAt(i, _mat);
    }

    if (dirty) {
      this.projectileMesh.instanceMatrix.needsUpdate = true;
    }
  }

  private getNearestSquadTarget(ex: number, ey: number, ez: number): {
    x: number;
    y: number;
    z: number;
    onTitanSurface: boolean;
    climbAngle: number;
    isLocal: boolean;
    vehicleEntityId: string | null;
  } {
    let best = {
      x: this.playerPos.x,
      y: this.playerPos.y,
      z: this.playerPos.z,
      onTitanSurface: this.onTitanSurface,
      climbAngle: this.climbAngle,
      isLocal: true,
      vehicleEntityId: this.inVehicle ? this.localVehicleEntityId : null,
    };
    let bestDist = Math.hypot(best.x - ex, best.y - ey, best.z - ez);

    if (this.netRole === 'host' && this.networkRoom) {
      for (const v of this.networkRoom.vehicles) {
        if (!v.seats.some((s) => s !== null)) continue;
        const d = Math.hypot(v.x - ex, v.y - ey, v.z - ez);
        if (d < bestDist) {
          bestDist = d;
          best = {
            x: v.x,
            y: v.y,
            z: v.z,
            onTitanSurface: v.grappled || v.onTitanSurface,
            climbAngle: v.climbAngle,
            isLocal: v.entityId === this.localVehicleEntityId && this.inVehicle,
            vehicleEntityId: v.entityId,
          };
        }
      }
      for (const p of this.networkRoom.players) {
        if (!p.onFoot || p.downed || p.id === this.localPeerId) continue;
        const d = Math.hypot(p.x - ex, p.y - ey, p.z - ez);
        if (d < bestDist) {
          bestDist = d;
          best = {
            x: p.x,
            y: p.y,
            z: p.z,
            onTitanSurface: p.onTitanSurface,
            climbAngle: p.climbAngle,
            isLocal: false,
            vehicleEntityId: null,
          };
        }
      }
    }
    return best;
  }

  private updateEnemies(dt: number, elapsed: number, scaling: ReturnType<typeof computeScalingProfile>) {
    // Peers render enemies directly from Host 12Hz binary snapshots with smooth interpolation
    if (this.netRole === 'peer') {
      const smooth = Math.min(1, dt * 14);
      for (let i = this.enemies.length - 1; i >= 0; i--) {
        const e = this.enemies[i];
        if (e.koTimer > 0) {
          e.koTimer -= dt;
          e.mesh.rotation.x += dt * 7;
          e.mesh.scale.setScalar(Math.max(0.01, e.koTimer * 2.5));
          continue;
        }
        e.mesh.position.x = THREE.MathUtils.lerp(e.mesh.position.x, e.x, smooth);
        e.mesh.position.y = THREE.MathUtils.lerp(
          e.mesh.position.y,
          e.y + Math.sin(elapsed * 12 + e.id) * 0.18,
          smooth
        );
        e.mesh.position.z = THREE.MathUtils.lerp(e.mesh.position.z, e.z, smooth);
        e.mesh.lookAt(this.playerPos.x, this.playerPos.y, this.playerPos.z);
      }
      return;
    }

    const boss = getBossById(this.selectedBossId);
    const titanH = boss.heightMeters * TITAN_VISUAL_SCALE;
    const isCranial = this.phase === 'cranial_interior' || this.phase === 'core_defense';

    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (e.koTimer > 0) {
        e.koTimer -= dt;
        e.mesh.rotation.x += dt * 7;
        e.mesh.scale.setScalar(Math.max(0.01, e.koTimer * 2.5));
        if (e.koTimer <= 0) {
          this.scene.remove(e.mesh);
          this.enemies.splice(i, 1);
        }
        continue;
      }

      const targetEnemyScale = isCranial ? 1 : 2.6;
      if (e.emergeProgress < targetEnemyScale) {
        e.emergeProgress = Math.min(targetEnemyScale, e.emergeProgress + dt * 2.8);
        e.mesh.scale.setScalar(e.emergeProgress);
      }

      if (e.stunTimer > 0) {
        e.stunTimer -= dt;
        continue;
      }

      const spec = ENEMIES[e.type];
      const tgt = this.getNearestSquadTarget(e.x, e.y, e.z);
      const targetAlt = tgt.onTitanSurface ? Math.max(24, tgt.y) : 18;
      const targetAng = tgt.onTitanSurface ? tgt.climbAngle : Math.atan2(tgt.x, tgt.z);

      if (spec.behavior === 'spawner') {
        e.spawnTimer -= dt;
        if (e.spawnTimer <= 0 && this.enemies.length < 16) {
          e.spawnTimer = 8 / scaling.enemySpawnMultiplier;
          const crawler = buildHorrorEnemyMesh('crawler');
          const cEnt: EnemyEntity = {
            id: this.nextEnemyId++,
            type: 'crawler',
            mesh: crawler,
            hp: ENEMIES.crawler.hp,
            maxHp: ENEMIES.crawler.hp,
            altitude: e.altitude,
            angle: e.angle + 0.08,
            x: e.x + 3,
            y: e.y,
            z: e.z + 3,
            attackWindup: 0,
            stunTimer: 0,
            koTimer: 0,
            spawnTimer: 5,
            emergeProgress: 0.3,
          };
          crawler.position.set(cEnt.x, cEnt.y, cEnt.z);
          crawler.scale.setScalar(0.3);
          this.scene.add(crawler);
          this.enemies.push(cEnt);
        }
      } else if (spec.behavior === 'alarm' && Math.hypot(tgt.x - e.x, tgt.y - e.y, tgt.z - e.z) < 55) {
        e.spawnTimer -= dt;
        if (e.spawnTimer <= 0) {
          e.spawnTimer = 9;
          soundEngine.playHorrorScreech();
        }
      }

      if (isCranial) {
        const dx = tgt.x - e.x;
        const dy = tgt.y - e.y;
        const dz = tgt.z - e.z;
        const dist = Math.hypot(dx, dy, dz);
        if (dist < 45 && dist > 2.4) {
          const moveSpd = spec.behavior === 'ambusher' && dist < 24 ? spec.speed * 1.45 : spec.speed;
          e.x += (dx / dist) * moveSpd * dt;
          e.y += (dy / dist) * moveSpd * dt;
          e.z += (dz / dist) * moveSpd * dt;
          e.mesh.lookAt(tgt.x, tgt.y, tgt.z);
        } else if (dist <= 3.2) {
          e.attackWindup += dt;
          if (e.attackWindup >= 0.45) {
            e.attackWindup = 0;
            if (tgt.isLocal) {
              this.applyPlayerDamage(spec.damage);
            }
          }
        }
      } else {
        // Monsters crawl UP and DOWN the Titan's real 3D body surface toward the nearest climbing vehicle/operative
        const surfR = e.surfaceRadius ?? Math.max(120, titanH * 0.105);
        const distToTarget = Math.hypot(tgt.x - e.x, tgt.y - e.y, tgt.z - e.z);
        const moveSpd = (spec.behavior === 'ambusher' && distToTarget < 45 ? spec.speed * 1.45 : spec.speed) * 1.55;

        const stepped = stepSurfaceCrawlerTowardTarget({
          altitude: e.altitude,
          angle: e.angle,
          targetAltitude: targetAlt,
          targetAngle: targetAng,
          speed: moveSpd,
          surfaceRadius: surfR,
          dt,
          maxAltitude: titanH * 0.92,
        });
        e.altitude = stepped.altitude;
        e.angle = stepped.angle;
        e.surfaceRefreshTimer = (e.surfaceRefreshTimer ?? 0) - dt;
        if (e.surfaceRefreshTimer <= 0) {
          e.surfaceRefreshTimer = 0.24;
          const surf = this.sampleTitanSurface(e.altitude, e.angle, titanH, 2.0, false, true);
          e.angle = surf.snappedAngle;
          e.surfaceRadius = surf.sample.radius;
          e.x = surf.sample.x;
          e.y = surf.sample.y;
          e.z = surf.sample.z;
        } else {
          e.x = Math.sin(e.angle) * surfR;
          e.y = e.altitude;
          e.z = Math.cos(e.angle) * surfR;
        }
        e.mesh.lookAt(tgt.x, tgt.y, tgt.z);

        const attackRange = tgt.vehicleEntityId ? 11.5 : 3.4;
        if (distToTarget <= attackRange) {
          e.attackWindup += dt;
          if (e.attackWindup >= 0.65) {
            e.attackWindup = 0;
            if (tgt.isLocal) {
              this.applyPlayerDamage(spec.damage);
              if (spec.behavior === 'attacher') {
                this.grip = Math.max(0, this.grip - 10);
              }
            } else if (this.netRole === 'host' && tgt.vehicleEntityId && this.networkRoom) {
              const remoteVeh = this.networkRoom.vehicles.find((v) => v.entityId === tgt.vehicleEntityId);
              if (remoteVeh) {
                const nextHp = Math.max(0, remoteVeh.hp - spec.damage);
                this.callbacks.onHostVehicleHit?.(remoteVeh.entityId, nextHp, Math.min(1.4, spec.damage / 22));
              }
            }
          }
        }
      }

      // Twitchy horror limb jitter
      e.mesh.position.set(e.x, e.y + Math.sin(elapsed * 12 + e.id) * 0.18, e.z);
    }
  }

  private applyPlayerDamage(amount: number) {
    if (this.outcome !== 'none' || this.netMigrating) return;
    if (this.inVehicle) {
      this.vehicleHp = Math.max(0, this.vehicleHp - amount);
      this.playerHp = Math.max(1, this.playerHp - Math.round(amount * 0.2));
      this.trauma = Math.min(1, this.trauma + 0.3);
      // Tank impact violently jolts both the held 180mm shell AND minigun ammo box off-target!
      const hitStrength = Math.min(1.4, amount / 22);
      this.loaderStation = applyTankHitToLoader(
        this.loaderStation,
        hitStrength,
        this.elapsedSeconds * 17.3 + amount
      );
      this.minigunReload = applyTankHitToMinigunReload(
        this.minigunReload,
        hitStrength,
        this.elapsedSeconds * 19.7 + amount
      );
      if (this.netRole === 'host' && this.localVehicleEntityId) {
        this.callbacks.onHostVehicleHit?.(this.localVehicleEntityId, this.vehicleHp, hitStrength);
      }
      if (this.vehicleHp <= 0) {
        if (this.netRole !== 'solo') {
          this.callbacks.onVehicleExitNetwork?.();
        } else {
          this.inVehicle = false;
        }
        this.exitLoaderLoadingStation(true);
        this.spawnBurst(this.playerPos, 0xf97316, 22, 24);
        soundEngine.playImpact(true);
      }
    } else {
      this.playerHp = Math.max(0, this.playerHp - amount);
      this.trauma = Math.min(1, this.trauma + 0.35);
      if (this.playerHp <= 0) {
        if (this.netRole !== 'solo' && (this.networkRoom?.players.length ?? 1) > 1) {
          this.downed = true;
          soundEngine.playWarningAlarm();
        } else {
          this.finishMission(false);
        }
      }
    }
  }

  private finishMission(victory: boolean) {
    this.outcome = victory ? 'victory' : 'defeat';
    document.exitPointerLock?.();
    soundEngine.stopAtmosphere();
    soundEngine.playPuzzleChime(victory);

    const boss = getBossById(this.selectedBossId);
    const vehicle = getVehicleById(this.selectedVehicleId);
    const scaling = computeScalingProfile(this.squadCount);
    this.callbacks.onMissionEnd(victory, this.buildHudSnapshot(boss, vehicle, scaling));
  }

  private updateParticles(dt: number) {
    let dirty = false;
    for (let i = 0; i < this.particleCount; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      dirty = true;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        _mat.makeScale(0, 0, 0);
        this.particleMesh.setMatrixAt(i, _mat);
      } else {
        p.pos.addScaledVector(p.vel, dt);
        p.vel.y -= 18 * dt;
        const s = p.size * (p.life / p.maxLife);
        _quat.identity();
        _scale.set(s, s, s);
        _mat.compose(p.pos, _quat, _scale);
        this.particleMesh.setMatrixAt(i, _mat);
        this.particleMesh.setColorAt(i, p.color);
      }
    }
    if (dirty) {
      this.particleMesh.instanceMatrix.needsUpdate = true;
      if (this.particleMesh.instanceColor) this.particleMesh.instanceColor.needsUpdate = true;
    }
  }

  private buildHudSnapshot(
    boss: ReturnType<typeof getBossById>,
    vehicle: ReturnType<typeof getVehicleById>,
    scaling: ReturnType<typeof computeScalingProfile>
  ): MissionHudSnapshot {
    const titanH = boss.heightMeters * TITAN_VISUAL_SCALE;
    const distToTitan = Math.hypot(this.playerPos.x, this.playerPos.z);
    let interactPrompt: string | null = null;
    if (this.fallingWarning) {
      interactPrompt = 'FALLING! Press [E] or [SPACE] for Emergency Grapple Rescue!';
    } else if (this.inVehicle && this.getActiveSeat()?.kind === 'loader' && this.loaderTurnedAround) {
      const st = this.loaderStation;
      if (st.stage === 'await_button') {
        interactPrompt = 'HOLD RED BUTTON to Dispense 180mm Shell · [T] Back to Minigun';
      } else if (st.stage === 'dispensing') {
        interactPrompt = `Keep HOLDING Red Button (${Math.round(st.dispenseProgress * 100)}%)...`;
      } else if (st.stage === 'shell_ready') {
        interactPrompt = 'Click & Drag 180mm Shell into the Breech Hole · [T] Back to Minigun';
      } else if (st.stage === 'aiming_shell') {
        if (st.hitShakeIntensity > 0.22 && !st.aligned) {
          interactPrompt = 'TANK HIT! Steady Aim into the Breech Hole!';
        } else if (st.aligned) {
          interactPrompt = `Aligned — Ramming Shell In (${Math.round(st.insertDepth * 100)}%)!`;
        } else {
          interactPrompt = 'Aim Shell Nose Squarely into the Circular Breech Hole!';
        }
      } else {
        interactPrompt = `Cannon Loaded (${this.ammo}/${this.maxAmmo})! Hold Red Button for Next · [T] Minigun`;
      }
    } else if (this.inVehicle && this.getActiveSeat()?.kind === 'loader' && this.minigunReloadActive) {
      const mg = this.minigunReload;
      const gunName = this.activeMinigunSlot.toUpperCase();
      if (mg.stage === 'cock_chamber') {
        interactPrompt = `${gunName} MINIGUN: Hold LEFT CLICK & Drag Bolt Right to Open Chamber · [R] Exit`;
      } else if (mg.stage === 'chamber_held') {
        interactPrompt = `Keep Holding LEFT CLICK! Hold [SPACE] & Move Mouse to Carry Ammo Box · [R] Exit`;
      } else if (mg.stage === 'aim_ammo') {
        if (mg.hitShakeIntensity > 0.22 && !mg.aligned) {
          interactPrompt = 'TANK HIT! Steady Ammo Box Over Open Feed Chamber!';
        } else if (mg.aligned) {
          interactPrompt = `Aligned — Dropping Ammo Belt (${Math.round(mg.dropDepth * 100)}%)!`;
        } else {
          interactPrompt = 'Keep Holding LEFT CLICK + [SPACE]! Move Mouse into Open Chamber!';
        }
      } else if (mg.stage === 'crank_feed') {
        interactPrompt = `Hold LEFT CLICK & Crank Side Handle 3 Full Circles (${Math.floor(mg.crankTurns)}/${MG_REQUIRED_CRANK_TURNS}) · [R] Exit`;
      } else {
        interactPrompt = `${gunName} MINIGUN LOADED (${this.minigunAmmoMap[this.activeMinigunSlot]}/${this.maxMinigunAmmo})! Press [R] to Man Gun`;
      }
    } else if (this.inVehicle && this.getActiveSeat()?.kind === 'loader') {
      const gunName = this.activeMinigunSlot.toUpperCase();
      const gunAmmo = this.minigunAmmoMap[this.activeMinigunSlot];
      if (gunAmmo <= 0) {
        interactPrompt = `${gunName} MINIGUN EMPTY — [R] Mechanical Reload · [A/D] Switch Gun · [T] Cannon Breech`;
      } else if (this.ammo < this.maxAmmo) {
        interactPrompt = `${gunName} GUN (${gunAmmo}/${this.maxMinigunAmmo}) · [A/D] Switch Gun · [R] Reload Minigun · [T] Load Cannon`;
      } else {
        interactPrompt = `${gunName} MINIGUN · [A/D] Left/Back/Right Gun · [R] Reload Gun · [T] Cannon Breech`;
      }
    } else if (this.inVehicle && !this.vehicleGrappled && this.phase !== 'cranial_interior' && this.phase !== 'core_defense') {
      const grappleRange = Math.max(880, titanH * 0.26);
      if (distToTitan < grappleRange) {
        interactPrompt = 'Press [E] to Grapple onto Monster & Drive Up!';
      } else if (!canSeatDriveVehicle(this.getActiveSeat()?.kind ?? 'driver')) {
        interactPrompt = 'Switch to [1] Driver to Drive [W] toward the Monster Legs';
      } else {
        interactPrompt = 'Drive [W] toward the Monster Legs to Grapple [E]';
      }
    } else if (this.vehicleGrappled && this.climbAltitude >= titanH * 0.85) {
      interactPrompt = 'REACHED MONSTER HEAD! Press [E] to Breach Skull & Enter!';
    } else if (!this.inVehicle && !this.onTitanSurface && this.phase !== 'cranial_interior' && this.phase !== 'core_defense') {
      if (distToTitan < Math.max(620, titanH * 0.2)) {
        interactPrompt = 'Press [E] to Grapple & Climb Titan';
      }
    } else if (this.onTitanSurface && this.climbAltitude >= titanH * 0.85) {
      interactPrompt =
        this.skullArmor > 0
          ? `Press [E] to Breach Armored Skull Plate (${Math.round(this.skullArmor)} Armor)`
          : 'Press [E] to Enter Titan Skull Interior';
    } else if (this.puzzle && (this.phase === 'cranial_interior' || this.phase === 'core_defense')) {
      for (const node of this.puzzle.nodes) {
        if (!node.activated && Math.hypot(this.playerPos.x - node.x, this.playerPos.z - node.z) < 6.5) {
          interactPrompt = `Press [E] — ${node.label} (${node.assignedRoleHint})`;
          break;
        }
      }
    }

    const downedNearby =
      this.netRole !== 'solo' && !this.downed && this.networkRoom
        ? this.networkRoom.players.find(
            (p) =>
              p.id !== this.localPeerId &&
              p.downed &&
              Math.hypot(p.x - this.playerPos.x, p.y - this.playerPos.y, p.z - this.playerPos.z) < 12
          )
        : null;
    const nearbyBoardable = !this.inVehicle && this.netRole !== 'solo' ? this.findNearestBoardableVehicle() : null;

    if (downedNearby) {
      interactPrompt = `Press [E] to Revive Downed Operative ${downedNearby.name}!`;
    } else if (!interactPrompt && nearbyBoardable) {
      interactPrompt = `Press [F] to Board ${nearbyBoardable.name} (Open: ${nearbyBoardable.openRole})`;
    }

    const activeNetVeh =
      this.netRole !== 'solo' && this.localVehicleEntityId && this.networkRoom
        ? this.networkRoom.vehicles.find((v) => v.entityId === this.localVehicleEntityId)
        : null;

    const seatOccupants: Array<string | null> | undefined = activeNetVeh
      ? activeNetVeh.seats.map((peerId) => {
          if (!peerId) return null;
          return this.networkRoom?.players.find((p) => p.id === peerId)?.name ?? 'Operative';
        })
      : undefined;

    const aiCrewActive =
      scaling.aiCrewCount > 0
        ? vehicle.crewRoles
            .filter((_, idx) => idx !== this.activeRoleIndex && (!activeNetVeh || !activeNetVeh.seats[idx]))
            .slice(0, scaling.aiCrewCount)
        : [];

    return {
      phase: this.phase,
      bossHp: Math.round(this.bossHp),
      bossMaxHp: this.bossMaxHp,
      bossArmor: Math.round(this.bossArmor),
      bossMaxArmor: this.bossMaxArmor,
      skullArmor: Math.round(this.skullArmor),
      skullMaxArmor: this.skullMaxArmor,
      playerHp: Math.round(this.playerHp),
      playerMaxHp: this.playerMaxHp,
      stamina: Math.round(this.stamina),
      grip: Math.round(this.grip),
      downed: this.downed,
      fallingWarning: this.fallingWarning,
      inVehicle: this.inVehicle,
      vehicleHp: Math.round(this.vehicleHp),
      vehicleMaxHp: this.vehicleMaxHp,
      ammo: this.ammo,
      maxAmmo: this.maxAmmo,
      reloading: this.reloading || (this.loaderTurnedAround && this.loaderStation.stage === 'aiming_shell'),
      reloadProgress: this.loaderTurnedAround
        ? this.loaderStation.insertDepth
        : this.reloading
          ? Math.min(1, this.reloadTimer / vehicle.reloadTime)
          : 1,
      specialCooldown: Number(this.specialCooldown.toFixed(1)),
      specialMaxCooldown: 8,
      activeRoleIndex: this.activeRoleIndex,
      activeRole: vehicle.crewRoles[this.activeRoleIndex] || 'Driver',
      climbAltitude: Math.round(this.climbAltitude),
      titanHeight: Math.round(titanH),
      titanAttackWarning: this.titanAttackWarning,
      titanShaking: this.titanShaking,
      nearbyEnemies: this.enemies.length,
      enemiesKilled: this.enemiesKilled,
      damageDealt: Math.round(this.damageDealt),
      elapsedSeconds: Math.round(this.elapsedSeconds),
      score: this.score,
      puzzle: this.puzzle,
      interactPrompt,
      aiCrewActive,
      seatOccupants,
      playerCount: this.squadCount,
      outcome: this.outcome,
    };
  }

  public dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    document.removeEventListener('visibilitychange', this.onBlur);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
    this.renderer.domElement.removeEventListener('mousedown', this.onMouseDown);
    this.renderer.domElement.removeEventListener('contextmenu', this.onContextMenu);
    window.removeEventListener('mouseup', this.onMouseUp);
    window.removeEventListener('mousemove', this.onMouseMove);
    this.clearGroup(this.worldGroup);
    this.clearGroup(this.hqGroup);
    this.clearGroup(this.cranialGroup);
    this.clearGroup(this.customizeGroup);
    this.vehicleInteriorRig = null;
    this.scene.remove(this.playerOperativeGroup);
    this.disposeObject3D(this.playerOperativeGroup);
    this.camera.remove(this.fpRifleGroup);
    this.disposeObject3D(this.fpRifleGroup);
    this.particleMesh.geometry.dispose();
    (this.particleMesh.material as THREE.Material).dispose();
    this.projectileMesh.geometry.dispose();
    (this.projectileMesh.material as THREE.Material).dispose();
    this.textures.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
