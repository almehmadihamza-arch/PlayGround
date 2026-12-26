import * as THREE from 'three';
import { canvasTexture, mulberry32, TAU, clamp, lerp } from '../utils.js';

/* ───────────────────────────── tileable ground textures ───────────────────────────── */

export function asphaltTexture({ base = '#3c424a', seed = 1, size = 512 } = {}) {
  const rng = mulberry32(seed * 131 + 7);
  return canvasTexture(size, size, (ctx, w, h) => {
    ctx.fillStyle = base; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 9000; i++) {
      const g = 130 + Math.floor(rng() * 90);
      ctx.fillStyle = `rgba(${g},${g},${g},${0.03 + rng() * 0.07})`;
      const s = 1 + rng() * 2.6;
      ctx.fillRect(rng() * w, rng() * h, s, s);
    }
    // patch repairs / tar seams
    ctx.strokeStyle = 'rgba(14,16,20,0.35)'; ctx.lineWidth = 2.5;
    for (let i = 0; i < 5; i++) {
      let x = rng() * w, y = rng() * h;
      ctx.beginPath(); ctx.moveTo(x, y);
      for (let k = 0; k < 5; k++) { x += (rng() - 0.5) * 90; y += (rng() - 0.5) * 90; ctx.lineTo(x, y); }
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(20,22,26,0.13)';
    for (let i = 0; i < 6; i++) ctx.fillRect(rng() * w, rng() * h, 40 + rng() * 90, 26 + rng() * 60);
  }, { wrap: true });
}

/** 32m × 32m concrete test-pad tile with 4m grid scoring. */
export function gridPadTexture() {
  const rng = mulberry32(991);
  return canvasTexture(1024, 1024, (ctx, w, h) => {
    ctx.fillStyle = '#aeb7bc'; ctx.fillRect(0, 0, w, h);
    // concrete mottling
    for (let i = 0; i < 5200; i++) {
      const g = 120 + Math.floor(rng() * 110);
      ctx.fillStyle = `rgba(${g},${g + 2},${g + 4},${0.04 + rng() * 0.06})`;
      const s = 2 + rng() * 7;
      ctx.fillRect(rng() * w, rng() * h, s, s);
    }
    // slab tone variation (8 slabs per side = 4m each)
    const cell = w / 8;
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      if (rng() > 0.45) {
        ctx.fillStyle = rng() > 0.5 ? 'rgba(255,255,255,0.055)' : 'rgba(40,48,54,0.055)';
        ctx.fillRect(x * cell, y * cell, cell, cell);
      }
      // stains / skid arcs in a few cells
      if (rng() < 0.22) {
        ctx.strokeStyle = 'rgba(24,26,30,0.16)'; ctx.lineWidth = 5 + rng() * 8;
        ctx.beginPath(); ctx.arc(x * cell + cell * rng(), y * cell + cell * rng(), 30 + rng() * 80, rng() * 6, rng() * 3 + 1); ctx.stroke();
      }
    }
    // expansion joints every 4m
    ctx.strokeStyle = 'rgba(52,60,66,0.55)'; ctx.lineWidth = 3;
    for (let i = 0; i <= 8; i++) {
      ctx.beginPath(); ctx.moveTo(i * cell, 0); ctx.lineTo(i * cell, h); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, i * cell); ctx.lineTo(w, i * cell); ctx.stroke();
    }
    // fine 2m survey lines
    ctx.strokeStyle = 'rgba(255,255,255,0.28)'; ctx.lineWidth = 1.5;
    for (let i = 0; i <= 16; i++) {
      const p = i * (w / 16);
      ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, h); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(w, p); ctx.stroke();
    }
    // safety yellow corner ticks at slab intersections
    ctx.strokeStyle = 'rgba(255,196,20,0.85)'; ctx.lineWidth = 5;
    for (let i = 0; i <= 8; i++) for (let k = 0; k <= 8; k++) {
      const cx = i * cell, cy = k * cell, L = 14;
      ctx.beginPath();
      ctx.moveTo(cx - L, cy); ctx.lineTo(cx + L, cy);
      ctx.moveTo(cx, cy - L); ctx.lineTo(cx, cy + L);
      ctx.stroke();
    }
  }, { wrap: true, anisotropy: 8 });
}

