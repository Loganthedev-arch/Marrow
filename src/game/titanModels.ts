import * as THREE from 'three';
import type { BossId, BossSpec } from '../types/game';
import type { ProceduralTextureSet } from './textures';

export interface TitanAnimatedPart {
  obj: THREE.Object3D;
  mode: 'tentacle' | 'ring_x' | 'ring_y' | 'ring_z' | 'wing_l' | 'wing_r' | 'hover' | 'pulse';
  phase: number;
  baseY?: number;
  baseRotX?: number;
  baseRotY?: number;
  baseRotZ?: number;
  baseScale?: [number, number, number];
}

export interface TitanRig {
  root: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  tail: THREE.Group;
  armorMeshes: THREE.Mesh[];
  weakPointMeshes: THREE.Mesh[];
  skullPlate: THREE.Mesh;
  height: number;
  baseTorsoY: number;
  archetype: BossId;
  animatedParts: TitanAnimatedPart[];
  climbMeshes?: THREE.Mesh[];
}

export const TITAN_VISUAL_SCALE = 3.9;

interface BossMaterials {
  skinMat: THREE.MeshStandardMaterial;
  armorMat: THREE.MeshStandardMaterial;
  darkMat: THREE.MeshStandardMaterial;
  weakMat: THREE.MeshStandardMaterial;
  boneMat: THREE.MeshStandardMaterial;
}

function createBossMaterials(boss: BossSpec, textures: ProceduralTextureSet): BossMaterials {
  const isMetal = boss.id === 'iron_colossus';
  const isPale = boss.id === 'pale_giant';
  const isStone = boss.id === 'ash_titan';

  const skinColor = isStone ? '#635850' : boss.bodyColor;

  const skinMat = new THREE.MeshStandardMaterial({
    color: skinColor,
    roughness: isPale ? 0.42 : isStone ? 0.88 : isMetal ? 0.52 : 0.86,
    metalness: isMetal ? 0.62 : isPale ? 0.05 : 0.08,
    bumpMap: isPale ? undefined : textures.scaleBump,
    bumpScale: isStone ? 2.6 : 1.7,
    flatShading: isStone || boss.id === 'star_eater',
  });

  const armorColor =
    boss.id === 'pale_giant'
      ? '#dcd6cc'
      : boss.id === 'ash_titan'
        ? '#3f3834'
        : boss.id === 'abyssal'
          ? '#133240'
          : boss.id === 'hollow_king'
            ? '#475e73'
            : boss.id === 'hive_mother'
              ? '#2a3d20'
              : boss.id === 'iron_colossus'
                ? '#524944'
                : boss.id === 'star_eater'
                  ? '#26193e'
                  : '#302728';

  const armorMat = new THREE.MeshStandardMaterial({
    color: armorColor,
    roughness: isMetal ? 0.46 : isStone ? 0.9 : 0.8,
    metalness: isMetal ? 0.72 : 0.12,
    bumpMap: isPale ? undefined : textures.scaleBump,
    bumpScale: isStone ? 2.4 : 1.3,
    flatShading: isStone || boss.id === 'hollow_king' || boss.id === 'star_eater',
  });

  const darkMat = new THREE.MeshStandardMaterial({
    color: boss.id === 'abyssal' ? '#0b1e29' : '#181316',
    roughness: 0.9,
    metalness: isMetal ? 0.4 : 0.06,
    side: THREE.DoubleSide,
  });

  const weakMat = new THREE.MeshStandardMaterial({
    color: boss.accentColor,
    emissive: boss.accentColor,
    emissiveIntensity: isStone ? 2.35 : 1.85,
    roughness: 0.2,
  });

  const boneMat = new THREE.MeshStandardMaterial({
    color: boss.id === 'hollow_king' ? '#9eaab5' : '#9c9282',
    roughness: 0.72,
    metalness: 0.06,
  });

  return { skinMat, armorMat, darkMat, weakMat, boneMat };
}

function makeCurvedTube(
  points: [number, number, number][],
  radius: number,
  mat: THREE.Material,
  tubularSegments = 14,
  radialSegments = 7
): THREE.Mesh {
  const curve = new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
  const geo = new THREE.TubeGeometry(curve, tubularSegments, radius, radialSegments, false);
  return new THREE.Mesh(geo, mat);
}

function makeTaperedTentacle(
  points: [number, number, number][],
  baseRadius: number,
  tipRadius: number,
  mat: THREE.Material,
  suckerMat: THREE.Material | null,
  s: number
): THREE.Group {
  const group = new THREE.Group();
  const curve = new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
  const segs = 12;
  const radial = 7;
  const geo = new THREE.TubeGeometry(curve, segs, baseRadius, radial, false);

  // Taper the tube vertices along its length for an authentic tapering octopus/Cthulhu tentacle
  const pos = geo.attributes.position;
  const center = new THREE.Vector3();
  const v = new THREE.Vector3();
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    curve.getPointAt(t, center);
    const scale = THREE.MathUtils.lerp(1, tipRadius / Math.max(0.01, baseRadius), t);
    for (let j = 0; j <= radial; j++) {
      const idx = i * (radial + 1) + j;
      v.fromBufferAttribute(pos, idx);
      v.sub(center).multiplyScalar(scale).add(center);
      pos.setXYZ(idx, v.x, v.y, v.z);
    }
  }
  geo.computeVertexNormals();
  group.add(new THREE.Mesh(geo, mat));

  if (suckerMat) {
    const suckerGeo = new THREE.SphereGeometry(Math.max(4 * s, baseRadius * 0.24), 6, 6);
    for (let k = 1; k <= 5; k++) {
      const t = k * 0.15;
      const pt = curve.getPointAt(t);
      const sucker = new THREE.Mesh(suckerGeo, suckerMat);
      sucker.position.set(pt.x, pt.y - baseRadius * 0.35 * (1 - t * 0.5), pt.z + baseRadius * 0.35);
      group.add(sucker);
    }
  }
  return group;
}

function makeBoulder(
  rx: number,
  ry: number,
  rz: number,
  mat: THREE.Material,
  seed: number,
  detail = 0
): THREE.Mesh {
  const geo = detail === 0 ? new THREE.DodecahedronGeometry(1, 0) : new THREE.IcosahedronGeometry(1, 0);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.scale.set(rx, ry, rz);
  mesh.rotation.set(Math.sin(seed * 1.7) * 0.35, Math.cos(seed * 2.3) * 0.5, Math.sin(seed * 3.1) * 0.25);
  return mesh;
}

function makeWing(
  side: number,
  span: number,
  height: number,
  boneMat: THREE.Material,
  membraneMat: THREE.Material,
  s: number
): THREE.Group {
  const wing = new THREE.Group();

  // Leading-edge wing arm
  const spar1 = makeCurvedTube(
    [
      [0, 0, 0],
      [side * span * 0.45, height * 0.55, -25 * s],
      [side * span, height * 0.82, -10 * s],
    ],
    14 * s,
    boneMat,
    10,
    6
  );
  wing.add(spar1);

  // Wing finger ribs fanning down
  const ribTips: [number, number, number][] = [
    [side * span * 0.96, height * 0.2, -28 * s],
    [side * span * 0.72, -height * 0.35, -36 * s],
    [side * span * 0.42, -height * 0.55, -32 * s],
  ];
  for (const tip of ribTips) {
    const rib = makeCurvedTube(
      [
        [side * span * 0.42, height * 0.48, -22 * s],
        tip,
      ],
      7.5 * s,
      boneMat,
      6,
      5
    );
    wing.add(rib);
  }

  // Ragged bat-like wing membrane shape
  const shape = new THREE.Shape();
  shape.moveTo(0, 10 * s);
  shape.lineTo(side * span * 0.45, height * 0.55);
  shape.lineTo(side * span, height * 0.82);
  shape.lineTo(side * span * 0.92, height * 0.18);
  shape.quadraticCurveTo(side * span * 0.8, -height * 0.05, side * span * 0.7, -height * 0.35);
  shape.quadraticCurveTo(side * span * 0.55, -height * 0.25, side * span * 0.4, -height * 0.52);
  shape.quadraticCurveTo(side * span * 0.2, -height * 0.22, 0, -height * 0.4);
  shape.closePath();

  const memGeo = new THREE.ShapeGeometry(shape);
  const membrane = new THREE.Mesh(memGeo, membraneMat);
  membrane.position.z = -26 * s;
  wing.add(membrane);

  return wing;
}

/**
 * 1. ABYSSAL LEVIATHAN — Colossal Cthulhu / Giant Octopus Kraken
 * Bulbous squid-mantle head, 6 eldritch eyes, cascading facial beard tentacles,
 * 8 massive writhing tentacles instead of legs, and vast abyssal bat wings.
 */
