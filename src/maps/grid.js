import * as THREE from 'three';
import { clamp, lerp, smoothstep, mulberry32, canvasTexture, roundedBoxGeometry } from '../utils.js';
import {
  concreteTexture, hazardStripeTexture, addBox, obb, circle, makeRamp, rampHeight,
  buildRampMesh, addGroundDecal, buildBillboard,
} from './common.js';
import { gridPadTexture, makeInstanced } from './kit.js';

export function buildGridMap(opts = {}) {
  const low = !!opts.lowDetail;
  const group = new THREE.Group();
  group.name = 'GridmapV2';
  const colliders = [];
  const ramps = [];
  const crushers = [];

  const theme = {
    id: 'grid',
    skyTop: '#2379ea', skyMid: '#8ecbff', horizon: '#e8f6ff', below: '#a4b1b4',
    fog: '#cfe9f8', fogNear: 78, fogFar: 270,
    sunColor: 0xfff3dc, sunIntensity: 2.7, sunDir: [0.42, 0.8, 0.42],
    hemiSky: 0xc4e6ff, hemiGround: 0x8f9799, hemiIntensity: 0.72, ambient: 0.22,
    exposure: 1.02, sunShadow: 1,
  };

  /* ── ground ── */
  {
    const tex = gridPadTexture();
    tex.repeat.set(280 / 32, 280 / 32);
    tex.anisotropy = 8;
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.93, metalness: 0.02, envMapIntensity: 0.35 });
    const g = new THREE.Mesh(new THREE.PlaneGeometry(280, 280), mat);
    g.rotation.x = -Math.PI / 2;
    g.receiveShadow = true;
    group.add(g);
  }

  /* ── materials ── */
  const concA = new THREE.MeshStandardMaterial({ map: concreteTexture(11, '#a4acb1'), roughness: 0.92, metalness: 0.02 });
  const concB = new THREE.MeshStandardMaterial({ map: concreteTexture(23, '#8d959b'), roughness: 0.93, metalness: 0.02 });
  const concDark = new THREE.MeshStandardMaterial({ map: concreteTexture(31, '#5f686f'), roughness: 0.9, metalness: 0.05 });
  const steel = new THREE.MeshStandardMaterial({ color: 0x39424b, roughness: 0.48, metalness: 0.72, envMapIntensity: 0.8 });
  const steelLight = new THREE.MeshStandardMaterial({ color: 0x9aa6b0, roughness: 0.4, metalness: 0.8, envMapIntensity: 0.9 });
  const stripeTex = hazardStripeTexture();
  stripeTex.repeat.set(4, 1);
  const hazardMat = new THREE.MeshStandardMaterial({ map: stripeTex, roughness: 0.62, metalness: 0.1 });
  const stripeTex2 = hazardStripeTexture();
  stripeTex2.repeat.set(2, 1);
  const yellowMat = new THREE.MeshStandardMaterial({ color: 0xffc61a, roughness: 0.55, metalness: 0.1 });
  const blackMat = new THREE.MeshStandardMaterial({ color: 0x161a1e, roughness: 0.7, metalness: 0.2 });
  const redMat = new THREE.MeshStandardMaterial({ color: 0xd9352b, roughness: 0.5, metalness: 0.15 });
  const containerBlue = new THREE.MeshStandardMaterial({ map: containerTexture('#1f5f8f', 101), roughness: 0.62, metalness: 0.28 });
  const containerOrange = new THREE.MeshStandardMaterial({ map: containerTexture('#d1601f', 102), roughness: 0.62, metalness: 0.28 });
  const containerGreen = new THREE.MeshStandardMaterial({ map: containerTexture('#2f7a5a', 103), roughness: 0.62, metalness: 0.28 });

  /* ── perimeter walls ── */
  const W = 44;
  const wallH = 3.6, wallT = 1.2;
  const wallDefs = [
    { x: -(W + wallT / 2), z: 0, hx: wallT / 2, hz: W, sx: wallT, sz: W * 2 },
    { x: W + wallT / 2, z: 0, hx: wallT / 2, hz: W, sx: wallT, sz: W * 2 },
    { x: 0, z: -(W + wallT / 2), hx: W, hz: wallT / 2, sx: W * 2, sz: wallT },
    { x: 0, z: W + wallT / 2, hx: W, hz: wallT / 2, sx: W * 2, sz: wallT },
  ];
  for (let i = 0; i < wallDefs.length; i++) {
    const d = wallDefs[i];
    const m = addBox(group, d.sx, wallH, d.sz, d.x, wallH / 2, d.z, i % 2 ? concB : concA);
    // dark top cap + hazard band
    addBox(group, d.sx + 0.14, 0.22, d.sz + 0.14, d.x, wallH + 0.08, d.z, concDark, { cast: false });
    const bandLen = i < 2 ? d.sz : d.sx;
    const band = addBox(group, i < 2 ? d.sx + 0.04 : d.sx * 0.98, 0.42, i < 2 ? d.sz * 0.98 : d.sz + 0.04,
      d.x, 1.1, d.z, hazardMat, { cast: false });
    colliders.push(obb(d.x, d.z, d.hx, d.hz, 0, 'wall', { hardness: 0.9, h: 3.9 }));
  }

  /* ── ramps ── */
  const rampDefs = [
    makeRamp(-9.5, 2, 0, 9.5, 4.6, 2.05),
    makeRamp(9.5, 2, 0, 9.5, 4.6, 2.05),
    makeRamp(24, 40, Math.PI, 10, 5.0, 2.2),
  ];
  for (const r of rampDefs) {
    ramps.push(r);
    buildRampMesh(group, r);
  }
  // ramp pylons / edge bollards
  for (const r of rampDefs) {
    const backZ = r.z + Math.cos(r.yaw) * r.halfLen;
    const backX = r.x + Math.sin(r.yaw) * r.halfLen;
    addBox(group, r.width + 0.5, r.height, 0.35, backX, r.height / 2, backZ, concDark);
  }

  /* ── concrete barrier row (z = 21) ── */
  const barrierGeo = roundedBoxGeometry(2.25, 1.05, 0.62, 0.14, 0.07);
  for (let i = -2; i <= 2; i++) {
    const x = i * 3.05;
    const m = new THREE.Mesh(barrierGeo, i % 2 ? concA : concB);
    m.position.set(x, 0.525, 21.5); m.castShadow = true; m.receiveShadow = true; group.add(m);
    // hazard reflector plate
    const p = addBox(group, 1.5, 0.26, 0.04, x, 0.7, 21.84, hazardMat, { cast: false });
    const p2 = addBox(group, 1.5, 0.26, 0.04, x, 0.7, 21.16, hazardMat, { cast: false });
    colliders.push(obb(x, 21.5, 1.125, 0.31, 0, 'barrier', { hardness: 0.92, h: 1.12 }));
  }

  /* ── crush wall of stacked blocks (z = 39) ── */
  {
    const bw = 2.35, bh = 1.15, bd = 1.0;
    const rows = 2;
    const cols = 7;
    for (let c = 0; c < cols; c++) {
      const x = (c - (cols - 1) / 2) * (bw + 0.09);
      for (let r = 0; r < rows; r++) {
        const y = r * (bh + 0.02) + bh / 2;
        const mat = (c * 3 + r) % 2 ? concA : concB;
        const m = addBox(group, bw, bh, bd, x, y, 39 + (r ? 0.08 : 0), mat);
        // crack / stripe detail on the front face
        if (r === 1) addBox(group, bw * 0.82, 0.2, 0.04, x, y - 0.05, 39.53 + 0.08, c % 2 ? yellowMat : concDark, { cast: false });
      }
      colliders.push(obb(x, 39.06, bw / 2 + 0.04, bd / 2, 0, 'wall', { hardness: 0.96, h: 2.42 }));
    }
    // hazard floor strip in front of the wall
    const strip = addBox(group, 18.2, 0.025, 0.7, 0, 0.02, 37.3, hazardMat, { cast: false, receive: true });
    const label = addGroundDecal(group, 'CRUSH WALL', 9, 1.7, 0, 35.4, 0, { color: '#16222c', opacity: 0.8, size: 92 });
  }

  /* ── steel poles ── */
  const poleDefs = [
    [-17.5, -1.5], [17.5, -1.5], [-20, 15], [20, 15], [-13, 33.5], [13, 33.5], [-32, 30], [32, 8],
  ];
  const poleTex = hazardStripeTexture();
  poleTex.repeat.set(1, 2);
  for (const [x, z] of poleDefs) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.3, 6.4, 14), steelLight);
    pole.position.set(x, 3.2, z); pole.castShadow = true; group.add(pole);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.56, 0.55, 14), steel);
    base.position.set(x, 0.275, z); base.castShadow = true; group.add(base);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.315, 0.315, 1.35, 14), new THREE.MeshStandardMaterial({ map: poleTex, roughness: 0.6 }));
    band.position.set(x, 1.25, z); band.castShadow = true; group.add(band);
    addBox(group, 0.85, 0.12, 0.85, x, 6.46, z, redMat);
    colliders.push(circle(x, z, 0.46, 'pole', { hardness: 1.1, h: 6.5 }));
  }

  /* ── shipping containers ── */
  const containers = [
    { x: -27, z: 13, yaw: 0.16, mat: containerBlue, stack: true, len: 8.2 },
    { x: 28, z: 11, yaw: -0.12, mat: containerOrange, stack: false, len: 8.2 },
    { x: -29, z: -22, yaw: 1.32, mat: containerGreen, stack: false, len: 6.6 },
  ];
  for (const c of containers) {
    const h = 2.65, w = 2.5;
    const m = addBox(group, w, h, c.len, c.x, h / 2, c.z, c.mat, { ry: c.yaw, rounded: 0.06 });
    // corner posts / ribs hint: dark frame bars
    for (const sx of [-1, 1]) addBox(group, 0.14, h + 0.04, c.len + 0.06, c.x + Math.cos(c.yaw) * sx * (w / 2), h / 2, c.z - Math.sin(c.yaw) * sx * (w / 2), steel, { ry: c.yaw });
    if (c.stack) {
      addBox(group, w, h, 6.4, c.x + 0.25, h + h / 2 + 0.02, c.z - 0.6, containerOrange, { ry: c.yaw + 0.08, rounded: 0.06 });
    }
    colliders.push(obb(c.x, c.z, w / 2 + 0.05, c.len / 2 + 0.05, c.yaw, 'wall', { hardness: 0.98, h: c.stack ? h * 2 + 0.05 : h }));
  }

  /* ── hydraulic press ── */
  {
    const cx = 30, cz = -24, px = 2.35, pz = 2.95;
    // hazard floor pad border
    addBox(group, px * 2 + 0.7, 0.05, 0.24, cx, 0.05, cz - pz, hazardMat, { cast: false });
    addBox(group, px * 2 + 0.7, 0.05, 0.24, cx, 0.05, cz + pz, hazardMat, { cast: false });
    addBox(group, 0.24, 0.05, pz * 2, cx - px - 0.35, 0.05, cz, hazardMat, { cast: false });
    addBox(group, 0.24, 0.05, pz * 2, cx + px + 0.35, 0.05, cz, hazardMat, { cast: false });
    // corner columns
    const posts = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
    for (const [sx, sz] of posts) {
      const pxw = cx + sx * (px + 0.32), pzw = cz + sz * (pz + 0.32);
      addBox(group, 0.42, 5.1, 0.42, pxw, 2.55, pzw, steel);
      colliders.push(circle(pxw, pzw, 0.34, 'pole', { hardness: 1.1, h: 5.3 }));
    }
    // roof beam
    addBox(group, px * 2 + 1.6, 0.5, pz * 2 + 1.6, cx, 5.2, cz, concDark);
    addBox(group, px * 2 + 1.7, 0.34, 0.34, cx, 5.05, cz - pz - 0.5, hazardMat, { cast: false });
    addBox(group, px * 2 + 1.7, 0.34, 0.34, cx, 5.05, cz + pz + 0.5, hazardMat, { cast: false });
    // moving plate
    const plate = new THREE.Group();
    const plateBody = addBox(plate, px * 2, 0.46, pz * 2, 0, 0.23, 0, steel);
    addBox(plate, px * 2 + 0.04, 0.16, 0.3, 0, 0.12, -pz + 0.15, hazardMat, { cast: false });
    addBox(plate, px * 2 + 0.04, 0.16, 0.3, 0, 0.12, pz - 0.15, hazardMat, { cast: false });
    for (const sx of [-1, 1]) addBox(plate, 0.34, 0.16, pz * 2, sx * (px - 0.17), 0.12, 0, hazardMat, { cast: false });
    // hydraulic rams
    for (const [sx, sz] of [[-1, -1], [1, 1]]) {
      const ram = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 1.6, 10), steelLight);
      ram.position.set(sx * (px - 0.5), 0.8, sz * (pz - 0.5)); plate.add(ram);
    }
    group.add(plate);
    const press = {
      x: cx, z: cz, hx: px, hz: pz, yaw: 0, plateY: 3.4, pressure: 0,
      floorY: 0, period: 7.4, offset: 2.1, plate,
    };
    crushers.push(press);
  }

  /* ── traffic cones ── */
  {
    const coneGeo = new THREE.ConeGeometry(0.2, 0.56, 10);
    const cones = [];
    for (let i = 0; i < 9; i++) {
      const z = -11 + i * 3.0;
      cones.push({ x: -2.9, y: 0.28, z });
      cones.push({ x: 2.9, y: 0.28, z });
    }
    for (let i = 0; i < 6; i++) {
      cones.push({ x: -3 + i * 1.2, y: 0.28, z: 19.2 });
      cones.push({ x: -3 + i * 1.2, y: 0.28, z: 23.8 });
    }
    const cm = makeInstanced(coneGeo, new THREE.MeshStandardMaterial({ color: 0xff5a1f, roughness: 0.55 }), cones);
    group.add(cm);
    const ringGeo = new THREE.CylinderGeometry(0.125, 0.15, 0.1, 10);
    group.add(makeInstanced(ringGeo, new THREE.MeshStandardMaterial({ color: 0xf2f4f4, roughness: 0.5 }), cones.map((c) => ({ ...c, y: 0.31 })), { cast: false }));
  }

  /* ── tall arena light masts ── */
  for (const [x, z] of [[-40, -40], [40, -40], [-40, 40], [40, 40]]) {
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.28, 11, 10), steel);
    mast.position.set(x, 5.5, z); mast.castShadow = true; group.add(mast);
    addBox(group, 2.2, 0.36, 1.0, x - Math.sign(x) * 0.7, 11.1, z, steel);
    addBox(group, 1.9, 0.14, 0.8, x - Math.sign(x) * 0.7, 10.88, z, new THREE.MeshStandardMaterial({ color: 0xfff6dc, emissive: 0xfff0c0, emissiveIntensity: 1.3 }), { cast: false });
  }

  /* ── signage & ground decals ── */
  addGroundDecal(group, 'GRIDMAP V2', 15, 3.6, 0, -8.5, Math.PI, { color: '#15232e', opacity: 0.82, size: 98 });
  addGroundDecal(group, 'CRASH TEST ZONE  ·  LAUNCH RAMPS  ·  PRESS', 20, 2.2, 0, -24, Math.PI, { color: '#1c2b36', opacity: 0.62, size: 60 });
  addGroundDecal(group, 'LAUNCH', 4.6, 1.0, -9.5, -4.8, Math.PI, { color: '#8f2b12', opacity: 0.8, size: 84 });
  addGroundDecal(group, 'LAUNCH', 4.6, 1.0, 9.5, -4.8, Math.PI, { color: '#8f2b12', opacity: 0.8, size: 84 });
  addGroundDecal(group, 'PRESS', 4, 0.9, 30, -19.2, Math.PI, { color: '#8f2b12', opacity: 0.85, size: 88 });
  buildBillboard(group, 'GRIDMAP V2', 'SOFT-BODY TEST FACILITY', 7.2, 2.15, -31, 7.4, -42.5, Math.PI, { bg: '#0e1c28', color: '#ffffff', subColor: '#ffd327', borderColor: '#ffd327' });
  buildBillboard(group, 'HYDRAULIC PRESS', 'KEEP CLEAR WHEN LOWERING', 5.6, 1.7, 37.5, 5.2, -24, -Math.PI / 2, { bg: '#3a140c', color: '#ffffff', subColor: '#ffd327', borderColor: '#ffb020' });
  // flags on corner posts
  for (const [x, z, col] of [[-38, -38, 0xffd327], [38, -38, 0xff5a3a], [-38, 38, 0x53c7ff], [38, 38, 0x6ee08a]]) {
    const fl = addBox(group, 1.6, 1.0, 0.05, x + 0.85, 9.2, z, new THREE.MeshStandardMaterial({ color: col, roughness: 0.7, side: THREE.DoubleSide }), { cast: false });
  }

  /* ── ground height & update ── */
  function groundHeight(x, z) {
    let h = 0;
    for (let i = 0; i < ramps.length; i++) {
      const rh = rampHeight(ramps[i], x, z);
      if (rh > h) h = rh;
    }
    return h;
  }

  function update(dt, time) {
    for (const c of crushers) {
      const t = (time + c.offset) % c.period;
      let p;
      if (t < 3.0) p = 0;
      else if (t < 4.3) p = smoothstep(3.0, 4.3, t);
      else if (t < 5.1) p = 1;
      else if (t < 6.6) p = 1 - smoothstep(5.1, 6.6, t);
      else p = 0;
      c.pressure = p;
      c.plateY = lerp(3.45, 0.72, p);
      c.plate.position.set(c.x, c.plateY, c.z);
    }
  }

  return {
    id: 'grid', name: 'Gridmap v2', theme, group,
    spawn: { x: 0, z: -17, yaw: 0 },
    colliders, ramps, crushers, bounds: { minX: -43.2, maxX: 43.2, minZ: -43.2, maxZ: 43.2 },
    groundHeight, update, aiRoutes: [],
    dispose() { disposeGroup(group); },
  };
}