export function sandTexture({ seed = 3, base = '#c87b47', dark = '#a25a32', light = '#e6a56d', size = 512 } = {}) {
  const rng = mulberry32(seed * 733 + 3);
  return canvasTexture(size, size, (ctx, w, h) => {
    ctx.fillStyle = base; ctx.fillRect(0, 0, w, h);
    // wind ripples
    for (let i = 0; i < 90; i++) {
      ctx.strokeStyle = rng() > 0.5 ? 'rgba(255,220,180,0.08)' : 'rgba(80,35,15,0.08)';
      ctx.lineWidth = 2 + rng() * 5;
      const y = rng() * h, amp = 4 + rng() * 12, len = 80 + rng() * 180, x0 = rng() * w;
      ctx.beginPath();
      for (let x = 0; x <= len; x += 12) {
        const yy = y + Math.sin(x * 0.045 + i) * amp;
        x === 0 ? ctx.moveTo(x0 + x, yy) : ctx.lineTo(x0 + x, yy);
      }
      ctx.stroke();
    }
    for (let i = 0; i < 3800; i++) {
      ctx.fillStyle = rng() > 0.5 ? dark : light;
      ctx.globalAlpha = 0.05 + rng() * 0.12;
      const s = 1 + rng() * 4;
      ctx.fillRect(rng() * w, rng() * h, s, s);
    }
    ctx.globalAlpha = 1;
    // scattered pebbles
    for (let i = 0; i < 220; i++) {
      ctx.fillStyle = rng() > 0.5 ? 'rgba(90,45,25,0.4)' : 'rgba(245,205,165,0.4)';
      ctx.beginPath(); ctx.arc(rng() * w, rng() * h, 0.8 + rng() * 2.4, 0, TAU); ctx.fill();
    }
  }, { wrap: true, anisotropy: 8 });
}

export function grassTexture(seed = 5) {
  const rng = mulberry32(seed * 419 + 1);
  return canvasTexture(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#6fa84f'; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 3400; i++) {
      ctx.fillStyle = rng() > 0.5 ? 'rgba(160,210,110,0.25)' : 'rgba(40,80,30,0.25)';
      ctx.fillRect(rng() * w, rng() * h, 2, 2 + rng() * 4);
    }
    for (let i = 0; i < 240; i++) {
      ctx.fillStyle = rng() > 0.85 ? 'rgba(255,244,190,0.5)' : 'rgba(255,255,255,0.16)';
      ctx.beginPath(); ctx.arc(rng() * w, rng() * h, 1 + rng() * 1.6, 0, TAU); ctx.fill();
    }
  }, { wrap: true });
}

/* ───────────────────────────── road markings & ribbons ───────────────────────────── */

/**
 * Road texture: u across the road width, v along a 12m tile.
 * options.lanes = number of lanes total (2 or 4).
 */