function buildAbyssalCthulhu(boss: BossSpec, mats: BossMaterials, H: number, s: number): TitanRig {
  const root = new THREE.Group();
  root.name = `titan_${boss.id}`;
  const armorMeshes: THREE.Mesh[] = [];
  const weakPointMeshes: THREE.Mesh[] = [];
  const animatedParts: TitanAnimatedPart[] = [];

  const leftLeg = new THREE.Group();
  const rightLeg = new THREE.Group();
  root.add(leftLeg, rightLeg);

  // 8 colossal writhing octopus tentacles radiating down from the mantle base (y = 320s -> 0)
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2 + 0.2;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const reach = (i % 2 === 0 ? 295 : 235) * s;
    const curlLift = (i % 2 === 0 ? 78 : 35) * s;

    const tentacle = makeTaperedTentacle(
      [
        [cos * 45 * s, 325 * s, sin * 45 * s],
        [cos * 125 * s, 210 * s, sin * 125 * s],
        [cos * (reach * 0.78), 55 * s, sin * (reach * 0.78)],
        [cos * reach, curlLift, sin * reach],
        [cos * (reach * 1.08), curlLift + 65 * s, sin * (reach * 1.08)],
      ],
      38 * s,
      8 * s,
      mats.skinMat,
      mats.weakMat,
      s
    );
    (cos < 0 ? leftLeg : rightLeg).add(tentacle);
    animatedParts.push({
      obj: tentacle,
      mode: 'tentacle',
      phase: i * 0.85,
      baseRotX: 0,
      baseRotZ: 0,
    });
  }

  // Torso: bulbous ridged abyssal cephalopod body + barnacle armor
  const torso = new THREE.Group();
  const baseTorsoY = 305 * s;
  torso.position.set(0, baseTorsoY, 0);

  const mantlePts = [
    new THREE.Vector2(10 * s, 0),
    new THREE.Vector2(95 * s, 50 * s),
    new THREE.Vector2(142 * s, 165 * s),
    new THREE.Vector2(126 * s, 295 * s),
    new THREE.Vector2(78 * s, 365 * s),
  ];
  const bodyMesh = new THREE.Mesh(new THREE.LatheGeometry(mantlePts, 12), mats.skinMat);
  torso.add(bodyMesh);

  // Climbable chitin carapace rings + glowing bioluminescent organs up the torso
  for (let i = 0; i < 5; i++) {
    const ringPlate = new THREE.Mesh(
      new THREE.TorusGeometry((122 - i * 8) * s, 16 * s, 6, 12, Math.PI * 1.15),
      mats.armorMat
    );
    ringPlate.rotation.x = Math.PI / 2;
    ringPlate.rotation.z = -Math.PI * 0.08;
    ringPlate.position.set(0, (70 + i * 56) * s, 15 * s);
    torso.add(ringPlate);
    armorMeshes.push(ringPlate);

    const bioSac = new THREE.Mesh(new THREE.SphereGeometry(22 * s, 8, 8), mats.weakMat);
    bioSac.position.set((i % 2 === 0 ? -1 : 1) * 70 * s, (95 + i * 52) * s, 96 * s);
    torso.add(bioSac);
    weakPointMeshes.push(bioSac);
    animatedParts.push({ obj: bioSac, mode: 'pulse', phase: i * 1.2 });
  }

  // Vast Cthulhu bat-dragon wings sprouting from upper back
  const wingL = makeWing(-1, 330 * s, 250 * s, mats.armorMat, mats.darkMat, s);
  wingL.position.set(-70 * s, 295 * s, -68 * s);
  const wingR = makeWing(1, 330 * s, 250 * s, mats.armorMat, mats.darkMat, s);
  wingR.position.set(70 * s, 295 * s, -68 * s);
  torso.add(wingL, wingR);
  animatedParts.push(
    { obj: wingL, mode: 'wing_l', phase: 0, baseRotY: 0.22 },
    { obj: wingR, mode: 'wing_r', phase: 0, baseRotY: -0.22 }
  );

  // Muscular clawed octopus-horror arms flanking the torso
  const makeAbyssalArm = (side: number) => {
    const arm = new THREE.Group();
    arm.position.set(side * 126 * s, 310 * s, 16 * s);
    const sh = new THREE.Mesh(new THREE.SphereGeometry(46 * s, 8, 8), mats.armorMat);
    armorMeshes.push(sh);
    const whipArm = makeTaperedTentacle(
      [
        [0, 0, 0],
        [side * 65 * s, -85 * s, 30 * s],
        [side * 115 * s, -185 * s, 70 * s],
        [side * 72 * s, -275 * s, 125 * s],
      ],
      30 * s,
      10 * s,
      mats.skinMat,
      mats.weakMat,
      s
    );
    arm.add(sh, whipArm);
    return arm;
  };
  const leftArm = makeAbyssalArm(-1);
  const rightArm = makeAbyssalArm(1);
  torso.add(leftArm, rightArm);

  // Rear trailing tentacle tail
  const tail = new THREE.Group();
  tail.position.set(0, 60 * s, -95 * s);
  const rearTentacle = makeTaperedTentacle(
    [
      [0, 0, 0],
      [0, -35 * s, -130 * s],
      [30 * s, 15 * s, -245 * s],
    ],
    34 * s,
    8 * s,
    mats.skinMat,
    null,
    s
  );
  tail.add(rearTentacle);
  torso.add(tail);

  // CTHULHU / OCTOPUS HEAD (y = 370s -> 590s local)
  const head = new THREE.Group();
  head.position.set(0, 368 * s, 26 * s);

  // Huge bulbous domed squid-mantle cranium tilted slightly back
  const squidDomePts = [
    new THREE.Vector2(48 * s, 0),
    new THREE.Vector2(96 * s, 72 * s),
    new THREE.Vector2(118 * s, 160 * s),
    new THREE.Vector2(86 * s, 232 * s),
    new THREE.Vector2(18 * s, 272 * s),
  ];
  const squidDome = new THREE.Mesh(new THREE.LatheGeometry(squidDomePts, 12), mats.skinMat);
  squidDome.rotation.x = -0.22;
  squidDome.position.set(0, 12 * s, -12 * s);
  head.add(squidDome);

  // Lateral squid mantle fins on the cranium
  for (const side of [-1, 1]) {
    const fin = new THREE.Mesh(new THREE.ConeGeometry(42 * s, 115 * s, 5), mats.armorMat);
    fin.position.set(side * 105 * s, 165 * s, -48 * s);
    fin.rotation.z = side * -0.95;
    fin.rotation.x = -0.3;
    head.add(fin);
  }

  // Armored forehead skull plate
  const skullPlate = new THREE.Mesh(new THREE.DodecahedronGeometry(68 * s, 0), mats.armorMat);
  skullPlate.scale.set(1.25, 0.85, 1.05);
  skullPlate.position.set(0, 138 * s, 44 * s);
  skullPlate.name = 'skull_plate';
  head.add(skullPlate);

  // 6 glowing cyan eldritch eyes (two triads)
  const eyeGeo = new THREE.SphereGeometry(13 * s, 8, 8);
  const eyePositions: [number, number, number][] = [
    [-46, 112, 86],
    [-68, 128, 70],
    [-34, 138, 82],
    [46, 112, 86],
    [68, 128, 70],
    [34, 138, 82],
  ];
  for (const [ex, ey, ez] of eyePositions) {
    const eye = new THREE.Mesh(eyeGeo, mats.weakMat);
    eye.position.set(ex * s, ey * s, ez * s);
    head.add(eye);
  }

  // Iconic Cthulhu facial beard of 7 cascading curling tentacles
  for (let f = 0; f < 7; f++) {
    const spread = (f - 3) * 24 * s;
    const len = (175 - Math.abs(f - 3) * 18) * s;
    const faceTendril = makeTaperedTentacle(
      [
        [spread * 0.7, 72 * s, 84 * s],
        [spread * 1.15, 5 * s, 112 * s],
        [spread * 0.9, -len * 0.65, 96 * s],
        [spread * 1.35, -len, 122 * s],
      ],
      16 * s,
      4.5 * s,
      mats.skinMat,
      null,
      s
    );
    head.add(faceTendril);
    animatedParts.push({
      obj: faceTendril,
      mode: 'tentacle',
      phase: f * 0.9 + 2,
      baseRotX: 0,
      baseRotZ: 0,
    });
  }

  torso.add(head);
  root.add(torso);

  return {
    root,
    leftLeg,
    rightLeg,
    torso,
    head,
    leftArm,
    rightArm,
    tail,
    armorMeshes,
    weakPointMeshes,
    skullPlate,
    height: H,
    baseTorsoY,
    archetype: boss.id,
    animatedParts,
  };
}

/**
 * 2. ASH TITAN — Molten Basalt Stone Golem
 * Built from massive craggy faceted basalt boulders separated by blazing magma cores,
 * huge low-hanging boulder fists, caldera shoulders, and a sunken monolith rune head.
 */
function buildAshStoneGolem(boss: BossSpec, mats: BossMaterials, H: number, s: number): TitanRig {
  const root = new THREE.Group();
  root.name = `titan_${boss.id}`;
  const armorMeshes: THREE.Mesh[] = [];
  const weakPointMeshes: THREE.Mesh[] = [];
  const animatedParts: TitanAnimatedPart[] = [];

  // Craggy boulder-stacked pillar legs
  const makeGolemLeg = (side: number) => {
    const leg = new THREE.Group();
    leg.position.set(side * 86 * s, 315 * s, 0);

    const thighRock = makeBoulder(56 * s, 96 * s, 58 * s, mats.skinMat, side * 1.1);
    thighRock.position.set(0, -82 * s, 0);

    const magmaKnee = new THREE.Mesh(new THREE.OctahedronGeometry(34 * s, 0), mats.weakMat);
    magmaKnee.position.set(0, -162 * s, 12 * s);
    weakPointMeshes.push(magmaKnee);

    const shinRock = makeBoulder(62 * s, 98 * s, 66 * s, mats.armorMat, side * 2.4);
    shinRock.position.set(0, -236 * s, 6 * s);
    armorMeshes.push(shinRock);

    const footSlab = makeBoulder(78 * s, 38 * s, 102 * s, mats.armorMat, side * 3.7);
    footSlab.position.set(0, -296 * s, 24 * s);

    leg.add(thighRock, magmaKnee, shinRock, footSlab);
    return leg;
  };
  const leftLeg = makeGolemLeg(-1);
  const rightLeg = makeGolemLeg(1);
  root.add(leftLeg, rightLeg);

  // Hulking volcanic mountain torso
  const torso = new THREE.Group();
  const baseTorsoY = 305 * s;
  torso.position.set(0, baseTorsoY, 0);

  // Glowing inner magma core visible through cracks between boulders
  const magmaCore = new THREE.Mesh(new THREE.DodecahedronGeometry(112 * s, 0), mats.weakMat);
  magmaCore.scale.set(1.15, 1.45, 0.95);
  magmaCore.position.set(0, 210 * s, 4 * s);
  torso.add(magmaCore);
  weakPointMeshes.push(magmaCore);
  animatedParts.push({ obj: magmaCore, mode: 'pulse', phase: 0, baseScale: [1.15, 1.45, 0.95] });

  // Staggered jagged basalt torso boulders encasing the magma core
  const torsoRocks: [number, number, number, number, number, number, number][] = [
    [0, 58, 0, 118, 68, 86, 1.2],
    [-68, 175, 42, 84, 88, 72, 2.5],
    [70, 185, 38, 86, 92, 74, 3.8],
    [0, 275, 48, 110, 74, 72, 4.9],
    [-55, 225, -55, 92, 105, 84, 6.1],
    [58, 235, -52, 95, 108, 82, 7.3],
    [0, 325, -18, 138, 80, 96, 8.4],
  ];
  for (const [x, y, z, rx, ry, rz, seed] of torsoRocks) {
    const b = makeBoulder(rx * s, ry * s, rz * s, seed % 2 > 1 ? mats.armorMat : mats.skinMat, seed);
    b.position.set(x * s, y * s, z * s);
    torso.add(b);
    armorMeshes.push(b);
  }

  // Towering asymmetrical caldera boulder shoulders with volcanic ridge crags
  const shL = makeBoulder(98 * s, 115 * s, 96 * s, mats.armorMat, 9.1);
  shL.position.set(-158 * s, 355 * s, -8 * s);
  const shR = makeBoulder(108 * s, 136 * s, 102 * s, mats.armorMat, 10.7);
  shR.position.set(164 * s, 378 * s, -12 * s);
  const ventL = new THREE.Mesh(new THREE.ConeGeometry(34 * s, 95 * s, 5), mats.weakMat);
  ventL.position.set(-165 * s, 445 * s, -14 * s);
  const ventR = new THREE.Mesh(new THREE.ConeGeometry(42 * s, 118 * s, 5), mats.weakMat);
  ventR.position.set(168 * s, 480 * s, -16 * s);
  torso.add(shL, shR, ventL, ventR);
  armorMeshes.push(shL, shR);

  // Colossal ape-like boulder arms with massive wrecking fists
  const makeGolemArm = (side: number) => {
    const arm = new THREE.Group();
    arm.position.set(side * 175 * s, 325 * s, 12 * s);

    const upper = makeBoulder(62 * s, 105 * s, 64 * s, mats.skinMat, side * 4.1);
    upper.position.set(side * 24 * s, -98 * s, 8 * s);

    const elbowMagma = new THREE.Mesh(new THREE.OctahedronGeometry(36 * s, 0), mats.weakMat);
    elbowMagma.position.set(side * 34 * s, -192 * s, 22 * s);

    const forearm = makeBoulder(78 * s, 118 * s, 82 * s, mats.armorMat, side * 5.6);
    forearm.position.set(side * 42 * s, -305 * s, 44 * s);
    armorMeshes.push(forearm);

    const fist = makeBoulder(96 * s, 88 * s, 96 * s, mats.skinMat, side * 6.9);
    fist.position.set(side * 46 * s, -418 * s, 62 * s);

    // Floating orbit rock chunks around golem wrist
    const shard = makeBoulder(24 * s, 22 * s, 24 * s, mats.armorMat, side * 8.2);
    shard.position.set(side * 128 * s, -335 * s, 54 * s);
    animatedParts.push({ obj: shard, mode: 'hover', phase: side * 2, baseY: shard.position.y });

    arm.add(upper, elbowMagma, forearm, fist, shard);
    return arm;
  };
  const leftArm = makeGolemArm(-1);
  const rightArm = makeGolemArm(1);
  torso.add(leftArm, rightArm);

  // Jagged volcanic crag back ridge (serves as tail anchor)
  const tail = new THREE.Group();
  tail.position.set(0, 120 * s, -85 * s);
  const crag = makeBoulder(64 * s, 85 * s, 72 * s, mats.armorMat, 11.4);
  crag.position.set(0, 20 * s, -30 * s);
  tail.add(crag);
  torso.add(tail);

  // Sunken basalt monolith golem head recessed tightly between the giant shoulders
  const head = new THREE.Group();
  head.position.set(0, 382 * s, 44 * s);

  const monolith = makeBoulder(86 * s, 88 * s, 86 * s, mats.skinMat, 12.6);
  monolith.position.set(0, 62 * s, 0);

  const skullPlate = makeBoulder(96 * s, 54 * s, 94 * s, mats.armorMat, 13.8);
  skullPlate.position.set(0, 126 * s, 4 * s);
  skullPlate.name = 'skull_plate';

  // Glowing horizontal magma rune visor-slit
  const visorSlit = new THREE.Mesh(new THREE.BoxGeometry(108 * s, 18 * s, 24 * s), mats.weakMat);
  visorSlit.position.set(0, 74 * s, 74 * s);

  // Glowing vertical rune forehead crack
  const runeCrack = new THREE.Mesh(new THREE.BoxGeometry(14 * s, 56 * s, 18 * s), mats.weakMat);
  runeCrack.position.set(0, 112 * s, 76 * s);

  head.add(monolith, skullPlate, visorSlit, runeCrack);
  torso.add(head);
  root.add(torso);

  return {
    root,
    leftLeg,
    rightLeg,
    torso,
    head,
    leftArm,
    rightArm,
    tail,
    armorMeshes,
    weakPointMeshes,
    skullPlate,
    height: H,
    baseTorsoY,
    archetype: boss.id,
    animatedParts,
  };
}

