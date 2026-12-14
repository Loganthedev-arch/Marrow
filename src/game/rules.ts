import type {
  BossSpec,
  CharacterAppearance,
  ProgressionData,
  PuzzleNodeState,
  PuzzleState,
  ScalingProfile,
  UpgradeKey,
  VehicleSpec,
} from '../types/game';
import {
  DEFAULT_CHARACTER_APPEARANCE,
  EYE_STYLE_OPTIONS,
  FACE_STYLE_OPTIONS,
  HAIR_STYLE_OPTIONS,
  HEAD_SHAPE_OPTIONS,
  getBossById,
} from './data';

/**
 * Dynamically adapts vehicle automation, AI crew support, enemy pressure,
 * and cooperative puzzle requirements for 1 to 10 human players.
 */
export function computeScalingProfile(playerCount: number): ScalingProfile {
  const clamped = Math.max(1, Math.min(10, Math.round(playerCount)));

  if (clamped === 1) {
    return {
      playerCount: 1,
      aiCrewCount: 3,
      autoReloadRate: 1.0,
      autoRepairRate: 1.0,
      bossHpMultiplier: 0.45,
      enemySpawnMultiplier: 0.6,
      simultaneousNodesRequired: 1,
      sequentialMode: true,
      chargeHoldSeconds: 12,
      label: 'Solo + AI Crew (Sequential Puzzle)',
    };
  }

  if (clamped <= 3) {
    return {
      playerCount: clamped,
      aiCrewCount: 2,
      autoReloadRate: 0.75,
      autoRepairRate: 0.65,
      bossHpMultiplier: 0.55 + clamped * 0.1,
      enemySpawnMultiplier: 0.7 + clamped * 0.08,
      simultaneousNodesRequired: 2,
      sequentialMode: false,
      chargeHoldSeconds: 15,
      label: `${clamped}-Player Duo/Trio + AI Support`,
    };
  }

  if (clamped <= 6) {
    return {
      playerCount: clamped,
      aiCrewCount: 1,
      autoReloadRate: 0.45,
      autoRepairRate: 0.35,
      bossHpMultiplier: 0.75 + clamped * 0.08,
      enemySpawnMultiplier: 0.9 + clamped * 0.07,
      simultaneousNodesRequired: 3,
      sequentialMode: false,
      chargeHoldSeconds: 18,
      label: `${clamped}-Player Strike Team`,
    };
  }

  return {
    playerCount: clamped,
    aiCrewCount: 0,
    autoReloadRate: 0,
    autoRepairRate: 0,
    bossHpMultiplier: 1.0 + (clamped - 6) * 0.12,
    enemySpawnMultiplier: 1.2 + (clamped - 6) * 0.1,
    simultaneousNodesRequired: 4,
    sequentialMode: false,
    chargeHoldSeconds: 22,
    label: `${clamped}-Player Full Vanguard`,
  };
}

export interface DamageResult {
  armorDamage: number;
  hpDamage: number;
  skullDamage: number;
  weakPointHit: boolean;
}

export function calculateWeaponDamage(params: {
  vehicle: VehicleSpec;
  upgrades: Record<UpgradeKey, number>;
  bossArmorRemaining: number;
  skullArmorRemaining: number;
  hittingWeakPoint: boolean;
  hittingSkull: boolean;
  crewEfficiency: number;
  isSpecial?: boolean;
}): DamageResult {
  const {
    vehicle,
    upgrades,
    bossArmorRemaining,
    skullArmorRemaining,
    hittingWeakPoint,
    hittingSkull,
    crewEfficiency,
    isSpecial = false,
  } = params;

  const dmgMultiplier = 1 + (upgrades.weaponDamage || 0) * 0.14;
  const specialBonus = isSpecial ? 2.1 : 1.0;
  const base = vehicle.damage * dmgMultiplier * specialBonus * Math.max(0.5, Math.min(1.5, crewEfficiency));

  if (hittingSkull && skullArmorRemaining > 0) {
    const skullDmg = Math.round(base * (0.65 + vehicle.armorBreak * 0.35));
    return {
      armorDamage: 0,
      hpDamage: Math.round(base * 0.25),
      skullDamage: skullDmg,
      weakPointHit: false,
    };
  }

  if (bossArmorRemaining > 0 && !hittingWeakPoint) {
    const armorDmg = Math.round(base * vehicle.armorBreak);
    const chipHp = Math.round(base * 0.25);
    return {
      armorDamage: armorDmg,
      hpDamage: chipHp,
      skullDamage: 0,
      weakPointHit: false,
    };
  }

  const weakMult = hittingWeakPoint ? 2.25 : 1.0;
  return {
    armorDamage: bossArmorRemaining > 0 ? Math.round(base * 0.4) : 0,
    hpDamage: Math.round(base * weakMult),
    skullDamage: 0,
    weakPointHit: hittingWeakPoint,
  };
}

export function createPuzzleState(boss: BossSpec, scaling: ScalingProfile): PuzzleState {
  const nodePositions: Array<{ label: string; x: number; y: number; z: number; hint: string }> = [
    { label: 'Left Neural Conduit', x: -16, y: 1.5, z: -8, hint: 'Reroute Power' },
    { label: 'Right Neural Conduit', x: 16, y: 1.5, z: -8, hint: 'Synchronize Lock' },
    { label: 'Anterior Brain Valve', x: 0, y: 1.5, z: -20, hint: 'Rotate Glyph Seal' },
    { label: 'Posterior Stem Clamp', x: 0, y: 1.5, z: 12, hint: 'Prime Detonator' },
  ];

  const count = scaling.sequentialMode ? 3 : Math.min(4, Math.max(2, scaling.simultaneousNodesRequired));

  const nodes: PuzzleNodeState[] = nodePositions.slice(0, count).map((pos, idx) => ({
    id: `node_${idx}`,
    label: pos.label,
    x: pos.x,
    y: pos.y,
    z: pos.z,
    activated: false,
    progress: 0,
    symbolIndex: (idx + 1) % 4,
    targetSymbol: 0,
    assignedRoleHint: scaling.sequentialMode ? `Step ${idx + 1}: ${pos.hint}` : pos.hint,
  }));

  return {
    type: boss.puzzleType,
    title: boss.puzzleName,
    nodes,
    sequentialIndex: 0,
    chargeProgress: 0,
    completed: false,
    requiredSimultaneous: scaling.simultaneousNodesRequired,
  };
}

export function interactPuzzleNode(
  puzzle: PuzzleState,
  nodeId: string,
  scaling: ScalingProfile
): { puzzle: PuzzleState; activatedNow: boolean; allNodesReady: boolean } {
  const idx = puzzle.nodes.findIndex((n) => n.id === nodeId);
  if (idx === -1) {
    return { puzzle, activatedNow: false, allNodesReady: false };
  }

  // In sequential solo mode, players complete nodes in order (or rotate symbol to target)
  if (scaling.sequentialMode && idx !== puzzle.sequentialIndex) {
    return { puzzle, activatedNow: false, allNodesReady: false };
  }

  const nextNodes = puzzle.nodes.map((node, i) => {
    if (i !== idx) return node;
    if (node.activated) return node;
    if (puzzle.type === 'symbol_rotation') {
      const nextSym = (node.symbolIndex + 1) % 4;
      const done = nextSym === node.targetSymbol;
      return { ...node, symbolIndex: nextSym, activated: done, progress: done ? 1 : nextSym / 4 };
    }
    return { ...node, activated: true, progress: 1 };
  });

  const activatedNow = nextNodes[idx].activated && !puzzle.nodes[idx].activated;
  const nextSeq = activatedNow ? Math.min(nextNodes.length, puzzle.sequentialIndex + 1) : puzzle.sequentialIndex;
  const allNodesReady = nextNodes.every((n) => n.activated);

  return {
    puzzle: {
      ...puzzle,
      nodes: nextNodes,
      sequentialIndex: nextSeq,
    },
    activatedNow,
    allNodesReady,
  };
}