export function roadTexture({ width = 14, lanes = 2, seed = 2, asphalt = '#3f454d', center = 'double-yellow' } = {}) {
  const W = 512, H = 512;
  const rng = mulberry32(seed * 311 + 5);
  return canvasTexture(W, H, (ctx) => {
    ctx.fillStyle = asphalt; ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < 3600; i++) {
      const g = 120 + Math.floor(rng() * 90);
      ctx.fillStyle = `rgba(${g},${g},${g},${0.025 + rng() * 0.06})`;
      ctx.fillRect(rng() * W, rng() * H, 1 + rng() * 3, 1 + rng() * 3);
    }
    // subtle wheel-track darkening
    const pxPerM = W / width;
    if (lanes >= 2) {
      const laneW = width / lanes;
      for (let l = 0; l < lanes; l++) {
        const cx = (l + 0.5) * laneW * pxPerM;
        for (const off of [-0.26, 0.26]) {
          const g = ctx.createLinearGradient(cx + off * laneW * pxPerM - 24, 0, cx + off * laneW * pxPerM + 24, 0);
          g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.5, 'rgba(0,0,0,0.16)'); g.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = g; ctx.fillRect(cx + off * laneW * pxPerM - 24, 0, 48, H);
        }
      }
    }
    // white edge lines
    ctx.fillStyle = 'rgba(238,240,236,0.9)';
    const edge = 0.38 * pxPerM;
    ctx.fillRect(edge, 0, Math.max(5, 0.16 * pxPerM), H);
    ctx.fillRect(W - edge - Math.max(5, 0.16 * pxPerM), 0, Math.max(5, 0.16 * pxPerM), H);
    // lane separators
    ctx.fillStyle = 'rgba(240,242,238,0.88)';
    for (let l = 1; l < lanes; l++) {
      const x = l * (W / lanes);
      // 12m tile: 3m dash, 3.5m gap, 2.5m dash, 3m gap
      const seg = (a, b) => ctx.fillRect(x - 3, a * H, 6, (b - a) * H);
      seg(0.05, 0.29); seg(0.54, 0.75);
    }
    // centre lines
    if (center === 'double-yellow') {
      ctx.fillStyle = 'rgba(255,198,40,0.95)';
      const lw = Math.max(5, 0.14 * pxPerM), gap = Math.max(4, 0.14 * pxPerM);
      ctx.fillRect(W / 2 - gap - lw, 0, lw, H);
      ctx.fillRect(W / 2 + gap, 0, lw, H);
    } else if (center === 'dash-yellow') {
      ctx.fillStyle = 'rgba(255,198,40,0.95)';
      const lw = Math.max(6, 0.18 * pxPerM);
      ctx.fillRect(W / 2 - lw / 2, 0.04 * H, lw, 0.36 * H);
      ctx.fillRect(W / 2 - lw / 2, 0.54 * H, lw, 0.36 * H);
    }
    // gentle wear over markings
    for (let i = 0; i < 420; i++) {
      ctx.fillStyle = `rgba(40,44,50,${0.05 + rng() * 0.12})`;
      ctx.fillRect(rng() * W, rng() * H, 1 + rng() * 5, 1 + rng() * 9);
    }
  }, { wrap: true, anisotropy: 8 });
}

/** Build a flat ribbon mesh following a plan-view curve (XZ). */
export function buildRoadRibbon(curve, width, material, { samples = 140, tileLen = 12, y = 0.03 } = {}) {
  const positions = [], uvs = [], indices = [];
  const len = curve.getLength();
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    const p = curve.getPointAt(t);
    const tan = curve.getTangentAt(t);
    const rx = tan.z, rz = -tan.x;
    positions.push(p.x - rx * width / 2, y, p.z - rz * width / 2);
    positions.push(p.x + rx * width / 2, y, p.z + rz * width / 2);
    const v = (t * len) / tileLen;
    uvs.push(0, v, 1, v);
    if (i < samples) {
      const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
      indices.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, material);
  mesh.receiveShadow = true;
  mesh.renderOrder = 0;
  return mesh;
}

/** Simple straight road strip from A to B. */
export function buildStraightRoad(x1, z1, x2, z2, width, material, tileLen = 12) {
  const dx = x2 - x1, dz = z2 - z1;
  const len = Math.hypot(dx, dz);
  const tx = dx / len, tz = dz / len;
  const rx = tz, rz = -tx;
  const y = 0.03;
  const positions = [
    x1 - rx * width / 2, y, z1 - rz * width / 2,
    x1 + rx * width / 2, y, z1 + rz * width / 2,
    x2 - rx * width / 2, y, z2 - rz * width / 2,
    x2 + rx * width / 2, y, z2 + rz * width / 2,
  ];
  const vEnd = len / tileLen;
  const uvs = [0, 0, 1, 0, 0, vEnd, 1, vEnd];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex([0, 2, 1, 1, 2, 3]);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, material);
  mesh.receiveShadow = true;
  return mesh;
}

/* ───────────────────────────── facade / storefront textures ───────────────────────────── */

