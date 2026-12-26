import * as THREE from 'three';
import { clamp, lerp, TAU, mulberry32 } from '../utils.js';
import {
  concreteTexture, hazardStripeTexture, addBox, obb, circle, addGroundDecal, buildBillboard,
} from './common.js';
import {
  asphaltTexture, grassTexture, roadTexture, buildStraightRoad, makeFacadeStyle, makeStorefrontStyle,
  tiledBoxGeometry, makeInstanced, roundedRectRoute,
} from './kit.js';

export function buildCityMap(opts = {}) {
  const group = new THREE.Group();
  group.name = 'City';
  const colliders = [];
  const rng = mulberry32(90210);

  const theme = {
    id: 'city',
    skyTop: '#1f74e6', skyMid: '#86c7fd', horizon: '#e9f6ff', below: '#8c979d',
    fog: '#cfe6f7', fogNear: 82, fogFar: 310,
    sunColor: 0xfff1d8, sunIntensity: 2.6, sunDir: [0.42, 0.76, -0.36],
    hemiSky: 0xc4e6ff, hemiGround: 0x8c9498, hemiIntensity: 0.74, ambient: 0.22,
    exposure: 1.02, sunShadow: 1,
  };

  const X0 = -84, X1 = 84, Z0 = -96, Z1 = 96;
  const NS = [{ x: -56, hw: 5.5 }, { x: 0, hw: 7.5 }, { x: 56, hw: 5.5 }];
  const EW = [{ z: -72, hw: 5.5 }, { z: -24, hw: 5.5 }, { z: 24, hw: 5.5 }, { z: 72, hw: 5.5 }];

  /* ── asphalt base ── */
  {
    const tex = asphaltTexture({ base: '#3f454d', seed: 4 });
    tex.repeat.set(19, 24);
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.94, metalness: 0.02, envMapIntensity: 0.3 });
    const g = new THREE.Mesh(new THREE.PlaneGeometry(190, 230), mat);
    g.rotation.x = -Math.PI / 2; g.receiveShadow = true;
    group.add(g);
  }

  /* ── roads over intersections ── */
  {
    const mk = (tex, factor) => new THREE.MeshStandardMaterial({
      map: tex, roughness: 0.86, metalness: 0.04, envMapIntensity: 0.3,
      polygonOffset: true, polygonOffsetFactor: factor, polygonOffsetUnits: factor,
    });
    const texAve = roadTexture({ width: 15, lanes: 4, center: 'double-yellow', asphalt: '#3b4148', seed: 21 });
    const texSide = roadTexture({ width: 11, lanes: 2, center: 'double-yellow', asphalt: '#3d434b', seed: 22 });
    texAve.anisotropy = 8; texSide.anisotropy = 8;
    const matAve = mk(texAve, -2);
    const matNS = mk(texSide, -2);
    const matsEW = [mk(texSide.clone(), -3), mk(texSide.clone(), -3), mk(texSide.clone(), -3), mk(texSide.clone(), -3)];
    matsEW.forEach((m) => { m.map.wrapS = THREE.ClampToEdgeWrapping; m.map.wrapT = THREE.RepeatWrapping; m.map.needsUpdate = true; });
    for (const s of NS) {
      group.add(buildStraightRoad(s.x, -98, s.x, 98, s.hw * 2, s.x === 0 ? matAve : matNS, 12));
    }
    for (let i = 0; i < EW.length; i++) {
      group.add(buildStraightRoad(-86, EW[i].z, 86, EW[i].z, EW[i].hw * 2, matsEW[i], 12));
    }
  }

  /* ── lane markings (instanced flat quads) ── */
  {
    const white = [], yellow = [];
    const quad = (arr, x, z, w, l, yaw = 0) => arr.push({ x, z, w, l, yaw });
    const zBreaks = [[-95, -80.5], [-63.5, -32.5], [-15.5, 15.5], [32.5, 63.5], [80.5, 95]];
    const xBreaks = [[-83.5, -64], [-48, -8.5], [8.5, 48], [64, 83.5]];
    // centre double yellow — N-S streets
    for (const s of NS) {
      for (const [z0, z1] of zBreaks) {
        const len = z1 - z0, zc = (z0 + z1) / 2;
        quad(yellow, s.x - 0.2, zc, 0.14, len);
        quad(yellow, s.x + 0.2, zc, 0.14, len);
      }
    }
    // centre double yellow — E-W streets
    for (const s of EW) {
      for (const [x0, x1] of xBreaks) {
        const len = x1 - x0, xc = (x0 + x1) / 2;
        quad(yellow, xc, s.z - 0.2, 0.14, len, Math.PI / 2);
        quad(yellow, xc, s.z + 0.2, 0.14, len, Math.PI / 2);
      }
    }
    // avenue white dashed lane dividers at x = ±3.75
    for (const [z0, z1] of zBreaks) {
      for (const off of [-3.75, 3.75]) {
        for (let z = z0 + 2.0; z + 2.8 < z1; z += 6.2) {
          quad(white, off, z + 1.4, 0.14, 2.8);
        }
      }
      // white solid edge lines on side streets
      for (const s of [{ x: -56, hw: 5.5 }, { x: 56, hw: 5.5 }]) {
        quad(white, s.x - (s.hw - 0.35), (z0 + z1) / 2, 0.13, z1 - z0);
        quad(white, s.x + (s.hw - 0.35), (z0 + z1) / 2, 0.13, z1 - z0);
      }
    }
    for (const [x0, x1] of xBreaks) {
      for (const s of EW) {
        quad(white, (x0 + x1) / 2, s.z - (s.hw - 0.35), 0.13, x1 - x0, Math.PI / 2);
        quad(white, (x0 + x1) / 2, s.z + (s.hw - 0.35), 0.13, x1 - x0, Math.PI / 2);
      }
    }
    // intersections list
    const inter = [];
    for (const s of NS) for (const e of EW) inter.push({ x: s.x, z: e.z, nsHW: s.hw, ewHW: e.hw });
    // stop lines & zebra crossings
    for (const it of inter) {
      // stop lines on the avenue (x = 0) only, plus side streets
      const laneHW = it.nsHW / 2;
      quad(white, it.x + laneHW / 2, it.z - it.ewHW - 2.3, laneHW - 0.5, 0.42);
      quad(white, it.x - laneHW / 2, it.z + it.ewHW + 2.3, laneHW - 0.5, 0.42);
      // zebra across N-S road (north & south sides): bars long in Z, arrayed in X
      for (const sd of [-1, 1]) {
        const zc = it.z + sd * (it.ewHW + 2.0);
        for (let x = it.x - it.nsHW + 1.05; x <= it.x + it.nsHW - 0.9; x += 1.12) {
          quad(white, x, zc, 0.56, 2.9);
        }
      }
      // zebra across E-W road (east & west sides): bars long in X, arrayed in Z
      for (const sd of [-1, 1]) {
        const xc = it.x + sd * (it.nsHW + 2.0);
        for (let z = it.z - it.ewHW + 1.05; z <= it.z + it.ewHW - 0.9; z += 1.12) {
          quad(white, xc, z, 2.9, 0.56, Math.PI / 2);
        }
      }
    }
    const buildMarks = (arr, color) => {
      const mat = new THREE.MeshBasicMaterial({
        color, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6,
      });
      const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), mat, arr.length);
      const d = new THREE.Object3D();
      d.rotation.order = 'YXZ';
      for (let i = 0; i < arr.length; i++) {
        const q = arr[i];
        d.position.set(q.x, 0.042, q.z);
        d.rotation.y = q.yaw; d.rotation.x = -Math.PI / 2; d.rotation.z = 0;
        d.scale.set(q.w, q.l, 1);
        d.updateMatrix(); mesh.setMatrixAt(i, d.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
      mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.renderOrder = 1;
      group.add(mesh);
    };
    buildMarks(white, 0xe4e8e4);
    buildMarks(yellow, 0xf0bf2e);
  }

  /* ── sidewalk & park slabs ── */
  const innerBlocks = [];
  for (const bx of [[-50.5, -7.5], [7.5, 50.5]]) {
    for (const bz of [[-66.5, -29.5], [-18.5, 18.5], [29.5, 66.5]]) {
      innerBlocks.push({ x0: bx[0], x1: bx[1], z0: bz[0], z1: bz[1] });
    }
  }
  const sideStrips = [];
  for (const bx of [[-83.5, -61.5], [61.5, 83.5]]) {
    for (const bz of [[-66.5, -29.5], [-18.5, 18.5], [29.5, 66.5]]) {
      sideStrips.push({ x0: bx[0], x1: bx[1], z0: bz[0], z1: bz[1] });
    }
  }
  const parks = [];
  for (const bz of [[-94.5, -77.5], [77.5, 94.5]]) {
    for (const bx of [[-83.5, -61.5], [-50.5, -7.5], [7.5, 50.5], [61.5, 83.5]]) {
      parks.push({ x0: bx[0], x1: bx[1], z0: bz[0], z1: bz[1] });
    }
  }
  const concTex = concreteTexture(41, '#9aa1a5');
  concTex.repeat.set(1, 1);
  const walkTopMat = new THREE.MeshStandardMaterial({ map: concTex, roughness: 0.93, metalness: 0.02, envMapIntensity: 0.3 });
  const curbMat = new THREE.MeshStandardMaterial({ color: 0x848b90, roughness: 0.9 });

  function addSlab(b) {
    const w = b.x1 - b.x0, d = b.z1 - b.z0, x = (b.x0 + b.x1) / 2, z = (b.z0 + b.z1) / 2;
    const base = new THREE.Mesh(new THREE.BoxGeometry(w, 0.14, d), curbMat);
    base.position.set(x, 0.02, z); base.receiveShadow = true; group.add(base);
    const geo = new THREE.PlaneGeometry(w, d);
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w / 4.5, uv.getY(i) * d / 4.5);
    const top = new THREE.Mesh(geo, walkTopMat);
    top.rotation.x = -Math.PI / 2; top.position.set(x, 0.092, z); top.receiveShadow = true; group.add(top);
  }
  for (const b of innerBlocks) addSlab(b);
  for (const b of sideStrips) addSlab(b);

  // grass parks
  {
    const gtex = grassTexture(9); gtex.repeat.set(1, 1);
    const gmat = new THREE.MeshStandardMaterial({ map: gtex, roughness: 0.96 });
    for (const b of parks) {
      const w = b.x1 - b.x0, d = b.z1 - b.z0, x = (b.x0 + b.x1) / 2, z = (b.z0 + b.z1) / 2;
      const curb = new THREE.Mesh(new THREE.BoxGeometry(w, 0.14, d), curbMat);
      curb.position.set(x, 0.02, z); curb.receiveShadow = true; group.add(curb);
      const geo = new THREE.PlaneGeometry(w, d);
      const uv = geo.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w / 5, uv.getY(i) * d / 5);
      const g = new THREE.Mesh(geo, gmat);
      g.rotation.x = -Math.PI / 2; g.position.set(x, 0.095, z); g.receiveShadow = true; group.add(g);
    }
  }

  /* ── buildings ── */
  const styleNames = ['glass', 'brick', 'office', 'modern', 'tan'];
  const styles = {};
  styleNames.forEach((n, i) => { styles[n] = makeFacadeStyle(n, i * 7 + 3); });
  const storefronts = [makeStorefrontStyle(0), makeStorefrontStyle(1), makeStorefrontStyle(2)];
  const capMat = new THREE.MeshStandardMaterial({ color: 0x4c545b, roughness: 0.85, metalness: 0.05 });
  const roofGearMat = new THREE.MeshStandardMaterial({ color: 0x7d868d, roughness: 0.7, metalness: 0.35 });
  const BASE_Y = 0.094;
  // City-wide instanced batches keep the dense downtown scene to a handful of draw calls.
  const capItems = [], gearItems = [], tankItems = [];
  const roofItemsByStyle = new Map();

  function addBuilding(x, z, w, d, h, styleName, sfIdx, seed) {
    const style = styles[styleName];
    const podH = 4.3;
    const upperH = Math.max(6.4, Math.round((h - podH) / 3.2) * 3.2);
    const upperGeo = tiledBoxGeometry(w, upperH, d, style.mw, style.mh);
    const upper = new THREE.Mesh(upperGeo, style.material);
    upper.position.set(x, BASE_Y + podH + upperH / 2, z);
    upper.castShadow = true; upper.receiveShadow = true; group.add(upper);
    const sf = storefronts[sfIdx % storefronts.length];
    const podGeo = tiledBoxGeometry(w + 0.24, podH, d + 0.24, sf.mw, sf.mh);
    const pod = new THREE.Mesh(podGeo, sf.material);
    pod.position.set(x, BASE_Y + podH / 2, z);
    pod.castShadow = true; pod.receiveShadow = true; group.add(pod);
    const upperTop = BASE_Y + podH + upperH;
    let roofItems = roofItemsByStyle.get(styleName);
    if (!roofItems) { roofItems = []; roofItemsByStyle.set(styleName, roofItems); }
    roofItems.push({ x, y: upperTop - 0.06, z, sx: w + 0.06, sy: 0.12, sz: d + 0.06 });
    // cornice / parapet
    capItems.push({ x, y: upperTop + 0.16, z, sx: w + 0.5, sy: 0.36, sz: d + 0.5 });
    capItems.push({ x, y: BASE_Y + podH - 0.08, z, sx: w + 0.42, sy: 0.22, sz: d + 0.42 });
    // rooftop clutter
    const topY = upperTop + 0.34;
    const r2 = mulberry32(seed * 71 + 5);
    const units = 1 + Math.floor(r2() * 3);
    for (let i = 0; i < units; i++) {
      const uw = 1.2 + r2() * 1.9, uh = 0.8 + r2() * 1.3, ud = 1.2 + r2() * 2.0;
      const ux = x + (r2() - 0.5) * Math.max(1, w - 4);
      const uz = z + (r2() - 0.5) * Math.max(1, d - 4);
      gearItems.push({ x: ux, y: topY + uh / 2, z: uz, sx: uw, sy: uh, sz: ud });
    }
    if (r2() < 0.5) {
      const tx = x + (r2() - 0.5) * Math.max(1, w - 5), tz = z + (r2() - 0.5) * Math.max(1, d - 5);
      tankItems.push({ x: tx, y: topY + 0.9, z: tz });
    }
    colliders.push(obb(x, z, (w + 0.24) / 2, (d + 0.24) / 2, 0, 'wall', { hardness: 0.9, h: topY + 1.6 }));
  }

  let bIdx = 0;
  // inner blocks: 2–3 lots each
  for (let bi = 0; bi < innerBlocks.length; bi++) {
    const b = innerBlocks[bi];
    const W = b.x1 - b.x0;
    const lots = rng() < 0.62 ? 2 : 3;
    const cuts = [0];
    if (lots === 2) cuts.push(0.42 + rng() * 0.16);
    else cuts.push(0.3 + rng() * 0.08, 0.64 + rng() * 0.1);
    cuts.push(1);
    for (let li = 0; li < cuts.length - 1; li++) {
      const lx0 = b.x0 + cuts[li] * W, lx1 = b.x0 + cuts[li + 1] * W;
      const lotW = lx1 - lx0, lcx = (lx0 + lx1) / 2;
      const w = lotW - 2.2 - rng() * 1.2;
      const d = 27.5 + rng() * 4.2;
      const cx = lcx + (rng() - 0.5) * 0.6;
      const cz = (b.z0 + b.z1) / 2 + (rng() - 0.5) * 1.4;
      const nearAve = (b.x0 > 0 && li === 0) || (b.x1 < 0 && li === cuts.length - 2);
      const h = nearAve ? 22 + rng() * 22 : 14 + rng() * 17;
      let st;
      if (nearAve) st = rng() < 0.55 ? 'glass' : (rng() < 0.5 ? 'modern' : 'office');
      else st = styleNames[1 + Math.floor(rng() * (styleNames.length - 1))];
      addBuilding(cx, cz, w, d, h, st, bIdx, bIdx * 13 + 1);
      bIdx++;
    }
  }
  // outer side strips: two smaller buildings per strip
  for (const b of sideStrips) {
    const W = b.x1 - b.x0, D = b.z1 - b.z0, cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
    for (const sd of [-1, 1]) {
      const w = W - 5.0 - rng() * 1.6, d = D / 2 - 3.2 - rng() * 1.4;
      const zc = cz + sd * (D / 4 + 0.2);
      const xc = cx + (rng() - 0.5) * 1.2;
      const h = 9 + rng() * 9;
      const st = ['brick', 'tan', 'office', 'modern'][Math.floor(rng() * 4)];
      addBuilding(xc, zc, w, d, h, st, bIdx, bIdx * 17 + 3);
      bIdx++;
    }
  }
  // flush the batched roof / parapet / rooftop-detail instances
  {
    const unitBox = new THREE.BoxGeometry(1, 1, 1);
    group.add(makeInstanced(unitBox, capMat, capItems));
    group.add(makeInstanced(unitBox, roofGearMat, gearItems));
    group.add(makeInstanced(new THREE.CylinderGeometry(0.7, 0.7, 1.8, 10), roofGearMat, tankItems));
    for (const [name, items] of roofItemsByStyle) {
      group.add(makeInstanced(unitBox, styles[name].roofMaterial, items, { cast: false }));
    }
  }

  /* ── street trees ── */
  const trunkItems = [], canopyItems = [];
  const addTree = (x, z, baseY, scale = 1, collide = true) => {
    const th = (2.3 + rng() * 0.8) * scale;
    trunkItems.push({ x, y: baseY + th / 2, z, sx: 0.17 * scale, sy: th, sz: 0.17 * scale, ry: rng() * TAU });
    const cs = (1.25 + rng() * 0.45) * scale;
    const col = new THREE.Color().setHSL(0.26 + rng() * 0.07, 0.48 + rng() * 0.14, 0.3 + rng() * 0.1);
    canopyItems.push({ x, y: baseY + th + cs * 0.55, z, sx: cs, sy: cs * (0.9 + rng() * 0.25), sz: cs, ry: rng() * TAU, color: col });
    canopyItems.push({ x: x + (rng() - 0.5) * 0.9, y: baseY + th + cs * 0.95, z: z + (rng() - 0.5) * 0.9, sx: cs * 0.68, sy: cs * 0.7, sz: cs * 0.68, ry: rng() * TAU, color: col.clone().offsetHSL(0, 0, 0.03) });
    if (collide) colliders.push(circle(x, z, 0.34, 'wall', { hardness: 0.82, h: baseY + th + cs * 0.9 }));
  };
  for (const b of innerBlocks) {
    // edges facing the avenue and side streets
    const edges = [];
    if (b.x0 < 0 && b.x1 > -10 || b.x0 >= 0 && b.x0 < 10) edges.push(b.x0 + 1.35);
    if (b.x1 > 0 && b.x0 < 60) edges.push(b.x1 - 1.35);
    const zs = [];
    const n = Math.max(4, Math.floor((b.z1 - b.z0 - 5) / 6.4));
    for (let i = 0; i <= n; i++) zs.push(lerp(b.z0 + 2.8, b.z1 - 2.8, i / n));
    for (const ex of edges) for (const z of zs) addTree(ex + (rng() - 0.5) * 0.3, z + (rng() - 0.5) * 0.6, 0.094, 0.9 + rng() * 0.25, true);
  }
  for (const b of parks) {
    const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
    const n = Math.max(3, Math.floor((b.x1 - b.x0) / 9));
    for (let i = 0; i < n; i++) {
      addTree(lerp(b.x0 + 3, b.x1 - 3, (i + 0.5) / n) + (rng() - 0.5) * 3, cz + (rng() - 0.5) * (b.z1 - b.z0 - 5), 0.095, 1.0 + rng() * 0.4, false);
    }
  }
  {
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6a4a32, roughness: 0.92 });
    const canopyMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, flatShading: true });
    const tg = new THREE.CylinderGeometry(0.8, 1.05, 1, 7);
    group.add(makeInstanced(tg, trunkMat, trunkItems));
    group.add(makeInstanced(new THREE.IcosahedronGeometry(1, 1), canopyMat, canopyItems, { colors: true }));
  }

  /* ── street lamps ── */
  {
    const poleItems = [], armItems = [], headItems = [];
    const addLamp = (x, z, dx, dz) => {
      const dirLen = Math.hypot(dx, dz) || 1; dx /= dirLen; dz /= dirLen;
      const ry = Math.atan2(-dz, dx);
      const baseY = 0.094;
      poleItems.push({ x, y: baseY + 2.9, z, sx: 1, sy: 5.8, sz: 1 });
      armItems.push({ x: x + dx * 0.8, y: baseY + 5.72, z: z + dz * 0.8, ry });
      headItems.push({ x: x + dx * 1.52, y: baseY + 5.64, z: z + dz * 1.52, ry });
      colliders.push(circle(x, z, 0.2, 'pole', { hardness: 1.0, h: 5.8 }));
    };
    for (const z of [-60, -38, -10, 10, 38, 60]) {
      addLamp(8.75, z, -1, 0); addLamp(-8.75, z, 1, 0);
    }
    for (const cz of [-72, -24, 24, 72]) {
      const zSide = cz < 0 ? cz + 6.75 : cz - 6.75;
      const dz = cz < 0 ? -1 : 1;
      for (const x of [-36, -20, 20, 36]) addLamp(x, zSide, 0, dz);
    }
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x2f373e, roughness: 0.5, metalness: 0.65 });
    const headMat = new THREE.MeshStandardMaterial({ color: 0xfff3d2, emissive: 0xffe8b0, emissiveIntensity: 0.9, roughness: 0.4 });
    group.add(makeInstanced(new THREE.CylinderGeometry(0.075, 0.115, 1, 8), poleMat, poleItems));
    group.add(makeInstanced(new THREE.BoxGeometry(1.7, 0.09, 0.1), poleMat, armItems));
    group.add(makeInstanced(new THREE.BoxGeometry(0.6, 0.12, 0.28), headMat, headItems, { cast: false }));
  }

  /* ── perimeter wall & billboards & decals ── */
  {
    const wallMat = new THREE.MeshStandardMaterial({ map: concreteTexture(52, '#8f979c'), roughness: 0.92 });
    const hazTex = hazardStripeTexture(); hazTex.repeat.set(8, 1);
    const hazMat = new THREE.MeshStandardMaterial({ map: hazTex, roughness: 0.65 });
    const wallDefs = [
      { x: X0 - 1.2, z: 0, hx: 0.8, hz: 98, sx: 1.6, sz: 196, alongZ: true },
      { x: X1 + 1.2, z: 0, hx: 0.8, hz: 98, sx: 1.6, sz: 196, alongZ: true },
      { x: 0, z: Z0 - 1.2, hx: 86, hz: 0.8, sx: 172, sz: 1.6, alongZ: false },
      { x: 0, z: Z1 + 1.2, hx: 86, hz: 0.8, sx: 172, sz: 1.6, alongZ: false },
    ];
    for (const d of wallDefs) {
      addBox(group, d.sx, 1.35, d.sz, d.x, 0.675, d.z, wallMat);
      addBox(group, d.sx + 0.06, 0.22, d.sz + 0.06, d.x, 1.38, d.z, hazMat, { cast: false });
      colliders.push(obb(d.x, d.z, d.hx, d.hz, 0, 'wall', { hardness: 0.95, h: 1.5 }));
    }
    buildBillboard(group, 'CRASH LAB CITY', 'DOWNTOWN TRAFFIC LOOP', 6.4, 1.9, 14.5, 4.7, -62.5, Math.PI, { bg: '#102235', color: '#ffffff', subColor: '#ffd327', borderColor: '#ffd327' });
    colliders.push(circle(13.6, -62.5, 0.5, 'pole', { hardness: 1.0, h: 5.8 }));
    colliders.push(circle(15.4, -62.5, 0.5, 'pole', { hardness: 1.0, h: 5.8 }));
    addGroundDecal(group, 'DOWNTOWN', 7, 1.6, 5.6, -82, Math.PI, { color: '#f1efe6', opacity: 0.85, size: 88 });
    addGroundDecal(group, 'CITY LOOP', 6, 1.4, 45, 21.25, Math.PI * 1.5, { color: '#f1efe6', opacity: 0.7, size: 88 });
  }

  /* ── traffic routes ── */
  const routeA = roundedRectRoute(5.6, -21.25, 53.25, 21.25, 1.8, true, 2.2);
  const routeB = roundedRectRoute(-5.6, -26.75, 58.75, 26.75, 1.8, false, 2.2);
  const aiRoutes = [
    {
      id: 'loopA', points: routeA, speed: 11.5,
      cars: [
        { spec: 'classic', paint: 0xf0bd2a, start: 0.05 },
        { spec: 'modern', paint: 0xe6e8eb, start: 0.56 },
      ],
    },
    {
      id: 'loopB', points: routeB, speed: 10.4,
      cars: [
        { spec: 'muscle', paint: 0x2f7fc4, start: 0.16 },
        { spec: 'hyper', paint: 0xd8352b, start: 0.68 },
      ],
    },
  ];

  function groundHeight() { return 0; }
  function update() {}

  return {
    id: 'city', name: 'City', theme, group,
    spawn: { x: 5.6, z: -88, yaw: 0 },
    colliders, ramps: [], crushers: [], bounds: { minX: X0 + 0.6, maxX: X1 - 0.6, minZ: Z0 + 0.6, maxZ: Z1 - 0.6 },
    groundHeight, update, aiRoutes,
    dispose() { disposeGroup(group); },
  };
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