/**
 * 3. HIVE MOTHER — Colossal 6-Legged Chitinous Arachnid / Mantis Brood Queen
 */
function buildHiveMother(boss: BossSpec, mats: BossMaterials, H: number, s: number): TitanRig {
  const root = new THREE.Group();
  root.name = `titan_${boss.id}`;
  const armorMeshes: THREE.Mesh[] = [];
  const weakPointMeshes: THREE.Mesh[] = [];
  const animatedParts: TitanAnimatedPart[] = [];

  // 6 giant chitinous spider legs (3 left, 3 right) arching high then plunging down
  const leftLeg = new THREE.Group();
  const rightLeg = new THREE.Group();
  for (const side of [-1, 1]) {
    const parent = side < 0 ? leftLeg : rightLeg;
    for (let i = 0; i < 3; i++) {
      const zOff = (i - 1) * 110 * s;
      const spread = (265 + (i === 1 ? 55 : 0)) * s;
      const legMesh = makeTaperedTentacle(
        [
          [side * 75 * s, 320 * s, zOff * 0.45],
          [side * (spread * 0.78), 465 * s, zOff * 0.85],
          [side * spread, 235 * s, zOff * 1.15],
          [side * (spread * 0.88), 0, zOff * 1.3],
        ],
        28 * s,
        9 * s,
        mats.armorMat,
        null,
        s
      );
      parent.add(legMesh);
    }
  }
  root.add(leftLeg, rightLeg);

  const torso = new THREE.Group();
  const baseTorsoY = 315 * s;
  torso.position.set(0, baseTorsoY, 0);

  // Segmented armored insectoid thorax leaning forward
  for (let seg = 0; seg < 4; seg++) {
    const plate = new THREE.Mesh(
      new THREE.SphereGeometry((92 - seg * 8) * s, 10, 8),
      seg % 2 === 0 ? mats.armorMat : mats.skinMat
    );
    plate.scale.set(1.25, 0.9, 1.15);
    plate.position.set(0, (75 + seg * 72) * s, (18 + seg * 12) * s);
    torso.add(plate);
    armorMeshes.push(plate);
  }

  // Enormous swollen glowing brood abdomen extending back & high behind thorax
  const tail = new THREE.Group();
  tail.position.set(0, 120 * s, -80 * s);
  const abdomen = new THREE.Mesh(new THREE.SphereGeometry(158 * s, 12, 10), mats.skinMat);
  abdomen.scale.set(1.08, 0.92, 1.65);
  abdomen.position.set(0, 65 * s, -165 * s);
  tail.add(abdomen);

  // Pulsing bioluminescent venom-green brood egg sacs studding the abdomen
  for (let e = 0; e < 8; e++) {
    const a = (e / 8) * Math.PI * 2;
    const sac = new THREE.Mesh(new THREE.SphereGeometry(34 * s, 8, 8), mats.weakMat);
    sac.position.set(Math.cos(a) * 125 * s, 65 * s + Math.sin(a) * 105 * s, -155 * s + (e % 3 - 1) * 72 * s);
    tail.add(sac);
    weakPointMeshes.push(sac);
    animatedParts.push({ obj: sac, mode: 'pulse', phase: e * 0.7 });
  }
  torso.add(tail);

  // Towering praying-mantis scythe forelimbs
  const makeScytheArm = (side: number) => {
    const arm = new THREE.Group();
    arm.position.set(side * 104 * s, 300 * s, 52 * s);
    const upper = makeCurvedTube(
      [
        [0, 0, 0],
        [side * 72 * s, 45 * s, 95 * s],
        [side * 48 * s, -95 * s, 155 * s],
      ],
      20 * s,
      mats.armorMat,
      8,
      6
    );
    const blade = new THREE.Mesh(new THREE.ConeGeometry(28 * s, 235 * s, 4), mats.boneMat);
    blade.position.set(side * 36 * s, -205 * s, 150 * s);
    blade.rotation.x = 0.35;
    blade.rotation.z = side * 0.15;
    armorMeshes.push(blade);
    arm.add(upper, blade);
    return arm;
  };
  const leftArm = makeScytheArm(-1);
  const rightArm = makeScytheArm(1);
  torso.add(leftArm, rightArm);

  // Triangular insectoid queen head with 7 cluster eyes, antennae & pincer mandibles
  const head = new THREE.Group();
  head.position.set(0, 355 * s, 72 * s);

  const cranium = new THREE.Mesh(new THREE.ConeGeometry(102 * s, 165 * s, 4), mats.skinMat);
  cranium.rotation.x = Math.PI * 0.85;
  cranium.position.set(0, 88 * s, 10 * s);

  const skullPlate = new THREE.Mesh(new THREE.DodecahedronGeometry(74 * s, 0), mats.armorMat);
  skullPlate.scale.set(1.3, 0.7, 1.1);
  skullPlate.position.set(0, 142 * s, 4 * s);
  skullPlate.name = 'skull_plate';

  // 7 clustered spider eyes
  const eyeGeo = new THREE.SphereGeometry(13 * s, 8, 8);
  const eyeCoords: [number, number, number][] = [
    [0, 96, 78],
    [-32, 108, 72],
    [32, 108, 72],
    [-58, 96, 58],
    [58, 96, 58],
    [-22, 128, 66],
    [22, 128, 66],
  ];
  for (const [ex, ey, ez] of eyeCoords) {
    const eye = new THREE.Mesh(eyeGeo, mats.weakMat);
    eye.position.set(ex * s, ey * s, ez * s);
    head.add(eye);
  }

  // Sweeping antennae & curved pincer mandibles
  for (const side of [-1, 1]) {
    const ant = makeTaperedTentacle(
      [
        [side * 35 * s, 152 * s, 25 * s],
        [side * 125 * s, 255 * s, 55 * s],
        [side * 205 * s, 305 * s, 15 * s],
      ],
      11 * s,
      3 * s,
      mats.armorMat,
      null,
      s
    );
    const mandible = makeCurvedTube(
      [
        [side * 46 * s, 35 * s, 52 * s],
        [side * 82 * s, -22 * s, 118 * s],
        [side * 24 * s, -52 * s, 148 * s],
      ],
      16 * s,
      mats.boneMat,
      8,
      5
    );
    head.add(ant, mandible);
  }

  head.add(cranium, skullPlate);
  torso.add(head);
  root.add(torso);

  return {
    root,
    leftLeg,
    rightLeg,
    torso,
    head,
    leftArm,
    rightArm,
    tail,
    armorMeshes,
    weakPointMeshes,
    skullPlate,
    height: H,
    baseTorsoY,
    archetype: boss.id,
    animatedParts,
  };
}

/**
 * 4. STAR EATER — Legless Hovering Eldritch Cosmic Leviathan with 3 Orbital Rings
 */
