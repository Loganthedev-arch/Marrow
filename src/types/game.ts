export type GameScreenState = 'title' | 'hq' | 'customize' | 'playing' | 'paused' | 'gameover';

export type VehicleId =
  | 'titan_breaker'
  | 'storm_crawler'
  | 'thunderhawk'
  | 'drill_dog'
  | 'volt_striker'
  | 'inferno_engine'
  | 'viper'
  | 'siege_walker'
  | 'medicarrier'
  | 'obliterator';

export type BossId =
  | 'devourer'
  | 'hollow_king'
  | 'abyssal'
  | 'ash_titan'
  | 'skinwalker'
  | 'hive_mother'
  | 'iron_colossus'
  | 'star_eater'
  | 'pale_giant'
  | 'extinction';

export type EnemyType =
  | 'crawler'
  | 'stalker'
  | 'brute'
  | 'screamer'
  | 'parasite'
  | 'guardian'
  | 'nest_queen';

export type CrewRole =
  | 'Driver'
  | 'Main Gunner'
  | 'Secondary Gunner'
  | 'Loader'
  | 'Mechanic'
  | 'Engineer'
  | 'Weapons Operator'
  | 'Pilot'
  | 'Drill Operator'
  | 'Fuel Technician'
  | 'Systems Engineer'
  | 'Medic'
  | 'Supply Operator'
  | 'Energy Technician';

export type MissionPhase =
  | 'ground_assault'
  | 'climbing'
  | 'skull_breach'
  | 'cranial_interior'
  | 'core_defense'
  | 'titan_collapse';

export type PuzzleType =
  | 'conduit_sync'
  | 'symbol_rotation'
  | 'thermal_vent'
  | 'neural_bypass'
  | 'bio_reactor'
  | 'magnetic_lock'
  | 'gravity_anchor'
  | 'extinction_matrix';

export type UpgradeKey =
  | 'armor'
  | 'reloadSpeed'
  | 'enginePower'
  | 'weaponDamage'
  | 'repairSpeed'
  | 'fuelCapacity';

export interface VehicleSpec {
  id: VehicleId;
  name: string;
  classification: string;
  purpose: string;
  weapons: string[];
  crewRoles: CrewRole[];
  specialName: string;
  specialDesc: string;
  maxHp: number;
  speed: number;
  armorBreak: number;
  damage: number;
  reloadTime: number;
  maxAmmo: number;
  canFly?: boolean;
  canClimb?: boolean;
  canDrill?: boolean;
  stunPower?: number;
  burnPower?: number;
  healPower?: number;
  primaryColor: string;
  accentColor: string;
}

export interface BossSpec {
  id: BossId;
  index: number;
  name: string;
  title: string;
  heightMeters: number; // All > 828m (Burj Khalifa)
  environmentName: string;
  appearance: string;
  abilities: string[];
  weakPointDesc: string;
  enemyTypes: EnemyType[];
  climbingNotes: string;
  headEntryMethod: string;
  puzzleType: PuzzleType;
  puzzleName: string;
  puzzleDesc: string;
  maxHp: number;
  armorHp: number;
  skullArmorHp: number;
  skyColor: string;
  fogColor: string;
  groundColor: string;
  accentColor: string;
  bodyColor: string;
  weather: 'ash' | 'blizzard' | 'rain' | 'embers' | 'neon_fog' | 'spores' | 'smog' | 'cosmic' | 'sandstorm' | 'apocalypse';
  rewardVehicleSkin: string;
  rewardPlayerSkin: string;
  rewardWeaponSkin: string;
  trophyName: string;
}

export interface EnemySpec {
  type: EnemyType;
  name: string;
  behavior: 'swarmer' | 'ambusher' | 'heavy_charger' | 'alarm' | 'attacher' | 'defender' | 'spawner';
  hp: number;
  speed: number;
  damage: number;
  scale: number;
  color: string;
  emissive: string;
  description: string;
}

export interface ScalingProfile {
  playerCount: number;
  aiCrewCount: number;
  autoReloadRate: number;
  autoRepairRate: number;
  bossHpMultiplier: number;
  enemySpawnMultiplier: number;
  simultaneousNodesRequired: number;
  sequentialMode: boolean;
  chargeHoldSeconds: number;
  label: string;
}

