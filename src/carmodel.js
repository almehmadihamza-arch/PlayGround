import * as THREE from 'three';
import { CAR_SPECS, makeShape } from './carspecs.js';
import { SoftPanel } from './softpanel.js';
import {
  TAU, clamp, lerp, smoothstep, hash1, mulberry32, makeCanvas, canvasTexture,
  roundedBoxGeometry, roundedBoxMesh, polygonGeometry, gridGeometry, disposeObject,
} from './utils.js';

/* ───────────────────────────── materials ───────────────────────────── */

function makeMaterials(spec, opts, low) {
  const c = spec.colors;
  const paintColor = opts.paint ?? c.body;
  const paint = new THREE.MeshPhysicalMaterial({
    color: paintColor, metalness: 0.5, roughness: 0.27, clearcoat: 0.9, clearcoatRoughness: 0.12,
    envMapIntensity: 1.15, side: THREE.DoubleSide,
  });
  const paintDark = new THREE.MeshPhysicalMaterial({
    color: c.body2, metalness: 0.45, roughness: 0.34, clearcoat: 0.6, clearcoatRoughness: 0.2,
    envMapIntensity: 1.0, side: THREE.DoubleSide,
  });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xe9eef3, metalness: 1.0, roughness: 0.1, envMapIntensity: 1.6, side: THREE.DoubleSide });
  const silver = new THREE.MeshStandardMaterial({ color: 0xc9d0d8, metalness: 0.9, roughness: 0.22, envMapIntensity: 1.35, side: THREE.DoubleSide });
  const black = new THREE.MeshStandardMaterial({ color: 0x111419, metalness: 0.2, roughness: 0.55, side: THREE.DoubleSide });
  const carbon = new THREE.MeshStandardMaterial({ color: 0x15181d, metalness: 0.45, roughness: 0.32, envMapIntensity: 1.1, side: THREE.DoubleSide });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x0d0f12, metalness: 0.0, roughness: 0.86, side: THREE.DoubleSide });
  const tire = new THREE.MeshStandardMaterial({ color: 0x101215, metalness: 0.0, roughness: 0.93, side: THREE.DoubleSide });
  const rimSteel = new THREE.MeshStandardMaterial({ color: spec.rimColor, metalness: 0.65, roughness: 0.42, envMapIntensity: 1.0, side: THREE.DoubleSide });
  const interior = new THREE.MeshStandardMaterial({ color: c.interior, metalness: 0.0, roughness: 0.82 });
  const interior2 = new THREE.MeshStandardMaterial({ color: c.interior2, metalness: 0.0, roughness: 0.86 });
  const glass = new THREE.MeshPhysicalMaterial({
    color: spec.id === 'hyper' ? 0x0b1720 : 0x16303d, roughness: 0.06, metalness: 0.0,
    transparent: true, opacity: low ? 0.72 : (spec.id === 'hyper' ? 0.52 : 0.4),
    side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 1.4, clearcoat: 1.0, clearcoatRoughness: 0.05,
  });
  const head = new THREE.MeshStandardMaterial({ color: 0xfff7df, emissive: 0xffe7b0, emissiveIntensity: 0.7, roughness: 0.16, metalness: 0.1 });
  const tail = new THREE.MeshStandardMaterial({ color: 0xe82424, emissive: 0xd41414, emissiveIntensity: 0.85, roughness: 0.22, metalness: 0.15 });
  const amber = new THREE.MeshStandardMaterial({ color: 0xffa62b, emissive: 0xff8a10, emissiveIntensity: 0.65, roughness: 0.25 });
  const plateWhite = new THREE.MeshStandardMaterial({ color: 0xf2f4ef, roughness: 0.6, metalness: 0.0 });
  return { paint, paintDark, chrome, silver, black, carbon, rubber, tire, rimSteel, interior, interior2, glass, head, tail, amber, plateWhite, paintColor };
}

function panel(model, name, geo, mat, opts = {}) {
  const p = new SoftPanel(model, name, geo, mat, { parent: opts.parent || model.body, ...opts });
  model.panels.set(name, p);
  model.activePanels.push(p);
  model.panelList.push(p);
  return p;
}

/* ───────────────────────────── main builder ───────────────────────────── */

export function buildCarModel(spec, opts = {}) {
  const low = !!opts.lowDetail;
  const shape = makeShape(spec);
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const materials = makeMaterials(spec, opts, low);
  const model = {
    spec, shape, root, body, materials, lowDetail: low, paint: materials.paintColor,
    panels: new Map(), panelList: [], activePanels: [], glass: [], wheels: [], bumpers: {},
    hooks: {}, allTextures: [],
  };
  buildShell(model);
  buildGlass(model);
  buildPillars(model);
  buildBumpers(model);
  buildFrontTrim(model);
  buildRearTrim(model);
  buildWheels(model);
  buildInterior(model);
  buildDressing(model);
  return model;
}

export function disposeCarModel(model) {
  if (!model) return;
  disposeObject(model.root);
}

/* ───────────────────────────── shell panels ───────────────────────────── */

function buildShell(model) {
  const { spec, shape, materials: M, body } = model;
  const s = spec, L = s.L, halfL = L / 2, res = model.lowDetail;
  const { cowlZ, roofFrontZ, roofRearZ, cabinRearBaseZ, hoodFrontZ, trunkRearZ, bottomY, beltY } = s;
  const P = s.profile;

  // Hood (also forms the outer fender tops on this model)
  {
    const cols = res ? 6 : 12, rows = res ? 4 : 7;
    const geo = gridGeometry(cols, rows, (u, v) => {
      const z = lerp(cowlZ, hoodFrontZ - 0.004, v);
      const hw = Math.max(0.05, shape.hoodHalf(z));
      const x = (u * 2 - 1) * hw;
      return [x, shape.hoodSurfaceY(x, z), z];
    });
    panel(model, 'hood', geo, M.paint, { maxDent: 0.43, radiusScale: 1.06 });
  }

  // Roof
  {
    const cols = res ? 6 : 9, rows = res ? 4 : 7;
    const geo = gridGeometry(cols, rows, (u, v) => {
      const z = lerp(roofRearZ, roofFrontZ, v);
      const hw = shape.roofHalf(z);
      const x = (u * 2 - 1) * hw;
      return [x, shape.roofSurfaceY(x, z), z];
    });
    panel(model, 'roof', geo, M.paint, { maxDent: 0.27, radiusScale: 1.0, k: 150 });
  }

  // Rear deck / trunk lid (engine cover on the hypercar)
  {
    const cols = res ? 6 : 9, rows = res ? 3 : 5;
    const geo = gridGeometry(cols, rows, (u, v) => {
      const z = lerp(trunkRearZ + 0.012, cabinRearBaseZ - 0.006, v);
      const hw = shape.deckHalf(z);
      const x = (u * 2 - 1) * hw;
      return [x, shape.deckSurfaceY(x, z), z];
    });
    panel(model, 'trunk', geo, M.paint, { maxDent: 0.35, radiusScale: 1.02 });
  }

  // Body sides: fenders, doors, quarter panels
  const sections = [];
  const frontEdge = halfL - 0.014;
  const rearEdge = -halfL + 0.014;
  sections.push({ name: 'fenderF', z0: s.doorStartZ, z1: frontEdge, max: 0.42, zone: 'fender' });
  if (s.doors === 4) {
    sections.push({ name: 'doorR', z0: s.bPillarZ, z1: s.doorStartZ, max: 0.38, zone: 'door' });
    sections.push({ name: 'doorRr', z0: s.doorEndZ, z1: s.bPillarZ, max: 0.38, zone: 'door' });
  } else {
    sections.push({ name: 'doorR', z0: s.doorEndZ, z1: s.doorStartZ, max: 0.38, zone: 'door' });
  }
  sections.push({ name: 'quarterR', z0: rearEdge, z1: s.doorEndZ, max: 0.38, zone: 'quarter' });

  for (const side of [1, -1]) {
    const sfx = side > 0 ? 'R' : 'L';
    for (const sec of sections) {
      const cols = res ? 3 : 5, rows = res ? 4 : 8;
      const geo = gridGeometry(rows, cols, (u, v) => {
        const z = lerp(sec.z0, sec.z1, v);
        const top = shape.sideTopY(z);
        const y = lerp(bottomY, top, u);
        return [side * shape.sideX(z, y), y, z];
      });
      panel(model, `${sec.name}${sfx}`, geo, M.paint, { maxDent: sec.max, radiusScale: 1.0 });
    }
  }

  // Front fascia / nose cap
  {
    const topY = shape.hoodY(hoodFrontZ) - 0.01;
    const botY = bottomY + 0.13;
    const halfW = Math.max(shape.hoodHalf(hoodFrontZ), shape.halfWidth(hoodFrontZ) - 0.005) * 0.995;
    const cols = res ? 7 : 13, rows = res ? 2 : 4;
    const geo = gridGeometry(cols, rows, (u, v) => {
      const xn = u * 2 - 1;
      const x = xn * halfW;
      const y = lerp(botY, topY, v);
      const z = halfL - P.wrap * Math.pow(Math.abs(xn), 2.2) - 0.004;
      return [x, y, z];
    });
    panel(model, 'frontFascia', geo, M.paint, { maxDent: 0.3, radiusScale: 0.95 });
  }

  // Rear fascia / tail cap
  {
    const topY = shape.trunkY(trunkRearZ) - 0.004;
    const botY = bottomY + 0.13;
    const halfW = shape.deckHalf(trunkRearZ) * 0.995;
    const cols = res ? 7 : 13, rows = res ? 2 : 4;
    const geo = gridGeometry(cols, rows, (u, v) => {
      const xn = u * 2 - 1;
      const x = xn * halfW;
      const y = lerp(botY, topY, v);
      const z = -halfL + P.wrap * Math.pow(Math.abs(xn), 2.2) + 0.004;
      return [x, y, z];
    });
    panel(model, 'rearFascia', geo, M.paint, { maxDent: 0.3, radiusScale: 0.95 });
  }

  // Dark underbody / floor pan
  {
    const floor = new THREE.Mesh(
      roundedBoxGeometry(s.W * 0.86, 0.2, s.L * 0.88, 0.08, 0.03), M.black);
    floor.position.set(0, Math.max(0.11, bottomY - 0.10), -0.02);
    floor.castShadow = false; floor.receiveShadow = true;
    body.add(floor);
  }
}

/* ───────────────────────────── glass ───────────────────────────── */