export function advancePuzzleCharge(
  puzzle: PuzzleState,
  dt: number,
  scaling: ScalingProfile,
  defendingCore: boolean
): PuzzleState {
  if (!puzzle.nodes.every((n) => n.activated) || puzzle.completed) {
    return puzzle;
  }
  const rate = defendingCore ? 1 / scaling.chargeHoldSeconds : 0.35 / scaling.chargeHoldSeconds;
  const nextCharge = Math.min(1, puzzle.chargeProgress + dt * rate);
  return {
    ...puzzle,
    chargeProgress: nextCharge,
    completed: nextCharge >= 1,
  };
}

export function stepClimbingGrip(params: {
  currentGrip: number;
  maxGrip: number;
  titanShaking: boolean;
  holdingBrace: boolean;
  dt: number;
  hasClimbingVehicle: boolean;
}): { grip: number; knockedOff: boolean } {
  const { currentGrip, maxGrip, titanShaking, holdingBrace, dt, hasClimbingVehicle } = params;
  if (hasClimbingVehicle) {
    return { grip: Math.min(maxGrip, currentGrip + dt * 18), knockedOff: false };
  }

  let delta = 0;
  if (titanShaking) {
    delta = holdingBrace ? -8 * dt : -36 * dt;
  } else {
    delta = 14 * dt;
  }

  const nextGrip = Math.max(0, Math.min(maxGrip, currentGrip + delta));
  return {
    grip: nextGrip,
    knockedOff: nextGrip <= 0,
  };
}

export function getUpgradeCost(currentLevel: number): number {
  return 250 + currentLevel * 200;
}

export function calculateMissionRewards(params: {
  progression: ProgressionData;
  boss: BossSpec;
  victory: boolean;
  elapsedSeconds: number;
  damageDealt: number;
  enemiesKilled: number;
}): {
  xpEarned: number;
  creditsEarned: number;
  newLevel: number;
  unlockedSkins: string[];
  unlockedTrophy: string | null;
  updatedProgression: ProgressionData;
} {
  const { progression, boss, victory, elapsedSeconds, damageDealt, enemiesKilled } = params;

  const baseXp = victory ? 600 + boss.index * 160 : 120 + Math.floor(damageDealt / 80);
  const speedBonus = victory ? Math.max(0, Math.round((480 - elapsedSeconds) * 1.2)) : 0;
  const combatBonus = enemiesKilled * 15;
  const xpEarned = baseXp + speedBonus + combatBonus;
  const creditsEarned = victory ? 450 + boss.index * 140 : 100 + enemiesKilled * 8;

  const totalXp = progression.xp + xpEarned;
  const newLevel = Math.floor(totalXp / 1000) + 1;

  const unlockedSkins: string[] = [];
  const nextVehicleSkins = [...progression.unlockedVehicleSkins];
  const nextPlayerSkins = [...progression.unlockedPlayerSkins];
  const nextWeaponSkins = [...progression.unlockedWeaponSkins];
  const nextTrophies = [...progression.unlockedTrophies];
  const nextDefeated = [...progression.defeatedBosses];
  let unlockedTrophy: string | null = null;

  if (victory) {
    if (!nextDefeated.includes(boss.id)) {
      nextDefeated.push(boss.id);
    }
    if (!nextVehicleSkins.includes(boss.rewardVehicleSkin)) {
      nextVehicleSkins.push(boss.rewardVehicleSkin);
      unlockedSkins.push(boss.rewardVehicleSkin);
    }
    if (!nextPlayerSkins.includes(boss.rewardPlayerSkin)) {
      nextPlayerSkins.push(boss.rewardPlayerSkin);
      unlockedSkins.push(boss.rewardPlayerSkin);
    }
    if (!nextWeaponSkins.includes(boss.rewardWeaponSkin)) {
      nextWeaponSkins.push(boss.rewardWeaponSkin);
      unlockedSkins.push(boss.rewardWeaponSkin);
    }
    if (!nextTrophies.includes(boss.trophyName)) {
      nextTrophies.push(boss.trophyName);
      unlockedTrophy = boss.trophyName;
    }
  }

  return {
    xpEarned,
    creditsEarned,
    newLevel,
    unlockedSkins,
    unlockedTrophy,
    updatedProgression: {
      ...progression,
      xp: totalXp,
      level: newLevel,
      credits: progression.credits + creditsEarned,
      defeatedBosses: nextDefeated,
      unlockedVehicleSkins: nextVehicleSkins,
      unlockedPlayerSkins: nextPlayerSkins,
      unlockedWeaponSkins: nextWeaponSkins,
      unlockedTrophies: nextTrophies,
    },
  };
}

export function getBossScaledStats(bossId: BossSpec['id'], playerCount: number) {
  const boss = getBossById(bossId);
  const scaling = computeScalingProfile(playerCount);
  return {
    boss,
    scaling,
    maxHp: Math.round(boss.maxHp * scaling.bossHpMultiplier),
    armorHp: Math.round(boss.armorHp * scaling.bossHpMultiplier),
    skullArmorHp: Math.round(boss.skullArmorHp * scaling.bossHpMultiplier),
  };
}

export function getFaceConditionTier(healthPct: number, downed = false): 0 | 1 | 2 | 3 | 4 | 5 {
  const pct = Math.max(0, Math.min(100, healthPct));
  if (downed || pct <= 0) return 5;
  if (pct < 20) return 4;
  if (pct < 40) return 3;
  if (pct < 60) return 2;
  if (pct < 80) return 1;
  return 0;
}

export type SeatRoleKind = 'driver' | 'gunner' | 'loader' | 'mechanic';

export function canSeatDriveVehicle(seatKind: SeatRoleKind): boolean {
  return seatKind === 'driver';
}

export interface SeatWeaponConfig {
  canShoot: boolean;
  weaponType: 'none' | 'heavy_cannon' | 'minigun';
  projectileScale: number;
  projectileSpeed: number;
  cooldown: number;
  damage: number;
  splashRadius: number;
  consumesMainAmmo: boolean;
}

/**
 * Defines per-seat firing rules:
 * - Driver and Mechanic cannot fire weapons.
 * - Main Gunner fires large, high-impact splash cannon shells for monster clusters & heavy Brutes.
 * - Loader fires a rapid small-caliber pintle minigun out the side slit for swarming crawlers & parasites.
 */
export function getSeatWeaponConfig(seatKind: SeatRoleKind, vehicle: VehicleSpec): SeatWeaponConfig {
  if (seatKind === 'gunner') {
    return {
      canShoot: true,
      weaponType: 'heavy_cannon',
      projectileScale: 2.6,
      projectileSpeed: 420,
      cooldown: 0.65,
      damage: Math.max(220, vehicle.damage),
      splashRadius: 24,
      consumesMainAmmo: true,
    };
  }
  if (seatKind === 'loader') {
    return {
      canShoot: true,
      weaponType: 'minigun',
      projectileScale: 0.45,
      projectileSpeed: 520,
      cooldown: 0.09,
      damage: 28,
      splashRadius: 0,
      consumesMainAmmo: false,
    };
  }
  return {
    canShoot: false,
    weaponType: 'none',
    projectileScale: 0,
    projectileSpeed: 0,
    cooldown: 0,
    damage: 0,
    splashRadius: 0,
    consumesMainAmmo: false,
  };
}

/**
 * Advances a surface monster crawling UP or DOWN the Titan's flank toward the target vehicle coordinates.
 */
