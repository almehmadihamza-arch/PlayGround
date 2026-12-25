import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/RoundedBoxGeometry.js';
import { clamp, lerp, smoothstep, rand, canvasTexture, makeTextTexture, gridGeometry, tubeGeometry, extrudeCentered, roundedRectShape, TAU } from './utils.js';

export const SPECS = {
  '90s': {
    id: '90s', year: '1996', name: 'SENATOR', trim: 'GL', paintName: 'CYPRESS GREEN METALLIC', color: 0x114a3c,
    L: 4.72, W: 0.905, wheelbase: 2.84, wheelR: 0.335, wheelW: 0.225, frontAxle: 1.43, rearAxle: -1.41, track: 0.775,
    sillY: 0.255, beltY: 0.925, roofY: 1.425, roofHalfW: 0.685, roofFrontZ: 0.47, roofRearZ: -0.93, roofCrown: 0.03,
    wBaseZ: 0.84, rearGlassBaseZ: -1.245, wBaseHalf: 0.79, bPillarZ: -0.07, cTopZ: -0.94, cBaseZ: -1.26,
    fenderZ: [0.85, 2.225], frontDoorZ: [0.825, -0.085], rearDoorZ: [-0.105, -1.045], quarterZ: [-2.24, -1.07],
    hoodCowlZ: 0.86, hoodNoseZ: 2.16, hoodCowlY: 0.93, hoodNoseY: 0.855, trunkFrontZ: -1.1, trunkRearZ: -2.17, trunkFrontY: 0.925, trunkRearY: 0.88,
    noseZ: 2.2, noseHalf: 0.86, tailZ: -2.2, bumperFrontZ: 2.31, bumperRearZ: -2.3, endTaper: 0.075, noseTaper: 0.055,
    headW: 0.43, headH: 0.15, headY: 0.8, headX: 0.615, tailW: 0.48, tailH: 0.15, tailY: 0.795, tailX: 0.585,
    hubStyle: 'dish', interior: 0x2c2823, seat: 0x88694b, dash: 0x2a2622, carpet: 0x1d1b19, headliner: 0x8a8175,
    grilleW: 0.58, grilleH: 0.15, grilleY: 0.79, plate: 'APEX 96', rearBadge: 'SENATOR', door: 'GL',
  },
  '00s': {
    id: '00s', year: '2004', name: 'MERIDIAN', trim: 'SE', paintName: 'ADRIATIC BLUE METALLIC', color: 0x1b5c8f,
    L: 4.8, W: 0.925, wheelbase: 2.86, wheelR: 0.35, wheelW: 0.24, frontAxle: 1.44, rearAxle: -1.42, track: 0.79,
    sillY: 0.245, beltY: 0.94, roofY: 1.455, roofHalfW: 0.69, roofFrontZ: 0.36, roofRearZ: -0.84, roofCrown: 0.038,
    wBaseZ: 0.92, rearGlassBaseZ: -1.31, wBaseHalf: 0.805, bPillarZ: -0.075, cTopZ: -0.86, cBaseZ: -1.31,
    fenderZ: [0.9, 2.265], frontDoorZ: [0.875, -0.09], rearDoorZ: [-0.11, -1.08], quarterZ: [-2.285, -1.1],
    hoodCowlZ: 0.93, hoodNoseZ: 2.21, hoodCowlY: 0.94, hoodNoseY: 0.845, trunkFrontZ: -1.15, trunkRearZ: -2.21, trunkFrontY: 0.935, trunkRearY: 0.895,
    noseZ: 2.245, noseHalf: 0.885, tailZ: -2.245, bumperFrontZ: 2.345, bumperRearZ: -2.34, endTaper: 0.045, noseTaper: 0.06,
    headW: 0.46, headH: 0.145, headY: 0.815, headX: 0.635, tailW: 0.5, tailH: 0.15, tailY: 0.815, tailX: 0.6,
    hubStyle: 'spoke', interior: 0x24272b, seat: 0x303338, dash: 0x22262b, carpet: 0x181a1d, headliner: 0x9a9690,
    grilleW: 0.64, grilleH: 0.19, grilleY: 0.79, plate: 'APEX 04', rearBadge: 'MERIDIAN', door: 'SE',
  },
};