export interface PuzzleNodeState {
  id: string;
  label: string;
  x: number;
  y: number;
  z: number;
  activated: boolean;
  progress: number;
  symbolIndex: number;
  targetSymbol: number;
  assignedRoleHint: string;
}

export interface PuzzleState {
  type: PuzzleType;
  title: string;
  nodes: PuzzleNodeState[];
  sequentialIndex: number;
  chargeProgress: number;
  completed: boolean;
  requiredSimultaneous: number;
}

export type HeadShapeId = 'chiseled' | 'broad' | 'gaunt' | 'oval' | 'heavy';
export type FaceStyleId = 'scarred' | 'stubble' | 'bearded' | 'warpaint' | 'sunken' | 'clean';
export type EyeStyleId = 'intense' | 'haunted' | 'narrow' | 'cyber_scar';
export type HairStyleId = 'buzz' | 'swept' | 'mohawk' | 'long_shag' | 'undercut' | 'shaved';

export interface CharacterAppearance {
  headShape: HeadShapeId;
  faceStyle: FaceStyleId;
  eyeStyle: EyeStyleId;
  eyeColor: string;
  hairStyle: HairStyleId;
  hairColor: string;
  skinColor: string;
}

export interface PlayerCosmetics {
  vehicleSkin: string;
  playerSkin: string;
  weaponSkin: string;
}

export interface ProgressionData {
  xp: number;
  level: number;
  credits: number;
  defeatedBosses: BossId[];
  unlockedVehicleSkins: string[];
  unlockedPlayerSkins: string[];
  unlockedWeaponSkins: string[];
  unlockedTrophies: string[];
  upgrades: Record<UpgradeKey, number>;
  selectedCosmetics: PlayerCosmetics;
  characterAppearance: CharacterAppearance;
}

export interface RemotePlayerState {
  id: string;
  name: string;
  vehicleId: VehicleId;
  crewRole: CrewRole;
  vehicleEntityId?: string | null;
  seatIndex?: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch?: number;
  onFoot: boolean;
  onTitanSurface?: boolean;
  climbHeight: number;
  climbAngle?: number;
  hp: number;
  maxHp: number;
  downed: boolean;
  ready: boolean;
  skinColor: string;
  connectionStatus?: 'connecting' | 'connected' | 'reconnecting' | 'failed';
  rttMs?: number;
}

export interface RadioMessage {
  id: string;
  sender: string;
  text: string;
  tone: 'info' | 'alert' | 'critical';
  timestamp: number;
}

export interface RoomVehicleSummary {
  entityId: string;
  vehicleId: VehicleId;
  ownerPeerId: string;
  seats: Array<string | null>;
}

export interface RoomState {
  code: string;
  hostId: string;
  hostEpoch?: number;
  bossId: BossId;
  inMission: boolean;
  locked?: boolean;
  players: RemotePlayerState[];
  vehicles?: RoomVehicleSummary[];
  bossHp: number;
  bossMaxHp: number;
  bossArmor: number;
  bossMaxArmor: number;
  skullArmor: number;
  skullMaxArmor: number;
  phase: MissionPhase;
  puzzleNodesActivated: Record<string, boolean>;
  puzzleCharge: number;
}

export interface MissionHudSnapshot {
  phase: MissionPhase;
  bossHp: number;
  bossMaxHp: number;
  bossArmor: number;
  bossMaxArmor: number;
  skullArmor: number;
  skullMaxArmor: number;
  playerHp: number;
  playerMaxHp: number;
  stamina: number;
  grip: number;
  downed: boolean;
  fallingWarning: boolean;
  inVehicle: boolean;
  vehicleHp: number;
  vehicleMaxHp: number;
  ammo: number;
  maxAmmo: number;
  reloading: boolean;
  reloadProgress: number;
  specialCooldown: number;
  specialMaxCooldown: number;
  activeRoleIndex: number;
  activeRole: CrewRole;
  climbAltitude: number;
  titanHeight: number;
  titanAttackWarning: string | null;
  titanShaking: boolean;
  nearbyEnemies: number;
  enemiesKilled: number;
  damageDealt: number;
  elapsedSeconds: number;
  score: number;
  puzzle: PuzzleState | null;
  interactPrompt: string | null;
  aiCrewActive: string[];
  /** Human teammate callsign occupying each seat index (null if open/AI) */
  seatOccupants?: Array<string | null>;
  playerCount: number;
  outcome: 'none' | 'victory' | 'defeat';
}