function buildStarEater(boss: BossSpec, mats: BossMaterials, H: number, s: number): TitanRig {
  const root = new THREE.Group();
  root.name = `titan_${boss.id}`;
  const armorMeshes: THREE.Mesh[] = [];
  const weakPointMeshes: THREE.Mesh[] = [];
  const animatedParts: TitanAnimatedPart[] = [];

  // Trailing floating void tendrils & suspended shards instead of legs
  const leftLeg = new THREE.Group();
  const rightLeg = new THREE.Group();
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const ribbon = makeTaperedTentacle(
      [
        [Math.cos(a) * 55 * s, 320 * s, Math.sin(a) * 55 * s],
        [Math.cos(a + 0.4) * 95 * s, 195 * s, Math.sin(a + 0.4) * 95 * s],
        [Math.cos(a - 0.3) * 65 * s, 68 * s, Math.sin(a - 0.3) * 65 * s],
      ],
      18 * s,
      3.5 * s,
      i % 2 === 0 ? mats.skinMat : mats.weakMat,
      null,
      s
    );
    (i < 3 ? leftLeg : rightLeg).add(ribbon);
    animatedParts.push({ obj: ribbon, mode: 'tentacle', phase: i * 1.1 });
  }
  root.add(leftLeg, rightLeg);

  const torso = new THREE.Group();
  const baseTorsoY = 365 * s;
  torso.position.set(0, baseTorsoY, 0);

  // Tapered crystalline inverted obelisk core
  const obelisk = new THREE.Mesh(new THREE.OctahedronGeometry(132 * s, 0), mats.skinMat);
  obelisk.scale.set(0.95, 2.25, 0.95);
  obelisk.position.set(0, 190 * s, 0);
  torso.add(obelisk);
  armorMeshes.push(obelisk);

  // 3 gigantic counter-rotating tilted cosmic orbital rings
  const ring1 = new THREE.Mesh(new THREE.TorusGeometry(245 * s, 14 * s, 8, 36), mats.weakMat);
  ring1.position.set(0, 235 * s, 0);
  ring1.rotation.set(0.45, 0.2, 0.3);

  const ring2 = new THREE.Mesh(new THREE.TorusGeometry(315 * s, 10 * s, 8, 40), mats.armorMat);
  ring2.position.set(0, 235 * s, 0);
  ring2.rotation.set(-0.65, 0.5, -0.4);
  armorMeshes.push(ring2);

  const ring3 = new THREE.Mesh(new THREE.TorusGeometry(190 * s, 11 * s, 8, 32), mats.weakMat);
  ring3.position.set(0, 235 * s, 0);
  ring3.rotation.set(1.1, -0.35, 0.2);

  torso.add(ring1, ring2, ring3);
  animatedParts.push(
    { obj: ring1, mode: 'ring_y', phase: 0 },
    { obj: ring2, mode: 'ring_x', phase: 1.4 },
    { obj: ring3, mode: 'ring_z', phase: 2.8 }
  );

  // Orbiting glowing star-shard weak points
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const shard = new THREE.Mesh(new THREE.OctahedronGeometry(26 * s, 0), mats.weakMat);
    shard.position.set(Math.cos(a) * 165 * s, (125 + i * 36) * s, Math.sin(a) * 165 * s);
    torso.add(shard);
    weakPointMeshes.push(shard);
    animatedParts.push({ obj: shard, mode: 'hover', phase: i * 1.05, baseY: shard.position.y });
  }

  // Disconnected hovering shard-wing arms
  const makeFloatingArm = (side: number) => {
    const arm = new THREE.Group();
    arm.position.set(side * 195 * s, 265 * s, 10 * s);
    for (let k = 0; k < 3; k++) {
      const wingShard = new THREE.Mesh(new THREE.OctahedronGeometry((54 - k * 10) * s, 0), mats.armorMat);
      wingShard.scale.set(0.65, 2.2, 0.55);
      wingShard.position.set(side * k * 58 * s, (40 - k * 75) * s, -k * 18 * s);
      wingShard.rotation.z = side * (-0.35 - k * 0.14);
      arm.add(wingShard);
      armorMeshes.push(wingShard);
    }
    return arm;
  };
  const leftArm = makeFloatingArm(-1);
  const rightArm = makeFloatingArm(1);
  torso.add(leftArm, rightArm);

  const tail = new THREE.Group();
  torso.add(tail);

  // Floating Black-Hole Singularity Head + Accretion Halo
  const head = new THREE.Group();
  head.position.set(0, 405 * s, 0);

  const singularity = new THREE.Mesh(
    new THREE.SphereGeometry(86 * s, 14, 12),
    new THREE.MeshBasicMaterial({ color: '#030108' })
  );
  singularity.position.set(0, 95 * s, 0);

  const accretionHalo = new THREE.Mesh(new THREE.TorusGeometry(132 * s, 12 * s, 8, 32), mats.weakMat);
  accretionHalo.position.set(0, 95 * s, 0);
  accretionHalo.rotation.x = 0.25;
  animatedParts.push({ obj: accretionHalo, mode: 'ring_z', phase: 0.7 });

  const skullPlate = new THREE.Mesh(new THREE.OctahedronGeometry(68 * s, 0), mats.armorMat);
  skullPlate.scale.set(1.2, 0.65, 1.2);
  skullPlate.position.set(0, 195 * s, 0);
  skullPlate.name = 'skull_plate';

  head.add(singularity, accretionHalo, skullPlate);
  torso.add(head);
  root.add(torso);

  return {
    root,
    leftLeg,
    rightLeg,
    torso,
    head,
    leftArm,
    rightArm,
    tail,
    armorMeshes,
    weakPointMeshes,
    skullPlate,
    height: H,
    baseTorsoY,
    archetype: boss.id,
    animatedParts,
  };
}

/**
 * 5. HOLLOW KING — Skeletal Cryo-Lich with Open Ribcage, Floating Cryo-Heart & Ice Crown
 */
function buildHollowKing(boss: BossSpec, mats: BossMaterials, H: number, s: number): TitanRig {
  const root = new THREE.Group();
  root.name = `titan_${boss.id}`;
  const armorMeshes: THREE.Mesh[] = [];
  const weakPointMeshes: THREE.Mesh[] = [];
  const animatedParts: TitanAnimatedPart[] = [];

  // Skeletal bone legs
  const makeBoneLeg = (side: number) => {
    const leg = new THREE.Group();
    leg.position.set(side * 66 * s, 345 * s, 0);
    const femur = new THREE.Mesh(new THREE.CylinderGeometry(18 * s, 15 * s, 175 * s, 8), mats.boneMat);
    femur.position.y = -88 * s;
    const knee = new THREE.Mesh(new THREE.OctahedronGeometry(30 * s, 0), mats.armorMat);
    knee.position.y = -175 * s;
    const tibia1 = new THREE.Mesh(new THREE.CylinderGeometry(12 * s, 11 * s, 165 * s, 7), mats.boneMat);
    tibia1.position.set(-10 * s, -258 * s, 0);
    const tibia2 = new THREE.Mesh(new THREE.CylinderGeometry(9 * s, 9 * s, 165 * s, 7), mats.boneMat);
    tibia2.position.set(12 * s, -258 * s, 0);
    const foot = new THREE.Mesh(new THREE.ConeGeometry(44 * s, 85 * s, 5), mats.armorMat);
    foot.rotation.x = Math.PI / 2;
    foot.position.set(0, -330 * s, 26 * s);
    armorMeshes.push(knee);
    leg.add(femur, knee, tibia1, tibia2, foot);
    return leg;
  };
  const leftLeg = makeBoneLeg(-1);
  const rightLeg = makeBoneLeg(1);
  root.add(leftLeg, rightLeg);

  const torso = new THREE.Group();
  const baseTorsoY = 340 * s;
  torso.position.set(0, baseTorsoY, 0);

  // Pelvis & exposed vertebral spine column
  const pelvis = new THREE.Mesh(new THREE.DodecahedronGeometry(76 * s, 0), mats.boneMat);
  pelvis.scale.set(1.4, 0.65, 0.85);
  pelvis.position.y = 25 * s;
  torso.add(pelvis);

  for (let v = 0; v < 8; v++) {
    const vert = new THREE.Mesh(new THREE.CylinderGeometry(24 * s, 28 * s, 36 * s, 6), mats.boneMat);
    vert.position.set(0, (62 + v * 42) * s, -54 * s);
    torso.add(vert);
  }

  // Open curved ribcage arches framing an empty hollow chest
  for (let r = 0; r < 6; r++) {
    const ry = (115 + r * 44) * s;
    const rw = (96 + Math.sin((r / 5) * Math.PI) * 44) * s;
    for (const side of [-1, 1]) {
      const rib = makeCurvedTube(
        [
          [side * 12 * s, ry, -52 * s],
          [side * rw, ry + 8 * s, 0],
          [side * (rw * 0.55), ry - 12 * s, 78 * s],
        ],
        11 * s,
        mats.boneMat,
        10,
        6
      );
      torso.add(rib);
      armorMeshes.push(rib);
    }
  }

  // Floating glacial cryo-heart inside the hollow ribcage
  const cryoHeart = new THREE.Mesh(new THREE.OctahedronGeometry(52 * s, 0), mats.weakMat);
  cryoHeart.position.set(0, 235 * s, 10 * s);
  torso.add(cryoHeart);
  weakPointMeshes.push(cryoHeart);
  animatedParts.push({ obj: cryoHeart, mode: 'ring_y', phase: 0 });
  animatedParts.push({ obj: cryoHeart, mode: 'pulse', phase: 0.5 });

  // Gaunt skeletal arms with crystalline ice-blade forearms
  const makeLichArm = (side: number) => {
    const arm = new THREE.Group();
    arm.position.set(side * 134 * s, 350 * s, -10 * s);
    const pauldron = new THREE.Mesh(new THREE.ConeGeometry(54 * s, 120 * s, 5), mats.armorMat);
    pauldron.rotation.z = side * -0.5;
    pauldron.position.set(side * 18 * s, 25 * s, 0);
    const humerus = new THREE.Mesh(new THREE.CylinderGeometry(16 * s, 13 * s, 185 * s, 7), mats.boneMat);
    humerus.position.set(side * 22 * s, -95 * s, 0);
    const iceBlade = new THREE.Mesh(new THREE.ConeGeometry(28 * s, 245 * s, 4), mats.weakMat);
    iceBlade.position.set(side * 34 * s, -275 * s, 35 * s);
    iceBlade.rotation.x = Math.PI - 0.25;
    armorMeshes.push(pauldron);
    arm.add(pauldron, humerus, iceBlade);
    return arm;
  };
  const leftArm = makeLichArm(-1);
  const rightArm = makeLichArm(1);
  torso.add(leftArm, rightArm);

  // Ragged frost-cloak tail
  const tail = new THREE.Group();
  tail.position.set(0, 40 * s, -68 * s);
  const cloak = new THREE.Mesh(new THREE.ConeGeometry(115 * s, 340 * s, 5), mats.darkMat);
  cloak.position.set(0, -135 * s, -35 * s);
  cloak.rotation.x = 0.22;
  tail.add(cloak);
  torso.add(tail);

  // Gaunt Lich Skull Head + Towering 7-Spire Glacial Crown
  const head = new THREE.Group();
  head.position.set(0, 392 * s, 8 * s);

  const cranium = new THREE.Mesh(new THREE.DodecahedronGeometry(76 * s, 0), mats.boneMat);
  cranium.scale.set(0.95, 1.25, 1.15);
  cranium.position.set(0, 108 * s, 8 * s);

  const jaw = new THREE.Mesh(new THREE.BoxGeometry(66 * s, 56 * s, 72 * s), mats.boneMat);
  jaw.position.set(0, 34 * s, 28 * s);

  const skullPlate = new THREE.Mesh(new THREE.OctahedronGeometry(72 * s, 0), mats.armorMat);
  skullPlate.scale.set(1.1, 0.72, 1.1);
  skullPlate.position.set(0, 168 * s, 6 * s);
  skullPlate.name = 'skull_plate';

  // Glowing hollow eye sockets
  const eyeGeo = new THREE.SphereGeometry(15 * s, 8, 8);
  const eyeL = new THREE.Mesh(eyeGeo, mats.weakMat);
  eyeL.position.set(-28 * s, 112 * s, 72 * s);
  const eyeR = eyeL.clone();
  eyeR.position.x = 28 * s;

  // 7-spire jagged ice crown
  for (let c = 0; c < 7; c++) {
    const a = (c / 7) * Math.PI * 2;
    const spireH = (115 + (c % 2) * 58) * s;
    const spire = new THREE.Mesh(new THREE.ConeGeometry(16 * s, spireH, 4), mats.weakMat);
    spire.position.set(Math.cos(a) * 64 * s, 185 * s + spireH * 0.35, Math.sin(a) * 64 * s);
    spire.rotation.z = -Math.cos(a) * 0.28;
    spire.rotation.x = Math.sin(a) * 0.28;
    head.add(spire);
  }

  head.add(cranium, jaw, skullPlate, eyeL, eyeR);
  torso.add(head);
  root.add(torso);

  return {
    root,
    leftLeg,
    rightLeg,
    torso,
    head,
    leftArm,
    rightArm,
    tail,
    armorMeshes,
    weakPointMeshes,
    skullPlate,
    height: H,
    baseTorsoY,
    archetype: boss.id,
    animatedParts,
  };
}

