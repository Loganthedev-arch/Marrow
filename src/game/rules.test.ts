import test from 'node:test';
import assert from 'node:assert/strict';
import { BOSSES, DEFAULT_PROGRESSION, ENEMIES, VEHICLES, BURJ_KHALIFA_HEIGHT_M } from './data';
import {
  LOADER_HOLE_X,
  LOADER_HOLE_Y,
  MG_CHAMBER_X,
  MG_CHAMBER_Y,
  MG_REQUIRED_CRANK_TURNS,
  advanceLoaderShellDrag,
  advancePuzzleCharge,
  applyTankHitToLoader,
  applyTankHitToMinigunReload,
  calculateMissionRewards,
  calculateWeaponDamage,
  canSeatDriveVehicle,
  computeDriverControlPose,
  computeGunnerAimPose,
  computeLoaderReloadPose,
  computeOnFootRiflePose,
  computeScalingProfile,
  createLoaderMinigunAmmoMap,
  createLoaderStationState,
  createMinigunReloadState,
  createPuzzleState,
  cycleLoaderMinigunSlot,
  deriveSkinPalette,
  dragLoaderStationShell,
  dragMinigunAmmoBox,
  dragMinigunBolt,
  dragMinigunCrank,
  getFaceConditionTier,
  getSeatIndicatorSlots,
  getSeatWeaponConfig,
  grabMinigunAmmoBox,
  interactPuzzleNode,
  isPointInLoaderShellTray,
  normalizeCharacterAppearance,
  pressLoaderDispenseButton,
  releaseMinigunAmmoBox,
  setLoaderDispenseButtonHeld,
  setMinigunChamberHeld,
  stepClimbingGrip,
  stepLoaderStation,
  stepMinigunReload,
  stepMuzzleFlash,
  stepGrappleReelIn,
  computeTitanSurfaceAttachment,
  stepSurfaceCrawlerTowardTarget,
} from './rules';
import { TITAN_VISUAL_SCALE } from './titanModels';

test('all 10 bosses exist and are taller than the Burj Khalifa (828m)', () => {
  assert.equal(BOSSES.length, 10);
  for (const boss of BOSSES) {
    assert.ok(boss.heightMeters > BURJ_KHALIFA_HEIGHT_M, `${boss.name} must be > 828m`);
  }
});

test('all 10 vehicles and 7 horror enemy archetypes are defined', () => {
  assert.equal(VEHICLES.length, 10);
  assert.equal(Object.keys(ENEMIES).length, 7);
});

test('dynamic scaling adapts smoothly for 1, 2, 5, and 10 players', () => {
  const solo = computeScalingProfile(1);
  assert.equal(solo.sequentialMode, true);
  assert.equal(solo.aiCrewCount, 3);
  assert.equal(solo.autoReloadRate, 1);

  const duo = computeScalingProfile(2);
  assert.equal(duo.sequentialMode, false);
  assert.equal(duo.simultaneousNodesRequired, 2);
  assert.ok(duo.aiCrewCount > 0);

  const five = computeScalingProfile(5);
  assert.equal(five.simultaneousNodesRequired, 3);
  assert.ok(five.bossHpMultiplier > duo.bossHpMultiplier);

  const ten = computeScalingProfile(10);
  assert.equal(ten.aiCrewCount, 0);
  assert.equal(ten.simultaneousNodesRequired, 4);
  assert.ok(ten.bossHpMultiplier > five.bossHpMultiplier);
});

test('Titan Breaker deals heavy armor damage and weak-point hits multiply HP damage', () => {
  const tank = VEHICLES.find((v) => v.id === 'titan_breaker')!;
  const armoredHit = calculateWeaponDamage({
    vehicle: tank,
    upgrades: DEFAULT_PROGRESSION.upgrades,
    bossArmorRemaining: 2000,
    skullArmorRemaining: 1000,
    hittingWeakPoint: false,
    hittingSkull: false,
    crewEfficiency: 1,
  });
  assert.ok(armoredHit.armorDamage > armoredHit.hpDamage);

  const weakHit = calculateWeaponDamage({
    vehicle: tank,
    upgrades: DEFAULT_PROGRESSION.upgrades,
    bossArmorRemaining: 0,
    skullArmorRemaining: 1000,
    hittingWeakPoint: true,
    hittingSkull: false,
    crewEfficiency: 1,
  });
  assert.equal(weakHit.weakPointHit, true);
  assert.ok(weakHit.hpDamage > armoredHit.hpDamage * 2);
});