function headlightTexture(style) {
  return canvasTexture(style === '90s' ? 384 : 448, 144, (ctx, W, H) => {
    if (style === '90s') {
      const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#f6f3e8'); g.addColorStop(0.5, '#d6d8d5'); g.addColorStop(1, '#aeb6ba');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      // fluting
      for (let x = 0; x < W; x += 12) { ctx.fillStyle = `rgba(${x % 24 ? 70 : 255},${x % 24 ? 78 : 255},${x % 24 ? 86 : 245},0.2)`; ctx.fillRect(x, 0, 5, H); ctx.fillStyle = 'rgba(40,46,52,0.16)'; ctx.fillRect(x + 6, 0, 2, H); }
      // two reflector cells
      for (const cx of [W * 0.3, W * 0.7]) { const rg = ctx.createRadialGradient(cx, H * 0.56, 4, cx, H * 0.56, 64); rg.addColorStop(0, '#fffdf1'); rg.addColorStop(0.3, '#f0e1b8'); rg.addColorStop(0.75, '#b9b3a0'); rg.addColorStop(1, 'rgba(120,120,115,0.25)'); ctx.fillStyle = rg; ctx.beginPath(); ctx.ellipse(cx, H * 0.56, 62, 48, 0, 0, TAU); ctx.fill(); ctx.strokeStyle = 'rgba(60,64,68,0.55)'; ctx.lineWidth = 5; ctx.stroke(); }
      // ribbing bands
      ctx.fillStyle = 'rgba(255,255,255,0.26)'; ctx.fillRect(0, 10, W, 7); ctx.fillStyle = 'rgba(20,25,30,0.35)'; ctx.fillRect(0, H - 16, W, 8);
      ctx.strokeStyle = 'rgba(20,24,28,0.8)'; ctx.lineWidth = 10; ctx.strokeRect(4, 4, W - 8, H - 8);
    } else {
      ctx.fillStyle = '#0e1217'; ctx.fillRect(0, 0, W, H);
      const bg = ctx.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, '#3b434d'); bg.addColorStop(0.5, '#1b2027'); bg.addColorStop(1, '#101419'); ctx.fillStyle = bg; ctx.fillRect(8, 8, W - 16, H - 16);
      // chrome bezel strips
      ctx.strokeStyle = '#b9c0c7'; ctx.lineWidth = 8; ctx.strokeRect(8, 8, W - 16, H - 16);
      // projector housings inside the angular lamp
      for (const cx of [W * 0.3, W * 0.59]) {
        const r = 42; const rg = ctx.createRadialGradient(cx - 8, H * 0.46 - 8, 3, cx, H * 0.46, r); rg.addColorStop(0, '#ffffff'); rg.addColorStop(0.2, '#dfe9f0'); rg.addColorStop(0.45, '#7e94a2'); rg.addColorStop(0.75, '#2c3742'); rg.addColorStop(1, '#0c1117');
        ctx.fillStyle = rg; ctx.beginPath(); ctx.arc(cx, H * 0.46, r, 0, TAU); ctx.fill();
        ctx.strokeStyle = '#d6dde2'; ctx.lineWidth = 6; ctx.beginPath(); ctx.arc(cx, H * 0.46, r + 4, 0, TAU); ctx.stroke();
        ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(cx, H * 0.46, r - 11, Math.PI * 1.05, Math.PI * 1.7); ctx.stroke();
      }
      // amber reflector strip + indicator
      const ag = ctx.createLinearGradient(W * 0.73, 0, W * 0.96, 0); ag.addColorStop(0, '#ffd36a'); ag.addColorStop(0.5, '#ff9f1c'); ag.addColorStop(1, '#c86c08'); ctx.fillStyle = ag; ctx.beginPath(); ctx.moveTo(W * 0.72, 22); ctx.lineTo(W * 0.955, 22); ctx.lineTo(W * 0.955, H - 22); ctx.lineTo(W * 0.75, H - 22); ctx.closePath(); ctx.fill();
      for (let y = 28; y < H - 24; y += 13) { ctx.fillStyle = 'rgba(255,245,215,0.33)'; ctx.fillRect(W * 0.745, y, W * 0.2, 4); }
      ctx.fillStyle = 'rgba(255,255,255,0.14)'; ctx.beginPath(); ctx.moveTo(20, 16); ctx.lineTo(W * 0.6, 16); ctx.lineTo(W * 0.38, 58); ctx.lineTo(20, 58); ctx.closePath(); ctx.fill();
    }
  }, { anisotropy: 8 });
}