/**
 * 6. IRON COLOSSUS — Brutalist Industrial War-Foundry Mech
 */
function buildIronColossus(boss: BossSpec, mats: BossMaterials, H: number, s: number): TitanRig {
  const root = new THREE.Group();
  root.name = `titan_${boss.id}`;
  const armorMeshes: THREE.Mesh[] = [];
  const weakPointMeshes: THREE.Mesh[] = [];
  const animatedParts: TitanAnimatedPart[] = [];

  const makeMechLeg = (side: number) => {
    const leg = new THREE.Group();
    leg.position.set(side * 86 * s, 325 * s, 0);
    const thigh = new THREE.Mesh(new THREE.BoxGeometry(82 * s, 165 * s, 92 * s), mats.armorMat);
    thigh.position.y = -82 * s;
    const piston = new THREE.Mesh(new THREE.CylinderGeometry(18 * s, 18 * s, 180 * s, 8), mats.boneMat);
    piston.position.set(side * 42 * s, -155 * s, -28 * s);
    const shin = new THREE.Mesh(new THREE.BoxGeometry(96 * s, 162 * s, 108 * s), mats.skinMat);
    shin.position.set(0, -242 * s, 10 * s);
    const treadFoot = new THREE.Mesh(new THREE.BoxGeometry(118 * s, 46 * s, 162 * s), mats.darkMat);
    treadFoot.position.set(0, -304 * s, 26 * s);
    armorMeshes.push(thigh, shin);
    leg.add(thigh, piston, shin, treadFoot);
    return leg;
  };
  const leftLeg = makeMechLeg(-1);
  const rightLeg = makeMechLeg(1);
  root.add(leftLeg, rightLeg);

  const torso = new THREE.Group();
  const baseTorsoY = 325 * s;
  torso.position.set(0, baseTorsoY, 0);

  // Brutalist cathedral-foundry steel hull
  const hull = new THREE.Mesh(new THREE.BoxGeometry(256 * s, 295 * s, 188 * s), mats.skinMat);
  hull.position.set(0, 185 * s, 0);
  torso.add(hull);
  armorMeshes.push(hull);

  // Blazing blast-furnace core behind vertical iron grate bars
  const furnaceGlow = new THREE.Mesh(new THREE.BoxGeometry(132 * s, 142 * s, 22 * s), mats.weakMat);
  furnaceGlow.position.set(0, 192 * s, 90 * s);
  torso.add(furnaceGlow);
  weakPointMeshes.push(furnaceGlow);
  animatedParts.push({ obj: furnaceGlow, mode: 'pulse', phase: 0 });

  for (let g = -2; g <= 2; g++) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(14 * s, 152 * s, 20 * s), mats.darkMat);
    bar.position.set(g * 28 * s, 192 * s, 102 * s);
    torso.add(bar);
  }

  // 4 towering industrial cathedral smokestacks rising above the shoulders
  for (const sx of [-112, -62, 62, 112]) {
    const stackH = (Math.abs(sx) > 80 ? 225 : 275) * s;
    const stack = new THREE.Mesh(new THREE.CylinderGeometry(22 * s, 28 * s, stackH, 8), mats.armorMat);
    stack.position.set(sx * s, 320 * s + stackH * 0.5, -52 * s);
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(28 * s, 24 * s, 22 * s, 8), mats.weakMat);
    rim.position.set(sx * s, 320 * s + stackH, -52 * s);
    torso.add(stack, rim);
    armorMeshes.push(stack);
  }

  // Asymmetric heavy industrial arms: Left = Wrecking Pile-Driver, Right = 3-Prong Salvage Claw
  const leftArm = new THREE.Group();
  leftArm.position.set(-164 * s, 285 * s, 12 * s);
  const shL = new THREE.Mesh(new THREE.BoxGeometry(92 * s, 96 * s, 118 * s), mats.armorMat);
  const upL = new THREE.Mesh(new THREE.BoxGeometry(58 * s, 185 * s, 68 * s), mats.skinMat);
  upL.position.set(-14 * s, -125 * s, 0);
  const hammerHead = new THREE.Mesh(new THREE.CylinderGeometry(64 * s, 64 * s, 175 * s, 8), mats.armorMat);
  hammerHead.rotation.z = Math.PI / 2;
  hammerHead.position.set(-22 * s, -275 * s, 38 * s);
  armorMeshes.push(shL, hammerHead);
  leftArm.add(shL, upL, hammerHead);

  const rightArm = new THREE.Group();
  rightArm.position.set(164 * s, 285 * s, 12 * s);
  const shR = new THREE.Mesh(new THREE.BoxGeometry(92 * s, 96 * s, 118 * s), mats.armorMat);
  const upR = new THREE.Mesh(new THREE.BoxGeometry(58 * s, 185 * s, 68 * s), mats.skinMat);
  upR.position.set(14 * s, -125 * s, 0);
  const wrist = new THREE.Mesh(new THREE.CylinderGeometry(42 * s, 42 * s, 52 * s, 8), mats.darkMat);
  wrist.position.set(22 * s, -238 * s, 36 * s);
  rightArm.add(shR, upR, wrist);
  for (let p = 0; p < 3; p++) {
    const a = (p / 3) * Math.PI * 2;
    const prong = new THREE.Mesh(new THREE.ConeGeometry(16 * s, 112 * s, 5), mats.boneMat);
    prong.rotation.x = Math.PI;
    prong.position.set(22 * s + Math.cos(a) * 34 * s, -305 * s, 36 * s + Math.sin(a) * 34 * s);
    rightArm.add(prong);
  }
  armorMeshes.push(shR);
  torso.add(leftArm, rightArm);

  const tail = new THREE.Group();
  torso.add(tail);

  // Bunker-head embedded in steel collar with glowing furnace-slit cyclops visor
  const head = new THREE.Group();
  head.position.set(0, 336 * s, 24 * s);

  const bunker = new THREE.Mesh(new THREE.BoxGeometry(128 * s, 108 * s, 128 * s), mats.armorMat);
  bunker.position.set(0, 56 * s, 0);

  const skullPlate = new THREE.Mesh(new THREE.BoxGeometry(142 * s, 46 * s, 142 * s), mats.skinMat);
  skullPlate.position.set(0, 122 * s, 0);
  skullPlate.name = 'skull_plate';

  const visor = new THREE.Mesh(new THREE.BoxGeometry(96 * s, 24 * s, 18 * s), mats.weakMat);
  visor.position.set(0, 62 * s, 64 * s);

  const antenna = new THREE.Mesh(new THREE.CylinderGeometry(4 * s, 8 * s, 118 * s, 6), mats.boneMat);
  antenna.position.set(46 * s, 178 * s, -18 * s);

  head.add(bunker, skullPlate, visor, antenna);
  torso.add(head);
  root.add(torso);

  return {
    root,
    leftLeg,
    rightLeg,
    torso,
    head,
    leftArm,
    rightArm,
    tail,
    armorMeshes,
    weakPointMeshes,
    skullPlate,
    height: H,
    baseTorsoY,
    archetype: boss.id,
    animatedParts,
  };
}

/**
 * 7. SKINWALKER — Terrifyingly Gaunt, Impossibly Elongated Uncanny Horror
 */
