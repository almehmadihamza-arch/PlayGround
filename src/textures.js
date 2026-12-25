import * as THREE from 'three';
import { makeCanvas, mulberry32, canvasTexture, clamp } from './util.js';
import { PAD, CLIFF, RAMP, BUMPS, WALLS, POLES } from './layout.js';

function hazard(ctx, x, y, w, h, stripe = 26, a = '#f2c12e', b = '#11151a') {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.fillStyle = a;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = b;
  const span = w + h + stripe * 4;
  for (let s = -h - stripe * 2; s < span; s += stripe * 2) {
    ctx.beginPath();
    ctx.moveTo(x + s, y + h);
    ctx.lineTo(x + s + stripe, y + h);
    ctx.lineTo(x + s + stripe + h, y);
    ctx.lineTo(x + s + h, y);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function chip(ctx, text, x, y, size, color, weight = 800, italic = false, align = 'center', family = '"Barlow Condensed", "Arial Narrow", sans-serif') {
  ctx.save();
  ctx.font = `${italic ? 'italic ' : ''}${weight} ${size}px ${family}`;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y);
  ctx.restore();
}

/* ------------------------------------------------------------------ */
/*  PROVING GROUND PAD                                                */
/* ------------------------------------------------------------------ */
function makePadCanvas(size, mobile) {
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d');
  const S = size;
  const px = (x) => ((x - PAD.xMin) / PAD.width) * S;
  const py = (z) => ((z - PAD.zMin) / PAD.depth) * S;
  const sx = S / PAD.width; // px per metre in x
  const sz = S / PAD.depth; // px per metre in z
  const rng = mulberry32(19960512);

  // Base asphalt
  const grad = ctx.createLinearGradient(0, 0, S, S);
  grad.addColorStop(0, '#2a3036');
  grad.addColorStop(0.45, '#242a30');
  grad.addColorStop(1, '#2c3137');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, S, S);

  // Big tonal patches / slab wear
  for (let i = 0; i < 170; i++) {
    const x = rng() * S, y = rng() * S, r = (30 + rng() * 190) * (S / 2048);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const warm = rng() > 0.5;
    g.addColorStop(0, warm ? `rgba(92,84,72,${0.05 + rng() * 0.05})` : `rgba(8,12,16,${0.07 + rng() * 0.08})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // Aggregate speckle
  const dots = mobile ? 12000 : 26000;
  for (let i = 0; i < dots; i++) {
    const v = 120 + ((rng() * 115) | 0);
    const a = 0.05 + rng() * 0.17;
    ctx.fillStyle = `rgba(${v},${v + 2},${v + 4},${a})`;
    const s = 0.6 + rng() * 1.7;
    ctx.fillRect(rng() * S, rng() * S, s, s);
  }
  // Hairline cracks & tar seams
  ctx.lineCap = 'round';
  for (let i = 0; i < 22; i++) {
    let x = rng() * S, y = rng() * S;
    ctx.strokeStyle = `rgba(7,9,11,${0.25 + rng() * 0.25})`;
    ctx.lineWidth = 1 + rng() * 2.2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let k = 0; k < 8; k++) {
      x += (rng() - 0.5) * 80;
      y += (rng() - 0.5) * 80;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  // Fine 5 m calibration grid
  ctx.save();
  for (let x = -70; x <= 60; x += 5) {
    const major = x % 10 === 0;
    ctx.strokeStyle = major ? 'rgba(225,235,242,0.2)' : 'rgba(225,235,242,0.085)';
    ctx.lineWidth = major ? 2.6 * (S / 2048) : 1.4 * (S / 2048);
    ctx.beginPath();
    ctx.moveTo(px(x), py(-94));
    ctx.lineTo(px(x), py(68));
    ctx.stroke();
  }
  for (let z = -90; z <= 65; z += 5) {
    const major = z % 10 === 0;
    ctx.strokeStyle = major ? 'rgba(225,235,242,0.2)' : 'rgba(225,235,242,0.085)';
    ctx.lineWidth = major ? 2.6 * (S / 2048) : 1.4 * (S / 2048);
    ctx.beginPath();
    ctx.moveTo(px(-74), py(z));
    ctx.lineTo(px(61), py(z));
    ctx.stroke();
  }
  ctx.restore();

  // Grid coordinates along the left and top edges
  ctx.save();
  ctx.font = `700 ${Math.round(17 * S / 2048)}px "JetBrains Mono", monospace`;
  ctx.fillStyle = 'rgba(230,240,246,0.34)';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let x = -70; x <= 60; x += 10) ctx.fillText(String.fromCharCode(65 + ((x + 70) / 10)), px(x), py(-95.4));
  for (let z = -90; z <= 60; z += 10) ctx.fillText(String(Math.abs(Math.round((z + 100) / 10))).padStart(2, '0'), px(-75.6), py(z));
  ctx.restore();

  // Pad edge safety line
  ctx.strokeStyle = 'rgba(245,242,233,0.5)';
  ctx.lineWidth = 0.22 * sx;
  ctx.strokeRect(px(-73), py(-93), px(58.6) - px(-73), py(66) - py(-93));

  /* ---------------- MAIN CRASH LANE ---------------- */
  ctx.fillStyle = 'rgba(6,10,13,0.2)';
  ctx.fillRect(px(-5.2), py(-41.0), px(5.2) - px(-5.2), py(41) - py(-41));

  // lane edges dashed white
  ctx.lineCap = 'butt';
  for (const lx of [-5.15, 5.15]) {
    ctx.strokeStyle = 'rgba(242,240,231,0.9)';
    ctx.lineWidth = 0.17 * sx;
    ctx.setLineDash([2.6 * sz, 1.5 * sz]);
    ctx.beginPath();
    ctx.moveTo(px(lx), py(41));
    ctx.lineTo(px(lx), py(-36));
    ctx.stroke();
  }
  // thin orange lane centre rhythm
  ctx.strokeStyle = 'rgba(255,104,44,0.75)';
  ctx.lineWidth = 0.11 * sx;
  ctx.setLineDash([1.0 * sz, 3.4 * sz]);
  ctx.beginPath();
  ctx.moveTo(px(0), py(41));
  ctx.lineTo(px(0), py(-35));
  ctx.stroke();
  ctx.setLineDash([]);

  // chevrons down the lane
  for (const z of [29, 18, 6, -8, -22]) {
    ctx.save();
    ctx.strokeStyle = 'rgba(241,242,236,0.42)';
    ctx.lineWidth = 0.26 * sx;
    ctx.lineJoin = 'miter';
    for (const dx of [-1.25, 0, 1.25]) {
      ctx.beginPath();
      ctx.moveTo(px(dx - 0.8), py(z + 0.9));
      ctx.lineTo(px(dx), py(z));
      ctx.lineTo(px(dx + 0.8), py(z + 0.9));
      ctx.stroke();
    }
    ctx.restore();
  }

  // start grid checkers
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 10; col++) {
      ctx.fillStyle = (row + col) % 2 === 0 ? '#f0eee6' : '#0c1014';
      ctx.fillRect(px(-5 + col), py(37.2 + row * 0.9), 1.0 * sx, 0.9 * sz);
    }
  }
  // staging boxes
  ctx.strokeStyle = 'rgba(240,238,230,0.8)';
  ctx.lineWidth = 0.13 * sx;
  ctx.strokeRect(px(-2.35), py(41.3), px(2.35) - px(-2.35), py(39.4) - py(41.3));
  chip(ctx, 'STAGE 01', px(0), py(42.7), 0.8 * sz, 'rgba(242,240,231,0.72)', 700);
  ctx.save();
  ctx.translate(px(-8.6), py(39)); ctx.rotate(-Math.PI / 2);
  chip(ctx, 'SOFT-BODY CRASH LANE', 0, 0, 0.72 * sx, 'rgba(255,112,52,0.85)', 800);
  ctx.restore();

  // Distance ticks + labels (10M..70M from start)
  for (let i = 1; i <= 7; i++) {
    const z = 37 - i * 10;
    ctx.strokeStyle = i % 2 === 0 ? 'rgba(255,112,52,0.65)' : 'rgba(245,242,233,0.42)';
    ctx.lineWidth = 0.1 * sx;
    ctx.beginPath();
    ctx.moveTo(px(-5.4), py(z));
    ctx.lineTo(px(5.4), py(z));
    ctx.stroke();
    ctx.fillStyle = 'rgba(245,242,233,0.55)';
    ctx.fillRect(px(-5.65), py(z) - 3, 0.5 * sx, 6);
    ctx.fillRect(px(5.15), py(z) - 3, 0.5 * sx, 6);
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.fillStyle = 'rgba(9,13,17,0.72)';
      rr(ctx, px(side * 7.15) - 1.4 * sx, py(z) - 0.62 * sz, 2.8 * sx, 1.24 * sz, 8);
      ctx.fill();
      chip(ctx, `${i * 10} M`, px(side * 7.15), py(z) + 1, 0.8 * sz, side < 0 ? '#ff7a3f' : '#f1efe8', 800);
      ctx.restore();
    }
    // sub-metre ticks
    for (let k = -4; k < 5; k++) {
      if (k === 0) continue;
      const zz = z + i * 1;
      ctx.fillStyle = 'rgba(245,242,233,0.36)';
      ctx.fillRect(px(-5.38), py(zz) - 1, 0.26 * sx, 2);
      ctx.fillRect(px(5.12), py(zz) - 1, 0.26 * sx, 2);
    }
  }

  // Impact zone paint
  ctx.fillStyle = 'rgba(255,90,31,0.11)';
  ctx.fillRect(px(-12.2), py(-41.1), px(12.2) - px(-12.2), py(-34.2) - py(-41.1));
  hazard(ctx, px(-12.2), py(-40.9), px(12.2) - px(-12.2), 0.72 * sz, 0.62 * sx * 0.8, 'rgba(247,194,47,0.92)', 'rgba(12,15,19,0.9)');
  ctx.strokeStyle = 'rgba(255,105,45,0.8)';
  ctx.lineWidth = 0.13 * sx;
  ctx.strokeRect(px(-12.0), py(-40.0), px(12.0) - px(-12.0), py(-34.4) - py(-40.0));
  chip(ctx, 'IMPACT ZONE', px(0), py(-36.4), 2.1 * sz, 'rgba(255,116,55,0.95)', 900);
  chip(ctx, 'TEST WALL 01  /  78 M FROM STAGE', px(0), py(-34.9), 0.62 * sz, 'rgba(242,240,233,0.72)', 600, false, 'center', '"JetBrains Mono", monospace');
  // target chevrons aimed at wall
  ctx.save();
  ctx.strokeStyle = 'rgba(255,110,48,0.86)';
  ctx.lineWidth = 0.3 * sx;
  for (const [cx, cy] of [[-8.2, -38.0], [0, -38.2], [8.2, -38.0]]) {
    for (let r = 0; r < 3; r++) {
      ctx.beginPath();
      ctx.moveTo(px(cx - 1.4), py(cy - 1.4 + r * 0.9));
      ctx.lineTo(px(cx), py(cy + 0.1 + r * 0.9));
      ctx.lineTo(px(cx + 1.4), py(cy - 1.4 + r * 0.9));
      ctx.stroke();
    }
  }
  ctx.restore();

  /* ---------------- LAUNCH RAMP LANE ---------------- */
  const rx0 = RAMP.x - 4.6, rx1 = RAMP.x + 4.6;
  ctx.fillStyle = 'rgba(255,90,31,0.07)';
  ctx.fillRect(px(rx0), py(52), px(rx1) - px(rx0), py(25) - py(52));
  ctx.strokeStyle = 'rgba(255,110,48,0.9)';
  ctx.lineWidth = 0.16 * sx;
  ctx.setLineDash([2.2 * sz, 1.2 * sz]);
  ctx.beginPath(); ctx.moveTo(px(rx0), py(53)); ctx.lineTo(px(rx0), py(25.5)); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(px(rx1), py(53)); ctx.lineTo(px(rx1), py(25.5)); ctx.stroke();
  ctx.setLineDash([]);
  for (let z = 49; z >= 28; z -= 3.5) {
    ctx.strokeStyle = 'rgba(255,120,56,0.88)';
    ctx.lineWidth = 0.32 * sx;
    ctx.lineJoin = 'miter';
    ctx.beginPath();
    ctx.moveTo(px(RAMP.x - 1.9), py(z + 1.3));
    ctx.lineTo(px(RAMP.x), py(z));
    ctx.lineTo(px(RAMP.x + 1.9), py(z + 1.3));
    ctx.stroke();
  }
  chip(ctx, 'LAUNCH RAMP', px(RAMP.x), py(51.0), 1.45 * sz, 'rgba(255,120,56,0.95)', 900);
  chip(ctx, 'RAMP 01  ·  2.9 M LIP', px(RAMP.x), py(52.6), 0.56 * sz, 'rgba(242,240,233,0.68)', 600, false, 'center', '"JetBrains Mono", monospace');

  /* ---------------- SUSPENSION BUMPS LANE ---------------- */
  const bx0 = BUMPS.x - 4.4, bx1 = BUMPS.x + 4.4;
  ctx.fillStyle = 'rgba(246,195,55,0.055)';
  ctx.fillRect(px(bx0), py(36), px(bx1) - px(bx0), py(-18) - py(36));
  for (const bx of [bx0, bx1]) {
    ctx.strokeStyle = 'rgba(247,197,62,0.86)';
    ctx.lineWidth = 0.15 * sx;
    ctx.setLineDash([1.4 * sz, 1.0 * sz]);
    ctx.beginPath(); ctx.moveTo(px(bx), py(36)); ctx.lineTo(px(bx), py(-18)); ctx.stroke();
  }
  ctx.setLineDash([]);
  hazard(ctx, px(bx0), py(36.6), px(bx1) - px(bx0), 0.5 * sz, 0.55 * sx, 'rgba(246,195,55,0.95)', 'rgba(12,15,19,0.9)');
  chip(ctx, 'AXLE BREAKERS', px(BUMPS.x), py(34.3), 1.35 * sz, 'rgba(248,201,68,0.97)', 900);
  chip(ctx, 'SUSPENSION TEST  ·  6 BUMPS', px(BUMPS.x), py(38.0), 0.52 * sz, 'rgba(242,240,233,0.68)', 600, false, 'center', '"JetBrains Mono", monospace');
  for (let i = 0; i < BUMPS.zs.length; i++) {
    const bz = BUMPS.zs[i];
    for (const dx of [-4.9, 4.9]) {
      chip(ctx, `B${i + 1}`, px(BUMPS.x + dx), py(bz), 0.58 * sz, 'rgba(248,201,68,0.8)', 700);
    }
  }

  /* ---------------- CLIFF RUNWAY ---------------- */
  const cz0 = 14.5, cz1 = 36.0;
  ctx.fillStyle = 'rgba(255,120,56,0.07)';
  ctx.fillRect(px(36), py(cz1), px(60.8) - px(36), py(cz0) - py(cz1));
  ctx.strokeStyle = 'rgba(255,120,56,0.9)';
  ctx.lineWidth = 0.17 * sx;
  ctx.setLineDash([2.4 * sx, 1.4 * sx]);
  ctx.beginPath(); ctx.moveTo(px(36), py(cz0)); ctx.lineTo(px(60.8), py(cz0)); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(px(36), py(cz1)); ctx.lineTo(px(60.8), py(cz1)); ctx.stroke();
  ctx.setLineDash([]);
  for (let x = 42; x <= 57; x += 4.5) {
    ctx.strokeStyle = 'rgba(255,120,56,0.9)';
    ctx.lineWidth = 0.32 * sx;
    ctx.lineJoin = 'miter';
    ctx.beginPath();
    ctx.moveTo(px(x - 0.7), py(24.1));
    ctx.lineTo(px(x + 0.7), py(25.25));
    ctx.lineTo(px(x - 0.7), py(26.4));
    ctx.stroke();
  }
  chip(ctx, 'DROP TEST  →  22 M', px(47.2), py(30.4), 1.35 * sz, 'rgba(255,126,62,0.97)', 900);
  chip(ctx, 'CLIFF RUNWAY  ·  NO BARRIER', px(47.2), py(32.3), 0.52 * sz, 'rgba(242,240,233,0.68)', 600, false, 'center', '"JetBrains Mono", monospace');
  // cliff edge hazard band
  const edgeW = px(61.92) - px(60.72);
  hazard(ctx, px(60.72), py(-95), edgeW, py(69) - py(-95), 0.72 * sx * 0.9, '#f2c12e', '#101418');
  ctx.fillStyle = 'rgba(0,0,0,0.32)';
  ctx.fillRect(px(61.94), py(-96), px(62.02) - px(61.94) + 2, S);

  /* ---------------- SKID PAD (left) ---------------- */
  const skx = -55, skz = 26, skr = 12;
  ctx.save();
  ctx.strokeStyle = 'rgba(240,238,230,0.5)';
  ctx.lineWidth = 0.14 * sx;
  ctx.beginPath(); ctx.ellipse(px(skx), py(skz), skr * sx, skr * sz, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = 'rgba(240,238,230,0.26)';
  ctx.lineWidth = 0.09 * sx;
  ctx.beginPath(); ctx.ellipse(px(skx), py(skz), (skr - 2.5) * sx, (skr - 2.5) * sz, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.setLineDash([1.0 * sx, 1.6 * sx]);
  ctx.beginPath(); ctx.moveTo(px(skx - skr - 2), py(skz)); ctx.lineTo(px(skx + skr + 2), py(skz)); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(px(skx), py(skz - skr - 2)); ctx.lineTo(px(skx), py(skz + skr + 2)); ctx.stroke();
  ctx.restore();
  chip(ctx, 'SKID PAD', px(skx), py(skz - 0.8), 1.15 * sz, 'rgba(242,240,231,0.55)', 800);
  chip(ctx, 'R 12 M', px(skx), py(skz + 1.1), 0.6 * sz, 'rgba(242,240,231,0.45)', 600, false, 'center', '"JetBrains Mono", monospace');

  // Big painted facility mark + small service text
  ctx.save();
  ctx.translate(px(-46), py(55));
  chip(ctx, 'CRUMPLE LAB', 0, 0, 3.2 * sz, 'rgba(240,238,232,0.1)', 900, true);
  ctx.restore();
  chip(ctx, 'SERVICE APRON 04  ·  KEEP CLEAR', px(-23), py(64.5), 0.55 * sz, 'rgba(242,240,233,0.38)', 600, false, 'center', '"JetBrains Mono", monospace');
  chip(ctx, 'ZONE C  /  POLES + OFFSET WALLS', px(27.5), py(-22.0) + 24, 0.5 * sz, 'rgba(242,240,233,0.36)', 600, false, 'center', '"JetBrains Mono", monospace');

  // Skid scuffs from previous tests
  ctx.save();
  ctx.lineCap = 'round';
  for (let i = 0; i < 16; i++) {
    const z0 = -30 + rng() * 60, x0 = -4 + rng() * 8, len = 2 + rng() * 6;
    ctx.strokeStyle = `rgba(6,8,10,${0.15 + rng() * 0.2})`;
    ctx.lineWidth = (0.16 + rng() * 0.08) * sx;
    for (const off of [-0.72, 0.72]) {
      ctx.beginPath();
      ctx.moveTo(px(x0 + off), py(z0));
      ctx.quadraticCurveTo(px(x0 + off + (rng() - 0.5) * 1.5), py(z0 - len / 2), px(x0 + off + (rng() - 0.5) * 0.9), py(z0 - len));
      ctx.stroke();
    }
  }
  ctx.restore();

  // subtle pad darkness at outer corners
  const edge = ctx.createRadialGradient(S * 0.52, S * 0.5, S * 0.25, S * 0.52, S * 0.5, S * 0.75);
  edge.addColorStop(0, 'rgba(0,0,0,0)');
  edge.addColorStop(1, 'rgba(4,7,10,0.32)');
  ctx.fillStyle = edge;
  ctx.fillRect(0, 0, S, S);

  return c;
}

/* ------------------------------------------------------------------ */
/*  GROUND, ROCK, CONCRETE, HAZARD                                     */
/* ------------------------------------------------------------------ */
function makeGravelCanvas(size, palette, seed = 7, boulders = 2400) {
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d');
  const rng = mulberry32(seed);
  const g = ctx.createLinearGradient(0, 0, size, size);
  g.addColorStop(0, palette[0]);
  g.addColorStop(0.5, palette[1]);
  g.addColorStop(1, palette[2]);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 90; i++) {
    const x = rng() * size, y = rng() * size, r = 20 + rng() * 110;
    const gr = ctx.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, rng() > 0.5 ? `rgba(255,238,206,${0.04 + rng() * 0.06})` : `rgba(38,24,12,${0.05 + rng() * 0.09})`);
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gr;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  for (let i = 0; i < boulders; i++) {
    const x = rng() * size, y = rng() * size, r = 0.7 + rng() * rng() * 6;
    const tone = rng();
    ctx.fillStyle = tone > 0.55 ? `rgba(${205 + rng() * 35},${180 + rng() * 30},${145 + rng() * 28},${0.16 + rng() * 0.35})`
      : tone > 0.25 ? `rgba(${96 + rng() * 45},${77 + rng() * 36},${56 + rng() * 24},${0.25 + rng() * 0.35})`
      : `rgba(${52 + rng() * 30},${42 + rng() * 22},${32 + rng() * 18},${0.3 + rng() * 0.32})`;
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * (0.55 + rng() * 0.45), rng() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  // faint cracks
  ctx.lineCap = 'round';
  for (let i = 0; i < 26; i++) {
    let x = rng() * size, y = rng() * size;
    ctx.strokeStyle = `rgba(50,35,22,${0.12 + rng() * 0.14})`;
    ctx.lineWidth = 1 + rng() * 2;
    ctx.beginPath(); ctx.moveTo(x, y);
    for (let k = 0; k < 5; k++) { x += (rng() - 0.5) * 90; y += (rng() - 0.5) * 90; ctx.lineTo(x, y); }
    ctx.stroke();
  }
  return c;
}

function makeCliffCanvas() {
  const w = 1024, h = 512;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  const rng = mulberry32(4401);
  ctx.fillStyle = '#8f6c4e';
  ctx.fillRect(0, 0, w, h);
  // horizontal sedimentary bands
  let y = 0;
  while (y < h) {
    const bh = 10 + rng() * 36;
    const t = rng();
    const col = t > 0.6 ? `rgb(${150 + rng() * 40},${116 + rng() * 30},${82 + rng() * 25})`
      : t > 0.3 ? `rgb(${108 + rng() * 35},${82 + rng() * 26},${58 + rng() * 20})`
      : `rgb(${72 + rng() * 28},${52 + rng() * 22},${38 + rng() * 16})`;
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(0, y);
    for (let x = 0; x <= w; x += 48) ctx.lineTo(x, y + (rng() - 0.5) * 10);
    ctx.lineTo(w, y + bh + 8);
    ctx.lineTo(0, y + bh + 8);
    ctx.closePath();
    ctx.fill();
    y += bh * 0.72;
  }
  // vertical fractures, light + shadow edges
  for (let i = 0; i < 120; i++) {
    let x = rng() * w, y2 = rng() * h * 0.5, len = 40 + rng() * 200;
    ctx.strokeStyle = rng() > 0.5 ? `rgba(35,24,16,${0.18 + rng() * 0.3})` : `rgba(235,210,176,${0.08 + rng() * 0.18})`;
    ctx.lineWidth = 1 + rng() * 3.2;
    ctx.beginPath(); ctx.moveTo(x, y2);
    for (let k = 0; k < 4; k++) { x += (rng() - 0.5) * 26; y2 += len / 4; ctx.lineTo(x, y2); }
    ctx.stroke();
  }
  // grain speckle
  for (let i = 0; i < 7000; i++) {
    const v = rng();
    ctx.fillStyle = v > 0.5 ? `rgba(255,234,200,${0.04 + rng() * 0.1})` : `rgba(30,20,12,${0.06 + rng() * 0.12})`;
    ctx.fillRect(rng() * w, rng() * h, 1 + rng() * 2.2, 1 + rng() * 2.2);
  }
  // top lip shadow gradient
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, 'rgba(12,8,5,0.25)');
  g.addColorStop(0.16, 'rgba(12,8,5,0)');
  g.addColorStop(0.86, 'rgba(12,8,5,0)');
  g.addColorStop(1, 'rgba(12,8,5,0.48)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  return c;
}

function makeConcreteCanvas() {
  const w = 1024, h = 512;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  const rng = mulberry32(8812);
  ctx.fillStyle = '#b3b0a6';
  ctx.fillRect(0, 0, w, h);
  // large soft stains
  for (let i = 0; i < 80; i++) {
    const x = rng() * w, y = rng() * h, r = 20 + rng() * 90;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, rng() > 0.45 ? `rgba(76,72,64,${0.05 + rng() * 0.12})` : `rgba(236,232,222,${0.06 + rng() * 0.1})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // vertical water streaks
  for (let i = 0; i < 36; i++) {
    const x = rng() * w, y = rng() * h * 0.3, l = 50 + rng() * 260;
    const g = ctx.createLinearGradient(0, y, 0, y + l);
    g.addColorStop(0, `rgba(58,54,47,${0.12 + rng() * 0.16})`);
    g.addColorStop(1, 'rgba(58,54,47,0)');
    ctx.fillStyle = g; ctx.fillRect(x, y, 2 + rng() * 9, l);
  }
  // pores
  for (let i = 0; i < 4200; i++) {
    ctx.fillStyle = `rgba(${40 + rng() * 40},${38 + rng() * 36},${34 + rng() * 30},${0.08 + rng() * 0.22})`;
    const r = 0.5 + rng() * 1.8;
    ctx.beginPath(); ctx.arc(rng() * w, rng() * h, r, 0, Math.PI * 2); ctx.fill();
  }
  // formwork joints: 3 columns, 2 rows
  ctx.strokeStyle = 'rgba(44,40,34,0.42)';
  ctx.lineWidth = 4;
  for (const x of [w / 3, (2 * w) / 3]) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
  ctx.beginPath(); ctx.moveTo(0, h * 0.52); ctx.lineTo(w, h * 0.52); ctx.stroke();
  // highlight on seams
  ctx.strokeStyle = 'rgba(255,250,238,0.22)';
  ctx.lineWidth = 1.5;
  for (const x of [w / 3, (2 * w) / 3]) { ctx.beginPath(); ctx.moveTo(x + 3, 0); ctx.lineTo(x + 3, h); ctx.stroke(); }
  // tie holes
  for (const gx of [0, w / 3, (2 * w) / 3, w]) {
    for (const gy of [h * 0.12, h * 0.3, h * 0.66, h * 0.86]) {
      const x = gx + (gx === 0 ? 24 : gx === w ? -24 : 26);
      ctx.fillStyle = 'rgba(43,39,33,0.65)';
      ctx.beginPath(); ctx.arc(x, gy, 6.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(226,219,202,0.28)';
      ctx.beginPath(); ctx.arc(x - 2, gy - 2, 2.4, 0, Math.PI * 2); ctx.fill();
    }
  }
  // bottom grime
  const g = ctx.createLinearGradient(0, h * 0.68, 0, h);
  g.addColorStop(0, 'rgba(42,36,28,0)');
  g.addColorStop(1, 'rgba(42,36,28,0.32)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  return c;
}

function makeHazardCanvas() {
  const c = makeCanvas(256, 64);
  const ctx = c.getContext('2d');
  hazard(ctx, 0, 0, 256, 64, 20, '#f2bf2a', '#13171c');
  return c;
}

function makeTireCanvas() {
  const w = 512, h = 128;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  const rng = mulberry32(551);
  ctx.fillStyle = '#15171a';
  ctx.fillRect(0, 0, w, h);
  // circumferential grooves
  ctx.fillStyle = '#07090b';
  for (const y of [24, 52, 82, 108]) ctx.fillRect(0, y, w, 5);
  // tread blocks
  for (let x = 0; x < w; x += 22) {
    ctx.fillStyle = `rgba(0,0,0,${0.28 + rng() * 0.2})`;
    ctx.fillRect(x + ((Math.floor(x / 22) % 2) * 10), 0, 4, 24);
    ctx.fillRect(x + 8, 26, 4, 26);
    ctx.fillRect(x + ((Math.floor(x / 22) % 2) * 8), 57, 4, 25);
    ctx.fillRect(x + 12, 87, 4, 21);
    ctx.fillStyle = `rgba(94,98,100,${0.08 + rng() * 0.1})`;
    ctx.fillRect(x + 6, 10, 12, 10);
    ctx.fillRect(x + 5, 63, 12, 14);
  }
  // sidewall roughness at v edges
  ctx.fillStyle = 'rgba(255,255,255,0.035)';
  for (let i = 0; i < 240; i++) ctx.fillRect(rng() * w, rng() * 10, 2 + rng() * 8, 1.5);
  return c;
}

/* ------------------------------------------------------------------ */
/*  SIGNS / TEXT / PLATES                                              */
/* ------------------------------------------------------------------ */
function makeSignCanvas({ title, sub = '', accent = '#ff5a1f', bg = '#10151b', fg = '#f5f2e9', arrow = '', w = 1024, h = 256, stripe = true }) {
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = 'rgba(255,255,255,0.24)';
  ctx.lineWidth = Math.max(4, h * 0.018);
  ctx.strokeRect(8, 8, w - 16, h - 16);
  if (stripe) {
    ctx.fillStyle = accent;
    ctx.fillRect(8, 8, w * 0.018 + 8, h - 16);
    ctx.save();
    ctx.translate(w - 90, h / 2);
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = i === 0 ? accent : 'rgba(255,255,255,0.22)';
      ctx.beginPath();
      ctx.moveTo(-18 + i * 24, -h * 0.25);
      ctx.lineTo(0 + i * 24, 0);
      ctx.lineTo(-18 + i * 24, h * 0.25);
      ctx.lineTo(-8 + i * 24, h * 0.25);
      ctx.lineTo(10 + i * 24, 0);
      ctx.lineTo(-8 + i * 24, -h * 0.25);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }
  const offX = arrow === 'left' ? 130 : 50;
  const hasSub = !!sub;
  const titleY = hasSub ? h * 0.42 : h * 0.51;
  if (arrow && arrow !== 'left') {
    // right side chevrons already drawn; arrow='none'
  }
  chip(ctx, title, offX, titleY, hasSub ? h * 0.42 : h * 0.5, fg, 900, false, 'left');
  if (hasSub) chip(ctx, sub, offX + 3, h * 0.78, h * 0.13, accent, 700, false, 'left', '"JetBrains Mono", monospace');
  return c;
}

function makePlateCanvas(text, bg = '#f1efe6', fg = '#15181c') {
  const c = makeCanvas(384, 192);
  const ctx = c.getContext('2d');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 384, 192);
  ctx.strokeStyle = '#1a1e23';
  ctx.lineWidth = 10;
  rr(ctx, 9, 9, 366, 174, 14); ctx.stroke();
  ctx.fillStyle = '#ff5a1f';
  ctx.fillRect(22, 24, 30, 144);
  chip(ctx, 'CRUMPLE LAB', 208, 42, 22, '#333a40', 700, false, 'center', '"JetBrains Mono", monospace');
  chip(ctx, text, 208, 120, 92, fg, 800);
  return c;
}

function makeCrackCanvas(seed) {
  const S = 256;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  const rng = mulberry32(seed);
  ctx.clearRect(0, 0, S, S);
  ctx.lineCap = 'round';
  const originX = S * (0.36 + rng() * 0.28), originY = S * (0.36 + rng() * 0.28);
  const branches = [];
  function grow(x, y, ang, width, depth, len) {
    let px = x, py = y;
    const steps = 4 + ((rng() * 4) | 0);
    ctx.beginPath();
    ctx.moveTo(px, py);
    for (let i = 0; i < steps; i++) {
      ang += (rng() - 0.5) * 0.65;
      const l = (len / steps) * (0.7 + rng() * 0.8);
      px += Math.cos(ang) * l; py += Math.sin(ang) * l;
      ctx.lineTo(px, py);
      if (depth > 0 && rng() < 0.55) branches.push([px, py, ang + (rng() > 0.5 ? 1 : -1) * (0.45 + rng() * 0.7), width * 0.58, depth - 1, len * 0.62]);
    }
    ctx.strokeStyle = `rgba(235,248,255,${0.55 + rng() * 0.35})`;
    ctx.lineWidth = width;
    ctx.stroke();
    // tiny bright highlight
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = Math.max(0.5, width * 0.35);
    ctx.stroke();
  }
  const rays = 13 + ((rng() * 5) | 0);
  for (let i = 0; i < rays; i++) {
    const ang = (i / rays) * Math.PI * 2 + rng() * 0.35;
    branches.push([originX, originY, ang, 1.9 + rng() * 1.3, 2, 66 + rng() * 70]);
  }
  let guard = 0;
  while (branches.length && guard++ < 240) {
    const [x, y, ang, w, d, l] = branches.shift();
    grow(x, y, ang, w, d, l);
  }
  // crushed glass star at impact
  for (let i = 0; i < 18; i++) {
    const a = rng() * Math.PI * 2, r = rng() * 14;
    ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(originX + Math.cos(a) * r, originY + Math.sin(a) * r);
    ctx.lineTo(originX + Math.cos(a + 0.5) * (r + 6), originY + Math.sin(a + 0.5) * (r + 6)); ctx.stroke();
  }
  return c;
}

function makeGlowCanvas(size = 64, inner = 'rgba(255,255,255,1)', outer = 'rgba(255,140,50,0)') {
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, inner);
  g.addColorStop(0.25, 'rgba(255,220,150,0.9)');
  g.addColorStop(0.55, 'rgba(255,130,40,0.35)');
  g.addColorStop(1, outer);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return c;
}

function makeSmokeCanvas() {
  const S = 128;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  const rng = mulberry32(971);
  for (let i = 0; i < 22; i++) {
    const x = S / 2 + (rng() - 0.5) * S * 0.42, y = S / 2 + (rng() - 0.5) * S * 0.42, r = S * (0.13 + rng() * 0.2);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const light = 185 + rng() * 55;
    g.addColorStop(0, `rgba(${light},${light - 6},${light - 16},${0.12 + rng() * 0.09})`);
    g.addColorStop(1, 'rgba(200,190,175,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  }
  return c;
}

function makeFlakeCanvas() {
  const c = makeCanvas(64, 64);
  const ctx = c.getContext('2d');
  const rng = mulberry32(31);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, 64, 64);
  for (let i = 0; i < 1400; i++) {
    const v = 205 + ((rng() * 50) | 0);
    ctx.fillStyle = `rgba(${v},${v},${v},${0.35 + rng() * 0.5})`;
    ctx.fillRect(rng() * 64, rng() * 64, 1, 1);
  }
  return c;
}

/* ------------------------------------------------------------------ */
/*  PUBLIC                                                             */
/* ------------------------------------------------------------------ */
export async function createTextures(renderer) {
  try {
    await Promise.all([
      document.fonts.load('800 48px "Barlow Condensed"'),
      document.fonts.load('900 48px "Barlow Condensed"'),
      document.fonts.load('700 20px "JetBrains Mono"'),
    ]);
    await document.fonts.ready;
  } catch (e) { /* fonts fall back gracefully */ }

  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const mobile = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) || Math.min(innerWidth, innerHeight) < 600;
  const padCanvas = makePadCanvas(mobile ? 1536 : 2048, mobile);
  const pad = canvasTexture(padCanvas, { aniso: Math.min(8, aniso) });
  const gravel = canvasTexture(makeGravelCanvas(512, ['#b5946e', '#a88762', '#bd9d78'], 21, 1700), { aniso, wrap: true, repeat: [34, 34] });
  const basin = canvasTexture(makeGravelCanvas(512, ['#a48666', '#987a5c', '#ad8f70'], 44, 1500), { aniso, wrap: true, repeat: [38, 38] });
  const cliff = canvasTexture(makeCliffCanvas(), { aniso, wrap: true, repeat: [24, 1] });
  const concrete = canvasTexture(makeConcreteCanvas(), { aniso, wrap: true });
  concrete.wrapS = THREE.RepeatWrapping; concrete.wrapT = THREE.RepeatWrapping;
  const hazardTex = canvasTexture(makeHazardCanvas(), { aniso, wrap: true });
  const tire = canvasTexture(makeTireCanvas(), { aniso, wrap: true });
  const crack = [makeCrackCanvas(101), makeCrackCanvas(202), makeCrackCanvas(303)].map((cv) => canvasTexture(cv, { aniso: 4 }));
  const spark = canvasTexture(makeGlowCanvas(64), { aniso: 2 });
  const smoke = canvasTexture(makeSmokeCanvas(), { aniso: 2 });
  const flake = canvasTexture(makeFlakeCanvas(), { aniso: 4, wrap: true, repeat: [5, 5], srgb: false });

  const signMats = new Map();
  const sign = (opts) => {
    const key = JSON.stringify(opts);
    if (signMats.has(key)) return signMats.get(key);
    const tex = canvasTexture(makeSignCanvas(opts), { aniso });
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.58, metalness: 0.04, emissive: 0x111111, emissiveMap: tex, emissiveIntensity: 0.25 });
    signMats.set(key, mat);
    return mat;
  };

  const plateTex = canvasTexture(makePlateCanvas('CRMPL 90'), { aniso });
  const plateTex00 = canvasTexture(makePlateCanvas('CRMPL 00'), { aniso });

  return {
    mobile, pad, padCanvas, gravel, basin, cliff, concrete, hazardTex, tire, crack, spark, smoke, flake,
    sign, plateTex, plateTex00,
    crackCanvases: [],
    makeSignTexture: (opts) => canvasTexture(makeSignCanvas(opts), { aniso }),
    plate: (text) => canvasTexture(makePlateCanvas(text), { aniso }),
  };
}