function tailTexture(style) {
  return canvasTexture(400, 136, (ctx, W, H) => {
    if (style === '90s') {
      ctx.fillStyle = '#5e0d10'; ctx.fillRect(0, 0, W, H);
      const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#ff3a30'); g.addColorStop(0.5, '#d51a1e'); g.addColorStop(1, '#8f0d14'); ctx.fillStyle = g; ctx.fillRect(0, 0, W * 0.62, H);
      for (let x = 0; x < W * 0.62; x += 16) { ctx.fillStyle = 'rgba(60,0,0,0.25)'; ctx.fillRect(x, 0, 4, H); ctx.fillStyle = 'rgba(255,150,130,0.14)'; ctx.fillRect(x + 5, 0, 5, H); }
      const a = ctx.createLinearGradient(W * 0.62, 0, W * 0.82, 0); a.addColorStop(0, '#ffb23a'); a.addColorStop(1, '#e27b12'); ctx.fillStyle = a; ctx.fillRect(W * 0.62, 0, W * 0.2, H);
      ctx.fillStyle = '#e8e5dc'; ctx.fillRect(W * 0.82, 0, W * 0.18, H);
      for (let x = W * 0.82; x < W; x += 11) { ctx.fillStyle = 'rgba(60,60,60,0.25)'; ctx.fillRect(x, 0, 4, H); }
      ctx.strokeStyle = '#16181c'; ctx.lineWidth = 9; ctx.strokeRect(4, 4, W - 8, H - 8);
      ctx.fillStyle = 'rgba(255,255,255,0.25)'; ctx.fillRect(10, 10, W - 20, 8);
    } else {
      ctx.fillStyle = '#15191e'; ctx.fillRect(0, 0, W, H);
      const g = ctx.createLinearGradient(0, 0, W, 0); g.addColorStop(0, '#9b1018'); g.addColorStop(0.55, '#e0252a'); g.addColorStop(1, '#8c0c13'); ctx.fillStyle = g; ctx.fillRect(10, 12, W * 0.68, H - 24);
      // two round LED-style elements inside angular housing
      for (const cx of [W * 0.2, W * 0.44]) {
        const rg = ctx.createRadialGradient(cx - 5, H * 0.45 - 5, 3, cx, H * 0.46, 40); rg.addColorStop(0, '#ffb0a0'); rg.addColorStop(0.35, '#ff3b35'); rg.addColorStop(0.8, '#a80f16'); rg.addColorStop(1, '#56060a'); ctx.fillStyle = rg; ctx.beginPath(); ctx.arc(cx, H * 0.46, 36, 0, TAU); ctx.fill(); ctx.strokeStyle = 'rgba(255,210,200,0.55)'; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(cx, H * 0.46, 36, 0, TAU); ctx.stroke();
      }
      ctx.fillStyle = '#e9e7e1'; ctx.fillRect(W * 0.7, 12, W * 0.13, H - 24); ctx.fillStyle = '#ffa621'; ctx.fillRect(W * 0.84, 12, W * 0.14, H - 24);
      ctx.strokeStyle = '#c7ced5'; ctx.lineWidth = 7; ctx.strokeRect(7, 9, W - 14, H - 18);
      ctx.fillStyle = 'rgba(255,255,255,0.16)'; ctx.beginPath(); ctx.moveTo(18, 18); ctx.lineTo(W * 0.6, 18); ctx.lineTo(W * 0.48, 46); ctx.lineTo(18, 46); ctx.closePath(); ctx.fill();
    }
  }, { anisotropy: 8 });
}

function grilleTexture(style) {
  return canvasTexture(256, 96, (ctx, W, H) => {
    ctx.fillStyle = '#0b0d10'; ctx.fillRect(0, 0, W, H);
    if (style === '90s') {
      for (let y = 12; y < H; y += 13) { ctx.fillStyle = '#7c848b'; ctx.fillRect(6, y, W - 12, 5); ctx.fillStyle = 'rgba(230,235,238,0.5)'; ctx.fillRect(6, y, W - 12, 1.5); }
      ctx.fillStyle = '#aab1b7'; ctx.fillRect(0, 0, 6, H); ctx.fillRect(W - 6, 0, 6, H);
      for (let x = 32; x < W; x += 51) { ctx.fillStyle = '#30363c'; ctx.fillRect(x, 8, 3, H - 16); }
    } else {
      ctx.fillStyle = '#080a0d'; ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = 'rgba(140,150,160,0.35)'; ctx.lineWidth = 2;
      for (let k = -H; k < W; k += 16) { ctx.beginPath(); ctx.moveTo(k, H); ctx.lineTo(k + H * 1.8, 0); ctx.stroke(); ctx.beginPath(); ctx.moveTo(k, 0); ctx.lineTo(k + H * 1.8, H); ctx.stroke(); }
      ctx.strokeStyle = 'rgba(200,208,214,0.22)'; ctx.lineWidth = 1.5;
      for (let x = 24; x < W; x += 24) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
      ctx.fillStyle = '#c4cbd1'; ctx.fillRect(0, 0, W, 5); ctx.fillRect(0, H - 5, W, 5);
    }
  }, { anisotropy: 4 });
}