function buildSkinwalker(boss: BossSpec, mats: BossMaterials, H: number, s: number): TitanRig {
  const root = new THREE.Group();
  root.name = `titan_${boss.id}`;
  const armorMeshes: THREE.Mesh[] = [];
  const weakPointMeshes: THREE.Mesh[] = [];
  const animatedParts: TitanAnimatedPart[] = [];

  // Impossibly spindly backward-bent horror legs
  const makeGauntLeg = (side: number) => {
    const leg = new THREE.Group();
    leg.position.set(side * 52 * s, 395 * s, 0);
    const bentLeg = makeTaperedTentacle(
      [
        [0, 0, 0],
        [side * 28 * s, -145 * s, 58 * s],
        [side * 14 * s, -265 * s, -42 * s],
        [side * 20 * s, -395 * s, 22 * s],
      ],
      22 * s,
      11 * s,
      mats.skinMat,
      null,
      s
    );
    const kneeKnot = new THREE.Mesh(new THREE.SphereGeometry(26 * s, 7, 7), mats.armorMat);
    kneeKnot.position.set(side * 28 * s, -145 * s, 58 * s);
    leg.add(bentLeg, kneeKnot);
    return leg;
  };
  const leftLeg = makeGauntLeg(-1);
  const rightLeg = makeGauntLeg(1);
  root.add(leftLeg, rightLeg);

  // Emaciated hunched twisted torso
  const torso = new THREE.Group();
  const baseTorsoY = 390 * s;
  torso.position.set(0, baseTorsoY, 0);

  const spinePts = [
    new THREE.Vector2(32 * s, 0),
    new THREE.Vector2(24 * s, 115 * s),
    new THREE.Vector2(76 * s, 245 * s),
    new THREE.Vector2(62 * s, 330 * s),
  ];
  const gauntBody = new THREE.Mesh(new THREE.LatheGeometry(spinePts, 9), mats.skinMat);
  gauntBody.rotation.x = 0.24;
  torso.add(gauntBody);

  // Protruding twisted vertebrae & raw crimson sores
  for (let i = 0; i < 6; i++) {
    const hump = new THREE.Mesh(new THREE.DodecahedronGeometry(26 * s, 0), mats.armorMat);
    hump.position.set(Math.sin(i * 1.3) * 14 * s, (75 + i * 44) * s, (-36 + i * 8) * s);
    torso.add(hump);
    armorMeshes.push(hump);

    const sore = new THREE.Mesh(new THREE.SphereGeometry(16 * s, 8, 8), mats.weakMat);
    sore.position.set((i % 2 === 0 ? -1 : 1) * 34 * s, (120 + i * 34) * s, (42 + i * 8) * s);
    torso.add(sore);
    weakPointMeshes.push(sore);
  }

  // Overly long terrifying arms hanging nearly to the floor with splayed finger-claws
  const makeGauntArm = (side: number) => {
    const arm = new THREE.Group();
    arm.position.set(side * 86 * s, (side < 0 ? 315 : 285) * s, 56 * s);
    const limb = makeTaperedTentacle(
      [
        [0, 0, 0],
        [side * 42 * s, -175 * s, 35 * s],
        [side * 18 * s, -365 * s, 85 * s],
        [side * 34 * s, -540 * s, 68 * s],
      ],
      19 * s,
      9 * s,
      mats.skinMat,
      null,
      s
    );
    arm.add(limb);
    for (let f = -1; f <= 1; f++) {
      const claw = new THREE.Mesh(new THREE.ConeGeometry(7 * s, 96 * s, 5), mats.boneMat);
      claw.rotation.x = Math.PI - 0.15;
      claw.position.set(side * 34 * s + f * 18 * s, -585 * s, 72 * s);
      arm.add(claw);
    }
    return arm;
  };
  const leftArm = makeGauntArm(-1);
  const rightArm = makeGauntArm(1);
  torso.add(leftArm, rightArm);

  const tail = new THREE.Group();
  torso.add(tail);

  // Uncanny long tilted oval head with gaped vertical horror maw & pinprick eyes
  const head = new THREE.Group();
  head.position.set(0, 326 * s, 96 * s);
  head.rotation.z = 0.22; // Disturbing head tilt

  const neck = makeCurvedTube(
    [
      [0, 0, -24 * s],
      [0, 62 * s, 16 * s],
      [0, 118 * s, 32 * s],
    ],
    22 * s,
    mats.skinMat,
    8,
    7
  );

  const maskHead = new THREE.Mesh(new THREE.SphereGeometry(68 * s, 12, 10), mats.skinMat);
  maskHead.scale.set(0.82, 1.62, 0.92);
  maskHead.position.set(0, 178 * s, 36 * s);

  const skullPlate = new THREE.Mesh(new THREE.SphereGeometry(58 * s, 10, 8), mats.armorMat);
  skullPlate.scale.set(0.86, 0.65, 0.95);
  skullPlate.position.set(0, 255 * s, 32 * s);
  skullPlate.name = 'skull_plate';

  // Deep black vertical gaping maw + crimson inner throat
  const mawVoid = new THREE.Mesh(
    new THREE.BoxGeometry(36 * s, 118 * s, 26 * s),
    new THREE.MeshBasicMaterial({ color: '#070204' })
  );
  mawVoid.position.set(0, 148 * s, 92 * s);

  const eyeGeo = new THREE.SphereGeometry(7 * s, 8, 8);
  const eyeL = new THREE.Mesh(eyeGeo, mats.weakMat);
  eyeL.position.set(-24 * s, 212 * s, 94 * s);
  const eyeR = eyeL.clone();
  eyeR.position.x = 24 * s;

  head.add(neck, maskHead, skullPlate, mawVoid, eyeL, eyeR);
  torso.add(head);
  root.add(torso);

  return {
    root,
    leftLeg,
    rightLeg,
    torso,
    head,
    leftArm,
    rightArm,
    tail,
    armorMeshes,
    weakPointMeshes,
    skullPlate,
    height: H,
    baseTorsoY,
    archetype: boss.id,
    animatedParts,
  };
}

/**
 * 8. PALE GIANT — Smooth Uncanny Bone-White Porcelain Monolith
 */
function buildPaleGiant(boss: BossSpec, mats: BossMaterials, H: number, s: number): TitanRig {
  const root = new THREE.Group();
  root.name = `titan_${boss.id}`;
  const armorMeshes: THREE.Mesh[] = [];
  const weakPointMeshes: THREE.Mesh[] = [];
  const animatedParts: TitanAnimatedPart[] = [];

  const makeSmoothLeg = (side: number) => {
    const leg = new THREE.Group();
    leg.position.set(side * 58 * s, 355 * s, 0);
    const legPts = [
      new THREE.Vector2(36 * s, -355 * s),
      new THREE.Vector2(22 * s, -220 * s),
      new THREE.Vector2(32 * s, -120 * s),
      new THREE.Vector2(44 * s, 0),
    ];
    const shaft = new THREE.Mesh(new THREE.LatheGeometry(legPts, 14), mats.skinMat);
    leg.add(shaft);
    return leg;
  };
  const leftLeg = makeSmoothLeg(-1);
  const rightLeg = makeSmoothLeg(1);
  root.add(leftLeg, rightLeg);

  const torso = new THREE.Group();
  const baseTorsoY = 350 * s;
  torso.position.set(0, baseTorsoY, 0);

  // Smooth alabaster monolith torso
  const monoPts = [
    new THREE.Vector2(72 * s, 0),
    new THREE.Vector2(58 * s, 120 * s),
    new THREE.Vector2(108 * s, 275 * s),
    new THREE.Vector2(96 * s, 355 * s),
    new THREE.Vector2(42 * s, 385 * s),
  ];
  const body = new THREE.Mesh(new THREE.LatheGeometry(monoPts, 16), mats.skinMat);
  torso.add(body);
  armorMeshes.push(body);

  // Subtle geometric porcelain chest rings & pale amber sigils
  for (let i = 0; i < 4; i++) {
    const band = new THREE.Mesh(new THREE.TorusGeometry((92 - i * 8) * s, 9 * s, 8, 20), mats.armorMat);
    band.rotation.x = Math.PI / 2;
    band.position.y = (135 + i * 56) * s;
    torso.add(band);
    armorMeshes.push(band);

    const sigil = new THREE.Mesh(new THREE.SphereGeometry(14 * s, 10, 10), mats.weakMat);
    sigil.position.set(0, (148 + i * 52) * s, (94 - i * 4) * s);
    torso.add(sigil);
    weakPointMeshes.push(sigil);
  }

  // Impossibly long smooth sweeping statue arms
  const makeSmoothArm = (side: number) => {
    const arm = new THREE.Group();
    arm.position.set(side * 116 * s, 338 * s, 0);
    const armMesh = makeTaperedTentacle(
      [
        [0, 0, 0],
        [side * 24 * s, -175 * s, 12 * s],
        [side * 18 * s, -365 * s, 28 * s],
        [side * 10 * s, -485 * s, 34 * s],
      ],
      28 * s,
      16 * s,
      mats.skinMat,
      null,
      s
    );
    const palm = new THREE.Mesh(new THREE.BoxGeometry(36 * s, 72 * s, 16 * s), mats.armorMat);
    palm.position.set(side * 10 * s, -520 * s, 34 * s);
    arm.add(armMesh, palm);
    return arm;
  };
  const leftArm = makeSmoothArm(-1);
  const rightArm = makeSmoothArm(1);
  torso.add(leftArm, rightArm);

  const tail = new THREE.Group();
  torso.add(tail);

  // Eyeless porcelain mask head + quiet floating stone halo behind neck
  const head = new THREE.Group();
  head.position.set(0, 382 * s, 8 * s);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(36 * s, 44 * s, 75 * s, 14), mats.skinMat);
  neck.position.y = 32 * s;

  const porcelainMask = new THREE.Mesh(new THREE.SphereGeometry(78 * s, 16, 14), mats.skinMat);
  porcelainMask.scale.set(0.88, 1.38, 0.96);
  porcelainMask.position.set(0, 145 * s, 8 * s);

  const skullPlate = new THREE.Mesh(new THREE.SphereGeometry(72 * s, 14, 10), mats.armorMat);
  skullPlate.scale.set(0.92, 0.65, 1.0);
  skullPlate.position.set(0, 212 * s, 6 * s);
  skullPlate.name = 'skull_plate';

  // Faint dark vertical seam instead of eyes — deeply unsettling
  const seam = new THREE.Mesh(new THREE.BoxGeometry(7 * s, 125 * s, 12 * s), mats.darkMat);
  seam.position.set(0, 145 * s, 80 * s);

  const halo = new THREE.Mesh(new THREE.TorusGeometry(135 * s, 8 * s, 8, 28), mats.armorMat);
  halo.position.set(0, 155 * s, -62 * s);
  animatedParts.push({ obj: halo, mode: 'ring_z', phase: 0 });

  head.add(neck, porcelainMask, skullPlate, seam, halo);
  torso.add(head);
  root.add(torso);

  return {
    root,
    leftLeg,
    rightLeg,
    torso,
    head,
    leftArm,
    rightArm,
    tail,
    armorMeshes,
    weakPointMeshes,
    skullPlate,
    height: H,
    baseTorsoY,
    archetype: boss.id,
    animatedParts,
  };
}

/**
 * 9. THE DEVOURER — Hunched Spiked Reptilian Kaiju (Crocodilian Jaw, Dorsal Fins, Massive Tail)
 */