export function stepSurfaceCrawlerTowardTarget(params: {
  altitude: number;
  angle: number;
  targetAltitude: number;
  targetAngle: number;
  speed: number;
  surfaceRadius: number;
  dt: number;
  minAltitude?: number;
  maxAltitude: number;
}): { altitude: number; angle: number } {
  const {
    altitude,
    angle,
    targetAltitude,
    targetAngle,
    speed,
    surfaceRadius,
    dt,
    minAltitude = 14,
    maxAltitude,
  } = params;

  const dAlt = targetAltitude - altitude;
  // Shortest signed angular difference around [-PI, PI]
  let dAng = Math.atan2(Math.sin(targetAngle - angle), Math.cos(targetAngle - angle));
  const arcDist = dAng * Math.max(40, surfaceRadius);
  const totalDist = Math.hypot(dAlt, arcDist);

  if (totalDist < 0.001) {
    return { altitude, angle };
  }

  const step = Math.min(totalDist, speed * dt);
  const nextAlt = Math.max(minAltitude, Math.min(maxAltitude, altitude + (dAlt / totalDist) * step));
  const angStep = ((arcDist / totalDist) * step) / Math.max(40, surfaceRadius);
  const nextAng = angle + angStep;

  return { altitude: nextAlt, angle: nextAng };
}

const VALID_HEAD_SHAPES = new Set(HEAD_SHAPE_OPTIONS.map((o) => o.id));
const VALID_FACE_STYLES = new Set(FACE_STYLE_OPTIONS.map((o) => o.id));
const VALID_EYE_STYLES = new Set(EYE_STYLE_OPTIONS.map((o) => o.id));
const VALID_HAIR_STYLES = new Set(HAIR_STYLE_OPTIONS.map((o) => o.id));
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export function normalizeCharacterAppearance(input?: Partial<CharacterAppearance> | null): CharacterAppearance {
  if (!input) return { ...DEFAULT_CHARACTER_APPEARANCE };
  return {
    headShape: input.headShape && VALID_HEAD_SHAPES.has(input.headShape)
      ? input.headShape
      : DEFAULT_CHARACTER_APPEARANCE.headShape,
    faceStyle: input.faceStyle && VALID_FACE_STYLES.has(input.faceStyle)
      ? input.faceStyle
      : DEFAULT_CHARACTER_APPEARANCE.faceStyle,
    eyeStyle: input.eyeStyle && VALID_EYE_STYLES.has(input.eyeStyle)
      ? input.eyeStyle
      : DEFAULT_CHARACTER_APPEARANCE.eyeStyle,
    eyeColor: input.eyeColor && HEX_COLOR_RE.test(input.eyeColor)
      ? input.eyeColor
      : DEFAULT_CHARACTER_APPEARANCE.eyeColor,
    hairStyle: input.hairStyle && VALID_HAIR_STYLES.has(input.hairStyle)
      ? input.hairStyle
      : DEFAULT_CHARACTER_APPEARANCE.hairStyle,
    hairColor: input.hairColor && HEX_COLOR_RE.test(input.hairColor)
      ? input.hairColor
      : DEFAULT_CHARACTER_APPEARANCE.hairColor,
    skinColor: input.skinColor && HEX_COLOR_RE.test(input.skinColor)
      ? input.skinColor
      : DEFAULT_CHARACTER_APPEARANCE.skinColor,
  };
}