function rimTexture() {
  return canvasTexture(256, 256, (ctx, W, H) => {
    const c = W / 2;
    const g = ctx.createRadialGradient(c * 0.82, c * 0.78, 8, c, c, c); g.addColorStop(0, '#a8adb1'); g.addColorStop(0.55, '#70777d'); g.addColorStop(1, '#3d4349');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(c, c, c - 2, 0, TAU); ctx.fill();
    // steel wheel vents
    ctx.fillStyle = '#0b0d10';
    for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU; ctx.save(); ctx.translate(c + Math.cos(a) * 78, c + Math.sin(a) * 78); ctx.rotate(a); ctx.beginPath(); ctx.ellipse(0, 0, 17, 10, 0, 0, TAU); ctx.fill(); ctx.restore(); }
    // center hub
    const hg = ctx.createRadialGradient(c - 8, c - 8, 2, c, c, 42); hg.addColorStop(0, '#d8dde0'); hg.addColorStop(0.7, '#8b9298'); hg.addColorStop(1, '#4b5157'); ctx.fillStyle = hg; ctx.beginPath(); ctx.arc(c, c, 40, 0, TAU); ctx.fill();
    ctx.fillStyle = '#1b1e22'; ctx.beginPath(); ctx.arc(c, c, 14, 0, TAU); ctx.fill();
    ctx.fillStyle = '#aeb4b8'; for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU + 0.3; ctx.beginPath(); ctx.arc(c + Math.cos(a) * 27, c + Math.sin(a) * 27, 5, 0, TAU); ctx.fill(); }
    ctx.strokeStyle = '#dfe3e5'; ctx.lineWidth = 9; ctx.beginPath(); ctx.arc(c, c, c - 8, 0, TAU); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.14)'; ctx.beginPath(); ctx.arc(c, c, c - 14, Math.PI * 1.05, Math.PI * 1.45); ctx.lineTo(c, c); ctx.closePath(); ctx.fill();
  }, { anisotropy: 8 });
}

function tireTreadTexture() {
  return canvasTexture(256, 64, (ctx, W, H) => {
    ctx.fillStyle = '#131416'; ctx.fillRect(0, 0, W, H);
    for (let x = 0; x < W; x += 16) {
      ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(x, 0, 3, H);
      ctx.fillStyle = 'rgba(150,155,160,0.09)'; ctx.fillRect(x + 3, 0, 2, H);
      ctx.fillStyle = 'rgba(0,0,0,0.4)'; ctx.fillRect(x + 8, 4, 2, H - 8);
      ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fillRect(x, H / 2 - 1.5, 16, 3);
    }
    ctx.fillStyle = 'rgba(255,255,255,0.04)'; for (let i = 0; i < 90; i++) ctx.fillRect(rand(W), rand(H), 1, rand(1, 4));
  }, { repeat: [7, 1], anisotropy: 4 });
}

function plateTexture(spec, front = false) {
  return canvasTexture(320, 160, (ctx, W, H) => {
    ctx.fillStyle = front ? '#f2f0e8' : '#e9edf1'; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = '#1a2b4a'; ctx.lineWidth = 9; ctx.strokeRect(6, 6, W - 12, H - 12);
    ctx.fillStyle = '#1a2b4a'; ctx.font = '700 26px "Barlow Condensed", sans-serif'; ctx.textAlign = 'center'; ctx.fillText('APEX PROVING GROUND', W / 2, 36);
    ctx.font = '800 76px "Barlow Condensed", sans-serif'; ctx.fillStyle = '#10203a'; ctx.fillText(spec.plate, W / 2, 108);
    ctx.font = '600 20px "Barlow Condensed", sans-serif'; ctx.fillStyle = '#b03a2e'; ctx.fillText('CRASH TEST VEHICLE', W / 2, 142);
  }, { anisotropy: 8 });
}