function containerTexture(color, seed) {
  const rng = mulberry32(seed * 53 + 1);
  return canvasTexture(256, 256, (ctx, w, h) => {
    ctx.fillStyle = color; ctx.fillRect(0, 0, w, h);
    // corrugated vertical ribs
    for (let x = 0; x < w; x += 16) {
      const g = ctx.createLinearGradient(x, 0, x + 16, 0);
      g.addColorStop(0, 'rgba(0,0,0,0.24)'); g.addColorStop(0.45, 'rgba(255,255,255,0.16)'); g.addColorStop(1, 'rgba(0,0,0,0.26)');
      ctx.fillStyle = g; ctx.fillRect(x, 0, 16, h);
    }
    // top & bottom rails
    ctx.fillStyle = 'rgba(0,0,0,0.34)'; ctx.fillRect(0, 0, w, 16); ctx.fillRect(0, h - 18, w, 18);
    // grime + scratches
    for (let i = 0; i < 260; i++) {
      ctx.fillStyle = rng() > 0.5 ? 'rgba(0,0,0,0.16)' : 'rgba(255,255,255,0.1)';
      ctx.fillRect(rng() * w, rng() * h, 1 + rng() * 3, 2 + rng() * 16);
    }
    ctx.fillStyle = 'rgba(255,255,255,0.82)';
    ctx.font = '900 26px "Arial Narrow", Arial, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(['CRASH', 'LAB', 'CARGO'][seed % 3], w * 0.5, h * 0.5);
  }, { wrap: true });
}

function disposeGroup(group) {
  group.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    for (const m of mats) {
      for (const k in m) { const v = m[k]; if (v && v.isTexture) v.dispose(); }
      m.dispose();
    }
  });
  if (group.parent) group.parent.remove(group);
}
