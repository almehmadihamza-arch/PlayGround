import * as THREE from 'three';
import { clamp, lerp, TAU, mulberry32, roundedBoxGeometry } from '../utils.js';
import {
  hazardStripeTexture, addBox, obb, circle, makeRamp, rampHeight, buildRampMesh,
  addGroundDecal, buildBillboard,
} from './common.js';
import {
  sandTexture, roadTexture, buildRoadRibbon, buildMesa, boulderGeometry, makeInstanced, asphaltTexture,
} from './kit.js';

export function buildCanyonMap(opts = {}) {
  const group = new THREE.Group();
  group.name = 'RedCanyonHighway';
  const colliders = [];
  const ramps = [];
  const rng = mulberry32(20241);

  const theme = {
    id: 'canyon',
    skyTop: '#1d6fe0', skyMid: '#7fb8ee', horizon: '#ffd6a4', below: '#b86a41',
    fog: '#efc094', fogNear: 85, fogFar: 390,
    sunColor: 0xffe0b2, sunIntensity: 3.05, sunDir: [-0.5, 0.64, 0.36],
    hemiSky: 0xbcdcff, hemiGround: 0xb06a44, hemiIntensity: 0.72, ambient: 0.2,
    exposure: 1.04, sunShadow: 1.1,
  };

  /* ── highway spline ── */
  const ctrl = [
    [0, -92], [0, -56], [4, -14], [17, 30], [21, 72], [9, 108],
    [-15, 138], [-33, 172], [-26, 208], [0, 236], [28, 266], [44, 300],
  ];
  const curve = new THREE.CatmullRomCurve3(ctrl.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, 'catmullrom', 0.5);
  const curveLen = curve.getLength();
  const onCurve = (t, lateral = 0) => {
    const p = curve.getPointAt(clamp(t, 0, 1));
    const tan = curve.getTangentAt(clamp(t, 0, 1));
    const rx = tan.z, rz = -tan.x;
    return {
      x: p.x + rx * lateral, z: p.z + rz * lateral,
      tx: tan.x, tz: tan.z, rx, rz, yaw: Math.atan2(tan.x, tan.z),
    };
  };

  /* ── desert floor ── */
  {
    const tex = sandTexture({ seed: 7, base: '#c67a48', dark: '#9d5732', light: '#e5a46c' });
    tex.repeat.set(64, 64);
    tex.anisotropy = 8;
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.97, metalness: 0, envMapIntensity: 0.25 });
    const g = new THREE.Mesh(new THREE.PlaneGeometry(960, 960), mat);
    g.rotation.x = -Math.PI / 2; g.position.set(10, -0.01, 110); g.receiveShadow = true;
    group.add(g);
  }

  /* ── road + shoulders ── */
  const ROAD_W = 12.6;
  {
    const shoulderMat = new THREE.MeshStandardMaterial({ map: asphaltTexture({ base: '#9b6038', seed: 12 }), roughness: 0.98 });
    shoulderMat.map.repeat.set(2, 90);
    group.add(buildRoadRibbon(curve, ROAD_W + 5.4, shoulderMat, { samples: 200, tileLen: 9, y: 0.015 }));
    const rtex = roadTexture({ width: ROAD_W, lanes: 2, center: 'dash-yellow', asphalt: '#41474e', seed: 17 });
    rtex.anisotropy = 8;
    const rmat = new THREE.MeshStandardMaterial({ map: rtex, roughness: 0.84, metalness: 0.04, envMapIntensity: 0.3 });
    group.add(buildRoadRibbon(curve, ROAD_W, rmat, { samples: 240, tileLen: 12, y: 0.035 }));
  }

  /* ── launch ramps ── */
  const rampDefs = [
    { t: 0.155, L: 9.6, W: 5.0, H: 2.05 },
    { t: 0.385, L: 10.2, W: 5.2, H: 2.25 },
    { t: 0.60, L: 9.8, W: 5.0, H: 2.1 },
  ];
  const rampTs = [];
  for (const rd of rampDefs) {
    const q = onCurve(rd.t);
    const r = makeRamp(q.x, q.z, q.yaw, rd.L, rd.W, rd.H);
    ramps.push(r); rampTs.push(rd.t);
    buildRampMesh(group, r);
  }

  /* ── canyon mesas lining the road ── */
  const rockA = 0xab4a28, rockB = 0xdc8850, cap = 0xc47044;
  const steps = 24;
  for (let i = 0; i <= steps; i++) {
    const t = 0.035 + (i / steps) * 0.95;
    const q0 = onCurve(t);
    for (const side of [-1, 1]) {
      if (rng() < 0.07 && i > 3 && i < steps - 2) continue;
      const r = 4.6 + rng() * 3.0;
      const h = 8 + rng() * 14;
      const offset = ROAD_W / 2 + r * 1.58 + 4.2 + rng() * 8.5;
      const back = (rng() - 0.5) * 8;
      const x = q0.x + q0.rx * side * offset + q0.tx * back;
      const z = q0.z + q0.rz * side * offset + q0.tz * back;
      const mesa = buildMesa({
        radius: r, height: h, seed: i * 17 + (side > 0 ? 5 : 11) + 3,
        colorA: rockA, colorB: rockB, topColor: cap,
      });
      mesa.position.set(x, 0, z);
      mesa.rotation.y = rng() * TAU;
      const sc = 0.92 + rng() * 0.32;
      mesa.scale.set(sc, 1, sc);
      group.add(mesa);
      colliders.push(circle(x, z, r * 1.16, 'wall', { hardness: 0.95, h }));

      // second tier butte behind for depth
      if (rng() < 0.62) {
        const r2 = 5.5 + rng() * 5;
        const h2 = h + 5 + rng() * 11;
        const off2 = offset + r * 1.5 + r2 * 1.4 + rng() * 8;
        const x2 = q0.x + q0.rx * side * off2 + q0.tx * (rng() - 0.5) * 14;
        const z2 = q0.z + q0.rz * side * off2 + q0.tz * (rng() - 0.5) * 14;
        const m2 = buildMesa({ radius: r2, height: h2, seed: i * 29 + (side > 0 ? 2 : 8) + 51, colorA: 0xa24425, colorB: 0xd57d49, topColor: 0xbe6a3f });
        m2.position.set(x2, 0, z2); m2.rotation.y = rng() * TAU;
        group.add(m2);
        colliders.push(circle(x2, z2, r2 * 1.12, 'wall', { hardness: 0.95, h: h2 }));
      }
    }
  }

  /* ── distant backdrop buttes (visual only) ── */
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * TAU + 0.2;
    const dist = 235 + (i % 3) * 34;
    const cx = 10 + Math.cos(a) * dist, cz = 105 + Math.sin(a) * dist;
    const r = 20 + (i % 4) * 7, h = 30 + ((i * 7) % 5) * 9;
    const m = buildMesa({ radius: r, height: h, seed: 500 + i, colorA: 0x9c4a30, colorB: 0xd58b5c, topColor: 0xc27a52 });
    m.position.set(cx, 0, cz);
    m.castShadow = false; m.receiveShadow = false;
    group.add(m);
  }

  /* ── rock arch spanning the highway ── */
  {
    const q = onCurve(0.84);
    const arch = new THREE.Group();
    arch.position.set(q.x, 0, q.z); arch.rotation.y = q.yaw;
    const pillarX = ROAD_W / 2 + 4.0 * 1.58 + 1.7;
    for (const side of [-1, 1]) {
      const p = buildMesa({ radius: 4.0, height: 13.5, seed: 700 + side, colorA: 0xa84828, colorB: 0xd98550, topColor: 0xbe6a3f });
      p.position.set(side * pillarX, 0, 0);
      arch.add(p);
      colliders.push(circle(q.x + q.rx * side * pillarX, q.z + q.rz * side * pillarX, 4.75, 'wall', { hardness: 0.95, h: 13.5 }));
    }
    const lintelMat = new THREE.MeshStandardMaterial({ color: 0xb85a34, roughness: 0.96, metalness: 0, flatShading: true });
    const lintelGeo = new THREE.DodecahedronGeometry(1, 1);
    const lp = lintelGeo.attributes.position;
    for (let i = 0; i < lp.count; i++) {
      const k = 1 + 0.08 * Math.sin(i * 2.3);
      lp.setXYZ(i, lp.getX(i) * k, lp.getY(i) * k, lp.getZ(i) * k);
    }
    lintelGeo.computeVertexNormals();
    const lintel = new THREE.Mesh(lintelGeo, lintelMat);
    lintel.position.set(0, 12.6, 0); lintel.scale.set(pillarX + 4.4, 3.4, 4.6);
    lintel.castShadow = true; lintel.receiveShadow = true;
    arch.add(lintel);
    const cap2 = new THREE.Mesh(lintelGeo, lintelMat);
    cap2.position.set(-pillarX * 0.25, 14.9, 0.4); cap2.scale.set(7, 2.4, 3.6); cap2.rotation.y = 0.6;
    arch.add(cap2);
    group.add(arch);
  }

  /* ── guardrails (instanced posts & beams, with colliders) ── */
  {
    const posts = [], beams = [];
    const railStep = 0.0085;
    for (let t = 0.065; t < 0.955; t += railStep) {
      // scenic pull-off gaps
      if ((t > 0.275 && t < 0.315) || (t > 0.49 && t < 0.52) || (t > 0.70 && t < 0.735)) continue;
      const q = onCurve(t);
      for (const side of [-1, 1]) {
        const off = side * (ROAD_W / 2 + 0.95);
        const x = q.x + q.rx * off, z = q.z + q.rz * off;
        posts.push({ x, y: 0.42, z, ry: q.yaw, sy: 0.84 });
        beams.push({ x, y: 0.7, z, ry: q.yaw });
        colliders.push(obb(x, z, 0.2, railStep * curveLen * 0.56, q.yaw, 'wall', { hardness: 0.82, h: 0.95, rail: true }));
      }
    }
    const postMat = new THREE.MeshStandardMaterial({ color: 0x6e767e, roughness: 0.55, metalness: 0.65, envMapIntensity: 0.8 });
    group.add(makeInstanced(new THREE.BoxGeometry(0.13, 1, 0.13), postMat, posts));
    const beamTex = canvasTextureStripes();
    const beamMat = new THREE.MeshStandardMaterial({ map: beamTex, roughness: 0.48, metalness: 0.62, envMapIntensity: 0.85 });
    group.add(makeInstanced(new THREE.BoxGeometry(0.1, 0.32, railStep * curveLen * 1.08), beamMat, beams));
  }

  /* ── boulders & cacti & brush ── */
  {
    const rockMat = new THREE.MeshStandardMaterial({ color: 0xb35a34, roughness: 0.95, flatShading: true });
    const boulders = [];
    const bCols = [];
    for (let i = 0; i < 46; i++) {
      const t = 0.05 + rng() * 0.92;
      const q = onCurve(t);
      const side = rng() > 0.5 ? 1 : -1;
      const off = side * (ROAD_W / 2 + 2.6 + rng() * 9);
      const s = 0.45 + rng() * 1.5;
      const x = q.x + q.rx * off + q.tx * (rng() - 0.5) * 6;
      const z = q.z + q.rz * off + q.tz * (rng() - 0.5) * 6;
      const item = {
        x, y: s * 0.35, z, sx: s * (0.9 + rng() * 0.5), sy: s * (0.7 + rng() * 0.5), sz: s * (0.9 + rng() * 0.5), ry: rng() * TAU,
        color: new THREE.Color().setHSL(0.045 + rng() * 0.02, 0.5, 0.44 + rng() * 0.14),
      };
      boulders.push(item);
      if (s > 1.05) colliders.push(circle(x, z, s * 0.82, 'wall', { hardness: 0.95, h: item.y + item.sy * 0.9 }));
    }
    group.add(makeInstanced(boulderGeometry(31, 1), rockMat, boulders, { colors: true }));
    // tint boulders
    // (setColorAt applied below via color variation on material only if instanceColor exists)
  }
  {
    const cactusMat = new THREE.MeshStandardMaterial({ color: 0x4e8a4c, roughness: 0.86, flatShading: true });
    const items = [];
    for (let i = 0; i < 30; i++) {
      const t = 0.04 + rng() * 0.93;
      const q = onCurve(t);
      const side = rng() > 0.5 ? 1 : -1;
      const off = side * (ROAD_W / 2 + 3.4 + rng() * 14);
      const x = q.x + q.rx * off + q.tx * (rng() - 0.5) * 8;
      const z = q.z + q.rz * off + q.tz * (rng() - 0.5) * 8;
      const h = 2.2 + rng() * 2.2;
      items.push({ x, y: h / 2, z, sx: 0.2, sy: h, sz: 0.2 });
      const arms = 1 + Math.floor(rng() * 2);
      for (let a = 0; a < arms; a++) {
        const sd = rng() > 0.5 ? 1 : -1;
        const ay = h * (0.4 + rng() * 0.25);
        const al = 0.75 + rng() * 0.65;
        const reach = 0.52;
        items.push({ x: x + sd * 0.09, y: ay, z, rz: Math.PI / 2, sx: 0.12, sy: reach, sz: 0.12 });
        items.push({ x: x + sd * (reach * 0.5 + 0.1), y: ay + al / 2 - 0.05, z, sx: 0.125, sy: al, sz: 0.125 });
      }
    }
    group.add(makeInstanced(new THREE.CylinderGeometry(1, 1, 1, 7), cactusMat, items));
  }
  {
    const brushMat = new THREE.MeshStandardMaterial({ color: 0x93894f, roughness: 0.95, flatShading: true });
    const items = [];
    for (let i = 0; i < 70; i++) {
      const t = rng();
      const q = onCurve(t);
      const side = rng() > 0.5 ? 1 : -1;
      const off = side * (ROAD_W / 2 + 1.8 + rng() * 16);
      const s = 0.3 + rng() * 0.55;
      items.push({ x: q.x + q.rx * off, y: s * 0.35, z: q.z + q.rz * off, sx: s * 1.3, sy: s * 0.7, sz: s * 1.3, ry: rng() * TAU });
    }
    group.add(makeInstanced(new THREE.DodecahedronGeometry(1, 0), brushMat, items, { cast: false }));
  }

  /* ── road-end rock barricades ── */
  {
    const blockMat = new THREE.MeshStandardMaterial({ color: 0xa54c2c, roughness: 0.95, flatShading: true });
    for (const [t, dir] of [[0.006, 1], [0.996, -1]]) {
      const q = onCurve(t);
      const g = new THREE.Group(); g.position.set(q.x, 0, q.z); g.rotation.y = q.yaw;
      for (let k = -2; k <= 2; k++) {
        const b = new THREE.Mesh(new THREE.BoxGeometry(3.1, 2.4 + (k % 2) * 0.6, 1.7), blockMat);
        b.position.set(k * 3.15, 1.2, 0); b.rotation.y = k * 0.12; b.castShadow = true; g.add(b);
      }
      group.add(g);
      colliders.push(obb(q.x, q.z, 8.2, 1.25, q.yaw, 'wall', { hardness: 0.98, h: 2.9 }));
      // hazard board above
      buildBillboard(group, dir > 0 ? 'ROAD CLOSED' : 'DEAD END', 'RED CANYON HIGHWAY', 5.0, 1.5, q.x + q.rx * 7.2, 3.4, q.z + q.rz * 7.2, q.yaw + (dir > 0 ? 0 : Math.PI), { bg: '#4a160c', color: '#fff', subColor: '#ffd327', borderColor: '#ffd327', posts: true });
    }
  }

  /* ── signage & decals ── */
  const spawnQ = onCurve(0.045);
  {
    const q = onCurve(0.085, ROAD_W / 2 + 5.2);
    buildBillboard(group, 'RED CANYON HIGHWAY', 'SCENIC ROUTE · LAUNCH RAMPS AHEAD', 7.8, 2.3, q.x, 5.4, q.z, q.yaw + Math.PI, { bg: '#1d3040', color: '#ffffff', subColor: '#ffd327', borderColor: '#ffd327' });
    const q2 = onCurve(0.27, -(ROAD_W / 2 + 5.4));
    buildBillboard(group, 'CANYON CURVES', 'REDUCE SPEED · 88 KM/H', 5.2, 1.7, q2.x, 4.2, q2.z, q2.yaw + Math.PI, { bg: '#f2e9d8', color: '#1a1a1a', subColor: '#b3261e', borderColor: '#1a1a1a' });
    const q3 = onCurve(0.47, ROAD_W / 2 + 5.2);
    buildBillboard(group, 'JUMP ZONE', 'BIG AIR · SOFT LANDING', 5.0, 1.6, q3.x, 4.0, q3.z, q3.yaw + Math.PI, { bg: '#3a1c0c', color: '#ffffff', subColor: '#ffd327', borderColor: '#ffb020' });
    buildBillboard(group, 'GRIDMAP', 'REST AREA · 2 KM', 4.6, 1.4, onCurve(0.72, -(ROAD_W / 2 + 5.4)).x, 3.8, onCurve(0.72, -(ROAD_W / 2 + 5.4)).z, onCurve(0.72).yaw + Math.PI, { bg: '#12603a', color: '#ffffff', subColor: '#c8f7d6', borderColor: '#ffffff' });
    for (const rd of rampDefs) {
      const q4 = onCurve(rd.t - 0.035);
      addGroundDecal(group, 'JUMP', 4.2, 0.95, q4.x, q4.z, q4.yaw + Math.PI, { color: '#fff2d0', opacity: 0.85, size: 92 });
    }
    addGroundDecal(group, 'RED CANYON HWY', 11, 2.4, spawnQ.x, spawnQ.z, spawnQ.yaw + Math.PI, { color: '#f6e2bd', opacity: 0.8, size: 88 });
  }

  function groundHeight(x, z) {
    let h = 0;
    for (let i = 0; i < ramps.length; i++) {
      const rh = rampHeight(ramps[i], x, z);
      if (rh > h) h = rh;
    }
    return h;
  }

  return {
    id: 'canyon', name: 'Red Canyon Highway', theme, group,
    spawn: { x: spawnQ.x, z: spawnQ.z, yaw: spawnQ.yaw },
    colliders, ramps, crushers: [], bounds: null,
    groundHeight, update() {}, aiRoutes: [], curve,
    dispose() { disposeGroup(group); },
  };
}

function canvasTextureStripes() {
  const tex = hazardStripeTexture('#c9d2d8', '#7f8a93');
  tex.repeat.set(6, 1);
  return tex;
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