test('solo sequential puzzle activates in order and completes core charge', () => {
  const scaling = computeScalingProfile(1);
  let puzzle = createPuzzleState(BOSSES[0], scaling);
  assert.equal(puzzle.nodes.length, 3);

  // Out-of-order click should not activate node 1 before node 0
  const outOfOrder = interactPuzzleNode(puzzle, 'node_1', scaling);
  assert.equal(outOfOrder.activatedNow, false);

  for (let i = 0; i < puzzle.nodes.length; i++) {
    const res = interactPuzzleNode(puzzle, `node_${i}`, scaling);
    puzzle = res.puzzle;
    assert.equal(res.activatedNow, true);
  }
  assert.equal(puzzle.nodes.every((n) => n.activated), true);

  puzzle = advancePuzzleCharge(puzzle, scaling.chargeHoldSeconds + 1, scaling, true);
  assert.equal(puzzle.completed, true);
});

test('climbing grip drains during titan shake unless bracing or using Storm Crawler', () => {
  const unbraced = stepClimbingGrip({
    currentGrip: 100,
    maxGrip: 100,
    titanShaking: true,
    holdingBrace: false,
    dt: 1,
    hasClimbingVehicle: false,
  });
  const braced = stepClimbingGrip({
    currentGrip: 100,
    maxGrip: 100,
    titanShaking: true,
    holdingBrace: true,
    dt: 1,
    hasClimbingVehicle: false,
  });
  assert.ok(unbraced.grip < braced.grip);

  const crawler = stepClimbingGrip({
    currentGrip: 50,
    maxGrip: 100,
    titanShaking: true,
    holdingBrace: false,
    dt: 1,
    hasClimbingVehicle: true,
  });
  assert.ok(crawler.grip > 50);
});

test('victory rewards unlock boss skins, trophy, XP, and credits', () => {
  const reward = calculateMissionRewards({
    progression: DEFAULT_PROGRESSION,
    boss: BOSSES[0],
    victory: true,
    elapsedSeconds: 240,
    damageDealt: 10000,
    enemiesKilled: 18,
  });
  assert.ok(reward.xpEarned > 600);
  assert.ok(reward.creditsEarned > 450);
  assert.equal(reward.unlockedTrophy, BOSSES[0].trophyName);
  assert.ok(reward.updatedProgression.defeatedBosses.includes('devourer'));
  assert.ok(reward.updatedProgression.unlockedVehicleSkins.includes(BOSSES[0].rewardVehicleSkin));
});

test('operative face cam progresses through 6 beat-up tiers as health drops', () => {
  assert.equal(getFaceConditionTier(100), 0);
  assert.equal(getFaceConditionTier(75), 1);
  assert.equal(getFaceConditionTier(55), 2);
  assert.equal(getFaceConditionTier(35), 3);
  assert.equal(getFaceConditionTier(12), 4);
  assert.equal(getFaceConditionTier(0), 5);
  assert.equal(getFaceConditionTier(60, true), 5);
});

test('seat weapon rules block driver/mechanic, give gunner large shots, and give loader small minigun', () => {
  const tank = VEHICLES[0];
  const driver = getSeatWeaponConfig('driver', tank);
  const mechanic = getSeatWeaponConfig('mechanic', tank);
  const gunner = getSeatWeaponConfig('gunner', tank);
  const loader = getSeatWeaponConfig('loader', tank);

  assert.equal(canSeatDriveVehicle('driver'), true);
  assert.equal(canSeatDriveVehicle('gunner'), false);
  assert.equal(canSeatDriveVehicle('loader'), false);
  assert.equal(canSeatDriveVehicle('mechanic'), false);

  assert.equal(driver.canShoot, false);
  assert.equal(mechanic.canShoot, false);

  assert.equal(gunner.canShoot, true);
  assert.equal(gunner.weaponType, 'heavy_cannon');
  assert.ok(gunner.projectileScale >= 2.4);
  assert.ok(gunner.splashRadius > 0);
  assert.equal(gunner.consumesMainAmmo, true);

  assert.equal(loader.canShoot, true);
  assert.equal(loader.weaponType, 'minigun');
  assert.ok(loader.projectileScale < 0.6);
  assert.ok(loader.cooldown <= 0.12);
  assert.equal(loader.consumesMainAmmo, false);
});