function adjustHexLuminance(hex: string, factor: number): string {
  const clean = HEX_COLOR_RE.test(hex) ? hex : DEFAULT_CHARACTER_APPEARANCE.skinColor;
  const r = Math.max(0, Math.min(255, Math.round(parseInt(clean.slice(1, 3), 16) * factor)));
  const g = Math.max(0, Math.min(255, Math.round(parseInt(clean.slice(3, 5), 16) * factor)));
  const b = Math.max(0, Math.min(255, Math.round(parseInt(clean.slice(5, 7), 16) * factor)));
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

export function deriveSkinPalette(skinColor: string): {
  base: string;
  shade: string;
  deepShade: string;
  neck: string;
  highlight: string;
} {
  const base = HEX_COLOR_RE.test(skinColor) ? skinColor : DEFAULT_CHARACTER_APPEARANCE.skinColor;
  return {
    base,
    shade: adjustHexLuminance(base, 0.78),
    deepShade: adjustHexLuminance(base, 0.56),
    neck: adjustHexLuminance(base, 0.72),
    highlight: adjustHexLuminance(base, 1.12),
  };
}

export interface SeatIndicatorSlot {
  roleIndex: number;
  cx: number;
  cy: number;
}

/**
 * Computes clean geometric circle coordinates inside a 40x40 square seat diagram
 * for any vehicle crew count (1 to 4+ seats), mapping seats cleanly into quadrants.
 */
export function getSeatIndicatorSlots(roleCount: number): SeatIndicatorSlot[] {
  const n = Math.max(1, Math.min(4, Math.floor(roleCount)));
  if (n === 1) {
    return [{ roleIndex: 0, cx: 20, cy: 20 }];
  }
  if (n === 2) {
    return [
      { roleIndex: 0, cx: 13, cy: 20 },
      { roleIndex: 1, cx: 27, cy: 20 },
    ];
  }
  if (n === 3) {
    return [
      { roleIndex: 0, cx: 13, cy: 13 },
      { roleIndex: 1, cx: 27, cy: 13 },
      { roleIndex: 2, cx: 20, cy: 27 },
    ];
  }
  // 4-seat classic 2x2 square layout (Driver FL, Gunner FR, Loader RL, Mechanic RR)
  return [
    { roleIndex: 0, cx: 13, cy: 13 },
    { roleIndex: 1, cx: 27, cy: 13 },
    { roleIndex: 2, cx: 13, cy: 27 },
    { roleIndex: 3, cx: 27, cy: 27 },
  ];
}

export interface DriverControlPose {
  yokeRoll: number;
  columnPitch: number;
  rumbleY: number;
  rumbleX: number;
  throttleLean: number;
}

/**
 * Pure kinematics for Driver's steering contraption & gripping arms during driving/steering.
 */
export function computeDriverControlPose(
  steerInput: number,
  throttleInput: number,
  speedRatio: number,
  elapsed: number
): DriverControlPose {
  const clampedSteer = Math.max(-1, Math.min(1, steerInput));
  const clampedThrottle = Math.max(-1, Math.min(1, throttleInput));
  const clampedSpeed = Math.max(0, Math.min(1, speedRatio));
  const vibAmp = 0.004 + clampedSpeed * 0.012;
  return {
    yokeRoll: -clampedSteer * 0.52,
    columnPitch: -clampedThrottle * 0.14,
    rumbleY: Math.sin(elapsed * 24) * vibAmp,
    rumbleX: Math.cos(elapsed * 19) * vibAmp * 0.6,
    throttleLean: clampedThrottle * 0.035,
  };
}

export interface GunnerAimPose {
  handleRoll: number;
  handlePitch: number;
  fireButtonPress: number;
  recoilKickZ: number;
  recoilPitch: number;
  thumbPressY: number;
}

/**
 * Pure kinematics for Main Gunner's aiming yoke, fire button press, and heavy cannon recoil.
 */
export function computeGunnerAimPose(
  yawRate: number,
  pitchRate: number,
  firing: boolean,
  recoil: number
): GunnerAimPose {
  const r = Math.max(0, Math.min(1, recoil));
  const buttonPress = firing || r > 0.65 ? 1 : r > 0.3 ? (r - 0.3) / 0.35 : 0;
  return {
    handleRoll: Math.max(-0.32, Math.min(0.32, -yawRate * 0.22)),
    handlePitch: Math.max(-0.24, Math.min(0.24, pitchRate * 0.18)),
    fireButtonPress: buttonPress,
    recoilKickZ: r * 0.11,
    recoilPitch: r * 0.12,
    thumbPressY: -buttonPress * 0.022,
  };
}

export type LoaderActionStage = 'minigun' | 'grab_shell' | 'carry_shell' | 'insert_shell' | 'return_minigun';

export interface LoaderReloadPose {
  stage: LoaderActionStage;
  holdingMinigun: boolean;
  shellVisible: boolean;
  /** 0 = on minigun handles, 1 = actively loading shell */
  loadBlend: number;
  /** Normalized 0..1 progress within the current stage */
  stageProgress: number;
  /** 0 = closed, 1 = wide open breech chute */
  breechOpen: number;
  minigunKickZ: number;
  minigunVibY: number;
}

/**
 * Pure 4-stage physical shell-loading & minigun-handling choreography for the Loader station.
 */
export function computeLoaderReloadPose(
  reloading: boolean,
  reloadProgress: number,
  minigunSpin: number,
  elapsed: number
): LoaderReloadPose {
  const p = Math.max(0, Math.min(1, reloadProgress));
  const spinNorm = Math.max(0, Math.min(1, minigunSpin / 34));

  if (!reloading) {
    return {
      stage: 'minigun',
      holdingMinigun: true,
      shellVisible: false,
      loadBlend: 0,
      stageProgress: 0,
      breechOpen: 0,
      minigunKickZ: spinNorm * (0.018 + Math.abs(Math.sin(elapsed * 52)) * 0.022),
      minigunVibY: spinNorm * Math.sin(elapsed * 64) * 0.012,
    };
  }

  if (p < 0.24) {
    const t = p / 0.24;
    return {
      stage: 'grab_shell',
      holdingMinigun: false,
      shellVisible: t > 0.35,
      loadBlend: t,
      stageProgress: t,
      breechOpen: t * 0.45,
      minigunKickZ: 0,
      minigunVibY: 0,
    };
  }
  if (p < 0.56) {
    const t = (p - 0.24) / 0.32;
    return {
      stage: 'carry_shell',
      holdingMinigun: false,
      shellVisible: true,
      loadBlend: 1,
      stageProgress: t,
      breechOpen: 0.45 + t * 0.55,
      minigunKickZ: 0,
      minigunVibY: 0,
    };
  }
  if (p < 0.82) {
    const t = (p - 0.56) / 0.26;
    return {
      stage: 'insert_shell',
      holdingMinigun: false,
      shellVisible: t < 0.82,
      loadBlend: 1,
      stageProgress: t,
      breechOpen: t < 0.72 ? 1 : Math.max(0, 1 - (t - 0.72) / 0.28),
      minigunKickZ: 0,
      minigunVibY: 0,
    };
  }
  const t = (p - 0.82) / 0.18;
  return {
    stage: 'return_minigun',
    holdingMinigun: t > 0.75,
    shellVisible: false,
    loadBlend: 1 - t,
    stageProgress: t,
    breechOpen: 0,
    minigunKickZ: 0,
    minigunVibY: 0,
  };
}

export interface LoaderShellDragStep {
  /** Normalized 0..1 progress from ammo tray (0) up-and-right into breech (1) */
  progress: number;
  /** Subtle -1..1 perpendicular hand nudge for responsive tactile drag feel */
  lateralOffset: number;
  /** True once the shell has been dragged all the way into the breech */
  completed: boolean;
}

/**
 * Pure manual "up and to the right" drag math for the Loader station.
 * No physics or auto-timer: moving the cursor right (+dx) and up (-dy) slides the
 * 180mm shell smoothly along the guided tray-to-breech path.
 */
export function advanceLoaderShellDrag(
  currentProgress: number,
  currentLateral: number,
  deltaX: number,
  deltaY: number,
  dragDistancePx = 240
): LoaderShellDragStep {
  const safeDist = Math.max(80, dragDistancePx);
  // Up-and-right unit vector in screen space (+X = right, -Y = up)
  const dirX = 0.64;
  const dirY = -0.768;
  const alongPx = deltaX * dirX + deltaY * dirY;
  const perpPx = deltaX * -dirY + deltaY * dirX;

  const rawProgress = currentProgress + alongPx / safeDist;
  const progress = Math.max(0, Math.min(1, rawProgress));
  const lateralOffset = Math.max(-1, Math.min(1, currentLateral * 0.88 + (perpPx / safeDist) * 0.55));
  return {
    progress,
    lateralOffset,
    completed: progress >= 0.995,
  };
}

/**
 * Returns true if normalized viewport coordinates (0..1) click on the Loader's lower-right ready-ammo tray.
 */
export function isPointInLoaderShellTray(normX: number, normY: number): boolean {
  return normX >= 0.48 && normX <= 0.98 && normY >= 0.54 && normY <= 0.98;
}

export type LoaderStationStage =
  | 'await_button'
  | 'dispensing'
  | 'shell_ready'
  | 'aiming_shell'
  | 'shell_locked';

export const LOADER_TRAY_X = -0.44;
export const LOADER_TRAY_Y = -0.22;
export const LOADER_HOLE_X = 0.34;
export const LOADER_HOLE_Y = 0.08;
export const LOADER_HOLE_RADIUS = 0.088;

export interface LoaderStationState {
  stage: LoaderStationStage;
  dispenseButtonHeld: boolean;
  buttonPressTimer: number;
  dispenseProgress: number;
  /** Shell nose target position in the rear loading station 2D plane */
  shellX: number;
  shellY: number;
  /** Disruption velocity injected by tank hits and titan shockwaves */
  joltVelX: number;
  joltVelY: number;
  /** 0..1 active cabin shake intensity from hits on the tank */
  hitShakeIntensity: number;
  aligned: boolean;
  /** 0..1 insertion depth into the circular breech hole while aligned */
  insertDepth: number;
  /** >0 when shell just scraped or bounced off the armored breech rim */
  rimClankTimer: number;
  lockTimer: number;
}

export function createLoaderStationState(): LoaderStationState {
  return {
    stage: 'await_button',
    dispenseButtonHeld: false,
    buttonPressTimer: 0,
    dispenseProgress: 0,
    shellX: LOADER_TRAY_X,
    shellY: LOADER_TRAY_Y,
    joltVelX: 0,
    joltVelY: 0,
    hitShakeIntensity: 0,
    aligned: false,
    insertDepth: 0,
    rimClankTimer: 0,
    lockTimer: 0,
  };
}

/**
 * Sets whether the Loader is actively holding down the red dispense button.
 * Releasing the button before dispensing finishes cancels the feed and retracts the shell!
 */
export function setLoaderDispenseButtonHeld(
  state: LoaderStationState,
  held: boolean
): {
  state: LoaderStationState;
  started: boolean;
  aborted: boolean;
} {
  if (held) {
    if (state.stage === 'await_button' || state.stage === 'shell_locked') {
      return {
        started: true,
        aborted: false,
        state: {
          ...state,
          stage: 'dispensing',
          dispenseButtonHeld: true,
          buttonPressTimer: 1,
          dispenseProgress: 0,
          shellX: LOADER_TRAY_X,
          shellY: LOADER_TRAY_Y,
          aligned: false,
          insertDepth: 0,
          rimClankTimer: 0,
          lockTimer: 0,
        },
      };
    }
    if (state.stage === 'dispensing') {
      return {
        started: false,
        aborted: false,
        state: {
          ...state,
          dispenseButtonHeld: true,
          buttonPressTimer: 1,
        },
      };
    }
    return { state, started: false, aborted: false };
  }

  // Released red button
  if (state.stage === 'dispensing') {
    return {
      started: false,
      aborted: true,
      state: {
        ...state,
        stage: 'await_button',
        dispenseButtonHeld: false,
        buttonPressTimer: 0,
        dispenseProgress: 0,
      },
    };
  }
  return {
    started: false,
    aborted: false,
    state: {
      ...state,
      dispenseButtonHeld: false,
    },
  };
}

/**
 * Begins holding the red dispense button on the rear loading station to dispense a fresh 180mm shell.
 */
export function pressLoaderDispenseButton(state: LoaderStationState): {
  state: LoaderStationState;
  dispensed: boolean;
} {
  const res = setLoaderDispenseButtonHeld(state, true);
  return { state: res.state, dispensed: res.started };
}

/**
 * Translates player 2D cursor drag deltas into aiming movement of the held 180mm shell.
 * When the tank is under heavy fire (hitShakeIntensity > 0), control feels heavier and jittery.
 */
export function dragLoaderStationShell(
  state: LoaderStationState,
  deltaX: number,
  deltaY: number,
  viewportHeight = 900
): LoaderStationState {
  if (state.stage !== 'aiming_shell') return state;
  const scale = 1.48 / Math.max(360, viewportHeight);
  // Heavy tank hits slightly damp precision while shaking the shell off-axis
  const controlFactor = 1 - state.hitShakeIntensity * 0.22;
  const nextX = Math.max(-0.62, Math.min(0.62, state.shellX + deltaX * scale * controlFactor));
  const nextY = Math.max(-0.36, Math.min(0.36, state.shellY - deltaY * scale * controlFactor));
  const dist = Math.hypot(nextX - LOADER_HOLE_X, nextY - LOADER_HOLE_Y);
  return {
    ...state,
    shellX: nextX,
    shellY: nextY,
    aligned: dist <= LOADER_HOLE_RADIUS,
  };
}

/**
 * Injects a violent cabin jolt when the tank takes damage or Titan shakes,
 * knocking the Loader's held shell off-target and making breech alignment much harder.
 */
export function applyTankHitToLoader(
  state: LoaderStationState,
  severity: number,
  angleSeed: number
): LoaderStationState {
  const sev = Math.max(0.2, Math.min(1.5, severity));
  const dirX = Math.cos(angleSeed);
  const dirY = Math.sin(angleSeed * 1.37);
  const nextShake = Math.min(1, state.hitShakeIntensity + 0.55 * sev);
  const kickX = dirX * 0.14 * sev;
  const kickY = dirY * 0.11 * sev;

  if (state.stage !== 'aiming_shell') {
    return {
      ...state,
      hitShakeIntensity: nextShake,
    };
  }

  const nextX = Math.max(-0.62, Math.min(0.62, state.shellX + kickX));
  const nextY = Math.max(-0.36, Math.min(0.36, state.shellY + kickY));
  const dist = Math.hypot(nextX - LOADER_HOLE_X, nextY - LOADER_HOLE_Y);
  const stillAligned = dist <= LOADER_HOLE_RADIUS;

  return {
    ...state,
    shellX: nextX,
    shellY: nextY,
    joltVelX: state.joltVelX + dirX * 0.42 * sev,
    joltVelY: state.joltVelY + dirY * 0.34 * sev,
    hitShakeIntensity: nextShake,
    aligned: stillAligned,
    insertDepth: stillAligned ? state.insertDepth : Math.max(0, state.insertDepth - 0.35),
    rimClankTimer: !stillAligned && state.insertDepth > 0.08 ? 0.38 : state.rimClankTimer,
  };
}

/**
 * Advances the rear Loader station each frame: handles hold-to-dispense chute, tank-hit aim jitter,
 * breech hole alignment/ramming, and shell lock-in completion.
 */
export function stepLoaderStation(
  state: LoaderStationState,
  dt: number,
  elapsed: number,
  tankShaking: boolean
): {
  state: LoaderStationState;
  justLoadedShell: boolean;
  justClankedRim: boolean;
  justDispensedShell: boolean;
} {
  const buttonPressTimer = state.dispenseButtonHeld ? 1 : Math.max(0, state.buttonPressTimer - dt * 3.8);
  const rimClankTimer = Math.max(0, state.rimClankTimer - dt);
  const shakeTarget = tankShaking ? 0.42 : 0;
  const hitShakeIntensity = Math.max(shakeTarget, state.hitShakeIntensity - dt * 0.65);

  if (state.stage === 'dispensing') {
    if (!state.dispenseButtonHeld) {
      // Released early -> retract shell back into dispenser chute
      const nextProg = Math.max(0, state.dispenseProgress - dt * 2.8);
      return {
        justLoadedShell: false,
        justClankedRim: false,
        justDispensedShell: false,
        state: {
          ...state,
          stage: nextProg <= 0.01 ? 'await_button' : 'dispensing',
          buttonPressTimer,
          dispenseProgress: nextProg,
          hitShakeIntensity,
          rimClankTimer,
        },
      };
    }

    // Must hold button steadily (~0.85s) until shell drops cleanly onto the cradle tray
    const nextProg = Math.min(1, state.dispenseProgress + dt / 0.85);
    if (nextProg >= 1) {
      return {
        justLoadedShell: false,
        justClankedRim: false,
        justDispensedShell: true,
        state: {
          ...state,
          stage: 'shell_ready',
          dispenseButtonHeld: false,
          buttonPressTimer: 0.4,
          dispenseProgress: 1,
          shellX: LOADER_TRAY_X,
          shellY: LOADER_TRAY_Y,
          hitShakeIntensity,
          rimClankTimer,
        },
      };
    }
    return {
      justLoadedShell: false,
      justClankedRim: false,
      justDispensedShell: false,
      state: {
        ...state,
        buttonPressTimer: 1,
        dispenseProgress: nextProg,
        hitShakeIntensity,
        rimClankTimer,
      },
    };
  }

  if (state.stage === 'shell_locked') {
    const nextLock = Math.max(0, state.lockTimer - dt);
    return {
      justLoadedShell: false,
      justClankedRim: false,
      justDispensedShell: false,
      state: {
        ...state,
        stage: nextLock <= 0 ? 'await_button' : 'shell_locked',
        buttonPressTimer,
        hitShakeIntensity,
        rimClankTimer,
        lockTimer: nextLock,
      },
    };
  }

  if (state.stage === 'aiming_shell') {
    // Apply cabin hit jolts + tremor to shell aim so hits actively pull the shell off the hole
    const tremor = hitShakeIntensity > 0.04 ? hitShakeIntensity : 0;
    const tremorVx = tremor * (Math.sin(elapsed * 23) * 0.24 + Math.cos(elapsed * 13.7) * 0.16);
    const tremorVy = tremor * (Math.cos(elapsed * 19.3) * 0.20 + Math.sin(elapsed * 11.1) * 0.14);

    const nextX = Math.max(-0.62, Math.min(0.62, state.shellX + (state.joltVelX + tremorVx) * dt));
    const nextY = Math.max(-0.36, Math.min(0.36, state.shellY + (state.joltVelY + tremorVy) * dt));
    const damp = Math.exp(-7.5 * dt);
    const joltVelX = state.joltVelX * damp;
    const joltVelY = state.joltVelY * damp;

    const dist = Math.hypot(nextX - LOADER_HOLE_X, nextY - LOADER_HOLE_Y);
    const aligned = dist <= LOADER_HOLE_RADIUS;
    let insertDepth = state.insertDepth;
    let nextClank = rimClankTimer;
    let justClankedRim = false;

    if (aligned) {
      // Steadily ram the shell straight into the circular breech hole once centered!
      const ramRate = 1.65 - tremor * 0.45;
      insertDepth = Math.min(1, insertDepth + dt * ramRate);
    } else {
      if (state.aligned && insertDepth > 0.12) {
        nextClank = 0.34;
        justClankedRim = true;
      }
      insertDepth = Math.max(0, insertDepth - dt * 2.2);
    }

    if (insertDepth >= 1) {
      return {
        justLoadedShell: true,
        justClankedRim: false,
        justDispensedShell: false,
        state: {
          ...state,
          stage: 'shell_locked',
          buttonPressTimer,
          shellX: LOADER_HOLE_X,
          shellY: LOADER_HOLE_Y,
          joltVelX: 0,
          joltVelY: 0,
          hitShakeIntensity,
          aligned: true,
          insertDepth: 1,
          rimClankTimer: 0,
          lockTimer: 0.72,
        },
      };
    }

    return {
      justLoadedShell: false,
      justClankedRim,
      justDispensedShell: false,
      state: {
        ...state,
        buttonPressTimer,
        shellX: nextX,
        shellY: nextY,
        joltVelX,
        joltVelY,
        hitShakeIntensity,
        aligned,
        insertDepth,
        rimClankTimer: nextClank,
      },
    };
  }

  return {
    justLoadedShell: false,
    justClankedRim: false,
    justDispensedShell: false,
    state: {
      ...state,
      buttonPressTimer,
      hitShakeIntensity,
      rimClankTimer,
    },
  };
}

// ============================================================================
// LOADER 3-MINIGUN BATTERY (LEFT, BACK, RIGHT) & MECHANICAL RELOAD STATE MACHINE
// ============================================================================

export type LoaderMinigunSlot = 'left' | 'back' | 'right';

export const LOADER_MINIGUN_ORDER: readonly LoaderMinigunSlot[] = ['left', 'back', 'right'];

export interface LoaderMinigunAmmoMap {
  left: number;
  back: number;
  right: number;
}

export function createLoaderMinigunAmmoMap(maxPerGun = 120): LoaderMinigunAmmoMap {
  return { left: maxPerGun, back: maxPerGun, right: maxPerGun };
}

export function cycleLoaderMinigunSlot(current: LoaderMinigunSlot, dir: -1 | 1): LoaderMinigunSlot {
  const idx = LOADER_MINIGUN_ORDER.indexOf(current);
  const nextIdx = (idx + dir + LOADER_MINIGUN_ORDER.length) % LOADER_MINIGUN_ORDER.length;
  return LOADER_MINIGUN_ORDER[nextIdx];
}

export type MinigunReloadStage =
  | 'cock_chamber'
  | 'chamber_held'
  | 'aim_ammo'
  | 'crank_feed'
  | 'complete';

export const MG_BOLT_CLOSED_X = -0.34;
export const MG_BOLT_OPEN_X = 0.02;
export const MG_BOLT_Y = 0.24;

export const MG_AMMO_TRAY_X = -0.44;
export const MG_AMMO_TRAY_Y = -0.22;

export const MG_CHAMBER_X = 0.02;
export const MG_CHAMBER_Y = 0.02;
export const MG_CHAMBER_RADIUS = 0.125;

export const MG_CRANK_X = 0.44;
export const MG_CRANK_Y = -0.02;
export const MG_REQUIRED_CRANK_TURNS = 3;

export interface MinigunReloadState {
  stage: MinigunReloadStage;
  /** 0 = bolt closed, 1 = bolt cocked fully back */
  boltPull: number;
  /** True while player is actively holding the spring-loaded chamber open ([Space] / Right-Click / Bolt drag) */
  holdingChamber: boolean;
  /** Ammo drum/box 2D aim coordinates (same tactile drag-and-aim system as cannon shell reload) */
  ammoX: number;
  ammoY: number;
  joltVelX: number;
  joltVelY: number;
  hitShakeIntensity: number;
  aligned: boolean;
  /** 0..1 drop depth into the open minigun feed chamber while aligned */
  dropDepth: number;
  /** Continuous crank handle angle (radians) & accumulated full turns (0..3) */
  crankAngle: number;
  crankTurns: number;
  rimClankTimer: number;
  completeTimer: number;
}

export function createMinigunReloadState(): MinigunReloadState {
  return {
    stage: 'cock_chamber',
    boltPull: 0,
    holdingChamber: false,
    ammoX: MG_AMMO_TRAY_X,
    ammoY: MG_AMMO_TRAY_Y,
    joltVelX: 0,
    joltVelY: 0,
    hitShakeIntensity: 0,
    aligned: false,
    dropDepth: 0,
    crankAngle: 0,
    crankTurns: 0,
    rimClankTimer: 0,
    completeTimer: 0,
  };
}

/**
 * Drags the minigun's charging bolt backward (rightward on screen) to cock the chamber open.
 */
export function dragMinigunBolt(
  state: MinigunReloadState,
  deltaX: number,
  viewportWidth = 1440
): { state: MinigunReloadState; justCocked: boolean } {
  if (state.stage !== 'cock_chamber') return { state, justCocked: false };
  const spanPx = Math.max(150, viewportWidth * 0.16);
  const nextPull = Math.max(0, Math.min(1, state.boltPull + deltaX / spanPx));
  if (nextPull >= 0.96) {
    return {
      justCocked: true,
      state: {
        ...state,
        stage: 'chamber_held',
        boltPull: 1,
        holdingChamber: true,
        ammoX: MG_AMMO_TRAY_X,
        ammoY: MG_AMMO_TRAY_Y,
        aligned: false,
        dropDepth: 0,
      },
    };
  }
  return {
    justCocked: false,
    state: {
      ...state,
      boltPull: nextPull,
      holdingChamber: nextPull > 0.05,
    },
  };
}

/**
 * Updates whether the player is holding the spring-loaded chamber open ([Space] / Right-Click).
 * Letting go BEFORE the ammo box drops into the chamber slams the bolt shut back to 'cock_chamber'!
 */
export function setMinigunChamberHeld(
  state: MinigunReloadState,
  held: boolean
): { state: MinigunReloadState; slammedShut: boolean } {
  if (state.stage === 'chamber_held' || state.stage === 'aim_ammo') {
    if (!held) {
      return {
        slammedShut: true,
        state: {
          ...state,
          stage: 'cock_chamber',
          boltPull: 0,
          holdingChamber: false,
          ammoX: MG_AMMO_TRAY_X,
          ammoY: MG_AMMO_TRAY_Y,
          aligned: false,
          dropDepth: 0,
          rimClankTimer: 0.36,
        },
      };
    }
    return {
      slammedShut: false,
      state: { ...state, holdingChamber: true },
    };
  }
  return { slammedShut: false, state: { ...state, holdingChamber: held } };
}

/**
 * Grabs the ready ammo box off the tray to aim-drop it into the held-open minigun chamber.
 */
export function grabMinigunAmmoBox(state: MinigunReloadState): MinigunReloadState {
  if (state.stage !== 'chamber_held' || !state.holdingChamber) return state;
  return {
    ...state,
    stage: 'aim_ammo',
    ammoX: MG_AMMO_TRAY_X,
    ammoY: MG_AMMO_TRAY_Y,
    aligned: false,
    dropDepth: 0,
  };
}

/**
 * Releases the carried ammo box (when releasing [Space]).
 * If aligned over the open feed chamber, locks it in and advances to 3-turn cranking;
 * otherwise returns the box to the rack while keeping the chamber held open (if Left Click is still held).
 */
export function releaseMinigunAmmoBox(
  state: MinigunReloadState
): { state: MinigunReloadState; justDroppedAmmo: boolean; clankedRim: boolean } {
  if (state.stage !== 'aim_ammo') {
    return { state, justDroppedAmmo: false, clankedRim: false };
  }
  if (state.aligned && (state.dropDepth >= 0.32 || Math.hypot(state.ammoX - MG_CHAMBER_X, state.ammoY - MG_CHAMBER_Y) <= MG_CHAMBER_RADIUS * 0.72)) {
    return {
      justDroppedAmmo: true,
      clankedRim: false,
      state: {
        ...state,
        stage: 'crank_feed',
        boltPull: 0,
        holdingChamber: false,
        ammoX: MG_CHAMBER_X,
        ammoY: MG_CHAMBER_Y,
        joltVelX: 0,
        joltVelY: 0,
        aligned: true,
        dropDepth: 1,
        crankAngle: 0,
        crankTurns: 0,
        rimClankTimer: 0,
      },
    };
  }
  return {
    justDroppedAmmo: false,
    clankedRim: true,
    state: {
      ...state,
      stage: state.holdingChamber ? 'chamber_held' : 'cock_chamber',
      ammoX: MG_AMMO_TRAY_X,
      ammoY: MG_AMMO_TRAY_Y,
      joltVelX: 0,
      joltVelY: 0,
      aligned: false,
      dropDepth: 0,
      rimClankTimer: 0.34,
    },
  };
}

/**
 * Translates 2D cursor deltas into aiming the ammo box over the open minigun chamber slot.
 * Shares the exact same precision + tank-hit-shake disruption feel as the Main Cannon shell reload.
 */
export function dragMinigunAmmoBox(
  state: MinigunReloadState,
  deltaX: number,
  deltaY: number,
  viewportHeight = 900
): MinigunReloadState {
  if (state.stage !== 'aim_ammo' || !state.holdingChamber) return state;
  const scale = 1.56 / Math.max(360, viewportHeight);
  const controlFactor = 1 - state.hitShakeIntensity * 0.22;
  const nextX = Math.max(-0.62, Math.min(0.62, state.ammoX + deltaX * scale * controlFactor));
  const nextY = Math.max(-0.36, Math.min(0.36, state.ammoY - deltaY * scale * controlFactor));
  const dist = Math.hypot(nextX - MG_CHAMBER_X, nextY - MG_CHAMBER_Y);
  return {
    ...state,
    ammoX: nextX,
    ammoY: nextY,
    aligned: dist <= MG_CHAMBER_RADIUS,
  };
}

/**
 * Advances the side rotary feed crank from circular pointer motion around the crank hub.
 * Requires 3 full 360° revolutions (MG_REQUIRED_CRANK_TURNS = 3) to fully feed the belt!
 */
export function dragMinigunCrank(
  state: MinigunReloadState,
  prevAngle: number,
  currAngle: number
): { state: MinigunReloadState; tickedTurn: boolean; justCompleted: boolean } {
  if (state.stage !== 'crank_feed') {
    return { state, tickedTurn: false, justCompleted: false };
  }
  const dTheta = Math.atan2(Math.sin(currAngle - prevAngle), Math.cos(currAngle - prevAngle));
  // Ignore tiny noise or huge single-frame teleport jumps
  if (Math.abs(dTheta) < 0.002 || Math.abs(dTheta) > 1.4) {
    return { state, tickedTurn: false, justCompleted: false };
  }
  const prevWhole = Math.floor(state.crankTurns);
  const resistance = 1 - state.hitShakeIntensity * 0.2;
  const nextTurns = Math.min(
    MG_REQUIRED_CRANK_TURNS,
    state.crankTurns + (Math.abs(dTheta) / (Math.PI * 2)) * resistance
  );
  const nextWhole = Math.floor(nextTurns);
  const tickedTurn = nextWhole > prevWhole;
  const completed = nextTurns >= MG_REQUIRED_CRANK_TURNS - 0.005;

  if (completed) {
    return {
      tickedTurn: true,
      justCompleted: true,
      state: {
        ...state,
        stage: 'complete',
        crankAngle: state.crankAngle + dTheta,
        crankTurns: MG_REQUIRED_CRANK_TURNS,
        completeTimer: 0.72,
      },
    };
  }

  return {
    tickedTurn,
    justCompleted: false,
    state: {
      ...state,
      crankAngle: state.crankAngle + dTheta,
      crankTurns: nextTurns,
    },
  };
}

/**
 * Injects tank-hit jolts into an active Minigun Reload, knocking the aimed ammo box off the chamber
 * or jolting the rotary crank!
 */
export function applyTankHitToMinigunReload(
  state: MinigunReloadState,
  severity: number,
  angleSeed: number
): MinigunReloadState {
  const sev = Math.max(0.2, Math.min(1.5, severity));
  const dirX = Math.cos(angleSeed);
  const dirY = Math.sin(angleSeed * 1.37);
  const nextShake = Math.min(1, state.hitShakeIntensity + 0.55 * sev);

  if (state.stage === 'aim_ammo') {
    const nextX = Math.max(-0.62, Math.min(0.62, state.ammoX + dirX * 0.14 * sev));
    const nextY = Math.max(-0.36, Math.min(0.36, state.ammoY + dirY * 0.11 * sev));
    const stillAligned = Math.hypot(nextX - MG_CHAMBER_X, nextY - MG_CHAMBER_Y) <= MG_CHAMBER_RADIUS;
    return {
      ...state,
      ammoX: nextX,
      ammoY: nextY,
      joltVelX: state.joltVelX + dirX * 0.42 * sev,
      joltVelY: state.joltVelY + dirY * 0.34 * sev,
      hitShakeIntensity: nextShake,
      aligned: stillAligned,
      dropDepth: stillAligned ? state.dropDepth : Math.max(0, state.dropDepth - 0.35),
      rimClankTimer: !stillAligned && state.dropDepth > 0.08 ? 0.36 : state.rimClankTimer,
    };
  }

  return {
    ...state,
    hitShakeIntensity: nextShake,
  };
}

/**
 * Steps the Minigun Mechanical Reload each frame: spring-back on uncocked bolt, tank-hit aim disruption
 * during ammo box drop-in, chamber lock transition to 3-turn cranking, and completion timer.
 */
export function stepMinigunReload(
  state: MinigunReloadState,
  dt: number,
  elapsed: number,
  tankShaking: boolean,
  draggingBolt = false
): {
  state: MinigunReloadState;
  justDroppedAmmo: boolean;
  justClankedRim: boolean;
} {
  const rimClankTimer = Math.max(0, state.rimClankTimer - dt);
  const shakeTarget = tankShaking ? 0.42 : 0;
  const hitShakeIntensity = Math.max(shakeTarget, state.hitShakeIntensity - dt * 0.65);

  if (state.stage === 'cock_chamber') {
    // Spring pulls partially-cocked bolt back forward if not actively dragged
    const nextPull = draggingBolt ? state.boltPull : Math.max(0, state.boltPull - dt * 2.4);
    return {
      justDroppedAmmo: false,
      justClankedRim: false,
      state: {
        ...state,
        boltPull: nextPull,
        hitShakeIntensity,
        rimClankTimer,
      },
    };
  }

  if (state.stage === 'aim_ammo') {
    const tremor = hitShakeIntensity > 0.04 ? hitShakeIntensity : 0;
    const tremorVx = tremor * (Math.sin(elapsed * 23) * 0.24 + Math.cos(elapsed * 13.7) * 0.16);
    const tremorVy = tremor * (Math.cos(elapsed * 19.3) * 0.20 + Math.sin(elapsed * 11.1) * 0.14);

    const nextX = Math.max(-0.62, Math.min(0.62, state.ammoX + (state.joltVelX + tremorVx) * dt));
    const nextY = Math.max(-0.36, Math.min(0.36, state.ammoY + (state.joltVelY + tremorVy) * dt));
    const damp = Math.exp(-7.5 * dt);
    const joltVelX = state.joltVelX * damp;
    const joltVelY = state.joltVelY * damp;

    const aligned = Math.hypot(nextX - MG_CHAMBER_X, nextY - MG_CHAMBER_Y) <= MG_CHAMBER_RADIUS;
    let dropDepth = state.dropDepth;
    let nextClank = rimClankTimer;
    let justClankedRim = false;

    if (aligned) {
      const dropRate = 1.75 - tremor * 0.45;
      dropDepth = Math.min(1, dropDepth + dt * dropRate);
    } else {
      if (state.aligned && dropDepth > 0.12) {
        nextClank = 0.34;
        justClankedRim = true;
      }
      dropDepth = Math.max(0, dropDepth - dt * 2.2);
    }

    if (dropDepth >= 1) {
      // Ammo box dropped cleanly into open chamber -> bolt snaps forward onto belt -> crank 3 turns!
      return {
        justDroppedAmmo: true,
        justClankedRim: false,
        state: {
          ...state,
          stage: 'crank_feed',
          boltPull: 0,
          holdingChamber: false,
          ammoX: MG_CHAMBER_X,
          ammoY: MG_CHAMBER_Y,
          joltVelX: 0,
          joltVelY: 0,
          hitShakeIntensity,
          aligned: true,
          dropDepth: 1,
          crankAngle: 0,
          crankTurns: 0,
          rimClankTimer: 0,
        },
      };
    }

    return {
      justDroppedAmmo: false,
      justClankedRim,
      state: {
        ...state,
        ammoX: nextX,
        ammoY: nextY,
        joltVelX,
        joltVelY,
        hitShakeIntensity,
        aligned,
        dropDepth,
        rimClankTimer: nextClank,
      },
    };
  }

  if (state.stage === 'complete') {
    const nextComp = Math.max(0, state.completeTimer - dt);
    return {
      justDroppedAmmo: false,
      justClankedRim: false,
      state: {
        ...state,
        completeTimer: nextComp,
        hitShakeIntensity,
        rimClankTimer,
      },
    };
  }

  return {
    justDroppedAmmo: false,
    justClankedRim: false,
    state: {
      ...state,
      hitShakeIntensity,
      rimClankTimer,
    },
  };
}

export interface OnFootRiflePose {
  bobX: number;
  bobY: number;
  recoilZ: number;
  recoilPitch: number;
  reloadTiltZ: number;
  magDropY: number;
  leftHandOffsetY: number;
  leftHandOffsetZ: number;
}

/**
 * Pure first-person operative rifle & two-arm animation pose when outside the vehicle.
 */
export function computeOnFootRiflePose(
  moveRatio: number,
  climbing: boolean,
  recoil: number,
  reloading: boolean,
  reloadProgress: number,
  elapsed: number
): OnFootRiflePose {
  const m = Math.max(0, Math.min(1, moveRatio));
  const r = Math.max(0, Math.min(1, recoil));
  const p = Math.max(0, Math.min(1, reloadProgress));
  const freq = climbing ? 6.5 : 9.5;
  const amp = 0.005 + m * (climbing ? 0.036 : 0.024);

  let reloadTiltZ = 0;
  let magDropY = 0;
  let leftHandOffsetY = 0;
  let leftHandOffsetZ = 0;

  if (reloading) {
    if (p < 0.35) {
      const t = p / 0.35;
      reloadTiltZ = t * 0.42;
      magDropY = -t * 0.24;
      leftHandOffsetY = -t * 0.16;
      leftHandOffsetZ = t * 0.06;
    } else if (p < 0.72) {
      const t = (p - 0.35) / 0.37;
      reloadTiltZ = 0.42;
      magDropY = -(1 - t) * 0.24;
      leftHandOffsetY = -(1 - t) * 0.16;
      leftHandOffsetZ = (1 - t) * 0.06;
    } else {
      const t = (p - 0.72) / 0.28;
      reloadTiltZ = (1 - t) * 0.42;
      magDropY = 0;
      leftHandOffsetY = 0;
      leftHandOffsetZ = Math.sin(t * Math.PI) * 0.08; // rack charging bolt
    }
  }

  return {
    bobX: Math.cos(elapsed * freq * 0.5) * amp,
    bobY: Math.abs(Math.sin(elapsed * freq)) * amp * 1.15,
    recoilZ: r * 0.15,
    recoilPitch: r * 0.18,
    reloadTiltZ,
    magDropY,
    leftHandOffsetY,
    leftHandOffsetZ,
  };
}

/**
 * Pure exponential-plus-linear decay curve for dynamic muzzle-flash lighting
 * (illuminates both the tank interior and exterior briefly on each shot).
 */
export function stepMuzzleFlash(currentIntensity: number, dt: number, decayRate = 18): number {
  if (currentIntensity <= 0.001 || dt <= 0) return Math.max(0, Math.min(1, currentIntensity));
  const expDecayed = currentIntensity * Math.exp(-decayRate * dt);
  const next = expDecayed - dt * 1.4;
  return next <= 0.01 ? 0 : Math.min(1, next);
}

export interface TitanSurfaceSample {
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
  /** Vehicle pitch in radians so the underside sits flush against the Titan's body (0 = level ground, ~1.35 = near-vertical hide) */
  pitch: number;
  radius: number;
  directHit: boolean;
}

/**
 * Computes a flush surface contact point and slope-matched climb pitch directly on a Titan's 3D body
 * so grappled vehicles, operatives, and surface crawlers stay anchored ON the monster with zero floating gap.
 */
export function computeTitanSurfaceAttachment(params: {
  altitude: number;
  angle: number;
  titanHeight: number;
  surfaceClearance: number;
  hitPoint?: { x: number; y: number; z: number } | null;
  hitNormal?: { x: number; y: number; z: number } | null;
  aheadHitRadius?: number | null;
  aheadStepY?: number;
  fallbackRadiusRatio?: number;
}): TitanSurfaceSample {
  const {
    altitude,
    angle,
    titanHeight,
    surfaceClearance,
    hitPoint,
    hitNormal,
    aheadHitRadius,
    aheadStepY = 18,
    fallbackRadiusRatio,
  } = params;

  const radX = Math.sin(angle);
  const radZ = Math.cos(angle);
  const clearance = Math.max(0.2, surfaceClearance);

  if (hitPoint) {
    let nx = hitNormal ? hitNormal.x : radX;
    let ny = hitNormal ? hitNormal.y : 0.15;
    let nz = hitNormal ? hitNormal.z : radZ;
    const nLen = Math.hypot(nx, ny, nz);
    if (nLen > 0.0001) {
      nx /= nLen;
      ny /= nLen;
      nz /= nLen;
    } else {
      nx = radX;
      ny = 0.15;
      nz = radZ;
    }

    // Ensure normal always faces outward away from the Titan centerline
    if (nx * radX + nz * radZ < 0.05) {
      nx = radX;
      ny = Math.max(0, ny);
      nz = radZ;
      const fixLen = Math.hypot(nx, ny, nz) || 1;
      nx /= fixLen;
      ny /= fixLen;
      nz /= fixLen;
    }

    const hitRadius = Math.hypot(hitPoint.x, hitPoint.z);
    let pitch: number;
    if (aheadHitRadius != null && Number.isFinite(aheadHitRadius)) {
      // Slope from current contact point up to next rib/armor segment ahead
      const dr = aheadHitRadius - hitRadius;
      // Positive dr = body juts slightly outward above -> steeper pitch; negative dr = body tapers inward -> gentler pitch
      const inwardSlope = -dr;
      pitch = Math.atan2(aheadStepY, inwardSlope);
      if (pitch < 0) pitch += Math.PI;
    } else {
      const horiz = Math.hypot(nx, nz);
      pitch = Math.atan2(horiz, Math.max(0.12, ny));
    }
    const clampedPitch = Math.max(1.02, Math.min(1.44, pitch));

    // Anchor directly onto the 3D hit point plus minimal hull clearance along outward normal
    const x = hitPoint.x + nx * clearance;
    const y = hitPoint.y + Math.max(0, ny) * clearance * 0.4;
    const z = hitPoint.z + nz * clearance;

    return {
      x,
      y,
      z,
      nx,
      ny,
      nz,
      pitch: clampedPitch,
      radius: Math.hypot(x, z),
      directHit: true,
    };
  }

  // Fallback anatomical silhouette radius scaled cleanly to Titan height (never hovering 80m away!)
  const ratio =
    fallbackRadiusRatio ??
    (altitude > titanHeight * 0.78 ? 0.072 : altitude > titanHeight * 0.32 ? 0.108 : 0.095);
  const r = Math.max(24, titanHeight * ratio) + clearance;
  return {
    x: radX * r,
    y: altitude,
    z: radZ * r,
    nx: radX,
    ny: 0.18,
    nz: radZ,
    pitch: 1.32,
    radius: r,
    directHit: false,
  };
}

/**
 * Advances the physical grapple winch reel-in from 0 (launch) to 1 (clamped flush onto the Titan hide).
 */
export function stepGrappleReelIn(progress: number, dt: number, duration = 0.42): number {
  if (dt <= 0) return Math.max(0, Math.min(1, progress));
  return Math.max(0, Math.min(1, progress + dt / Math.max(0.08, duration)));
}