function addGlassPane(model, cfg) {
  const { body, materials: M } = model;
  const geo = cfg.geo;
  const glass = new THREE.Mesh(geo, M.glass);
  glass.renderOrder = 2; glass.frustumCulled = false; glass.castShadow = false;
  body.add(glass);

  const S = 256;
  const canvas = makeCanvas(S, S);
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, S, S);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const mat = new THREE.MeshBasicMaterial({
    map: tex, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide,
    toneMapped: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
  });
  const overlay = new THREE.Mesh(geo, mat);
  overlay.renderOrder = 4; overlay.frustumCulled = false; overlay.castShadow = false;
  body.add(overlay);

  const pane = {
    ...cfg, glass, overlay, canvas, ctx, tex, mat, size: S, level: 0, seeded: false,
    crackSeed: 0,
  };
  model.glass.push(pane);
  return pane;
}

export function crackGlass(pane, localPoint, strength = 1) {
  if (!pane || pane.level >= 5) return false;
  pane.level++;
  const S = pane.size, ctx = pane.ctx;
  let [u, v] = pane.uvFn(localPoint);
  u = clamp(u, 0.14, 0.86); v = clamp(v, 0.14, 0.86);
  const cx = u * S, cy = (1 - v) * S;
  const seedBase = pane.crackSeed + pane.level * 97.13 + Math.round(cx * 3 + cy * 7);
  const rng = mulberry32(seedBase * 1000 + 17);
  const maxR = (38 + 34 * clamp(strength, 0, 1.2)) * (0.86 + 0.25 * rng()) + pane.level * 6;
  const rays = 9 + Math.floor(rng() * 5 + pane.level);
  const angles = [], radii = [];
  for (let i = 0; i < rays; i++) {
    angles.push((i / rays) * TAU + (rng() - 0.5) * 0.34);
    radii.push(maxR * (0.68 + rng() * 0.42));
  }
  // dark backing so cracks read against bright sky and dark interiors
  const strokePolylines = (color, width, scaleR = 1) => {
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (let i = 0; i < rays; i++) {
      const a = angles[i];
      const len = radii[i] * scaleR;
      const segs = 5;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      let px = cx, py = cy;
      for (let k = 1; k <= segs; k++) {
        const rr = (k / segs) * len;
        const aa = a + (rng() - 0.5) * 0.22 * (k > 1 ? 1 : 0);
        px = cx + Math.cos(aa) * rr; py = cy + Math.sin(aa) * rr;
        ctx.lineTo(px, py);
        if (k > 1 && rng() < 0.34) {
          // small branch
          const ba = aa + (rng() < 0.5 ? -1 : 1) * (0.35 + rng() * 0.5);
          const bl = (0.16 + rng() * 0.2) * maxR;
          ctx.moveTo(px, py); ctx.lineTo(px + Math.cos(ba) * bl, py + Math.sin(ba) * bl); ctx.moveTo(px, py);
        }
      }
      ctx.stroke();
    }
    // concentric irregular rings
    const rings = 3;
    for (let r = 0; r < rings; r++) {
      const frac = (r + 1) / (rings + 0.55);
      ctx.beginPath();
      for (let i = 0; i <= rays; i++) {
        const idx = i % rays;
        const a = angles[idx] + (i === rays ? TAU : 0);
        // interpolate radius smoothly between neighboring rays
        const rr = maxR * frac * scaleR * (0.8 + 0.22 * Math.sin(i * 2.7 + r * 1.9));
        const x = cx + Math.cos(angles[idx] + (i === rays ? TAU : 0)) * rr;
        const y = cy + Math.sin(angles[idx] + (i === rays ? TAU : 0)) * rr;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.closePath(); ctx.stroke();
    }
  };
  strokePolylines('rgba(4, 12, 20, 0.58)', 3.4, 1.02);
  strokePolylines('rgba(232, 247, 255, 0.95)', 1.45, 1.0);
  // bright impact pit
  const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, 9 + maxR * 0.09);
  g.addColorStop(0, 'rgba(255,255,255,0.95)');
  g.addColorStop(0.45, 'rgba(225,244,255,0.55)');
  g.addColorStop(1, 'rgba(225,244,255,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, 9 + maxR * 0.09, 0, TAU); ctx.fill();
  pane.tex.needsUpdate = true;
  pane.mat.opacity = Math.min(1, 0.72 + pane.level * 0.08);
  return true;
}

function buildGlass(model) {
  const { shape, spec: s } = model;
  const res = model.lowDetail;
  const edgeX = (z) => shape.sideX(z, shape.sideTopY(z));
  const cowlY = shape.hoodY(s.cowlZ);
  const { roofFrontZ, roofRearZ, cabinRearBaseZ, beltY, roofY, cowlZ } = s;

  // Windshield
  {
    const baseHalf = edgeX(cowlZ) - 0.085;
    const topZ = roofFrontZ;
    const topHalf = shape.roofHalf(topZ) - 0.06;
    const baseY = cowlY + 0.012, topY = roofY - 0.025;
    const yAt = (t) => lerp(baseY, topY, t) + 0.022 * Math.sin(Math.PI * t);
    const halfAt = (t) => lerp(baseHalf, topHalf, Math.pow(t, 0.88));
    const zAt = (t) => lerp(cowlZ + 0.004, topZ + 0.004, t) + 0.04 * Math.sin(Math.PI * t) - 0.004;
    const cols = res ? 5 : 9, rows = res ? 3 : 5;
    const geo = gridGeometry(cols, rows, (u, v) => {
      const t = v;
      return [(u * 2 - 1) * halfAt(t), yAt(t), zAt(t)];
    });
    const tOf = (p) => clamp((p.y - baseY) / (topY - baseY), 0, 1);
    addGlassPane(model, {
      name: 'windshield', geo, centerLocal: new THREE.Vector3(0, (baseY + topY) / 2, (cowlZ + topZ) / 2 + 0.025),
      radius: 0.82, uvFn: (p) => { const t = tOf(p); return [clamp((p.x / halfAt(t) + 1) / 2, 0, 1), t]; },
    });
  }

  // Rear window
  {
    const baseZ = cabinRearBaseZ - 0.012;
    const baseHalf = Math.max(shape.deckHalf(baseZ) - 0.09, 0.46);
    const topZ = roofRearZ;
    const topHalf = shape.roofHalf(topZ) - 0.06;
    const baseY = shape.deckSurfaceY(Math.max(0, shape.deckHalf(baseZ) - 0.09), baseZ) + 0.012;
    const topY = roofY - 0.025;
    const yAt = (t) => lerp(baseY, topY, t) + 0.016 * Math.sin(Math.PI * t);
    const halfAt = (t) => lerp(baseHalf, topHalf, Math.pow(t, 0.88));
    const zAt = (t) => lerp(baseZ, topZ - 0.005, t) - 0.035 * Math.sin(Math.PI * t) + 0.005;
    const cols = res ? 5 : 9, rows = res ? 3 : 4;
    const geo = gridGeometry(cols, rows, (u, v) => {
      const t = v;
      return [(u * 2 - 1) * halfAt(t), yAt(t), zAt(t)];
    });
    const tOf = (p) => clamp((p.y - baseY) / (topY - baseY), 0, 1);
    addGlassPane(model, {
      name: 'rearWindow', geo, centerLocal: new THREE.Vector3(0, (baseY + topY) / 2, (baseZ + topZ) / 2 - 0.018),
      radius: 0.82, uvFn: (p) => { const t = tOf(p); return [clamp((p.x / halfAt(t) + 1) / 2, 0, 1), t]; },
    });
  }

  // Side glass: front pane and rear/quarter pane separated by B pillar
  const zA0 = cowlZ + 0.03, zA1 = roofFrontZ + 0.01;
  const zC0 = cabinRearBaseZ - 0.02, zC1 = roofRearZ - 0.004;
  const bz = s.bPillarZ;
  const yGlass0 = beltY + 0.036, yGlass1 = roofY - 0.074;
  const sideXAt = (z, y, t) => {
    const xb = shape.shoulderX(clamp(z, -shape.halfL, shape.halfL)) - 0.02;
    const xt = shape.roofHalf(clamp(z, roofRearZ, roofFrontZ)) - 0.047;
    return lerp(xb, xt, Math.pow(clamp(t, 0, 1), 0.92));
  };
  for (const side of [1, -1]) {
    const sfx = side > 0 ? 'R' : 'L';
    const panes = [
      { name: `glassFront${sfx}`, zNear: (t) => lerp(zA0, zA1, t) + 0.045, zFar: () => bz - 0.04 },
      { name: `glassRear${sfx}`, zNear: () => bz + 0.04, zFar: (t) => lerp(zC0, zC1, t) - 0.055 },
    ];
    for (const pd of panes) {
      const cols = res ? 3 : 6, rows = res ? 2 : 4;
      const geo = gridGeometry(cols, rows, (u, v) => {
        const t = v;
        const z = lerp(pd.zNear(t), pd.zFar(t), u);
        const y = lerp(yGlass0, yGlass1, t) + 0.012 * Math.sin(Math.PI * t);
        const x = side * sideXAt(z, y, t);
        return [x, y, z];
      });
      const tOf = (p) => clamp((p.y - yGlass0) / (yGlass1 - yGlass0), 0, 1);
      const zMid = (pd.zNear(0.5) + pd.zFar(0.5)) / 2;
      addGlassPane(model, {
        name: pd.name, geo, centerLocal: new THREE.Vector3(side * 0.82, (yGlass0 + yGlass1) / 2, zMid), radius: 0.76,
        uvFn: (p) => {
          const t = tOf(p);
          return [clamp((p.z - pd.zNear(t)) / (pd.zFar(t) - pd.zNear(t)), 0, 1), t];
        },
      });
    }
  }
}

/* ───────────────────────────── pillars & roof rails ───────────────────────────── */

function tubePath(points, radius, segments = 6, radial = 5) {
  const curve = new THREE.CatmullRomCurve3(points, false, 'catmullrom', 0.35);
  return new THREE.TubeGeometry(curve, segments, radius, radial, false);
}

function buildPillars(model) {
  const { shape, spec: s, materials: M, body } = model;
  const res = model.lowDetail;
  const segs = res ? 4 : 7, radial = res ? 4 : 6;
  const { cowlZ, roofFrontZ, roofRearZ, cabinRearBaseZ, beltY, roofY, p2 } = s;
  const edgeAt = (z) => shape.sideX(z, shape.sideTopY(z));
  const bPillarMat = (s.id === 'muscle' || s.id === 'hyper') ? M.carbon : M.paint;

  for (const side of [1, -1]) {
    const sfx = side > 0 ? 'R' : 'L';
    // A pillar
    {
      const x0 = edgeAt(cowlZ) - 0.045;
      const x2 = shape.roofHalf(roofFrontZ) - 0.022;
      const pts = [
        new THREE.Vector3(side * x0, beltY + 0.028, cowlZ + 0.03),
        new THREE.Vector3(side * (lerp(x0, x2, 0.5) + 0.024), lerp(beltY + 0.03, roofY - 0.025, 0.5) + 0.012, lerp(cowlZ, roofFrontZ, 0.5) + 0.036),
        new THREE.Vector3(side * x2, roofY - 0.018, roofFrontZ + 0.012),
      ];
      const geo = tubePath(pts, 0.052, segs, radial);
      panel(model, `pillarA${sfx}`, geo, M.paint, { maxDent: 0.27, radiusScale: 1.15, k: 155 });
    }
    // B pillar (flat-ish panel across the side glass plane)
    {
      const cols = 3, rows = res ? 3 : 5;
      const geo = gridGeometry(rows, cols, (u, v) => {
        const t = v;
        const y = lerp(beltY, roofY - 0.03, t);
        const z = s.bPillarZ + (u - 0.5) * 0.095;
        const x = shape.sideGlassX(clamp(z, roofRearZ, roofFrontZ), clamp(y, beltY, roofY)) + 0.01;
        return [side * x, y, z];
      });
      panel(model, `pillarB${sfx}`, geo, bPillarMat, { maxDent: 0.26, radiusScale: 1.15, k: 155 });
    }
    // C pillar tube
    {
      const rearTopX = shape.roofHalf(roofRearZ) - 0.016;
      const baseZ = cabinRearBaseZ - 0.025;
      const baseX = shape.shoulderX(cabinRearBaseZ) - 0.022;
      const baseY = shape.sideTopY(baseZ) + 0.008;
      const pts = [
        new THREE.Vector3(side * rearTopX, roofY - 0.022, roofRearZ - 0.004),
        new THREE.Vector3(side * (lerp(rearTopX, baseX, 0.48) + 0.03), lerp(roofY, baseY, 0.5) + 0.018, lerp(roofRearZ, baseZ, 0.46) - 0.012),
        new THREE.Vector3(side * (baseX - 0.02), baseY, baseZ),
      ];
      const geo = tubePath(pts, 0.06, segs, radial);
      panel(model, `pillarC${sfx}`, geo, M.paint, { maxDent: 0.28, radiusScale: 1.15, k: 155 });
    }
    // Roof rail
    {
      const pts = [];
      const n = res ? 3 : 4;
      for (let i = 0; i < n; i++) {
        const z = lerp(roofRearZ, roofFrontZ, i / (n - 1));
        const x = shape.roofHalf(z) - 0.002;
        pts.push(new THREE.Vector3(side * x, shape.roofSurfaceY(x, z) + 0.006, z));
      }
      const geo = tubePath(pts, 0.04, segs, res ? 4 : 5);
      panel(model, `roofRail${sfx}`, geo, M.paint, { maxDent: 0.25, radiusScale: 1.0, k: 155 });
    }
  }
}

/* ───────────────────────────── bumpers ───────────────────────────── */

function curvedBoxGeo(w, h, d, centerY = 0, bend = 0.1, sx = 12, sy = 2, sz = 2) {
  const geo = new THREE.BoxGeometry(w, h, d, sx, sy, sz);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const xn = clamp(x / (w / 2), -1, 1);
    pos.setZ(i, z + bend * Math.pow(Math.abs(xn), 2.1));
    pos.setY(i, pos.getY(i) + centerY);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

function buildBumpers(model) {
  const { spec: s, shape, materials: M, body, lowDetail: low } = model;
  const { L, W } = s;
  const halfL = L / 2, P = s.profile;
  const sx = low ? 6 : 14, sy = low ? 2 : 3, sz = low ? 1 : 2;

  for (const side of ['front', 'rear']) {
    const front = side === 'front';
    const zSign = front ? 1 : -1;
    const baseZ = zSign * (halfL + 0.028);
    const anchor = new THREE.Group();
    anchor.position.set(0, 0, baseZ);
    body.add(anchor);
    const info = {
      key: side, side, anchor, base: anchor.position.clone(), panels: [], loose: 0, energy: 0,
      detached: false, zSign, loosePhase: zSign * 0.7 + 0.4,
    };
    model.bumpers[side] = info;
    const add = (name, geo, mat, maxDent = 0.48) => {
      const p = panel(model, `bumper_${name}`, geo, mat, {
        parent: anchor, origin: info.base, bumper: info, maxDent, radiusScale: 1.08, k: 160, c: 11,
      });
      info.panels.push(p);
      return p;
    };

    if (s.id === 'classic') {
      const yBar = front ? 0.525 : 0.545;
      add(`${side}_bar`, curvedBoxGeo(W + 0.07, 0.165, 0.155, yBar, -zSign * 0.10, sx, sy, sz), M.chrome, 0.5);
      add(`${side}_valance`, curvedBoxGeo(W - 0.08, 0.14, 0.12, yBar - 0.15, -zSign * 0.075, Math.max(4, sx - 2), sy, sz), M.paint, 0.4);
      if (!low) {
        // black rubber strip + chrome end caps don't deform: they ride on the anchor
        const strip = new THREE.Mesh(roundedBoxGeometry(W + 0.04, 0.028, 0.035, 0.012, 0.006), M.rubber);
        strip.position.set(0, yBar + 0.092, zSign * 0.025);
        anchor.add(strip);
        for (const sd of [1, -1]) {
          const cap = new THREE.Mesh(roundedBoxGeometry(0.045, 0.13, 0.19, 0.03, 0.01), M.chrome);
          cap.position.set(sd * (W / 2 + 0.055), yBar, zSign * 0.005);
          anchor.add(cap);
        }
      }
    } else if (s.id === 'modern') {
      const yMain = front ? 0.55 : 0.56;
      add(`${side}_main`, curvedBoxGeo(W - 0.005, 0.32, 0.17, yMain, -zSign * (P.wrap + 0.02), sx, sy, sz), M.paint, 0.5);
      add(`${side}_lip`, curvedBoxGeo(W - 0.18, 0.105, 0.15, yMain - 0.17, -zSign * 0.16, Math.max(4, sx - 2), sy, sz), M.black, 0.42);
      if (!low) {
        // black rubbing strip across the middle of the bumper
        const strip = new THREE.Mesh(roundedBoxGeometry(W - 0.16, 0.032, 0.03, 0.014, 0.006), M.black);
        strip.position.set(0, yMain + 0.045, zSign * 0.072);
        anchor.add(strip);
      }
    } else if (s.id === 'muscle') {
      const yMain = front ? 0.535 : 0.555;
      add(`${side}_main`, curvedBoxGeo(W - 0.012, 0.34, 0.18, yMain, -zSign * (P.wrap + 0.02), sx, sy, sz), M.paint, 0.5);
      add(`${side}_lip`, curvedBoxGeo(W - 0.16, 0.095, 0.21, yMain - 0.18, -zSign * 0.15, Math.max(4, sx - 2), sy, sz), M.carbon, 0.42);
      if (!low) {
        const strip = new THREE.Mesh(roundedBoxGeometry(W - 0.12, 0.035, 0.03, 0.014, 0.006), M.carbon);
        strip.position.set(0, yMain + 0.06, zSign * 0.078);
        anchor.add(strip);
      }
    } else if (s.id === 'hyper') {
      const yMain = front ? 0.485 : 0.525;
      add(`${side}_main`, curvedBoxGeo(W - 0.02, 0.225, 0.165, yMain, -zSign * (P.wrap + 0.035), sx, sy, sz), M.paint, 0.48);
      add(`${side}_lip`, curvedBoxGeo(W - 0.06, 0.07, 0.25, yMain - 0.135, -zSign * 0.25, Math.max(4, sx - 2), sy, sz), M.carbon, 0.42);
      // carbon dive planes / diffuser fins ride on the bumper anchor
      if (!low) {
        for (const sd of [1, -1]) {
          const plane = new THREE.Mesh(roundedBoxGeometry(0.28, 0.022, 0.19, 0.01, 0.005), M.carbon);
          plane.position.set(sd * (W / 2 - 0.12), yMain - 0.105, zSign * 0.07);
          plane.rotation.z = sd * 0.14;
          anchor.add(plane);
        }
        if (!front) {
          for (let i = -2; i <= 2; i++) {
            const fin = new THREE.Mesh(roundedBoxGeometry(0.028, 0.16, 0.22, 0.012, 0.005), M.carbon);
            fin.position.set(i * 0.3, yMain - 0.215, 0.0);
            anchor.add(fin);
          }
        }
      }
    }
  }
}

/* ───────────────────────────── trim helpers ───────────────────────────── */

function addMesh(parent, geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  if (rx) m.rotation.x = rx;
  if (ry) m.rotation.y = ry;
  if (rz) m.rotation.z = rz;
  parent.add(m);
  return m;
}

function patternTexture(kind) {
  return canvasTexture(128, 128, (ctx, w, h) => {
    ctx.fillStyle = '#07090c'; ctx.fillRect(0, 0, w, h);
    if (kind === 'honey') {
      ctx.strokeStyle = 'rgba(168,178,190,0.44)'; ctx.lineWidth = 2.2;
      const s = 16;
      for (let row = -1; row < h / s + 1; row++) {
        for (let col = -1; col < w / s + 1; col++) {
          const cx = col * s * 1.5 + (row % 2 ? s * 0.75 : 0), cy = row * s * 0.86;
          ctx.beginPath();
          for (let k = 0; k < 6; k++) {
            const a = k / 6 * TAU + Math.PI / 6;
            const x = cx + Math.cos(a) * s * 0.52, y = cy + Math.sin(a) * s * 0.52;
            k ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
          }
          ctx.closePath(); ctx.stroke();
        }
      }
    } else if (kind === 'bars') {
      ctx.fillStyle = 'rgba(150,160,172,0.34)';
      for (let y = 4; y < h; y += 13) ctx.fillRect(0, y, w, 5);
    } else {
      ctx.strokeStyle = 'rgba(160,170,182,0.34)'; ctx.lineWidth = 2;
      for (let x = -h; x < w; x += 16) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + h, h); ctx.stroke(); }
      for (let x = 0; x < w + h; x += 16) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x - h, h); ctx.stroke(); }
    }
  });
}