const FACADE_STYLES = {
  glass: { wall: '#26445c', glassA: '#3f88b8', glassB: '#0f2a42', frame: '#b9c7d2', mw: 3.0, mh: 3.2, roof: '#5d6a74', metal: 0.35, rough: 0.32 },
  brick: { wall: '#9a5743', glassA: '#26435a', glassB: '#0c1a28', frame: '#e8e0cd', mw: 3.2, mh: 3.15, roof: '#5b5550', metal: 0.02, rough: 0.82 },
  office: { wall: '#d6cab4', glassA: '#3c7ba0', glassB: '#132c40', frame: '#4e5860', mw: 3.6, mh: 3.3, roof: '#8a8478', metal: 0.05, rough: 0.75 },
  modern: { wall: '#5f6a72', glassA: '#3a7fa4', glassB: '#0c1f2e', frame: '#1c242b', mw: 3.0, mh: 3.4, roof: '#3d464e', metal: 0.15, rough: 0.62 },
  tan: { wall: '#c9a071', glassA: '#2e556d', glassB: '#0d1e2c', frame: '#f2ead8', mw: 3.1, mh: 3.2, roof: '#7d6650', metal: 0.02, rough: 0.86 },
};

export function makeFacadeStyle(name, seed = 1) {
  const s = FACADE_STYLES[name] || FACADE_STYLES.brick;
  const rng = mulberry32(seed * 271 + name.length * 13);
  const S = 192;
  const map = canvasTexture(S, S, (ctx, w, h) => {
    ctx.fillStyle = s.wall; ctx.fillRect(0, 0, w, h);
    // wall grain
    for (let i = 0; i < 900; i++) {
      ctx.fillStyle = rng() > 0.5 ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.06)';
      ctx.fillRect(rng() * w, rng() * h, 2 + rng() * 5, 2 + rng() * 5);
    }
    if (name === 'brick') {
      ctx.strokeStyle = 'rgba(50,22,14,0.25)'; ctx.lineWidth = 1.5;
      for (let y = 0; y < h; y += 10) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
      for (let y = 0; y < h; y += 10) for (let x = (y / 10) % 2 ? 0 : 12; x < w; x += 24) { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + 10); ctx.stroke(); }
    }
    if (name === 'office') {
      // spandrel band at the bottom of each floor
      ctx.fillStyle = 'rgba(60,52,42,0.35)'; ctx.fillRect(0, h * 0.86, w, h * 0.14);
      ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.fillRect(0, h * 0.84, w, h * 0.025);
    }
    // window
    const wx = w * 0.14, ww = w * 0.72, wy = h * 0.12, wh = name === 'office' ? h * 0.64 : h * 0.68;
    // sill shadow + frame
    ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fillRect(wx - 6, wy - 4, ww + 12, wh + 14);
    ctx.fillStyle = s.frame; ctx.fillRect(wx - 4, wy - 4, ww + 8, wh + 10);
    const g = ctx.createLinearGradient(wx, wy, wx + ww, wy + wh);
    g.addColorStop(0, s.glassA); g.addColorStop(0.55, s.glassB); g.addColorStop(1, s.glassA);
    ctx.fillStyle = g; ctx.fillRect(wx, wy, ww, wh);
    // diagonal sky reflection
    ctx.save(); ctx.beginPath(); ctx.rect(wx, wy, ww, wh); ctx.clip();
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.beginPath(); ctx.moveTo(wx - 10, wy + wh * 0.62); ctx.lineTo(wx + ww * 0.55, wy - 10); ctx.lineTo(wx + ww * 0.88, wy - 10); ctx.lineTo(wx - 10, wy + wh * 1.05); ctx.closePath(); ctx.fill();
    // window mullions
    ctx.fillStyle = s.frame;
    ctx.fillRect(wx + ww / 2 - 3, wy, 6, wh);
    if (name === 'brick' || name === 'tan') ctx.fillRect(wx, wy + wh * 0.48 - 3, ww, 6);
    // interior hints
    ctx.fillStyle = 'rgba(255,228,160,0.16)';
    for (let i = 0; i < 4; i++) if (rng() < 0.55) ctx.fillRect(wx + rng() * ww * 0.8, wy + wh * 0.55 + rng() * wh * 0.3, 10 + rng() * 16, 8 + rng() * 12);
    ctx.restore();
    // ledge under window
    ctx.fillStyle = 'rgba(255,255,255,0.24)'; ctx.fillRect(wx - 10, wy + wh + 8, ww + 20, 5);
  }, { wrap: true, anisotropy: 4 });
  return {
    name, map, roof: s.roof, mw: s.mw, mh: s.mh,
    material: new THREE.MeshStandardMaterial({ map, roughness: s.rough, metalness: s.metal, envMapIntensity: 0.55 }),
    roofMaterial: new THREE.MeshStandardMaterial({ color: s.roof, roughness: 0.9, metalness: 0.02 }),
  };
}