function buildDevourerKaiju(boss: BossSpec, mats: BossMaterials, H: number, s: number): TitanRig {
  const root = new THREE.Group();
  root.name = `titan_${boss.id}`;
  const armorMeshes: THREE.Mesh[] = [];
  const weakPointMeshes: THREE.Mesh[] = [];
  const animatedParts: TitanAnimatedPart[] = [];

  // Digitigrade beast legs with 3 huge reptilian claws
  const makeKaijuLeg = (side: number) => {
    const leg = new THREE.Group();
    leg.position.set(side * 76 * s, 325 * s, 0);

    const thigh = new THREE.Mesh(new THREE.CylinderGeometry(48 * s, 34 * s, 175 * s, 10), mats.skinMat);
    thigh.position.set(0, -76 * s, 18 * s);
    thigh.rotation.x = -0.25;

    const shin = new THREE.Mesh(new THREE.CylinderGeometry(32 * s, 40 * s, 175 * s, 10), mats.armorMat);
    shin.position.set(0, -235 * s, -8 * s);
    shin.rotation.x = 0.2;
    armorMeshes.push(shin);

    const foot = new THREE.Mesh(new THREE.BoxGeometry(82 * s, 34 * s, 112 * s), mats.skinMat);
    foot.position.set(0, -308 * s, 26 * s);

    for (const cx of [-28, 0, 28]) {
      const claw = new THREE.Mesh(new THREE.ConeGeometry(13 * s, 54 * s, 5), mats.boneMat);
      claw.rotation.x = Math.PI / 2;
      claw.position.set(cx * s, -310 * s, 96 * s);
      leg.add(claw);
    }

    leg.add(thigh, shin, foot);
    return leg;
  };
  const leftLeg = makeKaijuLeg(-1);
  const rightLeg = makeKaijuLeg(1);
  root.add(leftLeg, rightLeg);

  // Hunched armored Kaiju torso
  const torso = new THREE.Group();
  const baseTorsoY = 315 * s;
  torso.position.set(0, baseTorsoY, 0);

  const belly = new THREE.Mesh(new THREE.CylinderGeometry(118 * s, 98 * s, 325 * s, 10), mats.skinMat);
  belly.rotation.x = 0.22;
  belly.position.set(0, 175 * s, 26 * s);
  torso.add(belly);

  // Towering serrated Kaiju dorsal fins + glowing heat vents
  for (let i = 0; i < 7; i++) {
    const finH = (85 + Math.sin((i / 6) * Math.PI) * 72) * s;
    const fin = new THREE.Mesh(new THREE.ConeGeometry(28 * s, finH, 4), mats.armorMat);
    fin.position.set(0, (55 + i * 48) * s, (-82 + i * 10) * s);
    fin.rotation.x = -0.88;
    torso.add(fin);
    armorMeshes.push(fin);

    const ribPlate = new THREE.Mesh(new THREE.BoxGeometry((165 - i * 8) * s, 32 * s, 42 * s), mats.armorMat);
    ribPlate.position.set(0, (70 + i * 42) * s, (108 + i * 8) * s);
    torso.add(ribPlate);
    armorMeshes.push(ribPlate);

    if (i % 2 === 0) {
      const gill = new THREE.Mesh(new THREE.SphereGeometry(22 * s, 8, 8), mats.weakMat);
      gill.position.set((i % 4 === 0 ? -1 : 1) * 72 * s, (105 + i * 40) * s, (88 + i * 6) * s);
      torso.add(gill);
      weakPointMeshes.push(gill);
    }
  }

  // Muscular clawed predator arms
  const makeKaijuArm = (side: number) => {
    const arm = new THREE.Group();
    arm.position.set(side * 124 * s, 295 * s, 56 * s);
    const shoulder = new THREE.Mesh(new THREE.DodecahedronGeometry(52 * s, 0), mats.armorMat);
    const upper = new THREE.Mesh(new THREE.CylinderGeometry(32 * s, 26 * s, 155 * s, 8), mats.skinMat);
    upper.position.set(side * 16 * s, -82 * s, 26 * s);
    upper.rotation.x = -0.35;
    const fore = new THREE.Mesh(new THREE.CylinderGeometry(28 * s, 24 * s, 165 * s, 8), mats.armorMat);
    fore.position.set(side * 22 * s, -210 * s, 82 * s);
    fore.rotation.x = -0.7;
    for (const c of [-16, 0, 16]) {
      const claw = new THREE.Mesh(new THREE.ConeGeometry(9 * s, 68 * s, 5), mats.boneMat);
      claw.rotation.x = Math.PI * 0.72;
      claw.position.set(side * 22 * s + c * s, -278 * s, 148 * s);
      arm.add(claw);
    }
    armorMeshes.push(shoulder);
    arm.add(shoulder, upper, fore);
    return arm;
  };
  const leftArm = makeKaijuArm(-1);
  const rightArm = makeKaijuArm(1);
  torso.add(leftArm, rightArm);

  // Massive sweeping spiked Kaiju tail
  const tail = new THREE.Group();
  tail.position.set(0, 62 * s, -68 * s);
  const tailBody = makeTaperedTentacle(
    [
      [0, 0, 0],
      [0, -35 * s, -155 * s],
      [48 * s, -15 * s, -315 * s],
      [95 * s, 58 * s, -445 * s],
    ],
    56 * s,
    12 * s,
    mats.skinMat,
    null,
    s
  );
  tail.add(tailBody);
  torso.add(tail);

  // Crocodilian fanged Kaiju head with swept-back crest horns
  const head = new THREE.Group();
  head.position.set(0, 355 * s, 82 * s);

  const upperJaw = new THREE.Mesh(new THREE.BoxGeometry(118 * s, 64 * s, 195 * s), mats.skinMat);
  upperJaw.position.set(0, 108 * s, 62 * s);

  const lowerJaw = new THREE.Mesh(new THREE.BoxGeometry(102 * s, 38 * s, 175 * s), mats.skinMat);
  lowerJaw.position.set(0, 46 * s, 56 * s);
  lowerJaw.rotation.x = 0.22;

  // Jagged fangs along the jaw
  for (let t = 0; t < 4; t++) {
    for (const side of [-1, 1]) {
      const fang = new THREE.Mesh(new THREE.ConeGeometry(9 * s, 34 * s, 4), mats.boneMat);
      fang.rotation.x = Math.PI;
      fang.position.set(side * 44 * s, 68 * s, (45 + t * 34) * s);
      head.add(fang);
    }
  }

  const skullPlate = new THREE.Mesh(new THREE.BoxGeometry(126 * s, 56 * s, 165 * s), mats.armorMat);
  skullPlate.position.set(0, 152 * s, 26 * s);
  skullPlate.name = 'skull_plate';

  const eyeGeo = new THREE.SphereGeometry(14 * s, 8, 8);
  const eyeL = new THREE.Mesh(eyeGeo, mats.weakMat);
  eyeL.position.set(-48 * s, 128 * s, 96 * s);
  const eyeR = eyeL.clone();
  eyeR.position.x = 48 * s;

  for (const side of [-1, 1]) {
    const horn = new THREE.Mesh(new THREE.ConeGeometry(22 * s, 145 * s, 6), mats.armorMat);
    horn.position.set(side * 56 * s, 192 * s, -42 * s);
    horn.rotation.x = -0.68;
    horn.rotation.z = side * -0.26;
    head.add(horn);
  }

  head.add(upperJaw, lowerJaw, skullPlate, eyeL, eyeR);
  torso.add(head);
  root.add(torso);

  return {
    root,
    leftLeg,
    rightLeg,
    torso,
    head,
    leftArm,
    rightArm,
    tail,
    armorMeshes,
    weakPointMeshes,
    skullPlate,
    height: H,
    baseTorsoY,
    archetype: boss.id,
    animatedParts,
  };
}

/**
 * 10. EXTINCTION — Four-Armed, Dragon-Winged, Triple-Horned Apex World-Ender
 */