test('surface monsters crawl both up from below and down from above toward the vehicle', () => {
  const fromAbove = stepSurfaceCrawlerTowardTarget({
    altitude: 600,
    angle: 0.4,
    targetAltitude: 350,
    targetAngle: 0,
    speed: 20,
    surfaceRadius: 160,
    dt: 1,
    maxAltitude: 1500,
  });
  assert.ok(fromAbove.altitude < 600);
  assert.ok(fromAbove.angle < 0.4);

  const fromBelow = stepSurfaceCrawlerTowardTarget({
    altitude: 120,
    angle: -0.3,
    targetAltitude: 350,
    targetAngle: 0,
    speed: 20,
    surfaceRadius: 160,
    dt: 1,
    maxAltitude: 1500,
  });
  assert.ok(fromBelow.altitude > 120);
  assert.ok(fromBelow.angle > -0.3);
});

test('character appearance normalization validates head, face, eyes, hair, and skin color', () => {
  const custom = normalizeCharacterAppearance({
    headShape: 'gaunt',
    faceStyle: 'warpaint',
    eyeStyle: 'cyber_scar',
    eyeColor: '#dc2626',
    hairStyle: 'mohawk',
    hairColor: '#6e2414',
    skinColor: '#573522',
  });
  assert.equal(custom.headShape, 'gaunt');
  assert.equal(custom.faceStyle, 'warpaint');
  assert.equal(custom.eyeStyle, 'cyber_scar');
  assert.equal(custom.hairStyle, 'mohawk');
  assert.equal(custom.skinColor, '#573522');

  const fallback = normalizeCharacterAppearance({
    headShape: 'invalid' as never,
    skinColor: 'not-a-hex',
  });
  assert.equal(fallback.headShape, 'chiseled');
  assert.match(fallback.skinColor, /^#[0-9a-f]{6}$/i);

  const palette = deriveSkinPalette('#c89b7e');
  assert.equal(palette.base, '#c89b7e');
  assert.notEqual(palette.shade, palette.base);
  assert.notEqual(palette.deepShade, palette.shade);
});

test('seat indicator places 4 circles cleanly in 2x2 quadrants inside the top-right square', () => {
  const four = getSeatIndicatorSlots(4);
  assert.equal(four.length, 4);
  assert.deepEqual(
    four.map((s) => s.roleIndex),
    [0, 1, 2, 3]
  );
  // Distinct non-overlapping 2x2 positions
  const coords = new Set(four.map((s) => `${s.cx},${s.cy}`));
  assert.equal(coords.size, 4);

  const two = getSeatIndicatorSlots(2);
  assert.equal(two.length, 2);
  assert.notEqual(two[0].cx, two[1].cx);
});

test('driver, gunner, loader, and on-foot arm animation poses respond to controls, recoil, and shell loading', () => {
  const steerRight = computeDriverControlPose(1, 1, 0.8, 1.2);
  const steerLeft = computeDriverControlPose(-1, 0, 0.2, 1.2);
  assert.ok(steerRight.yokeRoll < -0.3 && steerLeft.yokeRoll > 0.3, 'steering rotates yoke in opposite directions');
  assert.ok(steerRight.throttleLean > 0, 'forward throttle leans driver hands forward');

  const gunnerIdle = computeGunnerAimPose(0, 0, false, 0);
  const gunnerFiring = computeGunnerAimPose(1, -0.5, true, 0.9);
  assert.equal(gunnerIdle.fireButtonPress, 0);
  assert.equal(gunnerFiring.fireButtonPress, 1);
  assert.ok(gunnerFiring.recoilKickZ > 0.08 && gunnerFiring.thumbPressY < 0, 'firing depresses button and kicks recoil');

  const loaderMinigun = computeLoaderReloadPose(false, 0, 34, 0.5);
  assert.equal(loaderMinigun.stage, 'minigun');
  assert.equal(loaderMinigun.holdingMinigun, true);
  assert.equal(loaderMinigun.shellVisible, false);
  assert.ok(loaderMinigun.minigunKickZ > 0.01, 'spinning minigun produces firing kick');

  const loaderCarry = computeLoaderReloadPose(true, 0.4, 0, 0.5);
  assert.equal(loaderCarry.stage, 'carry_shell');
  assert.equal(loaderCarry.holdingMinigun, false);
  assert.equal(loaderCarry.shellVisible, true);

  const loaderInsert = computeLoaderReloadPose(true, 0.65, 0, 0.5);
  assert.equal(loaderInsert.stage, 'insert_shell');
  assert.ok(loaderInsert.breechOpen > 0.9);

  const loaderReturn = computeLoaderReloadPose(true, 0.96, 0, 0.5);
  assert.equal(loaderReturn.stage, 'return_minigun');
  assert.equal(loaderReturn.holdingMinigun, true);

  const rifleReload = computeOnFootRiflePose(0.5, false, 0.8, true, 0.3, 1.0);
  assert.ok(rifleReload.recoilZ > 0.1 && rifleReload.magDropY < -0.15 && rifleReload.reloadTiltZ > 0.3);
});

test('loader manual shell drag advances strictly on up-and-right motion and completes at breech', () => {
  // Stationary mouse keeps progress unchanged (no auto-timer or physics drop)
  const still = advanceLoaderShellDrag(0.35, 0, 0, 0, 240);
  assert.equal(still.progress, 0.35);
  assert.equal(still.completed, false);

  // Dragging UP (-dy) and RIGHT (+dx) moves the shell forward along the guided path
  const mid = advanceLoaderShellDrag(0, 0, 100, -120, 240);
  assert.ok(mid.progress > 0.5 && mid.progress < 0.9, `expected mid progress, got ${mid.progress}`);
  assert.equal(mid.completed, false);

  // Dragging DOWN (+dy) and LEFT (-dx) slides it back toward the tray smoothly
  const pulledBack = advanceLoaderShellDrag(mid.progress, mid.lateralOffset, -60, 70, 240);
  assert.ok(pulledBack.progress < mid.progress && pulledBack.progress >= 0);

  // Continuing UP and RIGHT seats the shell cleanly into the breech
  const done = advanceLoaderShellDrag(mid.progress, mid.lateralOffset, 130, -160, 240);
  assert.equal(done.progress, 1);
  assert.equal(done.completed, true);

  // Lower-right tray hit zone detects clicks on the ready shells, not the center minigun
  assert.equal(isPointInLoaderShellTray(0.75, 0.82), true);
  assert.equal(isPointInLoaderShellTray(0.30, 0.50), false);
});

test('rear loader station requires HOLDING red button to dispense, 2D aim into breech hole, and gets disrupted by tank hits', () => {
  let st = createLoaderStationState();
  assert.equal(st.stage, 'await_button');

  // Holding red button begins dispensing, but releasing early aborts back to await_button!
  const started = setLoaderDispenseButtonHeld(st, true);
  assert.equal(started.started, true);
  assert.equal(started.state.stage, 'dispensing');
  const partial = stepLoaderStation(started.state, 0.35, 0.5, false).state;
  assert.equal(partial.stage, 'dispensing');
  assert.ok(partial.dispenseProgress > 0.3 && partial.dispenseProgress < 0.7);
  const releasedEarly = setLoaderDispenseButtonHeld(partial, false);
  assert.equal(releasedEarly.aborted, true);
  assert.equal(releasedEarly.state.stage, 'await_button');
  assert.equal(releasedEarly.state.dispenseProgress, 0);

  // Holding red button all the way through dispenses the 180mm shell onto the tray
  const pressed = pressLoaderDispenseButton(releasedEarly.state);
  assert.equal(pressed.dispensed, true);
  st = stepLoaderStation(pressed.state, 0.95, 1.0, false).state;
  assert.equal(st.stage, 'shell_ready');

  // Grabbing shell and dragging ONLY straight up (misaligned horizontally) does NOT align with the hole
  st = { ...st, stage: 'aiming_shell' };
  const misaligned = dragLoaderStationShell(st, 0, -180, 900);
  assert.equal(misaligned.aligned, false);
  const stillOut = stepLoaderStation(misaligned, 0.5, 1.5, false);
  assert.equal(stillOut.justLoadedShell, false);
  assert.equal(stillOut.state.insertDepth, 0);

  // Aiming precisely into the breech hole aligns and begins ramming it in
  let aimed: typeof st = { ...st, shellX: LOADER_HOLE_X, shellY: LOADER_HOLE_Y, aligned: true, insertDepth: 0.4 };
  // Tank taking a heavy hit knocks the shell off-target and disrupts insertion!
  const hitState = applyTankHitToLoader(aimed, 1.0, 0.4);
  assert.equal(hitState.aligned, false, 'heavy tank hit must knock held shell out of alignment');
  assert.ok(hitState.insertDepth < aimed.insertDepth, 'hit knocking shell out of hole must set back insertion');
  assert.ok(hitState.hitShakeIntensity > 0.5 && hitState.rimClankTimer > 0);

  // Re-aiming squarely into the breech hole and holding steady locks the shell in
  aimed = { ...hitState, shellX: LOADER_HOLE_X, shellY: LOADER_HOLE_Y, joltVelX: 0, joltVelY: 0, hitShakeIntensity: 0, aligned: true };
  let loaded = false;
  for (let i = 0; i < 20 && !loaded; i++) {
    const res = stepLoaderStation(aimed, 0.08, 2 + i * 0.08, false);
    aimed = res.state;
    loaded = res.justLoadedShell;
  }
  assert.equal(loaded, true);
  assert.equal(aimed.stage, 'shell_locked');
});

test('loader 3-minigun battery cycles cleanly between left, back, and right guns with separate ammo counts', () => {
  const ammo = createLoaderMinigunAmmoMap(120);
  assert.deepEqual(ammo, { left: 120, back: 120, right: 120 });
  assert.equal(cycleLoaderMinigunSlot('left', 1), 'back');
  assert.equal(cycleLoaderMinigunSlot('back', 1), 'right');
  assert.equal(cycleLoaderMinigunSlot('right', 1), 'left');
  assert.equal(cycleLoaderMinigunSlot('left', -1), 'right');
});

test('minigun mechanical reload requires cocking & holding chamber back, 2D aim-dropping ammo, and cranking 3 full turns', () => {
  let mg = createMinigunReloadState();
  assert.equal(mg.stage, 'cock_chamber');

  // 1. Drag charging bolt back to open the spring-loaded chamber
  const halfCock = dragMinigunBolt(mg, 110, 1440);
  assert.equal(halfCock.justCocked, false);
  assert.ok(halfCock.state.boltPull > 0.3 && halfCock.state.boltPull < 0.8);
  const fullCock = dragMinigunBolt(halfCock.state, 200, 1440);
  assert.equal(fullCock.justCocked, true);
  assert.equal(fullCock.state.stage, 'chamber_held');
  assert.equal(fullCock.state.holdingChamber, true);

  // Releasing chamber hold early slams the bolt shut back to cock_chamber!
  const slammed = setMinigunChamberHeld(fullCock.state, false);
  assert.equal(slammed.slammedShut, true);
  assert.equal(slammed.state.stage, 'cock_chamber');
  assert.equal(slammed.state.boltPull, 0);

  // Cock again and keep holding chamber open while grabbing & aiming ammo box
  mg = dragMinigunBolt(slammed.state, 320, 1440).state;
  assert.equal(mg.stage, 'chamber_held');
  mg = grabMinigunAmmoBox(mg);
  assert.equal(mg.stage, 'aim_ammo');

  // Misaligned drag + Space release returns ammo to tray while keeping chamber held open
  const offAim = dragMinigunAmmoBox(mg, 0, -140, 900);
  assert.equal(offAim.aligned, false);
  const droppedOff = releaseMinigunAmmoBox(offAim);
  assert.equal(droppedOff.justDroppedAmmo, false);
  assert.equal(droppedOff.clankedRim, true);
  assert.equal(droppedOff.state.stage, 'chamber_held');
  assert.equal(droppedOff.state.holdingChamber, true);

  // Re-grab ammo with Space, align squarely, and verify tank hit jolts it off-target!
  mg = grabMinigunAmmoBox(droppedOff.state);
  let onChamber: typeof mg = { ...mg, ammoX: MG_CHAMBER_X, ammoY: MG_CHAMBER_Y, aligned: true, dropDepth: 0.45 };
  const jolted = applyTankHitToMinigunReload(onChamber, 1.0, 0.5);
  assert.equal(jolted.aligned, false);
  assert.ok(jolted.dropDepth < onChamber.dropDepth);

  // Holding steady over open chamber drops ammo box in -> transitions to crank_feed!
  onChamber = { ...jolted, ammoX: MG_CHAMBER_X, ammoY: MG_CHAMBER_Y, joltVelX: 0, joltVelY: 0, hitShakeIntensity: 0, aligned: true };
  let dropped = false;
  for (let i = 0; i < 20 && !dropped; i++) {
    const res = stepMinigunReload(onChamber, 0.08, 1 + i * 0.08, false);
    onChamber = res.state;
    dropped = res.justDroppedAmmo;
  }
  assert.equal(dropped, true);
  assert.equal(onChamber.stage, 'crank_feed');
  assert.equal(onChamber.crankTurns, 0);

  // 3. Crank rotary crank for 3 full revolutions (24 steps of 45° = 3 full turns)
  let angle = 0;
  let completed = false;
  let turnTicks = 0;
  for (let step = 1; step <= 24; step++) {
    const nextAngle = angle + Math.PI / 4; // 45° per step -> 8 steps = 1 full turn
    const res = dragMinigunCrank(onChamber, angle, nextAngle);
    onChamber = res.state;
    angle = nextAngle;
    if (res.tickedTurn) turnTicks++;
    if (res.justCompleted) completed = true;
    if (step === 16) {
      assert.equal(completed, false, '2 turns must NOT complete 3-turn crank reload');
    }
  }
  assert.equal(completed, true);
  assert.equal(turnTicks, MG_REQUIRED_CRANK_TURNS);
  assert.equal(onChamber.stage, 'complete');
  assert.equal(onChamber.crankTurns, MG_REQUIRED_CRANK_TURNS);
});

test('muzzle flash envelope peaks at 1.0 and decays rapidly to zero for both cannon and minigun', () => {
  const afterBriefCannon = stepMuzzleFlash(1.0, 0.03, 12);
  assert.ok(afterBriefCannon > 0.45 && afterBriefCannon < 0.85, 'cannon flash should stay vivid briefly');
  const afterBriefMg = stepMuzzleFlash(1.0, 0.03, 24);
  assert.ok(afterBriefMg < afterBriefCannon, 'rapid minigun flash should decay faster than heavy cannon blast');

  let level = 1.0;
  for (let i = 0; i < 20; i++) {
    level = stepMuzzleFlash(level, 0.03, 14);
  }
  assert.equal(level, 0, 'muzzle flash must decay completely to 0 after ~0.6s');
});

test('titans are 2x larger and grapple attachment clamps vehicle flush onto actual 3D body surface with zero floating gap', () => {
  assert.ok(TITAN_VISUAL_SCALE >= 3.8, `expected TITAN_VISUAL_SCALE >= 3.8 (2x larger), got ${TITAN_VISUAL_SCALE}`);

  // Exact raycast hit on a 2x-scaled Titan leg/torso at (18, 220, 295)
  const sample = computeTitanSurfaceAttachment({
    altitude: 220,
    angle: 0.06,
    titanHeight: 3471,
    surfaceClearance: 1.8,
    hitPoint: { x: 18, y: 220, z: 295 },
    hitNormal: { x: 0.06, y: 0.1, z: 0.99 },
    aheadHitRadius: 294,
    aheadStepY: 18,
  });
  assert.equal(sample.directHit, true);
  // Contact point must be glued within ~2 units of the actual hit point (zero 70m floating gap!)
  const gap = Math.hypot(sample.x - 18, sample.z - 295);
  assert.ok(gap >= 1.5 && gap <= 2.1, `expected flush ~1.8u surface contact, got gap=${gap}`);
  // Pitch must align tank belly nearly vertical against the Titan wall (>= 1.25 rad / ~72°)
  assert.ok(sample.pitch >= 1.25 && sample.pitch <= 1.44, `expected flush climb pitch, got ${sample.pitch}`);

  // Grapple winch reel-in smoothly clamps from 0 to 1 in ~0.42s
  let pull = 0;
  pull = stepGrappleReelIn(pull, 0.21, 0.42);
  assert.ok(pull > 0.45 && pull < 0.55);
  pull = stepGrappleReelIn(pull, 0.25, 0.42);
  assert.equal(pull, 1);
});