export function makeStorefrontStyle(variant = 0) {
  const schemes = [
    { wall: '#3a3f46', sign: '#e0b42a', awning: '#b53a2e' },
    { wall: '#4a423a', sign: '#2f95c9', awning: '#2f6f4a' },
    { wall: '#3d4550', sign: '#e2662b', awning: '#27364a' },
  ];
  const s = schemes[variant % schemes.length];
  const rng = mulberry32(400 + variant * 53);
  const S = 256, H = 160;
  const map = canvasTexture(S, H, (ctx, w, h) => {
    ctx.fillStyle = s.wall; ctx.fillRect(0, 0, w, h);
    // fascia sign band
    ctx.fillStyle = '#1b2026'; ctx.fillRect(0, 0, w, h * 0.24);
    ctx.fillStyle = s.sign; ctx.fillRect(10, 7, w - 20, h * 0.14);
    ctx.fillStyle = '#10151a';
    ctx.font = '900 22px "Arial Narrow", Arial, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(['CAFE', 'AUTO PARTS', 'MARKET'][variant % 3], w / 2, h * 0.115);
    // awning strip
    ctx.fillStyle = s.awning; ctx.fillRect(0, h * 0.24, w, h * 0.07);
    ctx.fillStyle = 'rgba(255,255,255,0.25)';
    for (let x = 0; x < w; x += 26) ctx.fillRect(x, h * 0.24, 12, h * 0.07);
    // shop windows / door
    const glassH = h * 0.52;
    ctx.fillStyle = '#12181f'; ctx.fillRect(0, h * 0.31, w, glassH + 6);
    for (let i = 0; i < 3; i++) {
      const gx = 12 + i * (w - 24) / 3 + 5, gw = (w - 24) / 3 - 10;
      if (i === 1) {
        // glass door
        ctx.fillStyle = '#25445a'; ctx.fillRect(gx, h * 0.33, gw, h * 0.6);
        ctx.fillStyle = '#d6dde2'; ctx.fillRect(gx + gw - 12, h * 0.58, 4, 22);
      } else {
        const g = ctx.createLinearGradient(gx, h * 0.33, gx + gw, h * 0.83);
        g.addColorStop(0, '#3f7fa2'); g.addColorStop(0.5, '#193547'); g.addColorStop(1, '#2f6484');
        ctx.fillStyle = g; ctx.fillRect(gx, h * 0.33, gw, h * 0.52);
        ctx.fillStyle = 'rgba(255,235,180,0.35)';
        ctx.fillRect(gx + gw * 0.16, h * 0.5, gw * 0.2, h * 0.12);
        ctx.fillRect(gx + gw * 0.55, h * 0.46, gw * 0.22, h * 0.16);
      }
    }
    // base plinth
    ctx.fillStyle = '#2a2e33'; ctx.fillRect(0, h * 0.9, w, h * 0.1);
    for (let i = 0; i < 80; i++) { ctx.fillStyle = `rgba(255,255,255,${0.02 + rng() * 0.04})`; ctx.fillRect(rng() * w, rng() * h, 2 + rng() * 4, 2 + rng() * 4); }
  }, { wrap: true, anisotropy: 4 });
  return {
    map, mw: 7, mh: 4.2,
    material: new THREE.MeshStandardMaterial({ map, roughness: 0.55, metalness: 0.12, envMapIntensity: 0.5 }),
    roofMaterial: new THREE.MeshStandardMaterial({ color: 0x30353b, roughness: 0.9 }),
  };
}