function gaugeTexture(spec) {
  return canvasTexture(512, 160, (ctx, W, H) => {
    ctx.fillStyle = '#07090c'; ctx.fillRect(0, 0, W, H);
    const dial = (cx, cy, r, val, label, red = false) => {
      const c = W > 0 ? 1 : 0;
      ctx.fillStyle = '#11151b'; ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#b7c0c9'; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(cx, cy, r - 3, Math.PI * 0.75, Math.PI * 2.25); ctx.stroke();
      if (red) { ctx.strokeStyle = '#ff4d3c'; ctx.beginPath(); ctx.arc(cx, cy, r - 3, Math.PI * 1.95, Math.PI * 2.25); ctx.stroke(); }
      for (let i = 0; i <= 8; i++) { const a = Math.PI * 0.75 + (i / 8) * Math.PI * 1.5; ctx.strokeStyle = i > 6 ? '#ff5848' : '#e1e6eb'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * (r - 13), cy + Math.sin(a) * (r - 13)); ctx.lineTo(cx + Math.cos(a) * (r - 25), cy + Math.sin(a) * (r - 25)); ctx.stroke(); }
      const a = Math.PI * 0.75 + val * Math.PI * 1.5; ctx.strokeStyle = '#ffb22e'; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(a) * (r - 22), cy + Math.sin(a) * (r - 22)); ctx.stroke();
      ctx.fillStyle = '#d9dee3'; ctx.beginPath(); ctx.arc(cx, cy, 8, 0, TAU); ctx.fill();
      ctx.fillStyle = '#93a0ac'; ctx.font = '600 17px "Barlow Condensed", sans-serif'; ctx.textAlign = 'center'; ctx.fillText(label, cx, cy + r - 12);
    };
    dial(92, 86, 65, 0.28, 'RPM ×1000', true); dial(252, 86, 65, 0.52, 'KM/H');
    // small info screen
    ctx.fillStyle = '#0a151b'; ctx.fillRect(346, 32, 148, 96); ctx.strokeStyle = '#2d3c48'; ctx.lineWidth = 4; ctx.strokeRect(346, 32, 148, 96);
    ctx.fillStyle = '#57e6d2'; ctx.font = '600 25px "Barlow Condensed", sans-serif'; ctx.textAlign = 'left'; ctx.fillText('RANGE 412km', 358, 66); ctx.fillStyle = '#e8ff3d'; ctx.fillText('OUTSIDE 21°C', 358, 98);
    ctx.fillStyle = 'rgba(255,255,255,0.07)'; ctx.beginPath(); ctx.moveTo(300, 0); ctx.lineTo(512, 0); ctx.lineTo(420, 160); ctx.lineTo(300, 160); ctx.closePath(); ctx.fill();
  }, { anisotropy: 8 });
}

function radioTexture() {
  return canvasTexture(256, 128, (ctx, W, H) => {
    ctx.fillStyle = '#0c0f13'; ctx.fillRect(0, 0, W, H); ctx.fillStyle = '#173a4a'; ctx.fillRect(24, 18, W - 48, 44); ctx.fillStyle = '#6ee7ff'; ctx.font = '600 26px "Barlow Condensed", sans-serif'; ctx.textAlign = 'center'; ctx.fillText('FM 98.7  ·  APEX RADIO', W / 2, 48);
    for (let i = 0; i < 2; i++) { ctx.fillStyle = '#adb5bd'; ctx.beginPath(); ctx.arc(52 + i * 58, 96, 14, 0, TAU); ctx.fill(); ctx.fillStyle = '#1b2026'; ctx.beginPath(); ctx.arc(52 + i * 58, 96, 8, 0, TAU); ctx.fill(); }
    ctx.fillStyle = '#5c666f'; for (let i = 0; i < 5; i++) ctx.fillRect(140 + i * 20, 86, 12, 20);
  });
}