function textPlaneTexture(text, opts = {}) {
  const w = opts.w ?? 256, h = opts.h ?? 64;
  return canvasTexture(w, h, (ctx) => {
    if (opts.bg) { ctx.fillStyle = opts.bg; ctx.fillRect(0, 0, w, h); }
    else ctx.clearRect(0, 0, w, h);
    if (opts.border) {
      ctx.strokeStyle = opts.border; ctx.lineWidth = 5; ctx.strokeRect(4, 4, w - 8, h - 8);
    }
    ctx.fillStyle = opts.color ?? '#ffffff';
    ctx.font = `${opts.weight ?? 900} ${opts.size ?? 36}px "Arial Narrow", Arial, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(text, w / 2, h / 2 + (opts.dy ?? 2));
  }, { anisotropy: 4 });
}

function licencePlateTexture(text) {
  return canvasTexture(256, 68, (ctx, w, h) => {
    ctx.fillStyle = '#f3f5f0'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#18222c'; ctx.lineWidth = 5; ctx.strokeRect(3, 3, w - 6, h - 6);
    ctx.fillStyle = '#1b5fbf'; ctx.fillRect(3, 3, 26, h - 6);
    ctx.fillStyle = '#1c2630'; ctx.font = '900 38px "Arial Narrow", Arial, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(text, w / 2 + 12, h / 2 + 3);
  }, { anisotropy: 4 });
}

function makePlate(model, text, w = 0.34, h = 0.092) {
  const tex = licencePlateTexture(text);
  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55, metalness: 0.05, side: THREE.DoubleSide });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  m.userData.isPlate = true;
  return m;
}

function fasciaInfo(model, front) {
  const { spec: s, shape } = model;
  const P = s.profile, halfL = s.L / 2;
  const noseHalf = front
    ? Math.max(shape.hoodHalf(s.hoodFrontZ), shape.halfWidth(s.hoodFrontZ) - 0.005) * 0.995
    : shape.deckHalf(s.trunkRearZ) * 0.995;
  const topY = front ? shape.hoodY(s.hoodFrontZ) - 0.01 : shape.trunkY(s.trunkRearZ) - 0.004;
  const bottomY = s.bottomY + 0.13;
  return { noseHalf, topY, bottomY, halfL, wrap: P.wrap };
}

/** Attach a local trim group to the front or rear fascia. Local +Z points outward. */
function anchorFasciaGroup(model, front, side, xc, yc, tilt, maxDent = 0.28) {
  const info = fasciaInfo(model, front);
  const { shape, spec: s } = model;
  const P = s.profile;
  const xn = clamp(Math.abs(xc) / info.noseHalf, 0, 1);
  const zSurf = (front ? 1 : -1) * (info.halfL - info.wrap * Math.pow(xn, 2.2) - 0.004);
  const g = new THREE.Group();
  g.position.set(xc, yc, zSurf + (front ? 0.024 : -0.024));
  g.rotation.y = front ? side * tilt : Math.PI - side * tilt;
  const panel = model.panels.get(front ? 'frontFascia' : 'rearFascia');
  panel.addAttachment(g, maxDent);
  return g;
}

function popSign(front, side) { return front ? side : -side; }

/* ───────────────────────────── front trim ───────────────────────────── */

function buildFrontTrim(model) {
  const { spec: s, shape, materials: M, lowDetail: low } = model;
  const front = true;
  const P = s.profile;

  if (low) {
    // Simple blocky AI traffic face: two square lamps, dark grille, slab bumper insert.
    for (const side of [1, -1]) {
      const g = anchorFasciaGroup(model, true, side, side * 0.60, shape.hoodY(s.hoodFrontZ) - 0.14, 0.08, 0.2);
      addMesh(g, roundedBoxGeometry(0.25, 0.15, 0.045, 0.025, 0.008), M.black, 0, 0, 0.01);
      addMesh(g, roundedBoxGeometry(0.19, 0.105, 0.035, 0.015, 0.006), M.head, 0, 0, 0.03);
    }
    const gg = anchorFasciaGroup(model, true, 1, 0, shape.hoodY(s.hoodFrontZ) - 0.14, 0, 0.2);
    addMesh(gg, roundedBoxGeometry(0.52, 0.13, 0.045, 0.025, 0.008), M.black, 0, 0, 0.0);
    return;
  }

  if (s.id === 'classic') {
    const yL = 0.765;
    for (const side of [1, -1]) {
      const g = anchorFasciaGroup(model, true, side, side * 0.605, yL, 0.17);
      addMesh(g, roundedBoxGeometry(0.43, 0.18, 0.06, 0.038, 0.012), M.chrome);
      addMesh(g, roundedBoxGeometry(0.378, 0.13, 0.04, 0.022, 0.008), M.black, 0, 0, 0.024);
      addMesh(g, roundedBoxGeometry(0.128, 0.102, 0.036, 0.016, 0.008), M.head, -0.086, 0, 0.043);
      addMesh(g, roundedBoxGeometry(0.128, 0.102, 0.036, 0.016, 0.008), M.head, 0.052, 0, 0.043);
      addMesh(g, roundedBoxGeometry(0.014, 0.118, 0.02, 0.004, 0.003), M.chrome, -0.017, 0, 0.058);
      addMesh(g, roundedBoxGeometry(0.05, 0.1, 0.03, 0.012, 0.006), M.amber, side * 0.152, 0, 0.043);
      addMesh(g, roundedBoxGeometry(0.44, 0.022, 0.07, 0.01, 0.005), M.chrome, 0, 0.088, 0.002);
    }
    const gg = anchorFasciaGroup(model, true, 1, 0, yL, 0);
    addMesh(gg, roundedBoxGeometry(0.66, 0.225, 0.075, 0.03, 0.014), M.chrome, 0, 0, 0);
    addMesh(gg, roundedBoxGeometry(0.60, 0.168, 0.045, 0.015, 0.01), M.black, 0, 0, 0.03);
    for (let i = -3; i <= 3; i++) {
      addMesh(gg, roundedBoxGeometry(0.585, 0.013, 0.028, 0.005, 0.004), M.chrome, 0, i * 0.0225, 0.052);
    }
    for (const x of [-0.2, 0, 0.2]) {
      addMesh(gg, roundedBoxGeometry(0.017, 0.17, 0.026, 0.005, 0.004), M.chrome, x, 0, 0.055);
    }
    addMesh(gg, roundedBoxGeometry(0.075, 0.08, 0.035, 0.018, 0.01), M.amber, 0, 0, 0.068);
  } else if (s.id === 'modern') {
    const yL = 0.745;
    for (const side of [1, -1]) {
      const g = anchorFasciaGroup(model, true, side, side * 0.595, yL, 0.30);
      const xf = popSign(true, side);
      const base = [[-0.20, 0.055], [0.19, 0.085], [0.245, 0.005], [0.14, -0.075], [-0.185, -0.048]];
      const lens = [[-0.162, 0.038], [0.158, 0.062], [0.198, 0.002], [0.115, -0.048], [-0.152, -0.032]];
      const amber = [[0.128, -0.004], [0.20, 0.0], [0.14, -0.052], [0.10, -0.042]];
      addMesh(g, polygonGeometry(base.map(([x, y]) => [x * xf, y]), 0.065, 0.012), M.chrome, 0, 0, 0);
      addMesh(g, polygonGeometry(lens.map(([x, y]) => [x * xf, y]), 0.036, 0.008), M.head, 0, 0, 0.036);
      addMesh(g, polygonGeometry(amber.map(([x, y]) => [x * xf, y]), 0.046, 0.006), M.amber, 0, 0, 0.038);
      addMesh(g, roundedBoxGeometry(0.10, 0.085, 0.028, 0.03, 0.008), M.chrome, -xf * 0.06, 0.006, 0.05);
      addMesh(g, roundedBoxGeometry(0.065, 0.062, 0.03, 0.02, 0.008), M.head, -xf * 0.06, 0.006, 0.06);
    }
    const gg = anchorFasciaGroup(model, true, 1, 0, 0.752, 0);
    const outer = [[-0.31, 0.115], [0.31, 0.115], [0.22, -0.108], [-0.22, -0.108]];
    const inner = [[-0.26, 0.084], [0.26, 0.084], [0.185, -0.078], [-0.185, -0.078]];
    addMesh(gg, polygonGeometry(outer, 0.075, 0.014), M.chrome, 0, 0, 0);
    addMesh(gg, polygonGeometry(inner, 0.05, 0.008), M.black, 0, 0, 0.032);
    addMesh(gg, roundedBoxGeometry(0.43, 0.022, 0.032, 0.008, 0.006), M.chrome, 0, 0.036, 0.058);
    addMesh(gg, roundedBoxGeometry(0.37, 0.022, 0.032, 0.008, 0.006), M.chrome, 0, -0.034, 0.058);
    addMesh(gg, roundedBoxGeometry(0.075, 0.058, 0.03, 0.014, 0.008), M.amber, 0, 0.002, 0.072);
  } else if (s.id === 'muscle') {
    const yL = 0.765;
    for (const side of [1, -1]) {
      const g = anchorFasciaGroup(model, true, side, side * 0.635, yL, 0.22);
      const xf = popSign(true, side);
      const bez = [[-0.215, 0.055], [0.155, 0.09], [0.235, 0.034], [0.14, -0.055], [-0.17, -0.045]];
      const lens = [[-0.185, 0.03], [0.125, 0.058], [0.185, 0.024], [0.108, -0.026], [-0.15, -0.022]];
      addMesh(g, polygonGeometry(bez.map(([x, y]) => [x * xf, y]), 0.07, 0.012), M.carbon, 0, 0, 0);
      addMesh(g, polygonGeometry(lens.map(([x, y]) => [x * xf, y]), 0.036, 0.008), M.head, 0, 0, 0.038);
      addMesh(g, roundedBoxGeometry(0.1, 0.014, 0.02, 0.006, 0.004), M.head, -xf * 0.02, -0.012, 0.06);
      addMesh(g, roundedBoxGeometry(0.045, 0.052, 0.03, 0.012, 0.006), M.amber, xf * 0.175, 0.012, 0.04);
    }
    const gg = anchorFasciaGroup(model, true, 1, 0, 0.765, 0);
    addMesh(gg, roundedBoxGeometry(1.02, 0.25, 0.065, 0.035, 0.014), M.chrome, 0, 0, 0);
    addMesh(gg, roundedBoxGeometry(0.975, 0.205, 0.05, 0.025, 0.01), M.black, 0, 0, 0.03);
    const meshTex = patternTexture('honey');
    const meshMat = new THREE.MeshStandardMaterial({ map: meshTex, roughness: 0.45, metalness: 0.45 });
    const mesh = addMesh(gg, new THREE.PlaneGeometry(0.90, 0.16), meshMat, 0, 0, 0.06);
    mesh.material.side = THREE.DoubleSide;
    const badgeTex = textPlaneTexture('V8', { w: 128, h: 48, color: '#f4f6f8', size: 36 });
    const badgeMat = new THREE.MeshBasicMaterial({ map: badgeTex, transparent: true, toneMapped: false });
    addMesh(gg, new THREE.PlaneGeometry(0.12, 0.046), badgeMat, 0.09, 0.006, 0.066);
    // twin hood vents (anchored to the power dome so they crumple with it)
    const hood = model.panels.get('hood');
    for (const side of [1, -1]) {
      const vg = new THREE.Group();
      const vz = s.cowlZ + (s.hoodFrontZ - s.cowlZ) * 0.68;
      const vx = side * 0.5;
      vg.position.set(vx, shape.hoodSurfaceY(vx, vz) + 0.012, vz);
      const eps = 0.04;
      vg.rotation.x = -Math.atan2(shape.hoodSurfaceY(vx, vz + eps) - shape.hoodSurfaceY(vx, vz - eps), eps * 2);
      vg.rotation.z = side * -0.04;
      addMesh(vg, roundedBoxGeometry(0.21, 0.022, 0.32, 0.025, 0.006), M.carbon, 0, 0, 0);
      for (let k = -1; k <= 1; k++) addMesh(vg, roundedBoxGeometry(0.16, 0.014, 0.024, 0.006, 0.004), M.black, 0, 0.014, k * 0.07);
      hood.addAttachment(vg, 0.25);
    }
  } else if (s.id === 'hyper') {
    const yL = 0.582;
    for (const side of [1, -1]) {
      const g = anchorFasciaGroup(model, true, side, side * 0.475, yL, 0.38, 0.24);
      const xf = popSign(true, side);
      const bez = [[-0.205, 0.055], [0.17, 0.085], [0.255, 0.035], [0.16, -0.05], [-0.15, -0.038]];
      const lens = [[-0.175, 0.032], [0.14, 0.056], [0.208, 0.028], [0.13, -0.022], [-0.125, -0.018]];
      addMesh(g, polygonGeometry(bez.map(([x, y]) => [x * xf, y]), 0.08, 0.012), M.carbon, 0, 0, 0);
      addMesh(g, polygonGeometry(lens.map(([x, y]) => [x * xf, y]), 0.036, 0.008), M.head, 0, 0, 0.044);
      addMesh(g, roundedBoxGeometry(0.15, 0.014, 0.02, 0.006, 0.004), M.head, -xf * 0.03, -0.008, 0.066);
      addMesh(g, roundedBoxGeometry(0.05, 0.04, 0.03, 0.012, 0.006), M.amber, xf * 0.19, 0.03, 0.046);
    }
    // front hood extractor vents
    const hood = model.panels.get('hood');
    for (const side of [1, -1]) {
      const vg = new THREE.Group();
      const vz = 1.72, vx = side * 0.46;
      vg.position.set(vx, shape.hoodSurfaceY(vx, vz) + 0.016, vz);
      vg.rotation.x = -Math.atan2(shape.hoodSurfaceY(vx, vz + 0.05) - shape.hoodSurfaceY(vx, vz - 0.05), 0.1);
      vg.rotation.y = side * 0.12;
      addMesh(vg, roundedBoxGeometry(0.24, 0.02, 0.34, 0.03, 0.006), M.carbon, 0, 0, 0);
      for (let k = -1; k <= 1; k++) addMesh(vg, roundedBoxGeometry(0.19, 0.014, 0.028, 0.006, 0.004), M.black, 0, 0.012, k * 0.078);
      hood.addAttachment(vg, 0.24);
    }
  }

  // Static intake / lamp details on the front bumper anchor (they detach with the bumper)
  if (!low) {
    const b = model.bumpers.front;
    if (s.id === 'modern') {
      const g = new THREE.Group(); g.position.set(0, 0.56, 0.102); b.anchor.add(g);
      addMesh(g, polygonGeometry([[-0.47, 0.06], [0.47, 0.06], [0.39, -0.065], [-0.39, -0.065]], 0.04, 0.008), M.black, 0, 0, 0);
      addMesh(g, roundedBoxGeometry(0.72, 0.016, 0.025, 0.006, 0.004), M.chrome, 0, 0.028, 0.03);
      for (const side of [1, -1]) {
        addMesh(g, roundedBoxGeometry(0.18, 0.07, 0.035, 0.025, 0.008), M.black, side * 0.70, 0.005, 0.01);
        addMesh(g, roundedBoxGeometry(0.12, 0.036, 0.03, 0.016, 0.006), M.head, side * 0.70, 0.005, 0.035);
      }
    } else if (s.id === 'muscle') {
      const g = new THREE.Group(); g.position.set(0, 0.565, 0.108); b.anchor.add(g);
      addMesh(g, roundedBoxGeometry(0.82, 0.115, 0.045, 0.035, 0.01), M.black, 0, 0, 0);
      const meshMat = new THREE.MeshStandardMaterial({ map: patternTexture('honey'), roughness: 0.45, metalness: 0.45, side: THREE.DoubleSide });
      addMesh(g, new THREE.PlaneGeometry(0.74, 0.085), meshMat, 0, 0, 0.028);
      for (const side of [1, -1]) {
        addMesh(g, roundedBoxGeometry(0.20, 0.062, 0.035, 0.02, 0.008), M.black, side * 0.71, 0.008, -0.015);
        addMesh(g, roundedBoxGeometry(0.15, 0.032, 0.03, 0.012, 0.006), M.head, side * 0.71, 0.008, 0.01);
      }
    } else if (s.id === 'hyper') {
      const g = new THREE.Group(); g.position.set(0, 0.475, 0.098); b.anchor.add(g);
      addMesh(g, polygonGeometry([[-0.62, 0.075], [0.62, 0.075], [0.52, -0.07], [-0.52, -0.07]], 0.045, 0.008), M.black, 0, 0, 0);
      const meshMat = new THREE.MeshStandardMaterial({ map: patternTexture('diag'), roughness: 0.45, metalness: 0.5, side: THREE.DoubleSide });
      addMesh(g, new THREE.PlaneGeometry(1.0, 0.105), meshMat, 0, 0, 0.028);
      addMesh(g, roundedBoxGeometry(1.08, 0.02, 0.03, 0.008, 0.004), M.carbon, 0, 0.082, 0.01);
    }
  }
}

/* ───────────────────────────── rear trim ───────────────────────────── */

function buildRearTrim(model) {
  const { spec: s, shape, materials: M, lowDetail: low } = model;
  const info = fasciaInfo(model, false);
  const P = s.profile;

  if (low) {
    for (const side of [1, -1]) {
      const g = anchorFasciaGroup(model, false, side, side * 0.60, info.topY - 0.18, 0.08, 0.2);
      addMesh(g, roundedBoxGeometry(0.25, 0.15, 0.045, 0.025, 0.008), M.black, 0, 0, 0.01);
      addMesh(g, roundedBoxGeometry(0.19, 0.105, 0.035, 0.015, 0.006), M.tail, 0, 0, 0.03);
    }
    return;
  }

  if (s.id === 'classic') {
    const yL = 0.79;
    for (const side of [1, -1]) {
      const g = anchorFasciaGroup(model, false, side, side * 0.615, yL, 0.16);
      const xf = popSign(false, side);
      addMesh(g, roundedBoxGeometry(0.44, 0.18, 0.06, 0.04, 0.012), M.chrome);
      addMesh(g, roundedBoxGeometry(0.385, 0.13, 0.04, 0.022, 0.008), M.black, 0, 0, 0.025);
      addMesh(g, roundedBoxGeometry(0.12, 0.104, 0.036, 0.018, 0.008), M.tail, xf * 0.115, 0, 0.043);
      addMesh(g, roundedBoxGeometry(0.055, 0.104, 0.036, 0.012, 0.008), M.amber, xf * 0.018, 0, 0.043);
      addMesh(g, roundedBoxGeometry(0.012, 0.116, 0.022, 0.004, 0.003), M.chrome, xf * 0.05, 0, 0.058);
      addMesh(g, roundedBoxGeometry(0.05, 0.104, 0.036, 0.012, 0.008), M.head, xf * -0.045, 0, 0.043);
      addMesh(g, roundedBoxGeometry(0.012, 0.116, 0.022, 0.004, 0.003), M.chrome, xf * -0.078, 0, 0.058);
      addMesh(g, roundedBoxGeometry(0.11, 0.104, 0.036, 0.018, 0.008), M.tail, xf * -0.138, 0, 0.043);
    }
  } else if (s.id === 'modern') {
    const yL = 0.82;
    for (const side of [1, -1]) {
      const g = anchorFasciaGroup(model, false, side, side * 0.605, yL, 0.25);
      const xf = popSign(false, side);
      addMesh(g, roundedBoxGeometry(0.46, 0.18, 0.06, 0.04, 0.012), M.paintDark);
      addMesh(g, roundedBoxGeometry(0.41, 0.135, 0.042, 0.026, 0.01), M.black, 0, 0, 0.026);
      addMesh(g, roundedBoxGeometry(0.28, 0.095, 0.036, 0.022, 0.008), M.tail, xf * 0.045, 0, 0.046);
      addMesh(g, roundedBoxGeometry(0.075, 0.095, 0.04, 0.018, 0.008), M.head, xf * -0.13, 0, 0.048);
      addMesh(g, roundedBoxGeometry(0.06, 0.095, 0.04, 0.016, 0.008), M.amber, xf * 0.165, 0, 0.046);
    }
  } else if (s.id === 'muscle') {
    const yL = 0.825;
    for (const side of [1, -1]) {
      const g = anchorFasciaGroup(model, false, side, side * 0.64, yL, 0.20);
      const xf = popSign(false, side);
      // race-track style wrap-around LED tail lamp
      const bez = [[-0.14, 0.075], [0.21, 0.05], [0.25, -0.02], [0.2, -0.07], [-0.15, -0.055]];
      const lens = [[-0.12, 0.05], [0.185, 0.032], [0.215, -0.02], [0.17, -0.045], [-0.13, -0.032]];
      addMesh(g, polygonGeometry(bez.map(([x, y]) => [x * xf, y]), 0.07, 0.012), M.carbon, 0, 0, 0);
      addMesh(g, polygonGeometry(lens.map(([x, y]) => [x * xf, y]), 0.038, 0.008), M.tail, 0, 0, 0.04);
      addMesh(g, roundedBoxGeometry(0.20, 0.024, 0.03, 0.01, 0.006), M.tail, xf * 0.035, -0.003, 0.065);
    }
    // black tail panel bridge
    const bg = anchorFasciaGroup(model, false, 1, 0, 0.825, 0);
    addMesh(bg, roundedBoxGeometry(0.72, 0.13, 0.05, 0.03, 0.01), M.carbon, 0, 0, 0);
  } else if (s.id === 'hyper') {
    const yL = 0.775;
    for (const side of [1, -1]) {
      const g = anchorFasciaGroup(model, false, side, side * 0.56, yL, 0.30, 0.25);
      const xf = popSign(false, side);
      const bez = [[-0.24, 0.038], [0.2, 0.05], [0.25, 0.014], [0.2, -0.035], [-0.23, -0.028]];
      const lens = [[-0.21, 0.02], [0.175, 0.032], [0.215, 0.012], [0.17, -0.018], [-0.20, -0.016]];
      addMesh(g, polygonGeometry(bez.map(([x, y]) => [x * xf, y]), 0.075, 0.012), M.carbon, 0, 0, 0);
      addMesh(g, polygonGeometry(lens.map(([x, y]) => [x * xf, y]), 0.036, 0.008), M.tail, 0, 0, 0.043);
      addMesh(g, roundedBoxGeometry(0.22, 0.018, 0.025, 0.008, 0.004), M.tail, xf * 0.025, 0.0, 0.065);
    }
    const bg = anchorFasciaGroup(model, false, 1, 0, yL, 0, 0.25);
    addMesh(bg, roundedBoxGeometry(0.56, 0.1, 0.055, 0.028, 0.01), M.carbon, 0, 0, 0);
    const badgeTex = textPlaneTexture('HYPER', { w: 256, h: 64, color: '#f5f7fa', size: 38 });
    addMesh(bg, new THREE.PlaneGeometry(0.30, 0.06), new THREE.MeshBasicMaterial({ map: badgeTex, transparent: true, toneMapped: false }), 0, 0.004, 0.034);
  }

  // License plates & model badges
  const plateY = s.id === 'classic' ? 0.80 : s.id === 'modern' ? 0.82 : null;
  if (plateY !== null) {
    const cg = anchorFasciaGroup(model, false, 1, 0, plateY, 0);
    const plate = makePlate(model, s.id === 'classic' ? 'CRASH 90' : 'CRASH 04');
    plate.position.set(0, 0, 0.014);
    cg.add(plate);
  }
  if (s.id === 'muscle' || s.id === 'hyper') {
    const plate = makePlate(model, s.id === 'muscle' ? 'V8 6.2L' : 'MID V8');
    const b = model.bumpers.rear;
    plate.position.set(0, s.id === 'muscle' ? 0.585 : 0.565, s.id === 'muscle' ? -0.098 : -0.105);
    plate.rotation.y = Math.PI;
    b.anchor.add(plate);
  }
  const badgeY = { classic: 0.915, modern: 0.935, muscle: 0.938, hyper: 0.775 }[s.id];
  if (s.id !== 'hyper') {
    const texts = { classic: 'CLASSIC 300', modern: '2004 SE', muscle: 'V8  6.2' };
    const bg = anchorFasciaGroup(model, false, 1, 0, badgeY, 0);
    const tex = textPlaneTexture(texts[s.id], { w: 512, h: 64, color: s.id === 'muscle' ? '#f7f8fa' : '#e9edf0', size: 34 });
    addMesh(bg, new THREE.PlaneGeometry(0.34, 0.043), new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false }), 0, 0, 0.012);
  }

  // Trunk-lid trailing lip / brightwork
  {
    const trunk = model.panels.get('trunk');
    const tz = s.trunkRearZ + 0.035;
    const tw = shape.deckHalf(tz);
    const g = new THREE.Group();
    g.position.set(0, shape.deckSurfaceY(0, tz) + 0.008, tz);
    const mat = s.id === 'classic' ? M.chrome : (s.id === 'modern' ? M.paintDark : M.carbon);
    addMesh(g, roundedBoxGeometry(tw * 1.52, 0.022, 0.05, 0.014, 0.006), mat, 0, 0, 0);
    trunk.addAttachment(g, 0.2);
  }

  // Hypercar: engine-cover louvres + big rear aero wing
  if (s.id === 'hyper') {
    const trunk = model.panels.get('trunk');
    const lg = new THREE.Group();
    const lz = -1.72;
    lg.position.set(0, shape.deckSurfaceY(0, lz) + 0.02, lz);
    for (let i = -2; i <= 2; i++) {
      addMesh(lg, roundedBoxGeometry(0.76, 0.024, 0.06, 0.012, 0.006), M.carbon, 0, 0.004 + Math.abs(i) * 0.001, i * 0.085, -0.18);
    }
    trunk.addAttachment(lg, 0.2);

    const wg = new THREE.Group();
    const wz = -2.25;
    wg.position.set(0, 1.23, wz);
    addMesh(wg, roundedBoxGeometry(1.78, 0.05, 0.34, 0.06, 0.016), M.carbon, 0, 0, -0.02, -0.12);
    addMesh(wg, roundedBoxGeometry(1.70, 0.022, 0.05, 0.012, 0.006), M.paint, 0, 0.028, 0.145, -0.12);
    for (const side of [1, -1]) {
      addMesh(wg, roundedBoxGeometry(0.04, 0.3, 0.14, 0.02, 0.008), M.carbon, side * 0.5, -0.16, -0.02, 0.16);
      addMesh(wg, roundedBoxGeometry(0.028, 0.19, 0.42, 0.03, 0.008), M.carbon, side * 0.89, 0.035, -0.02, -0.1);
    }
    trunk.addAttachment(wg, 0.22);

    // rear buttress fins flowing from roof to tail
    for (const side of [1, -1]) {
      const q = model.panels.get(side > 0 ? 'quarterRR' : 'quarterRL');
      if (!q) continue;
      const fg = new THREE.Group();
      const fz = -1.95;
      const fx = side * (shape.sideX(fz, shape.sideTopY(fz)) - 0.07);
      fg.position.set(fx, shape.deckSurfaceY(fx, fz) + 0.035, fz);
      addMesh(fg, roundedBoxGeometry(0.055, 0.11, 0.64, 0.03, 0.008), M.carbon, 0, 0, 0, 0.06);
      q.addAttachment(fg, 0.22);
    }
  }
}

/* ───────────────────────────── wheels, rims & hubcaps ───────────────────────────── */

function radialMesh(parent, geo, mat, side, angle, radius, xOff) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(side * xOff, Math.sin(angle) * radius, Math.cos(angle) * radius);
  m.rotation.x = -angle;
  parent.add(m);
  return m;
}

function buildWheels(model) {
  const { spec: s, shape, materials: M, lowDetail: low } = model;
  const r = s.wheelR, w = s.wheelW, rimR = r * 0.65, trackHalf = s.track / 2;
  const positions = [
    { front: true, side: 1, z: s.axleFrontZ, x: trackHalf },
    { front: true, side: -1, z: s.axleFrontZ, x: -trackHalf },
    { front: false, side: 1, z: s.axleRearZ, x: trackHalf },
    { front: false, side: -1, z: s.axleRearZ, x: -trackHalf },
  ];
  const tyreProfile = [
    new THREE.Vector2(rimR * 1.01, -w * 0.46), new THREE.Vector2(r * 0.88, -w * 0.5),
    new THREE.Vector2(r * 0.972, -w * 0.41), new THREE.Vector2(r, -w * 0.22),
    new THREE.Vector2(r, w * 0.22), new THREE.Vector2(r * 0.972, w * 0.41),
    new THREE.Vector2(r * 0.88, w * 0.5), new THREE.Vector2(rimR * 1.01, w * 0.46),
  ];
  const tyreGeo = new THREE.LatheGeometry(tyreProfile, low ? 16 : 30);
  tyreGeo.rotateZ(Math.PI / 2);

  model.hubcaps = [];
  for (const cfg of positions) {
    const pivot = new THREE.Group();
    pivot.position.set(cfg.x, r, cfg.z);
    model.body.add(pivot);
    const spin = new THREE.Group();
    pivot.add(spin);

    const tyre = new THREE.Mesh(tyreGeo, M.tire);
    tyre.castShadow = true; tyre.receiveShadow = true;
    spin.add(tyre);

    const side = cfg.side;
    const outerFace = side * (w * 0.36);

    // dark inner barrel / steel wheel
    const barrelMat = (s.wheelFace === 'hubcap') ? M.rimSteel : M.black;
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(rimR, rimR, w * 0.82, low ? 14 : 24, 1, true), barrelMat);
    barrel.rotation.z = Math.PI / 2;
    spin.add(barrel);

    // outer rim lip
    const lip = new THREE.Mesh(new THREE.TorusGeometry(rimR * 0.985, w * 0.045 + 0.008, 8, low ? 16 : 26), s.wheelFace === 'hubcap' ? M.rimSteel : M.silver);
    lip.rotation.y = Math.PI / 2;
    lip.position.x = side * (w * 0.44);
    spin.add(lip);

    if (s.wheelFace === 'hubcap') {
      // black steel wheel face underneath the hubcap
      const steel = new THREE.Mesh(new THREE.CylinderGeometry(rimR * 0.93, rimR * 0.93, 0.03, low ? 14 : 24), M.rimSteel);
      steel.rotation.z = Math.PI / 2;
      steel.position.x = side * (w * 0.24);
      spin.add(steel);
      for (let i = 0; i < 5; i++) {
        const a = i / 5 * TAU + 0.3;
        const lug = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.045, 6), M.silver);
        lug.rotation.z = Math.PI / 2;
        lug.position.set(side * (w * 0.26), Math.sin(a) * rimR * 0.42, Math.cos(a) * rimR * 0.42);
        spin.add(lug);
      }
      if (!low) {
        // hubcap group: can detach and roll away
        const cap = new THREE.Group();
        cap.position.x = side * (w * 0.5 + 0.01);
        spin.add(cap);
        const capMat = s.hubcapStyle === 'chrome' ? M.chrome : M.silver;
        const dish = new THREE.Mesh(new THREE.CylinderGeometry(rimR * 0.56, rimR * 1.02, 0.055, 24), capMat);
        dish.rotation.z = -side * Math.PI / 2;
        dish.castShadow = true;
        cap.add(dish);
        const ring = new THREE.Mesh(new THREE.TorusGeometry(rimR * 1.0, 0.022, 8, 26), capMat);
        ring.rotation.y = Math.PI / 2;
        cap.add(ring);
        const ribs = s.hubcapStyle === 'chrome' ? 10 : 7;
        for (let i = 0; i < ribs; i++) {
          const a = i / ribs * TAU;
          const rad = rimR * 0.60, len = rimR * 0.28;
          const rib = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.034, len), capMat);
          rib.position.set(side * 0.012, Math.sin(a) * rad, Math.cos(a) * rad);
          rib.rotation.x = -a;
          cap.add(rib);
        }
        const center = new THREE.Mesh(new THREE.CylinderGeometry(rimR * 0.17, rimR * 0.2, 0.04, 12), capMat);
        center.rotation.z = -side * Math.PI / 2;
        center.position.x = side * 0.035;
        cap.add(center);
        if (s.hubcapStyle === 'chrome') {
          const band = new THREE.Mesh(new THREE.TorusGeometry(rimR * 0.72, 0.018, 6, 24), M.chrome);
          band.rotation.y = Math.PI / 2; band.position.x = side * 0.024;
          cap.add(band);
        }
        const hc = { group: cap, wheel: null, index: model.hubcaps.length, side, radius: rimR * 1.02 };
        model.hubcaps.push(hc);
        cap.userData.hubcap = hc;
      }
    } else {
      // alloy wheel with brake disc & caliper
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(rimR * 0.72, rimR * 0.72, 0.024, low ? 12 : 24), M.silver);
      disc.rotation.z = Math.PI / 2;
      disc.position.x = side * (w * 0.10);
      spin.add(disc);
      if (!low) {
        const caliper = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.19, 0.095), new THREE.MeshStandardMaterial({ color: s.colors.caliper, roughness: 0.38, metalness: 0.4 }));
        caliper.position.set(side * (w * 0.12), 0.08, cfg.front ? 0.09 : -0.09);
        pivot.add(caliper);
      }
      const faceX = side * (w * 0.40);
      const spokeMat = s.wheelFace === 'alloy5' ? M.silver : new THREE.MeshStandardMaterial({ color: 0x14171c, metalness: 0.82, roughness: 0.24, envMapIntensity: 1.25 });
      if (s.wheelFace === 'alloy5') {
        const hub = new THREE.Mesh(new THREE.CylinderGeometry(rimR * 0.26, rimR * 0.28, 0.075, 18), M.silver);
        hub.rotation.z = Math.PI / 2; hub.position.x = faceX; spin.add(hub);
        for (let i = 0; i < 5; i++) {
          const a = i / 5 * TAU + 0.12;
          const spokeLen = rimR * 0.69, depth = 0.06, tang = low ? 0.13 : 0.115;
          const geo = roundedBoxGeometry(depth, tang, spokeLen, 0.02, 0.008);
          radialMesh(spin, geo, spokeMat, side, a, rimR * 0.55, w * 0.405);
        }
        for (let i = 0; i < 5; i++) {
          const a = i / 5 * TAU + 0.12 + 0.36;
          const lug = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.05, 6), M.chrome);
          lug.rotation.z = Math.PI / 2;
          lug.position.set(side * (w * 0.445), Math.sin(a) * rimR * 0.17, Math.cos(a) * rimR * 0.17);
          spin.add(lug);
        }
        if (!low) {
          const ring = new THREE.Mesh(new THREE.TorusGeometry(rimR * 0.72, 0.022, 6, 24), M.silver);
          ring.rotation.y = Math.PI / 2; ring.position.x = faceX; spin.add(ring);
        }
      } else {
        // black multi-spoke hypercar wheel with a machined lip and center cap
        const hub = new THREE.Mesh(new THREE.CylinderGeometry(rimR * 0.2, rimR * 0.24, 0.07, 16), M.carbon);
        hub.rotation.z = Math.PI / 2; hub.position.x = faceX; spin.add(hub);
        const capRing = new THREE.Mesh(new THREE.TorusGeometry(rimR * 0.21, 0.018, 6, 20), M.silver);
        capRing.rotation.y = Math.PI / 2; capRing.position.x = side * (w * 0.40 + 0.04); spin.add(capRing);
        const count = low ? 5 : 10;
        for (let i = 0; i < count; i++) {
          const a = (i / count) * TAU + (i % 2 ? 0.085 : -0.085);
          const spokeLen = rimR * 0.7, depth = 0.052, tang = 0.05;
          const geo = roundedBoxGeometry(depth, tang, spokeLen, 0.018, 0.007);
          radialMesh(spin, geo, spokeMat, side, a, rimR * 0.56, w * 0.405);
        }
        if (!low) {
          const lip2 = new THREE.Mesh(new THREE.TorusGeometry(rimR * 0.9, 0.014, 6, 26), M.silver);
          lip2.rotation.y = Math.PI / 2; lip2.position.x = side * (w * 0.435); spin.add(lip2);
        }
      }
    }

    model.wheels.push({
      pivot, spin, front: cfg.front, side, x: cfg.x, y: r, z: cfg.z, radius: r, width: w,
    });
  }
  for (const cap of model.hubcaps) {
    const wh = model.wheels.find((wh) => wh.spin === cap.group.parent);
    cap.wheel = wh;
    if (wh) wh.hubcap = cap;
  }

  // wheel-arch liners (black trim arcs around each wheel opening)
  for (const wh of model.wheels) {
    const az = wh.z;
    let archX = 0;
    for (let yy = r - 0.12; yy <= r + 0.42; yy += 0.06) archX = Math.max(archX, shape.sideX(az, yy));
    archX = Math.max(archX, shape.sideX(az, r)) + 0.012;
    const disc = new THREE.Mesh(new THREE.CircleGeometry(r + 0.075, low ? 14 : 24, 0, Math.PI), M.black);
    disc.rotation.y = wh.side * Math.PI / 2;
    disc.position.set(wh.side * archX, r + 0.02, az);
    disc.castShadow = false;
    model.body.add(disc);
    const eyebrow = new THREE.Mesh(new THREE.TorusGeometry(r + 0.075, 0.022, 6, low ? 14 : 22, Math.PI), M.paintDark);
    eyebrow.rotation.y = wh.side * Math.PI / 2;
    eyebrow.position.set(wh.side * (archX + 0.006), r + 0.02, az);
    model.body.add(eyebrow);
  }
}

/* ───────────────────────────── interior ───────────────────────────── */

function buildInterior(model) {
  const { spec: s, shape, materials: M, body, lowDetail: low } = model;
  if (low) return;
  const g = new THREE.Group();
  g.name = 'interior';
  body.add(g);
  const interiorMat = (m) => { m.castShadow = false; m.receiveShadow = true; return m; };
  const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) => {
    const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
    m.castShadow = false; m.receiveShadow = true; g.add(m); return m;
  };
  const { cowlZ, cabinRearBaseZ, bottomY, beltY, roofY, roofRearZ } = s;
  const cabLen = cowlZ - cabinRearBaseZ;
  const seatBaseY = bottomY + (s.id === 'hyper' ? 0.25 : 0.29);
  const backH = s.id === 'hyper' ? 0.46 : 0.56;

  // floor pan
  add(roundedBoxGeometry(s.W * 0.7, 0.07, cabLen * 0.92, 0.08, 0.02), M.interior2, 0, bottomY + 0.08, (cowlZ + cabinRearBaseZ) / 2);
  // dashboard + instrument binnacle + center screen
  const dashZ = cowlZ - 0.2;
  add(roundedBoxGeometry(shape.shoulderX(cowlZ) * 1.55, 0.2, 0.34, 0.09, 0.035), M.interior2, 0, beltY - 0.07, dashZ);
  add(roundedBoxGeometry(shape.shoulderX(cowlZ) * 1.62, 0.065, 0.27, 0.07, 0.025), M.interior, 0, beltY + 0.035, dashZ + 0.02);
  const screen = add(roundedBoxGeometry(0.25, 0.11, 0.03, 0.025, 0.01), M.black, 0.02, beltY + 0.045, dashZ - 0.155);
  add(new THREE.PlaneGeometry(0.2, 0.075), new THREE.MeshBasicMaterial({ color: 0x1b7ea8, toneMapped: false }), 0.02, beltY + 0.045, dashZ - 0.172, 0, Math.PI, 0);

  // steering wheel (driver on the left)
  const sx = -shape.shoulderX(cowlZ) * 0.46;
  const swGroup = new THREE.Group();
  swGroup.position.set(sx, beltY + 0.07, dashZ - 0.24);
  swGroup.rotation.x = 0.32;
  g.add(swGroup);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.155, 0.026, 8, 26), M.interior2); rim.castShadow = false; swGroup.add(rim);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.06, 0.04, 12), M.interior); hub.rotation.x = Math.PI / 2; swGroup.add(hub);
  for (const a of [0, Math.PI, Math.PI / 2]) {
    const sp = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.14, 0.025), M.interior);
    sp.position.set(Math.cos(a) * 0.07, Math.sin(a) * 0.07, 0); sp.rotation.z = a; sp.castShadow = false; swGroup.add(sp);
  }
  const col = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.3, 10), M.interior2);
  col.position.set(sx, beltY - 0.015, dashZ - 0.1); col.rotation.x = Math.PI / 2; col.castShadow = false; g.add(col);

  // seats
  const makeSeat = (x, z, wide = false, scale = 1) => {
    const sg = new THREE.Group();
    sg.position.set(x, seatBaseY, z);
    g.add(sg);
    const w = (wide ? 0.64 : 0.46) * scale;
    const cushion = new THREE.Mesh(roundedBoxGeometry(w, 0.14 * scale, 0.5 * scale, 0.065, 0.025), M.interior);
    cushion.position.set(0, 0.05 * scale, 0.0); cushion.castShadow = false; cushion.receiveShadow = true; sg.add(cushion);
    const sideBol = (sx2) => {
      const b = new THREE.Mesh(roundedBoxGeometry(0.075 * scale, 0.11 * scale, 0.44 * scale, 0.045, 0.02), M.interior2);
      b.position.set(sx2, 0.09 * scale, 0.0); sg.add(b);
    };
    sideBol(-w / 2 + 0.03); sideBol(w / 2 - 0.03);
    const back = new THREE.Mesh(roundedBoxGeometry(w, backH * scale, 0.14 * scale, 0.075, 0.03), M.interior);
    back.position.set(0, 0.09 * scale + (backH * scale) / 2, -0.25 * scale); back.rotation.x = -0.15; back.castShadow = false; back.receiveShadow = true; sg.add(back);
    // center insert stripe
    const insert = new THREE.Mesh(roundedBoxGeometry(w * 0.46, backH * scale * 0.7, 0.025, 0.025, 0.012), M.interior2);
    insert.position.set(0, 0.12 * scale + (backH * scale) / 2, -0.25 * scale - 0.077 * scale); insert.rotation.x = -0.15; sg.add(insert);
    const hr = new THREE.Mesh(roundedBoxGeometry(wide ? 0.3 * scale : 0.26 * scale, 0.15 * scale, 0.11 * scale, 0.05, 0.022), M.interior);
    hr.position.set(0, 0.13 * scale + backH * scale + 0.11 * scale, -0.33 * scale); hr.rotation.x = -0.15; hr.castShadow = false; sg.add(hr);
    return sg;
  };
  const frontZ = lerp(cowlZ, cabinRearBaseZ, 0.38);
  const seatSpread = s.id === 'hyper' ? 0.39 : 0.39;
  makeSeat(-seatSpread, frontZ, false, s.id === 'hyper' ? 0.92 : 1.0);
  makeSeat(seatSpread, frontZ, false, s.id === 'hyper' ? 0.92 : 1.0);
  if (s.doors === 4) {
    const rearZ = lerp(cowlZ, cabinRearBaseZ, 0.75);
    makeSeat(-0.38, rearZ, false, 0.95);
    makeSeat(0.38, rearZ, false, 0.95);
    // small jump seat / armrest between rear seats
    add(roundedBoxGeometry(0.22, 0.34, 0.42, 0.06, 0.025), M.interior2, 0, seatBaseY + 0.22, rearZ - 0.24, -0.15);
  } else {
    // mid-engine bulkhead behind the seats
    add(roundedBoxGeometry(shape.shoulderX(0.0) * 1.5, beltY - 0.25, 0.1, 0.04, 0.02), M.interior2, 0, (beltY + bottomY) / 2, lerp(frontZ, cabinRearBaseZ, 0.82) - 0.25);
  }
  // center console + shifter
  add(roundedBoxGeometry(0.2, 0.2, cabLen * 0.58, 0.055, 0.025), M.interior2, 0, seatBaseY + 0.08, (frontZ + cabinRearBaseZ * 0.5) / 2 + 0.03);
  add(roundedBoxGeometry(0.085, 0.14, 0.085, 0.035, 0.015), M.black, 0, seatBaseY + 0.23, frontZ + 0.08);
  add(roundedBoxGeometry(0.03, 0.2, 0.03, 0.012, 0.006), M.silver, 0, seatBaseY + 0.31, frontZ + 0.08, 0.18);
}

/* ───────────────────────────── exterior dressing ───────────────────────────── */

function buildDressing(model) {
  const { spec: s, shape, materials: M, body, lowDetail: low } = model;
  if (low) return;
  const { beltY, cowlZ, bottomY, roofY } = s;
  const halfL = s.L / 2;

  // side mirrors anchored to the front doors
  for (const side of [1, -1]) {
    const sfx = side > 0 ? 'R' : 'L';
    const door = model.panels.get(`doorR${sfx}`);
    if (!door) continue;
    const mz = cowlZ - 0.10, my = beltY + 0.085;
    const g = new THREE.Group();
    g.position.set(side * (shape.sideX(mz, my) + 0.13), my, mz);
    g.rotation.y = -side * 0.12;
    const mat = s.id === 'hyper' ? M.carbon : (s.id === 'muscle' ? M.black : M.paint);
    addMesh(g, roundedBoxGeometry(0.17, 0.105, 0.105, 0.045, 0.022), mat, 0, 0.02, 0);
    addMesh(g, roundedBoxGeometry(0.125, 0.075, 0.02, 0.03, 0.01), M.black, 0, 0.02, -0.056);
    const mirrorFace = addMesh(g, new THREE.PlaneGeometry(0.11, 0.062), new THREE.MeshStandardMaterial({ color: 0x9bbbd0, metalness: 0.95, roughness: 0.08 }), 0, 0.02, -0.069, 0, Math.PI, 0);
    // support arm
    addMesh(g, roundedBoxGeometry(0.13, 0.032, 0.045, 0.016, 0.008), M.carbon, -side * 0.105, -0.025, 0.015, 0, 0, side * 0.12);
    door.addAttachment(g, 0.24);
  }

  // door handles
  const handleMat = s.id === 'classic' || s.id === 'modern' ? M.chrome : (s.id === 'hyper' ? M.carbon : M.black);
  const handleFor = (panelName, z, side) => {
    const p = model.panels.get(panelName);
    if (!p) return;
    const y = beltY - 0.145;
    const g = new THREE.Group();
    g.position.set(side * (shape.sideX(z, y) + 0.018), y, z);
    g.rotation.y = side * 0.08;
    addMesh(g, roundedBoxGeometry(0.034, 0.036, s.id === 'hyper' ? 0.2 : 0.165, 0.014, 0.007), handleMat, 0, 0, 0);
    if (s.id === 'classic') addMesh(g, roundedBoxGeometry(0.02, 0.05, 0.06, 0.012, 0.006), M.chrome, -side * 0.012, -0.008, 0.065);
    p.addAttachment(g, 0.22);
  };
  for (const side of [1, -1]) {
    const sfx = side > 0 ? 'R' : 'L';
    if (s.doors === 4) {
      handleFor(`doorR${sfx}`, s.bPillarZ + 0.24, side);
      handleFor(`doorRr${sfx}`, s.doorEndZ + 0.24, side);
    } else {
      handleFor(`doorR${sfx}`, s.doorEndZ + 0.3, side);
    }
  }

  // rocker / side skirt trim
  for (const side of [1, -1]) {
    const z0 = s.doorEndZ + 0.05, z1 = s.doorStartZ - 0.05;
    const zc = (z0 + z1) / 2;
    const x = shape.sideX(zc, bottomY + 0.04) + 0.013;
    const mat = s.id === 'classic' ? M.chrome : M.carbon;
    const skirt = addMesh(body, roundedBoxGeometry(0.035, 0.085, Math.abs(z1 - z0), 0.02, 0.01), mat, side * x, bottomY + 0.015, zc);
  }

  // Hypercar side intakes + carbon blades anchored to the rear quarters
  if (s.id === 'hyper') {
    for (const side of [1, -1]) {
      const q = model.panels.get(side > 0 ? 'quarterRR' : 'quarterRL');
      const z = -0.98, y = 0.68;
      const x = shape.sideX(z, y);
      const g = new THREE.Group();
      g.position.set(side * (x + 0.025), y, z);
      g.rotation.y = side * 0.08;
      addMesh(g, roundedBoxGeometry(0.06, 0.27, 0.52, 0.09, 0.03), M.black, 0, 0, 0, 0, 0, side * -0.08);
      addMesh(g, roundedBoxGeometry(0.075, 0.028, 0.6, 0.02, 0.008), M.carbon, side * 0.012, -0.14, 0.02);
      addMesh(g, roundedBoxGeometry(0.07, 0.03, 0.48, 0.02, 0.008), M.carbon, side * 0.012, 0.11, 0.02);
      // intake mouth
      addMesh(g, roundedBoxGeometry(0.05, 0.14, 0.3, 0.04, 0.02), M.carbon, side * 0.035, -0.015, 0.08);
      if (q) q.addAttachment(g, 0.25);
    }
  }

  // Muscle: fender vents behind the front wheels
  if (s.id === 'muscle') {
    for (const side of [1, -1]) {
      const p = model.panels.get(side > 0 ? 'fenderFR' : 'fenderFL');
      if (!p) continue;
      const z = s.axleFrontZ - s.wheelR - 0.26, y = beltY - 0.16;
      const g = new THREE.Group();
      g.position.set(side * (shape.sideX(z, y) + 0.02), y, z);
      g.rotation.y = side * 1.25;
      addMesh(g, roundedBoxGeometry(0.12, 0.035, 0.2, 0.016, 0.008), M.black, 0, 0.035, 0);
      addMesh(g, roundedBoxGeometry(0.12, 0.035, 0.2, 0.016, 0.008), M.black, 0, -0.03, 0);
      p.addAttachment(g, 0.2);
    }
  }

  // Exhaust tips
  {
    const tips = [];
    if (s.id === 'hyper') {
      for (const x of [-0.24, -0.12, 0.12, 0.24]) tips.push({ x, y: 0.56, z: -halfL - 0.04, r: 0.046, len: 0.19, mat: M.chrome });
    } else if (s.id === 'muscle') {
      for (const x of [-0.58, -0.46, 0.46, 0.58]) tips.push({ x, y: bottomY + 0.045, z: -halfL - 0.02, r: 0.042, len: 0.18, mat: M.chrome });
    } else {
      for (const x of [-0.5, 0.5]) tips.push({ x, y: bottomY + 0.035, z: -halfL - 0.008, r: 0.035, len: 0.17, mat: M.chrome });
    }
    for (const t of tips) {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(t.r, t.r * 0.92, t.len, 14, 1, true), t.mat);
      m.rotation.x = Math.PI / 2; m.position.set(t.x, t.y, t.z); m.castShadow = false; body.add(m);
      const inner = new THREE.Mesh(new THREE.CircleGeometry(t.r * 0.86, 14), M.black);
      inner.position.set(t.x, t.y, t.z - t.len / 2 + 0.01); inner.rotation.y = Math.PI; body.add(inner);
    }
  }

  // Hyper: roof-mounted air scoop behind the canopy
  if (s.id === 'hyper') {
    const g = new THREE.Group();
    g.position.set(0, roofY + 0.005, -0.58);
    addMesh(g, roundedBoxGeometry(0.22, 0.09, 0.42, 0.04, 0.018), M.carbon, 0, 0, -0.1);
    addMesh(g, new THREE.PlaneGeometry(0.16, 0.05), M.black, 0, 0.0, -0.315, 0, Math.PI, 0);
    model.panels.get('roof').addAttachment(g, 0.2);
  }

  // Soft contact shadow blob under the car
  {
    const tex = canvasTexture(128, 128, (ctx, w, h) => {
      const gr = ctx.createRadialGradient(w / 2, h / 2, 4, w / 2, h / 2, w / 2);
      gr.addColorStop(0, 'rgba(0,0,0,0.72)'); gr.addColorStop(0.55, 'rgba(0,0,0,0.42)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = gr; ctx.fillRect(0, 0, w, h);
    }, { anisotropy: 2 });
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.52, depthWrite: false, toneMapped: false });
    const blob = new THREE.Mesh(new THREE.PlaneGeometry(s.W * 1.32, s.L * 1.12), mat);
    blob.rotation.x = -Math.PI / 2;
    blob.position.y = 0.025;
    blob.renderOrder = 1;
    model.root.add(blob);
    model.shadowBlob = blob;
  }
}