/** BoxGeometry with UVs scaled so facade modules tile at real-world size. */
export function tiledBoxGeometry(w, h, d, moduleW, moduleH) {
  const geo = new THREE.BoxGeometry(w, h, d);
  const uv = geo.attributes.uv, nor = geo.attributes.normal;
  const ru = Math.max(1, Math.round(w / moduleW));
  const rv = Math.max(1, Math.round(h / moduleH));
  const rd = Math.max(1, Math.round(d / moduleW));
  for (let i = 0; i < uv.count; i++) {
    const nx = Math.abs(nor.getX(i)), ny = Math.abs(nor.getY(i));
    let u = uv.getX(i), v = uv.getY(i);
    if (ny > 0.5) { uv.setXY(i, u, v); continue; }
    if (nx > 0.5) uv.setXY(i, u * rd, v * rv);
    else uv.setXY(i, u * ru, v * rv);
  }
  uv.needsUpdate = true;
  return geo;
}

/* ───────────────────────────── desert rock builders ───────────────────────────── */

export function buildMesa({ radius = 7, height = 16, seed = 1, colorA = 0xb4502c, colorB = 0xdd8a52, topColor = 0xc97448 } = {}) {
  const rng = mulberry32(seed * 997 + 13);
  const seg = 15;
  const profile = [
    [1.58, 0.0], [1.42, 0.09], [1.12, 0.2], [1.0, 0.28], [0.97, 0.46],
    [0.9, 0.5], [0.88, 0.72], [0.8, 0.76], [0.76, 0.93], [0.68, 0.97],
    [0.5, 0.99], [0.24, 1.0], [0.002, 1.0],
  ];
  const pts = profile.map(([rf, hf]) => new THREE.Vector2(radius * rf, height * hf));
  const geo = new THREE.LatheGeometry(pts, seg);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 4);
  const cA = new THREE.Color(colorA), cB = new THREE.Color(colorB), cT = new THREE.Color(topColor), tmp = new THREE.Color();
  const levelJit = profile.map(() => 0.9 + rng() * 0.22);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const ang = Math.atan2(z, x);
    const r = Math.hypot(x, z);
    const lvl = Math.round((y / height) * (profile.length - 1));
    const jf = 1 + 0.13 * Math.sin(ang * 3 + seed) + 0.08 * Math.sin(ang * 5 - seed * 1.7 + y * 0.35) + (levelJit[lvl] - 1);
    if (r > 0.01) { pos.setX(i, Math.cos(ang) * r * jf); pos.setZ(i, Math.sin(ang) * r * jf); }
    // horizontal strata banding
    const t = clamp(y / height, 0, 1);
    const band = 0.5 + 0.5 * Math.sin(y * 0.9 + Math.sin(ang * 2 + seed) * 0.7);
    tmp.copy(cA).lerp(cB, band * 0.75 + t * 0.15);
    if (t > 0.94) tmp.lerp(cT, 0.6);
    const shade = 0.86 + 0.14 * Math.sin(ang * 2.3 + seed * 3);
    colors[i * 4] = tmp.r * shade; colors[i * 4 + 1] = tmp.g * shade; colors[i * 4 + 2] = tmp.b * shade; colors[i * 4 + 3] = 1;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 4));
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, metalness: 0.0, flatShading: true, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true; mesh.receiveShadow = true;
  return mesh;
}

export function boulderGeometry(seed = 1, radius = 1) {
  const rng = mulberry32(seed * 131 + 9);
  const geo = new THREE.IcosahedronGeometry(radius, 1);
  const pos = geo.attributes.position;
  const seen = new Map();
  for (let i = 0; i < pos.count; i++) {
    const k = `${pos.getX(i).toFixed(2)},${pos.getY(i).toFixed(2)},${pos.getZ(i).toFixed(2)}`;
    if (!seen.has(k)) seen.set(k, 0.78 + rng() * 0.44);
    const f = seen.get(k);
    pos.setXYZ(i, pos.getX(i) * f, pos.getY(i) * f * 0.8, pos.getZ(i) * f);
  }
  geo.computeVertexNormals();
  return geo;
}

