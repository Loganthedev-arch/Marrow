import * as THREE from 'three';

function createCanvas(size = 256) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  return { canvas, ctx };
}

export interface ProceduralTextureSet {
  scaleBump: THREE.CanvasTexture;
  metalBump: THREE.CanvasTexture;
  interiorSteelAlbedo: THREE.CanvasTexture;
  cornerAoGradient: THREE.CanvasTexture;
  buildingAlbedo: THREE.CanvasTexture;
  groundGrid: THREE.CanvasTexture;
  organicAlbedo: THREE.CanvasTexture;
  hqScreen: THREE.CanvasTexture;
  dispose: () => void;
}

export function createProceduralTextures(maxAnisotropy = 4): ProceduralTextureSet {
  // 1. Titan armored scales bump map (linear)
  const scaleC = createCanvas(256);
  scaleC.ctx.fillStyle = '#323232';
  scaleC.ctx.fillRect(0, 0, 256, 256);
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const ox = (row % 2) * 16;
      const x = col * 32 + ox;
      const y = row * 32;
      const grad = scaleC.ctx.createRadialGradient(x + 16, y + 14, 2, x + 16, y + 16, 18);
      grad.addColorStop(0, '#dcdcdc');
      grad.addColorStop(0.7, '#666666');
      grad.addColorStop(1, '#1a1a1a');
      scaleC.ctx.fillStyle = grad;
      scaleC.ctx.beginPath();
      scaleC.ctx.arc(x + 16, y + 16, 17, 0, Math.PI * 2);
      scaleC.ctx.fill();
    }
  }
  const scaleBump = new THREE.CanvasTexture(scaleC.canvas);
  scaleBump.wrapS = THREE.RepeatWrapping;
  scaleBump.wrapT = THREE.RepeatWrapping;
  scaleBump.repeat.set(6, 10);
  scaleBump.anisotropy = maxAnisotropy;

  // 2. Scarred brushed military armor bump map (linear)
  const metalC = createCanvas(256);
  metalC.ctx.fillStyle = '#767676';
  metalC.ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 520; i++) {
    const y = Math.random() * 256;
    const alpha = 0.1 + Math.random() * 0.18;
    metalC.ctx.fillStyle = Math.random() > 0.5 ? `rgba(255,255,255,${alpha})` : `rgba(0,0,0,${alpha})`;
    metalC.ctx.fillRect(0, y, 256, 1 + Math.random() * 2);
  }
  metalC.ctx.strokeStyle = '#222222';
  metalC.ctx.lineWidth = 3;
  metalC.ctx.strokeRect(4, 4, 248, 248);
  const metalBump = new THREE.CanvasTexture(metalC.canvas);
  metalBump.wrapS = THREE.RepeatWrapping;
  metalBump.wrapT = THREE.RepeatWrapping;
  metalBump.anisotropy = maxAnisotropy;

  // 2b. Gritty battle-scarred tank interior bulkhead albedo (sRGB)
  const intC = createCanvas(256);
  intC.ctx.fillStyle = '#202224';
  intC.ctx.fillRect(0, 0, 256, 256);
  // Oil & soot grime patches
  for (let i = 0; i < 48; i++) {
    const gx = Math.random() * 256;
    const gy = Math.random() * 256;
    const gr = 14 + Math.random() * 44;
    const g = intC.ctx.createRadialGradient(gx, gy, 2, gx, gy, gr);
    g.addColorStop(0, i % 3 === 0 ? 'rgba(62, 26, 16, 0.34)' : 'rgba(8, 8, 10, 0.42)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    intC.ctx.fillStyle = g;
    intC.ctx.fillRect(gx - gr, gy - gr, gr * 2, gr * 2);
  }
  // Vertical oil & rust streaks
  for (let i = 0; i < 65; i++) {
    const sx = Math.random() * 256;
    const sy = Math.random() * 200;
    const sh = 18 + Math.random() * 70;
    intC.ctx.fillStyle = i % 4 === 0 ? 'rgba(92, 38, 20, 0.28)' : 'rgba(10, 10, 12, 0.34)';
    intC.ctx.fillRect(sx, sy, 1 + Math.random() * 2.5, sh);
  }
  // Metallic scratch marks
  for (let i = 0; i < 42; i++) {
    intC.ctx.strokeStyle = 'rgba(130, 134, 138, 0.16)';
    intC.ctx.lineWidth = 1;
    intC.ctx.beginPath();
    const x1 = Math.random() * 256;
    const y1 = Math.random() * 256;
    intC.ctx.moveTo(x1, y1);
    intC.ctx.lineTo(x1 + (Math.random() - 0.5) * 42, y1 + (Math.random() - 0.5) * 18);
    intC.ctx.stroke();
  }
  // Welded bulkhead panel seam + corner crevice AO darkening + rivets
  const edgeShadeL = intC.ctx.createLinearGradient(0, 0, 26, 0);
  edgeShadeL.addColorStop(0, 'rgba(3, 3, 5, 0.62)');
  edgeShadeL.addColorStop(1, 'rgba(3, 3, 5, 0)');
  intC.ctx.fillStyle = edgeShadeL;
  intC.ctx.fillRect(0, 0, 26, 256);
  const edgeShadeR = intC.ctx.createLinearGradient(256, 0, 230, 0);
  edgeShadeR.addColorStop(0, 'rgba(3, 3, 5, 0.62)');
  edgeShadeR.addColorStop(1, 'rgba(3, 3, 5, 0)');
  intC.ctx.fillStyle = edgeShadeR;
  intC.ctx.fillRect(230, 0, 26, 256);
  const edgeShadeT = intC.ctx.createLinearGradient(0, 0, 0, 28);
  edgeShadeT.addColorStop(0, 'rgba(3, 3, 5, 0.58)');
  edgeShadeT.addColorStop(1, 'rgba(3, 3, 5, 0)');
  intC.ctx.fillStyle = edgeShadeT;
  intC.ctx.fillRect(0, 0, 256, 28);
  const edgeShadeB = intC.ctx.createLinearGradient(0, 256, 0, 224);
  edgeShadeB.addColorStop(0, 'rgba(3, 3, 5, 0.68)');
  edgeShadeB.addColorStop(1, 'rgba(3, 3, 5, 0)');
  intC.ctx.fillStyle = edgeShadeB;
  intC.ctx.fillRect(0, 224, 256, 32);

  intC.ctx.strokeStyle = '#090a0c';
  intC.ctx.lineWidth = 3;
  intC.ctx.strokeRect(6, 6, 244, 244);
  intC.ctx.beginPath();
  intC.ctx.moveTo(6, 128);
  intC.ctx.lineTo(250, 128);
  intC.ctx.stroke();
  intC.ctx.fillStyle = '#484d52';
  for (let rx = 18; rx <= 238; rx += 22) {
    intC.ctx.fillRect(rx, 12, 4, 4);
    intC.ctx.fillRect(rx, 134, 4, 4);
    intC.ctx.fillRect(rx, 238, 4, 4);
  }
  const interiorSteelAlbedo = new THREE.CanvasTexture(intC.canvas);
  interiorSteelAlbedo.colorSpace = THREE.SRGBColorSpace;
  interiorSteelAlbedo.wrapS = THREE.RepeatWrapping;
  interiorSteelAlbedo.wrapT = THREE.RepeatWrapping;
  interiorSteelAlbedo.repeat.set(2, 2);
  interiorSteelAlbedo.anisotropy = maxAnisotropy;

  // 2c. Soft dark ambient-occlusion shadow gradient for tank interior wall corners, floor seams & ceiling pockets
  const aoC = createCanvas(128);
  const aoGrad = aoC.ctx.createLinearGradient(0, 0, 128, 0);
  aoGrad.addColorStop(0, 'rgba(2, 2, 4, 0.92)');
  aoGrad.addColorStop(0.28, 'rgba(2, 2, 4, 0.68)');
  aoGrad.addColorStop(0.65, 'rgba(2, 2, 4, 0.24)');
  aoGrad.addColorStop(1, 'rgba(2, 2, 4, 0)');
  aoC.ctx.fillStyle = aoGrad;
  aoC.ctx.fillRect(0, 0, 128, 128);
  const cornerAoGradient = new THREE.CanvasTexture(aoC.canvas);
  cornerAoGradient.colorSpace = THREE.SRGBColorSpace;
  cornerAoGradient.wrapS = THREE.ClampToEdgeWrapping;
  cornerAoGradient.wrapT = THREE.ClampToEdgeWrapping;

  // 3. Ruined darkened skyscraper facade texture (sRGB)
  const bldgC = createCanvas(256);
  bldgC.ctx.fillStyle = '#0f1013';
  bldgC.ctx.fillRect(0, 0, 256, 256);
  for (let y = 6; y < 250; y += 16) {
    bldgC.ctx.fillStyle = '#08090b';
    bldgC.ctx.fillRect(0, y - 3, 256, 4);
    for (let x = 8; x < 248; x += 16) {
      const r = Math.random();
      if (r > 0.945) {
        bldgC.ctx.fillStyle = '#991b1b'; // dying emergency red
      } else if (r > 0.91) {
        bldgC.ctx.fillStyle = '#92400e'; // dim flickering ember amber
      } else {
        bldgC.ctx.fillStyle = r > 0.5 ? '#07080a' : '#14161a';
      }
      bldgC.ctx.fillRect(x, y, 9, 9);
    }
  }
  const buildingAlbedo = new THREE.CanvasTexture(bldgC.canvas);
  buildingAlbedo.colorSpace = THREE.SRGBColorSpace;
  buildingAlbedo.wrapS = THREE.RepeatWrapping;
  buildingAlbedo.wrapT = THREE.RepeatWrapping;
  buildingAlbedo.repeat.set(1, 3);
  buildingAlbedo.anisotropy = maxAnisotropy;

  // 4. Scorched cracked ash asphalt ground texture (sRGB)
  const gndC = createCanvas(256);
  gndC.ctx.fillStyle = '#111215';
  gndC.ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1400; i++) {
    gndC.ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.16)';
    gndC.ctx.fillRect(Math.random() * 256, Math.random() * 256, 3, 3);
  }
  gndC.ctx.strokeStyle = 'rgba(255, 255, 255, 0.04)';
  gndC.ctx.lineWidth = 2;
  gndC.ctx.strokeRect(0, 0, 256, 256);
  const groundGrid = new THREE.CanvasTexture(gndC.canvas);
  groundGrid.colorSpace = THREE.SRGBColorSpace;
  groundGrid.wrapS = THREE.RepeatWrapping;
  groundGrid.wrapT = THREE.RepeatWrapping;
  groundGrid.repeat.set(40, 40);
  groundGrid.anisotropy = maxAnisotropy;

  // 5. Cranial interior organic membrane & pulsing blood veins (sRGB)
  const orgC = createCanvas(256);
  orgC.ctx.fillStyle = '#24070d';
  orgC.ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 28; i++) {
    orgC.ctx.strokeStyle = i % 2 === 0 ? '#5c0f14' : '#991b1b';
    orgC.ctx.lineWidth = 2 + Math.random() * 4;
    orgC.ctx.beginPath();
    orgC.ctx.moveTo(Math.random() * 256, 0);
    orgC.ctx.bezierCurveTo(
      Math.random() * 256,
      85,
      Math.random() * 256,
      170,
      Math.random() * 256,
      256
    );
    orgC.ctx.stroke();
  }
  const organicAlbedo = new THREE.CanvasTexture(orgC.canvas);
  organicAlbedo.colorSpace = THREE.SRGBColorSpace;
  organicAlbedo.wrapS = THREE.RepeatWrapping;
  organicAlbedo.wrapT = THREE.RepeatWrapping;
  organicAlbedo.repeat.set(4, 4);
  organicAlbedo.anisotropy = maxAnisotropy;

  // 6. HQ Giant Titan Threat Monitor (gritty crimson/amber radar)
  const scrC = createCanvas(512);
  scrC.ctx.fillStyle = '#090709';
  scrC.ctx.fillRect(0, 0, 512, 512);
  scrC.ctx.strokeStyle = 'rgba(185, 28, 28, 0.22)';
  scrC.ctx.lineWidth = 1;
  for (let g = 0; g <= 512; g += 32) {
    scrC.ctx.beginPath();
    scrC.ctx.moveTo(g, 0);
    scrC.ctx.lineTo(g, 512);
    scrC.ctx.moveTo(0, g);
    scrC.ctx.lineTo(512, g);
    scrC.ctx.stroke();
  }
  scrC.ctx.fillStyle = '#991b1b';
  scrC.ctx.fillRect(180, 90, 80, 210);
  scrC.ctx.fillRect(195, 35, 50, 50);
  scrC.ctx.fillRect(130, 110, 38, 170);
  scrC.ctx.fillRect(272, 110, 38, 170);
  scrC.ctx.fillRect(185, 305, 30, 150);
  scrC.ctx.fillRect(225, 305, 30, 150);
  scrC.ctx.fillStyle = '#b45309';
  scrC.ctx.fillRect(360, 140, 12, 315);
  scrC.ctx.font = 'bold 20px monospace';
  scrC.ctx.fillStyle = '#ef4444';
  scrC.ctx.fillText('EXTINCTION MONITOR // 10 COLOSSI', 24, 34);
  scrC.ctx.fillStyle = '#d97706';
  scrC.ctx.fillText('828m REF', 344, 128);
  const hqScreen = new THREE.CanvasTexture(scrC.canvas);
  hqScreen.colorSpace = THREE.SRGBColorSpace;
  hqScreen.anisotropy = maxAnisotropy;

  return {
    scaleBump,
    metalBump,
    interiorSteelAlbedo,
    cornerAoGradient,
    buildingAlbedo,
    groundGrid,
    organicAlbedo,
    hqScreen,
    dispose: () => {
      scaleBump.dispose();
      metalBump.dispose();
      interiorSteelAlbedo.dispose();
      cornerAoGradient.dispose();
      buildingAlbedo.dispose();
      groundGrid.dispose();
      organicAlbedo.dispose();
      hqScreen.dispose();
    },
  };
}