function crackTexture(level) {
  const ts = [0, 1, 2][level] || 1;
  return canvasTexture(512, 512, (ctx, W, H) => {
    ctx.clearRect(0, 0, W, H);
    const cx = W * (ts === 1 ? 0.46 : 0.52), cy = H * (ts === 1 ? 0.52 : 0.48);
    const branches = ts === 1 ? 9 : 19;
    ctx.lineCap = 'round';
    const drawCrack = (x, y, ang, len, width, depth) => {
      if (depth <= 0 || len < 6) return;
      let px = x, py = y, a = ang;
      const steps = 5 + Math.floor(rand(0, 4));
      ctx.strokeStyle = `rgba(235,248,255,${rand(0.65, 0.95)})`; ctx.lineWidth = width;
      ctx.beginPath(); ctx.moveTo(px, py);
      for (let i = 0; i < steps; i++) { a += rand(-0.22, 0.22); px += Math.cos(a) * len / steps; py += Math.sin(a) * len / steps; ctx.lineTo(px, py); }
      ctx.stroke();
      ctx.strokeStyle = 'rgba(30,45,55,0.42)'; ctx.lineWidth = width * 0.45; ctx.stroke();
      if (rand() < 0.75) { ctx.strokeStyle = 'rgba(240,250,255,0.45)'; ctx.lineWidth = width * 0.4; ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px + rand(-22, 22), py + rand(-22, 22)); ctx.stroke(); }
      if (depth > 0) { const nb = ts === 2 ? 2 : 1; for (let k = 0; k < nb; k++) drawCrack(px, py, a + rand(-0.9, 0.9), len * rand(0.35, 0.6), width * 0.62, depth - 1); }
    };
    for (let i = 0; i < branches; i++) drawCrack(cx + rand(-10, 10), cy + rand(-10, 10), (i / branches) * TAU + rand(-0.25, 0.25), ts === 1 ? rand(100, 230) : rand(170, 430), ts === 1 ? rand(2.2, 3.6) : rand(2.6, 4.4), ts === 1 ? 3 : 4);
    // concentric spider rings near impact
    for (let r = 24; r < (ts === 1 ? 100 : 190); r += rand(28, 44)) { ctx.strokeStyle = `rgba(230,245,252,${rand(0.25, 0.55)})`; ctx.lineWidth = 1.6; ctx.beginPath(); for (let k = 0; k <= 24; k++) { const a = (k / 24) * TAU; const rr = r * rand(0.82, 1.15); const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr; k === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y); } ctx.closePath(); ctx.stroke(); }
    // frosted center
    const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, ts === 1 ? 44 : 68); g.addColorStop(0, 'rgba(235,248,255,0.72)'); g.addColorStop(0.5, 'rgba(210,235,246,0.26)'); g.addColorStop(1, 'rgba(210,235,246,0)'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, ts === 1 ? 44 : 68, 0, TAU); ctx.fill();
  }, { anisotropy: 4 });
}

let _crackCache = null;
export function getCrackMaterials() {
  if (!_crackCache) {
    _crackCache = [1, 2].map((lvl) => new THREE.MeshBasicMaterial({ map: crackTexture(lvl), transparent: true, depthWrite: false, opacity: 0.95, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, toneMapped: false }));
  }
  return _crackCache;
}