function buildExtinctionApex(boss: BossSpec, mats: BossMaterials, H: number, s: number): TitanRig {
  const root = new THREE.Group();
  root.name = `titan_${boss.id}`;
  const armorMeshes: THREE.Mesh[] = [];
  const weakPointMeshes: THREE.Mesh[] = [];
  const animatedParts: TitanAnimatedPart[] = [];

  const makeDemonLeg = (side: number) => {
    const leg = new THREE.Group();
    leg.position.set(side * 82 * s, 345 * s, 0);
    const thigh = new THREE.Mesh(new THREE.CylinderGeometry(48 * s, 34 * s, 185 * s, 10), mats.skinMat);
    thigh.position.y = -92 * s;
    const kneeSpike = new THREE.Mesh(new THREE.ConeGeometry(28 * s, 85 * s, 5), mats.armorMat);
    kneeSpike.rotation.x = Math.PI / 3;
    kneeSpike.position.set(0, -172 * s, 52 * s);
    const shin = new THREE.Mesh(new THREE.CylinderGeometry(34 * s, 46 * s, 175 * s, 10), mats.armorMat);
    shin.position.y = -258 * s;
    const hoof = new THREE.Mesh(new THREE.BoxGeometry(88 * s, 40 * s, 128 * s), mats.darkMat);
    hoof.position.set(0, -330 * s, 26 * s);
    armorMeshes.push(kneeSpike, shin);
    leg.add(thigh, kneeSpike, shin, hoof);
    return leg;
  };
  const leftLeg = makeDemonLeg(-1);
  const rightLeg = makeDemonLeg(1);
  root.add(leftLeg, rightLeg);

  const torso = new THREE.Group();
  const baseTorsoY = 335 * s;
  torso.position.set(0, baseTorsoY, 0);

  const chest = new THREE.Mesh(new THREE.CylinderGeometry(142 * s, 88 * s, 325 * s, 10), mats.skinMat);
  chest.position.y = 195 * s;
  torso.add(chest);

  // Blazing crimson core fissure running down the apex chest
  const coreFissure = new THREE.Mesh(new THREE.OctahedronGeometry(58 * s, 0), mats.weakMat);
  coreFissure.scale.set(0.75, 2.5, 0.75);
  coreFissure.position.set(0, 215 * s, 102 * s);
  torso.add(coreFissure);
  weakPointMeshes.push(coreFissure);
  animatedParts.push({ obj: coreFissure, mode: 'pulse', phase: 0, baseScale: [0.75, 2.5, 0.75] });

  // Obsidian rib armor
  for (let i = 0; i < 4; i++) {
    const plate = new THREE.Mesh(new THREE.BoxGeometry((215 - i * 18) * s, 36 * s, 145 * s), mats.armorMat);
    plate.position.set(0, (105 + i * 62) * s, 6 * s);
    torso.add(plate);
    armorMeshes.push(plate);
  }

  // Enormous hellfire dragon wings spanning wider than the skyline
  const wingL = makeWing(-1, 390 * s, 295 * s, mats.armorMat, mats.weakMat, s);
  wingL.position.set(-78 * s, 315 * s, -72 * s);
  const wingR = makeWing(1, 390 * s, 295 * s, mats.armorMat, mats.weakMat, s);
  wingR.position.set(78 * s, 315 * s, -72 * s);
  torso.add(wingL, wingR);
  animatedParts.push(
    { obj: wingL, mode: 'wing_l', phase: 0.4, baseRotY: 0.18 },
    { obj: wingR, mode: 'wing_r', phase: 0.4, baseRotY: -0.18 }
  );

  // 4 arms (upper giant smash arms + lower serrated blade arms attached inside leftArm/rightArm)
  const makeDoubleArm = (side: number) => {
    const arm = new THREE.Group();
    arm.position.set(side * 145 * s, 325 * s, 8 * s);

    // Upper colossal demon arm
    const sh = new THREE.Mesh(new THREE.DodecahedronGeometry(56 * s, 0), mats.armorMat);
    const up = new THREE.Mesh(new THREE.CylinderGeometry(34 * s, 28 * s, 185 * s, 8), mats.skinMat);
    up.position.set(side * 28 * s, -92 * s, 18 * s);
    const fore = new THREE.Mesh(new THREE.CylinderGeometry(30 * s, 24 * s, 195 * s, 8), mats.armorMat);
    fore.position.set(side * 42 * s, -262 * s, 64 * s);
    fore.rotation.x = -0.35;

    // Lower secondary blade-arm
    const lowUp = new THREE.Mesh(new THREE.CylinderGeometry(24 * s, 20 * s, 145 * s, 8), mats.skinMat);
    lowUp.position.set(side * -8 * s, -172 * s, 34 * s);
    lowUp.rotation.z = side * -0.45;
    const lowBlade = new THREE.Mesh(new THREE.ConeGeometry(22 * s, 175 * s, 4), mats.weakMat);
    lowBlade.position.set(side * 58 * s, -290 * s, 96 * s);
    lowBlade.rotation.x = Math.PI - 0.5;

    armorMeshes.push(sh, fore);
    arm.add(sh, up, fore, lowUp, lowBlade);
    return arm;
  };
  const leftArm = makeDoubleArm(-1);
  const rightArm = makeDoubleArm(1);
  torso.add(leftArm, rightArm);

  // Spiked obsidian tail
  const tail = new THREE.Group();
  tail.position.set(0, 65 * s, -75 * s);
  const tailWhip = makeTaperedTentacle(
    [
      [0, 0, 0],
      [0, -40 * s, -165 * s],
      [-45 * s, 25 * s, -325 * s],
    ],
    44 * s,
    10 * s,
    mats.armorMat,
    null,
    s
  );
  tail.add(tailWhip);
  torso.add(tail);

  // Triple-horned 4-eyed Apex Head
  const head = new THREE.Group();
  head.position.set(0, 382 * s, 28 * s);

  const cranium = new THREE.Mesh(new THREE.DodecahedronGeometry(92 * s, 0), mats.skinMat);
  cranium.scale.set(1.05, 1.15, 1.25);
  cranium.position.set(0, 108 * s, 14 * s);

  const skullPlate = new THREE.Mesh(new THREE.DodecahedronGeometry(86 * s, 0), mats.armorMat);
  skullPlate.scale.set(1.18, 0.72, 1.2);
  skullPlate.position.set(0, 168 * s, 8 * s);
  skullPlate.name = 'skull_plate';

  // 4 blazing crimson eyes
  const eyeGeo = new THREE.SphereGeometry(13 * s, 8, 8);
  for (const [ex, ey, ez] of [
    [-38, 122, 92],
    [38, 122, 92],
    [-58, 142, 74],
    [58, 142, 74],
  ]) {
    const eye = new THREE.Mesh(eyeGeo, mats.weakMat);
    eye.position.set(ex * s, ey * s, ez * s);
    head.add(eye);
  }

  // Triple towering apex crown horns
  const centerHorn = new THREE.Mesh(new THREE.ConeGeometry(24 * s, 195 * s, 6), mats.weakMat);
  centerHorn.position.set(0, 258 * s, 18 * s);
  centerHorn.rotation.x = 0.2;
  head.add(centerHorn);
  for (const side of [-1, 1]) {
    const sideHorn = makeTaperedTentacle(
      [
        [side * 54 * s, 165 * s, 0],
        [side * 125 * s, 245 * s, -22 * s],
        [side * 105 * s, 345 * s, 24 * s],
      ],
      24 * s,
      5 * s,
      mats.armorMat,
      null,
      s
    );
    head.add(sideHorn);
  }

  head.add(cranium, skullPlate);
  torso.add(head);
  root.add(torso);

  return {
    root,
    leftLeg,
    rightLeg,
    torso,
    head,
    leftArm,
    rightArm,
    tail,
    armorMeshes,
    weakPointMeshes,
    skullPlate,
    height: H,
    baseTorsoY,
    archetype: boss.id,
    animatedParts,
  };
}

/**
 * Builds an articulated colossal boss towering high above the 828m Burj Khalifa and cloud decks.
 * Every single one of the 10 bosses has a radically distinct procedural silhouette and anatomy.
 */
export function buildTitanMesh(boss: BossSpec, textures: ProceduralTextureSet): TitanRig {
  const H = boss.heightMeters * TITAN_VISUAL_SCALE;
  const s = H / 900;
  const mats = createBossMaterials(boss, textures);

  let rig: TitanRig;
  switch (boss.id) {
    case 'abyssal':
      rig = buildAbyssalCthulhu(boss, mats, H, s);
      break;
    case 'ash_titan':
      rig = buildAshStoneGolem(boss, mats, H, s);
      break;
    case 'hive_mother':
      rig = buildHiveMother(boss, mats, H, s);
      break;
    case 'star_eater':
      rig = buildStarEater(boss, mats, H, s);
      break;
    case 'hollow_king':
      rig = buildHollowKing(boss, mats, H, s);
      break;
    case 'iron_colossus':
      rig = buildIronColossus(boss, mats, H, s);
      break;
    case 'skinwalker':
      rig = buildSkinwalker(boss, mats, H, s);
      break;
    case 'pale_giant':
      rig = buildPaleGiant(boss, mats, H, s);
      break;
    case 'extinction':
      rig = buildExtinctionApex(boss, mats, H, s);
      break;
    case 'devourer':
    default:
      rig = buildDevourerKaiju(boss, mats, H, s);
      break;
  }

  // Collect climbable 3D body meshes (legs, torso, armor, head) excluding distant tails/wings for fast exact surface raycasting
  const excluded = new Set<THREE.Object3D>([rig.tail]);
  for (const part of rig.animatedParts) {
    if (part.mode === 'wing_l' || part.mode === 'wing_r' || part.mode === 'ring_x' || part.mode === 'ring_y' || part.mode === 'ring_z') {
      excluded.add(part.obj);
    }
  }
  const climbMeshes: THREE.Mesh[] = [];
  const collectClimbable = (obj: THREE.Object3D) => {
    if (excluded.has(obj)) return;
    if ((obj as THREE.Mesh).isMesh) {
      climbMeshes.push(obj as THREE.Mesh);
    }
    for (const child of obj.children) {
      collectClimbable(child);
    }
  };
  collectClimbable(rig.root);
  rig.climbMeshes = climbMeshes;
  return rig;
}

/**
 * Drives archetype-specific live animation for any TitanRig without allocating per frame.
 */
export function animateTitanRig(rig: TitanRig, elapsed: number, dt: number, isTitleMode: boolean): void {
  const amp = isTitleMode ? 0.65 : 1.0;

  if (rig.archetype === 'star_eater') {
    rig.torso.position.y = rig.baseTorsoY + Math.sin(elapsed * 0.9) * 24 * amp;
    rig.torso.rotation.y = Math.sin(elapsed * 0.35) * 0.14;
  } else if (rig.archetype === 'ash_titan') {
    // Heavy slow volcanic golem lumbering
    rig.torso.position.y = rig.baseTorsoY + Math.sin(elapsed * 0.75) * 6 * amp;
    rig.torso.rotation.y = Math.sin(elapsed * 0.22) * 0.06;
  } else if (rig.archetype === 'skinwalker') {
    // Uncanny jittering head twitch
    rig.torso.position.y = rig.baseTorsoY + Math.sin(elapsed * 1.1) * 5 * amp;
    rig.head.rotation.z = 0.22 + Math.sin(elapsed * 2.7) * 0.06 + (Math.sin(elapsed * 9.5) > 0.92 ? 0.14 : 0);
  } else {
    rig.torso.position.y = rig.baseTorsoY + Math.sin(elapsed * 1.25) * 9 * amp;
    rig.torso.rotation.y = Math.sin(elapsed * 0.28) * 0.08;
  }

  rig.leftArm.rotation.x = Math.sin(elapsed * (rig.archetype === 'ash_titan' ? 0.55 : 0.85)) * 0.14 * amp;
  rig.rightArm.rotation.x = -Math.sin(elapsed * (rig.archetype === 'ash_titan' ? 0.55 : 0.85)) * 0.14 * amp;
  rig.head.rotation.y = Math.sin(elapsed * 0.45) * 0.11;
  rig.head.rotation.x = Math.sin(elapsed * 0.38) * 0.05;

  for (let i = 0; i < rig.animatedParts.length; i++) {
    const part = rig.animatedParts[i];
    switch (part.mode) {
      case 'tentacle':
        part.obj.rotation.z = (part.baseRotZ ?? 0) + Math.sin(elapsed * 1.45 + part.phase) * 0.095;
        part.obj.rotation.x = (part.baseRotX ?? 0) + Math.cos(elapsed * 1.15 + part.phase) * 0.075;
        break;
      case 'wing_l':
        part.obj.rotation.y = (part.baseRotY ?? 0.2) + Math.sin(elapsed * 1.1 + part.phase) * 0.22;
        break;
      case 'wing_r':
        part.obj.rotation.y = (part.baseRotY ?? -0.2) - Math.sin(elapsed * 1.1 + part.phase) * 0.22;
        break;
      case 'ring_x':
        part.obj.rotation.x += dt * 0.42;
        break;
      case 'ring_y':
        part.obj.rotation.y += dt * 0.55;
        break;
      case 'ring_z':
        part.obj.rotation.z += dt * 0.36;
        break;
      case 'hover':
        if (part.baseY !== undefined) {
          part.obj.position.y = part.baseY + Math.sin(elapsed * 1.6 + part.phase) * 18;
        }
        part.obj.rotation.y += dt * 0.45;
        break;
      case 'pulse': {
        const pulse = 1 + Math.sin(elapsed * 2.6 + part.phase) * 0.11;
        if (part.baseScale) {
          part.obj.scale.set(part.baseScale[0] * pulse, part.baseScale[1] * pulse, part.baseScale[2] * pulse);
        } else {
          part.obj.scale.setScalar(pulse);
        }
        break;
      }
    }
  }
}