/* ───────────────────────────── instancing helper ───────────────────────────── */

export function makeInstanced(geo, mat, items, { cast = true, receive = true, colors = false } = {}) {
  if (!items.length) return null;
  const mesh = new THREE.InstancedMesh(geo, mat, items.length);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    dummy.position.set(it.x, it.y, it.z);
    dummy.rotation.set(it.rx || 0, it.ry || 0, it.rz || 0);
    const s = it.s ?? 1;
    dummy.scale.set(it.sx ?? s, it.sy ?? s, it.sz ?? s);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    if (colors) mesh.setColorAt(i, it.color || new THREE.Color(1, 1, 1));
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (colors && mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.castShadow = cast; mesh.receiveShadow = receive;
  mesh.frustumCulled = false;
  return mesh;
}

/**
 * Dense closed loop following a rounded rectangle, used by city traffic.
 * reverse=false: bottom edge east, right edge north, top west, left south.
 * reverse=true : left edge north, top east, right south, bottom west.
 */
export function roundedRectRoute(x0, z0, x1, z1, r, reverse = false, spacing = 2.5) {
  const raw = [];
  const seg = (ax, az, bx, bz) => {
    const len = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(len / 0.8));
    for (let i = 0; i < n; i++) raw.push({ x: lerp(ax, bx, i / n), z: lerp(az, bz, i / n) });
  };
  const arc = (cx, cz, a0, a1) => {
    const n = Math.max(3, Math.round(Math.abs(a1 - a0) * r / 0.8));
    for (let i = 0; i < n; i++) {
      const a = lerp(a0, a1, i / n);
      raw.push({ x: cx + Math.cos(a) * r, z: cz + Math.sin(a) * r });
    }
  };
  if (!reverse) {
    seg(x0 + r, z0, x1 - r, z0); arc(x1 - r, z0 + r, -Math.PI / 2, 0);
    seg(x1, z0 + r, x1, z1 - r); arc(x1 - r, z1 - r, 0, Math.PI / 2);
    seg(x1 - r, z1, x0 + r, z1); arc(x0 + r, z1 - r, Math.PI / 2, Math.PI);
    seg(x0, z1 - r, x0, z0 + r); arc(x0 + r, z0 + r, Math.PI, 1.5 * Math.PI);
  } else {
    seg(x0, z0 + r, x0, z1 - r); arc(x0 + r, z1 - r, Math.PI, Math.PI / 2);
    seg(x0 + r, z1, x1 - r, z1); arc(x1 - r, z1 - r, Math.PI / 2, 0);
    seg(x1, z1 - r, x1, z0 + r); arc(x1 - r, z0 + r, 0, -Math.PI / 2);
    seg(x1 - r, z0, x0 + r, z0); arc(x0 + r, z0 + r, 1.5 * Math.PI, Math.PI);
  }
  // resample by arc length
  const cum = [0];
  for (let i = 0; i < raw.length; i++) {
    const a = raw[i], b = raw[(i + 1) % raw.length];
    cum.push(cum[i] + Math.hypot(b.x - a.x, b.z - a.z));
  }
  const total = cum[cum.length - 1];
  const count = Math.max(8, Math.round(total / spacing));
  const out = [];
  let j = 0;
  for (let i = 0; i < count; i++) {
    const d = (i / count) * total;
    while (j < raw.length - 1 && cum[j + 1] < d) j++;
    const a = raw[j], b = raw[(j + 1) % raw.length];
    const t = (d - cum[j]) / Math.max(1e-6, cum[j + 1] - cum[j]);
    out.push({ x: lerp(a.x, b.x, t), z: lerp(a.z, b.z, t) });
  }
  return out;
}