export function makeMaterials(spec) {
  const m = {};
  m.paint = new THREE.MeshPhysicalMaterial({ color: spec.color, metalness: 0.42, roughness: 0.34, clearcoat: 0.6, clearcoatRoughness: 0.12, envMapIntensity: 1.05, side: THREE.DoubleSide });
  m.paintInner = new THREE.MeshStandardMaterial({ color: new THREE.Color(spec.color).multiplyScalar(0.42), roughness: 0.8, metalness: 0.25, side: THREE.DoubleSide });
  m.chrome = new THREE.MeshStandardMaterial({ color: 0xe8ecef, metalness: 1, roughness: 0.13, envMapIntensity: 1.7 });
  m.darkChrome = new THREE.MeshStandardMaterial({ color: 0x343a41, metalness: 0.85, roughness: 0.28, envMapIntensity: 1.2 });
  m.black = new THREE.MeshStandardMaterial({ color: 0x0d0f12, roughness: 0.72, metalness: 0.12 });
  m.rubber = new THREE.MeshStandardMaterial({ color: 0x0d0e10, roughness: 0.94, metalness: 0.02 });
  m.rubberTrim = new THREE.MeshStandardMaterial({ color: 0x17191c, roughness: 0.82, metalness: 0.05 });
  m.underbody = new THREE.MeshStandardMaterial({ color: 0x141619, roughness: 0.85, metalness: 0.25 });
  m.glass = new THREE.MeshPhysicalMaterial({ color: 0x9bcddd, metalness: 0.08, roughness: 0.05, transparent: true, opacity: 0.34, envMapIntensity: 2.2, side: THREE.DoubleSide, depthWrite: false, clearcoat: 1, clearcoatRoughness: 0.03 });
  m.glassDark = m.glass.clone(); m.glassDark.color.set(0x4d7485); m.glassDark.opacity = 0.44;
  m.glassDim = m.glass.clone(); m.glassDim.color.set(0x577780); m.glassDim.opacity = 0.3;
  m.tireTread = new THREE.MeshStandardMaterial({ map: tireTreadTexture(), roughness: 0.92, metalness: 0.02, color: 0xd6d6d6 });
  const rt = rimTexture();
  m.rim = new THREE.MeshStandardMaterial({ map: rt, roughness: 0.42, metalness: 0.72, envMapIntensity: 1.0 });
  m.rimSide = new THREE.MeshStandardMaterial({ color: 0x3d444a, roughness: 0.55, metalness: 0.6 });
  m.hubcap = new THREE.MeshStandardMaterial({ color: 0xe2e7eb, metalness: 1, roughness: 0.12, envMapIntensity: 2.0 });
  m.hubDark = new THREE.MeshStandardMaterial({ color: 0x1a1e23, metalness: 0.5, roughness: 0.5 });
  m.head = new THREE.MeshStandardMaterial({ map: headlightTexture(spec.id), emissiveMap: headlightTexture(spec.id), emissive: 0xfff2d6, emissiveIntensity: 0.5, roughness: 0.18, metalness: 0.35, envMapIntensity: 1.3 });
  m.tail = new THREE.MeshStandardMaterial({ map: tailTexture(spec.id), emissiveMap: tailTexture(spec.id), emissive: 0xff2a20, emissiveIntensity: 0.42, roughness: 0.22, metalness: 0.25, envMapIntensity: 1.1 });
  m.amber = new THREE.MeshStandardMaterial({ color: 0xff9a24, emissive: 0xff8a18, emissiveIntensity: 0.45, roughness: 0.2, metalness: 0.2 });
  m.redLens = new THREE.MeshStandardMaterial({ color: 0xff3a30, emissive: 0xd91c1c, emissiveIntensity: 0.4, roughness: 0.18, metalness: 0.2 });
  m.clearLens = new THREE.MeshStandardMaterial({ color: 0xe9edf0, emissive: 0xd8e2e6, emissiveIntensity: 0.16, roughness: 0.16, metalness: 0.25 });
  m.grille = new THREE.MeshStandardMaterial({ map: grilleTexture(spec.id), roughness: 0.46, metalness: 0.6, envMapIntensity: 1.2 });
  m.interiorMain = new THREE.MeshStandardMaterial({ color: spec.interior, roughness: 0.86, metalness: 0.02 });
  m.seat = new THREE.MeshStandardMaterial({ color: spec.seat, roughness: 0.74, metalness: 0.02 });
  m.seatDark = new THREE.MeshStandardMaterial({ color: new THREE.Color(spec.seat).multiplyScalar(0.6), roughness: 0.8 });
  m.dash = new THREE.MeshStandardMaterial({ color: spec.dash, roughness: 0.78, metalness: 0.04 });
  m.carpet = new THREE.MeshStandardMaterial({ color: spec.carpet, roughness: 0.98 });
  m.headliner = new THREE.MeshStandardMaterial({ color: spec.headliner, roughness: 0.9, side: THREE.DoubleSide });
  m.gauge = new THREE.MeshBasicMaterial({ map: gaugeTexture(spec), toneMapped: false });
  m.radio = new THREE.MeshBasicMaterial({ map: radioTexture(), toneMapped: false });
  m.plateF = new THREE.MeshStandardMaterial({ map: plateTexture(spec, true), roughness: 0.55, metalness: 0.15 });
  m.plateR = new THREE.MeshStandardMaterial({ map: plateTexture(spec, false), roughness: 0.55, metalness: 0.15 });
  m.mirror = new THREE.MeshStandardMaterial({ color: 0xbfd6e4, metalness: 1, roughness: 0.03, envMapIntensity: 2 });
  m.brake = new THREE.MeshStandardMaterial({ color: 0x8a2b24, roughness: 0.48, metalness: 0.6 });
  return m;
}
