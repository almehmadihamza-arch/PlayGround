import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { clamp, lerp, smoothstep, rand, randSign, damp, TAU, _q1, subdividedBox } from './util.js';
import { terrainHeightAt } from './layout.js';
import { stepHubcapPhysics, initHubcapPhysics } from './effects.js';
import { batchTree } from './batch.js';

const _p = new THREE.Vector3();
const _d = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);

function mkMesh(geo, mat, opts = {}) {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = opts.cast ?? true;
  m.receiveShadow = opts.receive ?? true;
  if (opts.pos) m.position.set(opts.pos[0], opts.pos[1], opts.pos[2]);
  if (opts.rot) m.rotation.set(opts.rot[0], opts.rot[1], opts.rot[2]);
  if (opts.scale) m.scale.set(opts.scale[0], opts.scale[1], opts.scale[2]);
  if (opts.parent) opts.parent.add(m);
  if (opts.name) m.name = opts.name;
  return m;
}

function boxMesh(w, h, d, mat, x, y, z, parent, opts = {}) {
  return mkMesh(new THREE.BoxGeometry(w, h, d), mat, { ...opts, pos: [x, y, z], parent });
}

/** Parametric grid surface. fn(u,v) -> [x,y,z] with u,v in 0..1. */
function gridGeo(nu, nv, fn, uvScale = null) {
  const pos = [], uv = [], idx = [];
  for (let j = 0; j <= nv; j++) {
    const v = j / nv;
    for (let i = 0; i <= nu; i++) {
      const u = i / nu;
      const p = fn(u, v);
      pos.push(p[0], p[1], p[2]);
      if (uvScale) uv.push((u - 0.5) * uvScale[0] + 0.5, v * uvScale[1]);
      else uv.push(u, v);
    }
  }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Height of the wheel-arch lip at body z (panel bottom edge). */
function archBottomAt(z, axleZ, wheelR, extra = 0.085, floor = 0.4) {
  const R = wheelR + extra, cy = wheelR + 0.02, dz = z - axleZ;
  const d2 = R * R - dz * dz;
  if (d2 <= 0) return floor;
  return Math.max(floor, cy + Math.sqrt(d2));
}

function triangleWave(x) {
  const f = x - Math.floor(x);
  return 1 - Math.abs(2 * f - 1);
}

/** Rectangular structural beam between p0 and p1 with segments along its length. */
function beamMesh(p0, p1, w, d, mat, segments = 4, parent = null, opts = {}) {
  const dir = new THREE.Vector3().subVectors(p1, p0);
  const len = dir.length();
  const geo = new THREE.BoxGeometry(w, len, d, 1, segments, 1);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.copy(p0).add(p1).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(Y, dir.normalize());
  mesh.castShadow = opts.cast ?? true;
  mesh.receiveShadow = opts.receive ?? true;
  mesh.userData.beamLen = len;
  if (parent) parent.add(mesh);
  return mesh;
}

/* ------------------------- shared wheel geometry ------------------------- */
let _hubcapCache = null;
function hubcapGeometry() {
  if (_hubcapCache) return _hubcapCache;
  const silver = [];
  const add = (geo, m) => { geo.applyMatrix4(m); silver.push(geo); };
  // Stamped dish (local +X is outward)
  const profile = [
    [0.0, 0.036], [0.028, 0.036], [0.032, 0.041], [0.06, 0.034], [0.098, 0.026],
    [0.142, 0.016], [0.174, 0.006], [0.194, -0.004], [0.206, -0.018], [0.207, -0.03], [0.2, -0.041],
  ].map(([r, h]) => new THREE.Vector2(Math.max(0.0001, r), h));
  const dish = new THREE.LatheGeometry(profile, 28);
  add(dish, new THREE.Matrix4().makeRotationZ(-Math.PI / 2));
  // rolled lip
  const lip = new THREE.TorusGeometry(0.194, 0.013, 7, 30);
  add(lip, new THREE.Matrix4().makeRotationY(Math.PI / 2).setPosition(-0.012, 0, 0));
  // embossed radial ribs
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * TAU;
    const g = new THREE.BoxGeometry(0.012, 0.098, 0.015, 1, 1, 1);
    const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(a, 0, 0.17, 'XYZ'));
    m.setPosition(0.013, Math.cos(a) * 0.112, Math.sin(a) * 0.112);
    add(g, m);
  }
  // center boss
  const boss = new THREE.CylinderGeometry(0.038, 0.044, 0.026, 20);
  add(boss, new THREE.Matrix4().makeRotationZ(-Math.PI / 2).setPosition(0.047, 0, 0));
  const collar = new THREE.TorusGeometry(0.063, 0.007, 6, 24);
  add(collar, new THREE.Matrix4().makeRotationY(Math.PI / 2).setPosition(0.036, 0, 0));
  const merged = mergeGeometries(silver, false);
  merged.userData.shared = true;
  const emblemGeo = new THREE.CylinderGeometry(0.023, 0.023, 0.008, 18);
  emblemGeo.rotateZ(-Math.PI / 2);
  emblemGeo.translate(0.063, 0, 0);
  emblemGeo.userData.shared = true;
  _hubcapCache = { silver: merged, emblem: emblemGeo };
  return _hubcapCache;
}

function tireGeometry(radius, width) {
  const r = radius, w = width * 0.5;
  const pts = [
    [r * 0.61, -w * 0.88], [r * 0.74, -w * 0.98], [r * 0.86, -w * 1.0], [r * 0.945, -w * 0.93],
    [r * 0.988, -w * 0.77], [r * 1.0, -w * 0.54], [r * 1.0, w * 0.54], [r * 0.988, w * 0.77],
    [r * 0.945, w * 0.93], [r * 0.86, w * 1.0], [r * 0.74, w * 0.98], [r * 0.61, w * 0.88],
  ].map(([rad, ax]) => new THREE.Vector2(rad, ax));
  const g = new THREE.LatheGeometry(pts, 26);
  g.rotateZ(-Math.PI / 2);
  g.userData.shared = true;
  return g;
}

export class CarVisual {
  constructor(owner, spec, textures, fx) {
    this.owner = owner;
    this.spec = spec;
    this.textures = textures;
    this.fx = fx;
    this.scene = owner.scene;
    this.events = [];
    this.extraDirty = 0;
    this.build();
  }

  emit(kicker, text, priority = 1, critical = false) {
    this.events.push({ kicker, text, priority, critical });
  }

  _makeMaterials() {
    const s = this.spec;
    const paint = new THREE.MeshPhysicalMaterial({
      color: s.color, metalness: 0.72, roughness: 0.27, clearcoat: 1.0, clearcoatRoughness: 0.055,
      envMapIntensity: 1.25, name: 'car-paint',
    });
    const paintDS = paint.clone();
    paintDS.side = THREE.DoubleSide;
    paintDS.shadowSide = THREE.DoubleSide;
    const black = new THREE.MeshStandardMaterial({ color: 0x0b0d0f, roughness: 0.74, metalness: 0.05 });
    const plastic = new THREE.MeshStandardMaterial({ color: 0x15191d, roughness: 0.58, metalness: 0.06 });
    const under = new THREE.MeshStandardMaterial({ color: 0x0c0e10, roughness: 0.9, metalness: 0.1 });
    const rubber = new THREE.MeshStandardMaterial({ map: this.textures.tire, color: 0xb8b9bc, roughness: 0.94, metalness: 0.0 });
    const tireSide = new THREE.MeshStandardMaterial({ color: 0x111315, roughness: 0.95, metalness: 0.0 });
    const chrome = new THREE.MeshStandardMaterial({ color: 0xe2e7ec, roughness: 0.13, metalness: 1.0, envMapIntensity: 1.65 });
    const hub = new THREE.MeshStandardMaterial({ color: 0xd3d9df, roughness: 0.19, metalness: 1.0, envMapIntensity: 1.55 });
    const steel = new THREE.MeshStandardMaterial({ color: 0x5a626a, roughness: 0.44, metalness: 0.86, envMapIntensity: 1.0 });
    const glass = new THREE.MeshPhysicalMaterial({
      color: 0x9fc6d8, metalness: 0.0, roughness: 0.04, transparent: true, opacity: 0.33, side: THREE.DoubleSide,
      depthWrite: false, envMapIntensity: 1.7, clearcoat: 1.0, clearcoatRoughness: 0.02, reflectivity: 0.9,
    });
    const lensGlass = new THREE.MeshPhysicalMaterial({
      color: 0xeaf4ff, metalness: 0.0, roughness: 0.05, transparent: true, opacity: 0.42, depthWrite: false,
      envMapIntensity: 1.8, clearcoat: 1.0, clearcoatRoughness: 0.02,
    });
    const fabric = new THREE.MeshStandardMaterial({ color: 0x24282d, roughness: 0.96, metalness: 0 });
    const fabricLight = new THREE.MeshStandardMaterial({ color: 0x3c4148, roughness: 0.95, metalness: 0 });
    const dash = new THREE.MeshStandardMaterial({ color: 0x14171a, roughness: 0.76, metalness: 0.06 });
    const trim = s.style === '90s'
      ? new THREE.MeshStandardMaterial({ color: 0xcdd4da, roughness: 0.26, metalness: 0.9, envMapIntensity: 1.2 })
      : new THREE.MeshStandardMaterial({ color: 0x111417, roughness: 0.45, metalness: 0.18 });
    const chromeMat = s.style === '90s' ? chrome : new THREE.MeshStandardMaterial({ color: 0x9da4aa, roughness: 0.3, metalness: 0.86 });
    const headMat = () => new THREE.MeshStandardMaterial({
      color: 0xfff8e9, emissive: 0xffedc9, emissiveIntensity: 1.05, roughness: 0.2, metalness: 0.25,
    });
    const reflectorMat = () => new THREE.MeshStandardMaterial({
      color: 0xe8edf1, emissive: 0xffe9bd, emissiveIntensity: 0.72, roughness: 0.22, metalness: 0.7,
    });
    const amber = new THREE.MeshStandardMaterial({
      color: 0xf08a22, emissive: 0xff6a10, emissiveIntensity: 0.5, roughness: 0.3, metalness: 0.1,
    });
    const tailMat = () => new THREE.MeshStandardMaterial({
      color: 0x940d13, emissive: 0xd2141e, emissiveIntensity: 0.55, roughness: 0.26, metalness: 0.15,
    });
    const whiteLamp = new THREE.MeshStandardMaterial({
      color: 0xe5e8ea, emissive: 0xffffff, emissiveIntensity: 0.12, roughness: 0.3, metalness: 0.1,
    });
    const plateMat = new THREE.MeshStandardMaterial({ map: s.style === '90s' ? this.textures.plateTex : this.textures.plateTex00, roughness: 0.55, metalness: 0.1 });
    const seatMat = fabric;
    return {
      paint, paintDS, black, plastic, under, rubber, tireSide, chrome, hub, steel, glass, lensGlass,
      fabric, fabricLight, dash, trim, chromeMat, headMat, reflectorMat, amber, tailMat, whiteLamp, plateMat, seatMat,
    };
  }

  _makeWheel(index) {
    const s = this.spec;
    const isFront = index < 2;
    const side = index % 2 === 0 ? -1 : 1; // 0 FL, 1 FR, 2 RL, 3 RR
    const z = isFront ? s.axleF : s.axleR;
    const x = side * s.track * 0.5;
    const root = new THREE.Group();
    root.position.set(x, s.wheelR - s.pivotY, z);
    this.group.add(root);
    const spin = new THREE.Group();
    root.add(spin);
    const M = this.materials;
    const tire = mkMesh(tireGeometry(s.wheelR, s.tireW), M.rubber, { parent: spin });
    // sidewall rings for a crisper tire shoulder
    for (const sx of [-1, 1]) {
      const ring = mkMesh(new THREE.TorusGeometry(s.wheelR * 0.86, 0.012, 6, 26), M.tireSide, { parent: spin, rot: [0, Math.PI / 2, 0] });
      ring.position.x = sx * s.tireW * 0.49;
    }
    // steel wheel barrel
    const barrel = mkMesh(new THREE.CylinderGeometry(s.wheelR * 0.6, s.wheelR * 0.6, s.tireW * 0.84, 22, 1, true), M.steel, { parent: spin, rot: [0, 0, Math.PI / 2] });
    // outer face, mirrored for left wheels so local +X always faces outward
    const face = new THREE.Group();
    face.rotation.y = side > 0 ? 0 : Math.PI;
    spin.add(face);
    const rimR = s.wheelR * 0.595;
    const faceX = s.tireW * 0.31;
    mkMesh(new THREE.CylinderGeometry(rimR, rimR, 0.03, 24), M.steel, { parent: face, pos: [faceX, 0, 0], rot: [0, 0, Math.PI / 2] });
    // ventilation slots around the steel wheel
    const slotMat = M.black;
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * TAU;
      const slot = mkMesh(new THREE.BoxGeometry(0.012, 0.032, 0.054), slotMat, { parent: face, pos: [faceX + 0.017, Math.cos(a) * rimR * 0.68, Math.sin(a) * rimR * 0.68], rot: [a, 0, 0], cast: false });
    }
    // lugs and hub
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * TAU + 0.3;
      mkMesh(new THREE.CylinderGeometry(0.013, 0.013, 0.022, 8), M.chromeMat, { parent: face, pos: [faceX + 0.026, Math.cos(a) * rimR * 0.36, Math.sin(a) * rimR * 0.36], rot: [0, 0, Math.PI / 2], cast: false });
    }
    mkMesh(new THREE.CylinderGeometry(rimR * 0.25, rimR * 0.27, 0.045, 16), M.steel, { parent: face, pos: [faceX + 0.032, 0, 0], rot: [0, 0, Math.PI / 2] });
    // hubcap (its own origin at the cap centre so it can be popped off cleanly)
    const cap = new THREE.Group();
    const capScale = s.style === '90s' ? 0.94 : 0.985;
    cap.scale.setScalar(capScale);
    const hg = hubcapGeometry();
    const dish = mkMesh(hg.silver, M.hub, { parent: cap });
    const emblem = mkMesh(hg.emblem, M.orange || (M.orange = new THREE.MeshStandardMaterial({ color: 0xff5a1f, roughness: 0.35, metalness: 0.5 })), { parent: cap, cast: false });
    cap.position.x = s.tireW * 0.45;
    face.add(cap);
    return {
      index, isFront, side, x, z, root, spin, face, cap, baseY: s.wheelR - s.pivotY,
      spinAngle: 0, steerVisual: 0, bent: 0, wobblePhase: rand(TAU), hubAttached: true,
      susp: 0, suspVel: 0, skidPrev: null, lastH: 0, dustTimer: 0,
    };
  }

  _buildWheels() {
    this.wheels = [0, 1, 2, 3].map((i) => this._makeWheel(i));
    // dark wheel-well liners
    for (const w of this.wheels) {
      const liner = boxMesh(this.spec.width * 0.2, this.spec.wheelR * 1.05, this.spec.wheelR * 2.25, this.materials.under, w.x - w.side * 0.16, this.spec.wheelR + 0.2, w.z, this.body, { cast: false });
    }
  }

  build() {
    const s = this.spec, T = this.textures;
    this.events = [];
    this.deformables = new Map();
    this.parts = {};
    this.glass = [];
    this.poppedCaps = [];
    this.populated = false;
    this.roofDrop = 0;
    this.steeringSpin = null;
    this.headlights = {};
    this.taillights = {};
    if (!T._crackMats) {
      T._crackMats = T.crack.map((tex) => new THREE.MeshBasicMaterial({
        map: tex, transparent: true, opacity: 0.94, depthWrite: false, side: THREE.DoubleSide,
        polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, toneMapped: false,
      }));
    }
    this.crackMats = T._crackMats;
    this.group = new THREE.Group();
    this.group.name = 'car-' + s.id;
    this.group.rotation.order = 'YXZ';
    this.scene.add(this.group);
    this.body = new THREE.Group();
    this.body.position.y = -s.pivotY;
    this.group.add(this.body);
    this.materials = this._makeMaterials();
    this._buildWheels();
    this._buildChassis();
    this._buildInterior();
    this._buildFront();
    this._buildRear();
    this._buildPillarsAndRoof();
    this._buildDoors();
    this._buildCanopyGlass();
    this._buildFinalDetails();
    this.group.updateMatrixWorld(true);
    this._batchStatics();
  }

  /**
   * Collapse the many little rigid pieces (interior, engine bay, grille slats,
   * wheel spokes, lamps...) into a handful of per-material meshes. Animated
   * groups, hinged parts, deformable panels and glass keep their own meshes.
   */
  _batchStatics() {
    // Rigid sub-assemblies: merge inside their own moving frame.
    for (const w of this.wheels) batchTree(w.spin, new Set([w.cap]), { name: 'wheel-static' });
    if (this.grille) batchTree(this.grille, null, { name: 'grille' });
    if (this.fan) batchTree(this.fan, null, { name: 'fan' });
    if (this.steeringSpin) batchTree(this.steeringSpin, null, { name: 'steering' });
    for (const key of ['L', 'R']) {
      const hl = this.headlights && this.headlights[key];
      if (hl) batchTree(hl.group, null, { name: 'headlight' });
      const tl = this.taillights && this.taillights[key];
      if (tl) batchTree(tl.group, null, { name: 'taillight' });
    }

    // Body shell: everything that stays put relative to the body group.
    const skip = new Set();
    for (const [, p] of this.deformables) skip.add(p.mesh);
    for (const key in this.parts) skip.add(this.parts[key].pivot);
    for (const w of this.wheels) skip.add(w.root);
    if (this.noseGroup) skip.add(this.noseGroup);
    if (this.fan) skip.add(this.fan);
    if (this.steeringSpin) skip.add(this.steeringSpin);
    if (this.taillights) for (const key of ['L', 'R']) if (this.taillights[key]) skip.add(this.taillights[key].group);
    if (this.wipers) for (const wp of this.wipers) skip.add(wp.pivot);
    batchTree(this.body, skip, { name: 'body-static' });
    this.group.updateMatrixWorld(true);
  }

  registerPanel(name, mesh, kind, extra = {}) {
    mesh.geometry.computeBoundingSphere();
    mesh.frustumCulled = false;
    const panel = {
      name, mesh, kind, extra, total: 0,
      seed: ((this.deformables.size + 1) * 2.399963) % TAU,
      orig: mesh.geometry.attributes.position.array.slice(),
    };
    this.deformables.set(name, panel);
    return panel;
  }

  _makePart(name, type, pivot, extra = {}) {
    const part = {
      name, type, pivot, state: 'attached', dmg: 0, open: 0, openVel: 0, target: 0, swing: 1,
      oscAmp: 0.03, oscFreq: 1.7, oscPhase: rand(TAU), looseT: 0, scrapeTimer: 0, basePos: pivot.position.clone(),
      baseRot: pivot.rotation.clone(), restOffset: 0.14, radius: 0.5, glass: [], debris: null, ...extra,
    };
    this.parts[name] = part;
    return part;
  }

  _buildChassis() {
    const s = this.spec, M = this.materials, hw = s.width / 2;
    // floor pan, tunnel, sills
    boxMesh(1.64, 0.12, s.length - 0.72, M.under, 0, 0.385, 0.02, this.body, { cast: false });
    boxMesh(0.22, 0.16, 2.4, M.dash, 0, 0.46, 0.14, this.body, { cast: false });
    for (const side of [-1, 1]) {
      boxMesh(0.1, 0.085, s.deckZ - s.cowlZ + 0.08, M.paint, side * (hw - 0.03), 0.425, (s.deckZ + s.cowlZ) / 2, this.body, { cast: false });
      boxMesh(0.05, 0.2, 2.1, M.under, side * 0.55, 0.3, 0.15, this.body, { cast: false });
    }
    // firewall closing the engine bay
    boxMesh(1.56, 0.42, 0.075, M.paint, 0, 0.74, s.cowlZ - 0.075, this.body, { cast: false });
    // rear wheel tubs / floor
    boxMesh(1.56, 0.075, 0.9, M.under, 0, 0.52, s.deckZ - 0.25, this.body, { cast: false });
    // exhaust pipes
    for (const sx of [-1, 1]) {
      const pipe = mkMesh(new THREE.CylinderGeometry(0.042, 0.046, 0.42, 12), M.steel, { parent: this.body, pos: [sx * 0.48, 0.285, s.length / 2 - 0.13], rot: [Math.PI / 2, 0, 0] });
      const tip = mkMesh(new THREE.CylinderGeometry(0.05, 0.046, 0.07, 12), M.chrome, { parent: this.body, pos: [sx * 0.48, 0.285, s.length / 2 + 0.075], rot: [Math.PI / 2, 0, 0] });
    }
    // rear muffler
    mkMesh(new THREE.CylinderGeometry(0.11, 0.11, 0.5, 14), M.steel, { parent: this.body, pos: [0.32, 0.3, s.length / 2 - 0.35], rot: [0, 0, Math.PI / 2] });
  }

  _buildInterior() {
    const s = this.spec, M = this.materials;
    const roofY = s.roofY;
    // carpet
    boxMesh(1.48, 0.035, 1.58, M.fabric, 0, 0.508, 0.24, this.body, { cast: false });
    // helper for rounded seat elements
    const rbox = (w, h, d, mat, x, y, z, rx = 0, rz = 0, seg = 3, rad = 0.055) => {
      const geo = new RoundedBoxGeometry(w, h, d, seg, rad);
      const m = mkMesh(geo, mat, { parent: this.body, pos: [x, y, z], rot: [rx, 0, rz] });
      return m;
    };
    // front bucket seats
    for (const sx of [-1, 1]) {
      rbox(0.49, 0.15, 0.52, M.fabric, sx * 0.38, 0.635, -0.02);
      rbox(0.25, 0.16, 0.43, M.fabricLight, sx * 0.38, 0.642, -0.045, 0, 0, 2, 0.045);
      rbox(0.48, 0.56, 0.15, M.fabric, sx * 0.38, 0.93, 0.175, 0.17);
      rbox(0.25, 0.42, 0.045, M.fabricLight, sx * 0.38, 0.94, 0.25, 0.17, 0, 2, 0.03);
      // side bolsters
      for (const b of [-1, 1]) rbox(0.07, 0.44, 0.17, M.fabric, sx * 0.38 + b * 0.225, 0.92, 0.19, 0.17, 0, 2, 0.03);
      // headrest + posts
      const hy = Math.min(roofY - 0.17, 1.24);
      rbox(0.27, 0.185, 0.115, M.fabric, sx * 0.38, hy, 0.275, 0.12, 0, 3, 0.045);
      boxMesh(0.015, 0.13, 0.015, M.chromeMat, sx * 0.38 - 0.07, hy - 0.13, 0.255, this.body, { cast: false });
      boxMesh(0.015, 0.13, 0.015, M.chromeMat, sx * 0.38 + 0.07, hy - 0.13, 0.255, this.body, { cast: false });
    }
    // rear bench
    rbox(1.36, 0.15, 0.5, M.fabric, 0, 0.64, 0.73);
    rbox(0.54, 0.155, 0.42, M.fabricLight, -0.38, 0.648, 0.72, 0, 0, 2, 0.045);
    rbox(0.54, 0.155, 0.42, M.fabricLight, 0.38, 0.648, 0.72, 0, 0, 2, 0.045);
    rbox(1.36, 0.54, 0.15, M.fabric, 0, 0.93, 0.945, 0.14);
    for (const sx of [-1, 1]) {
      rbox(0.48, 0.41, 0.045, M.fabricLight, sx * 0.38, 0.936, 1.015, 0.14, 0, 2, 0.03);
      const hy = Math.min(roofY - 0.17, 1.235);
      rbox(0.26, 0.17, 0.11, M.fabric, sx * 0.45, hy, 1.04, 0.08, 0, 3, 0.04);
    }
    // dashboard body
    rbox(1.52, 0.29, 0.44, M.dash, 0, 0.825, s.cowlZ + 0.24, 0, 0, 3, 0.075);
    // instrument binnacle + gauges
    rbox(0.48, 0.15, 0.26, M.dash, -0.38, 0.975, s.cowlZ + 0.34, 0, 0, 3, 0.055);
    for (const dx of [-0.07, 0.07]) {
      const ring = mkMesh(new THREE.TorusGeometry(0.06, 0.008, 6, 20), M.chromeMat, { parent: this.body, pos: [-0.38 + dx, 0.955, s.cowlZ + 0.462], cast: false });
      const face = mkMesh(new THREE.CylinderGeometry(0.055, 0.055, 0.012, 20), M.black, { parent: this.body, pos: [-0.38 + dx, 0.955, s.cowlZ + 0.458], rot: [Math.PI / 2, 0, 0], cast: false });
      const needle = boxMesh(0.006, 0.038, 0.005, M.orange || (M.orange = new THREE.MeshStandardMaterial({ color: 0xff5a1f, roughness: 0.35, metalness: 0.5 })), -0.38 + dx + 0.012, 0.962, s.cowlZ + 0.467, this.body, { cast: false });
    }
    // centre display, vents, glovebox line
    boxMesh(0.28, 0.16, 0.035, M.black, 0, 0.9, s.cowlZ + 0.472, this.body, { cast: false });
    boxMesh(0.18, 0.075, 0.012, new THREE.MeshStandardMaterial({ color: 0x173a4a, emissive: 0x2f9fc4, emissiveIntensity: 0.55, roughness: 0.25 }), 0, 0.912, s.cowlZ + 0.492, this.body, { cast: false });
    for (const sx of [-1, 1]) {
      boxMesh(0.13, 0.055, 0.026, M.black, sx * 0.62, 0.91, s.cowlZ + 0.47, this.body, { cast: false });
      boxMesh(0.34, 0.012, 0.02, M.chromeMat, sx * 0.38, 0.785, s.cowlZ + 0.468, this.body, { cast: false });
    }
    // steering column + wheel
    this.steeringSpin = new THREE.Group();
    this.steeringSpin.position.set(-0.38, 0.925, s.cowlZ + 0.46);
    this.steeringSpin.rotation.x = -0.3;
    this.body.add(this.steeringSpin);
    const swMat = new THREE.MeshStandardMaterial({ color: 0x1a1c1f, roughness: 0.72, metalness: 0.05 });
    mkMesh(new THREE.TorusGeometry(0.168, 0.021, 8, 26), swMat, { parent: this.steeringSpin });
    boxMesh(0.13, 0.03, 0.028, swMat, -0.075, 0, 0, this.steeringSpin, { cast: false });
    boxMesh(0.13, 0.03, 0.028, swMat, 0.075, 0, 0, this.steeringSpin, { cast: false });
    boxMesh(0.032, 0.13, 0.028, swMat, 0, -0.075, 0, this.steeringSpin, { cast: false });
    mkMesh(new THREE.CylinderGeometry(0.058, 0.064, 0.045, 18), swMat, { parent: this.steeringSpin, rot: [Math.PI / 2, 0, 0], cast: false });
    mkMesh(new THREE.CylinderGeometry(0.035, 0.05, 0.2, 12), M.dash, { parent: this.steeringSpin, pos: [0, 0, 0.11], rot: [Math.PI / 2, 0, 0], cast: false });
    // small silver horn ring
    mkMesh(new THREE.TorusGeometry(0.042, 0.007, 6, 18), M.chromeMat, { parent: this.steeringSpin, pos: [0, 0, -0.026], cast: false });
    // centre console, gear selector, handbrake, cupholders
    rbox(0.25, 0.27, 0.98, M.dash, 0, 0.6, -0.02, 0, 0, 3, 0.05);
    rbox(0.2, 0.06, 0.34, M.plastic, 0, 0.748, -0.2, 0, 0, 2, 0.025);
    mkMesh(new THREE.CylinderGeometry(0.014, 0.018, 0.16, 8), M.chromeMat, { parent: this.body, pos: [0.02, 0.79, -0.16], rot: [-0.22, 0, 0.08], cast: false });
    mkMesh(new THREE.SphereGeometry(0.036, 12, 10), M.black, { parent: this.body, pos: [0.03, 0.875, -0.185], cast: false });
    boxMesh(0.035, 0.05, 0.24, M.black, -0.085, 0.755, 0.08, this.body, { rot: [0, 0, 0], cast: false });
    mkMesh(new THREE.TorusGeometry(0.045, 0.008, 6, 16), M.plastic, { parent: this.body, pos: [0.065, 0.74, 0.12], rot: [Math.PI / 2, 0, 0], cast: false });
    mkMesh(new THREE.TorusGeometry(0.045, 0.008, 6, 16), M.plastic, { parent: this.body, pos: [0.065, 0.74, 0.24], rot: [Math.PI / 2, 0, 0], cast: false });
    // rear parcel shelf + speakers
    boxMesh(1.44, 0.04, 0.36, M.dash, 0, s.trunkY - 0.055, (s.roofRearZ + s.deckZ) / 2 + 0.13, this.body, { cast: false });
    for (const sx of [-1, 1]) {
      mkMesh(new THREE.CylinderGeometry(0.085, 0.085, 0.016, 18), M.black, { parent: this.body, pos: [sx * 0.43, s.trunkY - 0.028, (s.roofRearZ + s.deckZ) / 2 + 0.17], cast: false });
    }
    // rear-view mirror + dome light
    boxMesh(0.24, 0.075, 0.03, M.black, 0, roofY - 0.145, s.roofFrontZ + 0.095, this.body, { rot: [0.12, 0, 0], cast: false });
    boxMesh(0.02, 0.085, 0.025, M.black, 0, roofY - 0.075, s.roofFrontZ + 0.1, this.body, { cast: false });
    rbox(0.2, 0.035, 0.11, M.plastic, 0, roofY - 0.065, (s.roofFrontZ + s.roofRearZ) / 2, 0, 0, 2, 0.02);
    // door aperture inner sills (dark strips under the glass line)
    for (const sx of [-1, 1]) {
      boxMesh(0.035, 0.07, s.deckZ - s.cowlZ - 0.06, M.black, sx * (s.width / 2 - 0.075), s.beltY - 0.03, (s.cowlZ + s.deckZ) / 2, this.body, { cast: false });
    }
  }

  /* ================================================================== */
  /*  SHELL HELPERS                                                      */
  /* ================================================================== */

  _resetDamageState() {
    this.d = {
      endHits: { front: [], rear: [] },
      sideHits: { left: [], right: [] },
      roof: 0, hoodFold: 0, trunkFold: 0,
      sumFront: 0, sumRear: 0, sumLeft: 0, sumRight: 0,
    };
  }

  _makeBumper(front) {
    const s = this.spec, M = this.materials, hw = s.width / 2;
    const dir = front ? 1 : -1; // crush displacement direction along Z
    const name = front ? 'bumperF' : 'bumperR';
    const w = hw * 2 + 0.045, h = 0.255, d = 0.28;
    const bz = front ? -s.length / 2 + d / 2 : s.length / 2 - d / 2;
    const by = front ? 0.505 : 0.475;
    const half = w / 2;
    const sweep = (x) => 0.09 * Math.pow(Math.min(1, Math.abs(x) / half), 3.2) + 0.022 * Math.pow(Math.min(1, Math.abs(x) / half), 2);
    const zFace = (x) => bz - dir * (d / 2 + sweep(x));

    const geo = subdividedBox(w, h, d, 18, 3, 2);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const ax = Math.min(1, Math.abs(x) / half);
      pos.setXYZ(i, x * (1 - 0.045 * Math.pow(ax, 4)), y + 0.026 * Math.pow(ax, 3) + 0.005 * Math.cos(x * Math.PI * 0.5 / half) + by, z - dir * sweep(x) + bz);
    }
    geo.computeVertexNormals();
    const mesh = mkMesh(geo, M.paintDS, { parent: this.body, name });
    this.registerPanel(name, mesh, front ? 'bumperF' : 'bumperR', { front });

    // rub strip / lower insert that deforms with the cover
    const stripH = s.style === '90s' ? 0.05 : 0.075;
    const stripY = s.style === '90s' ? by - 0.015 : by - 0.072;
    const stripW = w * 0.9;
    const sg = subdividedBox(stripW, stripH, 0.02, 14, 1, 1);
    const sp = sg.attributes.position;
    for (let i = 0; i < sp.count; i++) {
      const x = sp.getX(i), y = sp.getY(i), z = sp.getZ(i);
      sp.setXYZ(i, x, y + stripY + 0.02 * Math.pow(Math.min(1, Math.abs(x) / half), 3), z + zFace(x) - dir * 0.006);
    }
    sg.computeVertexNormals();
    const strip = mkMesh(sg, s.style === '90s' ? M.plastic : M.plastic, { parent: this.body, cast: false });
    this.registerPanel(name + 'Strip', strip, front ? 'bumperF' : 'bumperR', { front });

    // license plate
    const plate = new THREE.BoxGeometry(0.34, 0.165, 0.016);
    plate.translate(0, front ? by + 0.045 : by + 0.028, zFace(0) - dir * 0.015);
    const plateMesh = mkMesh(plate, M.plateMat, { parent: this.body, cast: false });
    this.registerPanel(name + 'Plate', plateMesh, front ? 'bumperF' : 'bumperR', { front });

    if (front) {
      const fogMat = M.headMat();
      fogMat.emissiveIntensity = 0.8;
      fogMat.roughness = 0.15;
      for (const sx of [-1, 1]) {
        const fx = sx * 0.57, fy = by + 0.005, fz = zFace(fx) - 0.004;
        const lensGeo = new THREE.CylinderGeometry(0.052, 0.052, 0.022, 16);
        lensGeo.rotateX(Math.PI / 2);
        lensGeo.translate(fx, fy, fz);
        const lens = mkMesh(lensGeo, fogMat, { parent: this.body, cast: false });
        this.registerPanel(name + 'Fog' + (sx < 0 ? 'L' : 'R'), lens, 'bumperF', { front });
        const ringGeo = new THREE.TorusGeometry(0.057, 0.012, 6, 16);
        ringGeo.translate(fx, fy, fz - 0.006);
        const ring = mkMesh(ringGeo, M.plastic, { parent: this.body, cast: false });
        this.registerPanel(name + 'FogRing' + (sx < 0 ? 'L' : 'R'), ring, 'bumperF', { front });
      }
    }
    return mesh;
  }

  _makeHeadlight(side) {
    const s = this.spec, M = this.materials;
    const g = new THREE.Group();
    const is90 = s.style === '90s';
    const w = is90 ? 0.43 : 0.45, h = is90 ? 0.165 : 0.155, d = 0.16;
    const lensMat = M.lensGlass.clone();
    const lampMat = M.headMat();
    // housing
    boxMesh(w, h, d, M.black, 0, 0, 0.03, g, { cast: false });
    // lens
    boxMesh(w - 0.035, h - 0.03, 0.03, lensMat, 0, 0, -0.05, g, { cast: false });
    // chrome bezel strips
    boxMesh(w, 0.016, 0.022, M.chromeMat, 0, h / 2 - 0.004, -0.05, g, { cast: false });
    boxMesh(w, 0.016, 0.022, M.chromeMat, 0, -h / 2 + 0.004, -0.05, g, { cast: false });
    // inner reflector + lamp
    boxMesh(w - 0.12, h - 0.065, 0.02, lampMat, -side * 0.028, 0.004, -0.038, g, { cast: false });
    if (is90) {
      // glass fluting + amber corner segment
      boxMesh(0.016, h - 0.04, 0.02, M.chromeMat, 0.02, 0, -0.058, g, { cast: false });
      for (let i = -2; i <= 2; i++) boxMesh(0.008, h - 0.05, 0.01, M.glass, -0.09 + i * 0.036, 0, -0.066, g, { cast: false });
      boxMesh(0.075, h - 0.036, 0.026, M.amber, side * (w / 2 - 0.055), 0, -0.052, g, { cast: false });
    } else {
      // twin projector pods, angular clear lens, amber corner
      for (const dx of [-0.085, 0.035]) {
        const pod = mkMesh(new THREE.CylinderGeometry(0.045, 0.045, 0.03, 14), lampMat, { parent: g, pos: [dx, 0.004, -0.036], rot: [Math.PI / 2, 0, 0], cast: false });
        const bez = mkMesh(new THREE.TorusGeometry(0.047, 0.008, 6, 16), M.chromeMat, { parent: g, pos: [dx, 0.004, -0.052], cast: false });
      }
      boxMesh(0.06, h - 0.03, 0.03, M.lensGlass, 0.165, 0, -0.05, g, { cast: false });
      boxMesh(0.07, h - 0.036, 0.028, M.amber, side * (w / 2 - 0.05), 0, -0.05, g, { cast: false });
    }
    g.userData = { lensMat, lampMat };
    g.position.set(side * (s.hoodHalfW - 0.155), 0.775, s.hoodFrontZ - 0.012);
    return g;
  }

  _makeTaillight(side) {
    const s = this.spec, M = this.materials;
    const g = new THREE.Group();
    const is90 = s.style === '90s';
    const tailMat = M.tailMat();
    const w = is90 ? 0.48 : 0.44, h = is90 ? 0.175 : 0.185;
    if (is90) {
      boxMesh(w, h, 0.055, tailMat, 0, 0, 0.018, g, { cast: false });
      for (let i = -2; i <= 2; i++) boxMesh(w - 0.04, 0.012, 0.02, M.black, 0, i * 0.034, 0.052, g, { cast: false });
      boxMesh(0.16, 0.1, 0.03, M.whiteLamp, -side * 0.06, 0, 0.05, g, { cast: false });
      boxMesh(0.085, h - 0.04, 0.05, M.amber, side * (w / 2 - 0.062), 0, 0.022, g, { cast: false });
    } else {
      boxMesh(w, h, 0.05, M.black, 0, 0, 0.012, g, { cast: false });
      boxMesh(w - 0.03, h * 0.52, 0.035, tailMat, 0, h * 0.2, 0.042, g, { cast: false });
      boxMesh(w * 0.56, h * 0.3, 0.035, M.whiteLamp, -side * 0.07, -h * 0.24, 0.042, g, { cast: false });
      boxMesh(w * 0.26, h * 0.3, 0.035, M.amber, side * (w * 0.3), -h * 0.24, 0.042, g, { cast: false });
      boxMesh(w - 0.02, 0.022, 0.04, M.chromeMat, 0, h * 0.5, 0.03, g, { cast: false });
    }
    g.userData = { tailMat, lensMats: [] };
    g.position.set(side * (s.trunkHalfW - 0.255), 0.785, s.trunkRearZ + 0.018);
    return g;
  }

  /* ================================================================== */
  /*  FRONT CLIP                                                         */
  /* ================================================================== */

  _buildFront() {
    const s = this.spec, M = this.materials, hw = s.width / 2;
    const noseZ = s.hoodFrontZ;
    const shoulderY = s.beltY - 0.018;
    const fenderFrontZ = noseZ - 0.04;
    const archFloor = 0.4;
    const hoodT = (z) => clamp((z - s.hoodRearZ) / (s.hoodFrontZ - s.hoodRearZ));
    const hoodEdgeY = (z) => { const t = hoodT(z); return s.hoodY - 0.075 * t - 0.022 * t * t; };
    this._hoodEdgeY = hoodEdgeY;

    // ---- hood (hinged, bucklable) ----
    const hoodPivotY = s.hoodY + 0.012;
    const zRearL = s.hoodRearZ - s.hingeFrontZ;
    const zFrontL = s.hoodFrontZ - s.hingeFrontZ;
    const len = Math.abs(zFrontL);
    const hoodPivot = new THREE.Group();
    hoodPivot.position.set(0, hoodPivotY, s.hingeFrontZ);
    this.body.add(hoodPivot);
    const hoodGeo = gridGeo(18, 12, (u, v) => {
      const ux = (u - 0.5) * 2;
      const zl = lerp(zRearL, zFrontL, v);
      const zb = zl + s.hingeFrontZ;
      const t = hoodT(zb);
      const taper = 1 - 0.022 * (1 - t) - 0.06 * Math.pow(smoothstep(0.7, 1, t), 1.3);
      const x = ux * s.hoodHalfW * taper;
      const crown = 0.03 * (1 - ux * ux) * (1 - 0.42 * t);
      const yAbs = s.hoodY - 0.075 * t - 0.022 * t * t + crown;
      return [x, yAbs - hoodPivotY, zl];
    });
    const hood = mkMesh(hoodGeo, M.paintDS, { parent: hoodPivot, name: 'hood' });
    this.registerPanel('hood', hood, 'hood', { len, zRear: zRearL, zFront: zFrontL, hw: s.hoodHalfW, pivotY: hoodPivotY });
    this._makePart('hood', 'hood', hoodPivot, { restOffset: 0.2, radius: 0.85 });

    // ---- front fenders: side skin + shoulder strip + moulding ----
    for (const side of [-1, 1]) {
      const tag = side < 0 ? 'L' : 'R';
      const fGeo = gridGeo(15, 6, (u, v) => {
        const z = lerp(s.cowlZ, fenderFrontZ, u);
        const topY = lerp(shoulderY, 0.81, smoothstep(0.58, 1, u));
        const botY = archBottomAt(z, s.axleF, s.wheelR, 0.085, archFloor);
        const y = lerp(botY, topY, v);
        const bulge = Math.sin(Math.PI * v) * 0.013 * (1 - 0.4 * smoothstep(0.55, 1, u));
        return [side * (hw - 0.004 + bulge), y, z];
      });
      const fMesh = mkMesh(fGeo, M.paintDS, { parent: this.body, name: 'fender' + tag });
      this.registerPanel('fender' + tag, fMesh, 'fender', { side, z0: s.cowlZ, z1: fenderFrontZ });

      const tGeo = gridGeo(14, 3, (u, v) => {
        const z = lerp(s.cowlZ, noseZ, u);
        const innerX = side * (s.hoodHalfW * 0.972);
        const outerX = side * (hw - 0.012);
        const innerY = hoodEdgeY(Math.min(z, s.hoodRearZ - 0.001));
        const outerY = lerp(shoulderY, 0.812, smoothstep(0.58, 1, u));
        const hump = (0.007 + 0.018 * Math.sin(Math.PI * clamp(u * 0.9 + 0.06))) * Math.sin(Math.PI * v);
        return [lerp(innerX, outerX, v), lerp(innerY, outerY, v) + hump, z];
      });
      const tMesh = mkMesh(tGeo, M.paintDS, { parent: this.body, name: 'fenderTop' + tag });
      this.registerPanel('fenderTop' + tag, tMesh, 'fender', { side, z0: s.cowlZ, z1: fenderFrontZ });

      // side moulding along the fender flank
      const trimEnd = Math.min(fenderFrontZ, s.axleF + s.wheelR + 0.118);
      const trimLen = s.cowlZ - trimEnd;
      const mouldGeo = subdividedBox(0.016, 0.036, trimLen, 1, 1, 8);
      mouldGeo.translate(side * (hw + 0.002), 0.655, (s.cowlZ + trimEnd) / 2);
      const mould = mkMesh(mouldGeo, s.style === '90s' ? M.chromeMat : M.plastic, { parent: this.body, cast: false });
      this.registerPanel('fenderMould' + tag, mould, 'fender', { side, z0: s.cowlZ, z1: fenderFrontZ });

      // side marker / amber repeater
      const markerGeo = new THREE.BoxGeometry(0.022, 0.04, 0.075);
      markerGeo.translate(side * (hw + 0.006), 0.72, s.cowlZ - 0.2);
      const marker = mkMesh(markerGeo, M.amber, { parent: this.body, cast: false });
      this.registerPanel('fenderMarker' + tag, marker, 'fender', { side, z0: s.cowlZ, z1: fenderFrontZ });
    }

    // ---- front bumper ----
    this._makeBumper(true);

    // ---- grille + headlights (nose group) ----
    this.noseGroup = new THREE.Group();
    this.body.add(this.noseGroup);
    const grille = new THREE.Group();
    grille.position.set(0, 0.757, noseZ - 0.026);
    this.noseGroup.add(grille);
    const is90 = s.style === '90s';
    if (is90) {
      boxMesh(0.74, 0.185, 0.05, M.black, 0, 0, 0.02, grille, { cast: false });
      boxMesh(0.76, 0.026, 0.075, M.chromeMat, 0, 0.092, -0.006, grille, { cast: false });
      boxMesh(0.76, 0.026, 0.075, M.chromeMat, 0, -0.092, -0.006, grille, { cast: false });
      boxMesh(0.03, 0.185, 0.075, M.chromeMat, -0.375, 0, -0.006, grille, { cast: false });
      boxMesh(0.03, 0.185, 0.075, M.chromeMat, 0.375, 0, -0.006, grille, { cast: false });
      for (let i = -3; i <= 3; i++) boxMesh(0.022, 0.16, 0.06, M.chromeMat, i * 0.085, 0, -0.002, grille, { cast: false });
      boxMesh(0.1, 0.052, 0.024, M.orange, 0, 0.005, -0.036, grille, { cast: false });
    } else {
      boxMesh(0.84, 0.2, 0.055, M.black, 0, 0, 0.02, grille, { cast: false });
      for (let i = -4; i <= 4; i++) boxMesh(0.78, 0.008, 0.012, M.chromeMat, 0, i * 0.021, -0.012, grille, { cast: false });
      boxMesh(0.88, 0.036, 0.075, M.chromeMat, 0, 0.102, -0.01, grille, { cast: false });
      boxMesh(0.88, 0.036, 0.075, M.chromeMat, 0, -0.102, -0.01, grille, { cast: false });
      boxMesh(0.06, 0.2, 0.075, M.chromeMat, -0.41, 0, -0.01, grille, { cast: false });
      boxMesh(0.06, 0.2, 0.075, M.chromeMat, 0.41, 0, -0.01, grille, { cast: false });
      boxMesh(0.11, 0.07, 0.03, M.orange, 0, 0.008, -0.036, grille, { cast: false });
    }
    this.grille = grille;
    this.grilleBase = grille.position.clone();

    this.headlights = {};
    for (const side of [-1, 1]) {
      const hl = this._makeHeadlight(side);
      this.noseGroup.add(hl);
      this.headlights[side < 0 ? 'L' : 'R'] = { group: hl, base: hl.position.clone(), side, ...hl.userData, broken: false };
    }

    // cowl / wiper valance panel
    boxMesh(hw * 1.62, 0.034, 0.13, M.plastic, 0, s.cowlY + 0.026, s.cowlZ + 0.055, this.body, { cast: false });
    // lower valance under bumper
    boxMesh(hw * 1.5, 0.14, 0.1, M.black, 0, 0.33, noseZ + 0.06, this.body, { cast: false });

    // ---- engine bay (revealed when the hood buckles open) ----
    // Every assembly is sized to tuck under both hoods (the 90s car sits lower).
    const engineMat = new THREE.MeshStandardMaterial({ color: 0x4a5158, roughness: 0.52, metalness: 0.74 });
    const engineDark = new THREE.MeshStandardMaterial({ color: 0x1b1f23, roughness: 0.72, metalness: 0.3 });
    this.engineMat = engineMat;
    // radiator core support + radiator
    boxMesh(1.34, 0.07, 0.09, M.black, 0, 0.785, noseZ + 0.2, this.body, { cast: false });
    boxMesh(0.96, 0.42, 0.07, engineDark, 0, 0.59, noseZ + 0.23, this.body, { cast: false });
    boxMesh(1.04, 0.035, 0.11, engineMat, 0, 0.785, noseZ + 0.23, this.body, { cast: false });
    boxMesh(1.04, 0.035, 0.11, engineMat, 0, 0.43, noseZ + 0.23, this.body, { cast: false });
    for (let i = -5; i <= 5; i++) boxMesh(0.012, 0.33, 0.02, engineMat, i * 0.08, 0.61, noseZ + 0.2, this.body, { cast: false });
    // fans
    this.fan = new THREE.Group();
    this.fan.position.set(0, 0.59, noseZ + 0.33);
    this.body.add(this.fan);
    mkMesh(new THREE.TorusGeometry(0.17, 0.02, 6, 18), engineDark, { parent: this.fan, cast: false });
    mkMesh(new THREE.CylinderGeometry(0.045, 0.045, 0.04, 10), engineMat, { parent: this.fan, rot: [Math.PI / 2, 0, 0], cast: false });
    for (let i = 0; i < 5; i++) {
      const blade = boxMesh(0.055, 0.145, 0.012, engineDark, 0, 0.085, 0, this.fan, { cast: false });
      blade.rotation.z = (i / 5) * TAU;
    }
    // engine block + heads + valve cover
    const ez = s.hingeFrontZ - 0.62;
    boxMesh(0.56, 0.36, 0.62, engineMat, 0, 0.52, ez, this.body, { cast: false });
    boxMesh(0.64, 0.09, 0.5, engineDark, 0, 0.735, ez, this.body, { cast: false });
    boxMesh(0.44, 0.07, 0.52, engineMat, 0, 0.805, ez, this.body, { cast: false });
    for (let i = -2; i <= 2; i++) boxMesh(0.36, 0.016, 0.035, engineDark, 0, 0.844, ez + i * 0.095, this.body, { cast: false });
    // intake manifold + airbox + hose
    boxMesh(0.18, 0.15, 0.44, engineMat, -0.34, 0.73, ez, this.body, { cast: false });
    boxMesh(0.36, 0.18, 0.3, M.plastic, -0.5, 0.74, s.cowlZ - 0.3, this.body, { cast: false });
    mkMesh(new THREE.CylinderGeometry(0.05, 0.05, 0.24, 10), M.plastic, { parent: this.body, pos: [-0.42, 0.8, s.cowlZ - 0.44], rot: [Math.PI / 2 - 0.3, 0.35, 0], cast: false });
    // battery + coolant reservoir + brake booster
    boxMesh(0.29, 0.2, 0.19, engineDark, 0.52, 0.7, s.cowlZ - 0.36, this.body, { cast: false });
    boxMesh(0.07, 0.03, 0.07, M.amber, 0.44, 0.815, s.cowlZ - 0.36, this.body, { cast: false });
    boxMesh(0.025, 0.02, 0.03, M.steel, 0.6, 0.81, s.cowlZ - 0.36, this.body, { cast: false });
    boxMesh(0.2, 0.19, 0.16, new THREE.MeshStandardMaterial({ color: 0xd8d3c2, roughness: 0.6, metalness: 0.05, transparent: true, opacity: 0.86 }), 0.54, 0.715, noseZ + 0.62, this.body, { cast: false });
    boxMesh(0.04, 0.04, 0.04, M.black, 0.54, 0.825, noseZ + 0.62, this.body, { cast: false });
    mkMesh(new THREE.CylinderGeometry(0.14, 0.14, 0.1, 18), engineDark, { parent: this.body, pos: [-0.5, 0.7, s.cowlZ - 0.22], rot: [Math.PI / 2, 0, 0], cast: false });
    // strut towers
    for (const sx of [-1, 1]) {
      mkMesh(new THREE.CylinderGeometry(0.115, 0.14, 0.42, 14), M.paint, { parent: this.body, pos: [sx * (hw - 0.3), 0.59, s.axleF], cast: false });
      mkMesh(new THREE.CylinderGeometry(0.07, 0.07, 0.07, 12), engineDark, { parent: this.body, pos: [sx * (hw - 0.3), 0.8, s.axleF], cast: false });
    }
    // hood hinge arms
    for (const sx of [-1, 1]) boxMesh(0.05, 0.03, 0.2, engineDark, sx * 0.5, s.hoodY - 0.004, s.hingeFrontZ, this.body, { cast: false });
  }

  /* ================================================================== */
  /*  REAR CLIP                                                          */
  /* ================================================================== */

  _buildRear() {
    const s = this.spec, M = this.materials, hw = s.width / 2;
    const shoulderY = s.beltY - 0.018;
    const tailZ = s.trunkRearZ + 0.022;
    const deckZ = s.deckZ;
    const archFloor = 0.4;
    const trunkT = (z) => clamp((z - s.trunkFrontZ) / (s.trunkRearZ - s.trunkFrontZ));
    const trunkEdgeY = (z) => { const t = trunkT(z); return s.trunkY - 0.022 * t * t; };

    // ---- trunk lid (hinged) ----
    const trunkPivotY = s.trunkY + 0.016;
    const zFrontL = s.trunkFrontZ - s.hingeRearZ;
    const zRearL = s.trunkRearZ - s.hingeRearZ;
    const len = zRearL;
    const trunkPivot = new THREE.Group();
    trunkPivot.position.set(0, trunkPivotY, s.hingeRearZ);
    this.body.add(trunkPivot);
    const trunkGeo = gridGeo(14, 10, (u, v) => {
      const ux = (u - 0.5) * 2;
      const zl = lerp(zFrontL, zRearL, v);
      const zb = zl + s.hingeRearZ;
      const t = trunkT(zb);
      const taper = 1 - 0.012 * (1 - t) - 0.05 * Math.pow(smoothstep(0.72, 1, t), 1.4);
      const x = ux * s.trunkHalfW * taper;
      const crown = 0.032 * (1 - ux * ux) * (1 - 0.34 * t);
      const yAbs = s.trunkY - 0.022 * t * t + crown;
      return [x, yAbs - trunkPivotY, zl];
    });
    const trunk = mkMesh(trunkGeo, M.paintDS, { parent: trunkPivot, name: 'trunk' });
    this.registerPanel('trunk', trunk, 'trunk', { len, hw: s.trunkHalfW, pivotY: trunkPivotY });
    this._makePart('trunk', 'trunk', trunkPivot, { restOffset: 0.2, radius: 0.85 });

    // trunk interior tub
    boxMesh(s.trunkHalfW * 1.75, 0.035, 1.05, M.black, 0, 0.56, 1.74, this.body, { cast: false });
    boxMesh(s.trunkHalfW * 1.75, 0.42, 0.035, M.dash, 0, 0.75, 1.25, this.body, { cast: false });

    // ---- rear quarters + deck strips + moulding ----
    for (const side of [-1, 1]) {
      const tag = side < 0 ? 'L' : 'R';
      const qGeo = gridGeo(15, 6, (u, v) => {
        const z = lerp(deckZ, tailZ, u);
        const topY = lerp(shoulderY, s.trunkY + 0.012, smoothstep(0.0, 0.92, u));
        const botY = archBottomAt(z, s.axleR, s.wheelR, 0.085, archFloor);
        const y = lerp(botY, topY, v);
        const bulge = Math.sin(Math.PI * v) * 0.014 * (1 - 0.35 * smoothstep(0.6, 1, u));
        return [side * (hw - 0.004 + bulge), y, z];
      });
      const qMesh = mkMesh(qGeo, M.paintDS, { parent: this.body, name: 'quarter' + tag });
      this.registerPanel('quarter' + tag, qMesh, 'quarter', { side, z0: deckZ, z1: tailZ });

      const dGeo = gridGeo(12, 3, (u, v) => {
        const z = lerp(deckZ, s.trunkRearZ, u);
        const innerX = side * (s.trunkHalfW * 0.972);
        const outerX = side * (hw - 0.012);
        const innerY = trunkEdgeY(Math.max(z, s.trunkFrontZ + 0.002));
        const outerY = lerp(shoulderY, s.trunkY + 0.01, smoothstep(0.0, 0.92, u));
        const hump = (0.006 + 0.014 * Math.sin(Math.PI * clamp(u * 0.9 + 0.05))) * Math.sin(Math.PI * v);
        return [lerp(innerX, outerX, v), lerp(innerY, outerY, v) + hump, z];
      });
      const dMesh = mkMesh(dGeo, M.paintDS, { parent: this.body, name: 'rearDeck' + tag });
      this.registerPanel('rearDeck' + tag, dMesh, 'rearDeck', { side, z0: deckZ, z1: tailZ });

      // arch lip moulding behind rear wheel
      const trimStart = s.axleR + s.wheelR + 0.117;
      const trimLen = Math.max(0.1, tailZ - 0.05 - trimStart);
      const mouldGeo = subdividedBox(0.016, 0.036, trimLen, 1, 1, 8);
      mouldGeo.translate(side * (hw + 0.002), 0.68, trimStart + trimLen / 2);
      const mould = mkMesh(mouldGeo, s.style === '90s' ? M.chromeMat : M.plastic, { parent: this.body, cast: false });
      this.registerPanel('quarterMould' + tag, mould, 'quarter', { side, z0: deckZ, z1: tailZ });

      // wheel arch lip (dark protective trim) for 90s
      if (s.style === '90s') {
        const lip = mkMesh(new THREE.TorusGeometry(s.wheelR + 0.095, 0.018, 6, 22, Math.PI), M.black, { parent: this.body, pos: [side * (hw + 0.006), s.wheelR + 0.02, s.axleR - 0.03], rot: [0, Math.PI / 2, 0], cast: false });
        lip.scale.set(1, 1, 1);
      }
    }

    // ---- rear tail panel ----
    const tpW = s.trunkHalfW * 2 + 0.03;
    const tpGeo = subdividedBox(tpW, s.trunkY - 0.39, 0.07, 12, 3, 1);
    tpGeo.translate(0, (s.trunkY + 0.39) / 2 - 0.004, s.trunkRearZ + 0.004);
    const tpMesh = mkMesh(tpGeo, M.paintDS, { parent: this.body, name: 'tailPanel' });
    this.registerPanel('tailPanel', tpMesh, 'tailPanel', { z0: s.trunkRearZ - 0.02 });
    // trunk latch trim + emblem
    boxMesh(0.36, 0.045, 0.03, M.chromeMat, 0, 0.66, s.trunkRearZ + 0.05, this.body, { cast: false });
    mkMesh(new THREE.CylinderGeometry(0.045, 0.045, 0.022, 18), M.orange, { parent: this.body, pos: [0, 0.66, s.trunkRearZ + 0.07], rot: [Math.PI / 2, 0, 0], cast: false });

    // ---- tail lamps ----
    this.taillights = {};
    for (const side of [-1, 1]) {
      const tl = this._makeTaillight(side);
      this.body.add(tl);
      this.taillights[side < 0 ? 'L' : 'R'] = { group: tl, base: tl.position.clone(), side, ...tl.userData, broken: false };
    }

    // ---- rear bumper ----
    this._makeBumper(false);

    // rear glass base cowl
    boxMesh(hw * 1.5, 0.03, 0.11, M.plastic, 0, s.trunkY + 0.03, s.trunkFrontZ + 0.03, this.body, { cast: false });
  }

  /* ================================================================== */
  /*  ROOF + PILLARS                                                     */
  /* ================================================================== */

  _buildPillarsAndRoof() {
    const s = this.spec, M = this.materials, hw = s.width / 2;
    const rf = s.roofFrontZ, rr = s.roofRearZ;
    const roofGeo = gridGeo(14, 12, (u, v) => {
      const ux = (u - 0.5) * 2, t = v;
      const xHalf = s.roofHalf - 0.012 - 0.02 * (1 - Math.sin(Math.PI * t));
      const x = ux * xHalf;
      const crown = 0.03 * (1 - ux * ux) * Math.sin(Math.PI * t);
      const endDrop = 0.028 * Math.pow(1 - Math.sin(Math.PI * t), 1.2);
      return [x, s.roofY - endDrop + crown, lerp(rf, rr, t)];
    });
    const roof = mkMesh(roofGeo, M.paintDS, { parent: this.body, name: 'roof' });
    this.registerPanel('roof', roof, 'roof', { roofHalf: s.roofHalf, zFront: rf, zRear: rr });
    const linGeo = roofGeo.clone();
    linGeo.translate(0, -0.055, 0);
    const liner = mkMesh(linGeo, M.fabricLight, { parent: this.body, cast: false, name: 'headliner' });
    this.registerPanel('headliner', liner, 'roof', { roofHalf: s.roofHalf, zFront: rf, zRear: rr });
    for (const side of [-1, 1]) {
      const p0 = new THREE.Vector3(side * (s.roofHalf - 0.02), s.roofY - 0.002, rf + 0.02);
      const p1 = new THREE.Vector3(side * (s.roofHalf - 0.02), s.roofY - 0.002, rr - 0.02);
      const rail = beamMesh(p0, p1, 0.032, 0.024, M.plastic, 8, this.body, { cast: false });
      this.registerPanel('rail' + (side < 0 ? 'L' : 'R'), rail, 'rail', { side, roofHalf: s.roofHalf, zFront: rf, zRear: rr });
    }
    const pillarDefs = [
      { key: 'pillarAL', role: 'A', side: -1, p0: [-hw + 0.075, s.beltY + 0.004, s.cowlZ - 0.006], p1: [-(s.roofHalf - 0.025), s.roofY - 0.02, rf + 0.02], w: 0.072, d: 0.09 },
      { key: 'pillarAR', role: 'A', side: 1, p0: [hw - 0.075, s.beltY + 0.004, s.cowlZ - 0.006], p1: [s.roofHalf - 0.025, s.roofY - 0.02, rf + 0.02], w: 0.072, d: 0.09 },
      { key: 'pillarBL', role: 'B', side: -1, p0: [-hw + 0.07, 0.42, s.bPillarZ], p1: [-(s.roofHalf - 0.085), s.roofY - 0.02, s.bPillarZ + 0.008], w: 0.095, d: 0.07 },
      { key: 'pillarBR', role: 'B', side: 1, p0: [hw - 0.07, 0.42, s.bPillarZ], p1: [s.roofHalf - 0.085, s.roofY - 0.02, s.bPillarZ + 0.008], w: 0.095, d: 0.07 },
      { key: 'pillarCL', role: 'C', side: -1, p0: [-(s.trunkHalfW + 0.035), s.trunkY - 0.012, s.deckZ - 0.05], p1: [-(s.roofHalf - 0.03), s.roofY - 0.022, rr - 0.012], w: 0.075, d: 0.17 },
      { key: 'pillarCR', role: 'C', side: 1, p0: [s.trunkHalfW + 0.035, s.trunkY - 0.012, s.deckZ - 0.05], p1: [s.roofHalf - 0.03, s.roofY - 0.022, rr - 0.012], w: 0.075, d: 0.17 },
    ];
    for (const d of pillarDefs) {
      const p0 = new THREE.Vector3(...d.p0), p1 = new THREE.Vector3(...d.p1);
      const beam = beamMesh(p0, p1, d.w, d.d, M.paintDS, 5, this.body);
      this.registerPanel(d.key, beam, 'pillar', { role: d.role, side: d.side, base: p0.clone(), top: p1.clone(), len: p0.distanceTo(p1) });
    }
  }

  /* ================================================================== */
  /*  DOORS + SIDE GLASS                                                 */
  /* ================================================================== */

  _buildDoors() {
    const s = this.spec, M = this.materials, hw = s.width / 2;
    this.glassSide = { left: [], right: [] };
    const defs = [
      { key: 'doorFL', side: -1, front: true }, { key: 'doorFR', side: 1, front: true },
      { key: 'doorRL', side: -1, front: false }, { key: 'doorRR', side: 1, front: false },
    ];
    let crackSeed = 0;
    for (const def of defs) {
      const side = def.side, front = def.front, tag = side < 0 ? 'L' : 'R';
      const hingeZ = front ? s.hingeFrontZ : s.deckZ;
      const zMin = front ? hingeZ + 0.012 : s.bPillarZ + 0.016;
      const zMax = front ? s.bPillarZ - 0.016 : hingeZ - 0.012;
      const pivot = new THREE.Group();
      pivot.position.set(side * hw, 0, hingeZ);
      this.body.add(pivot);
      const part = this._makePart(def.key, 'door', pivot, {
        hingeZ, side, front, hingeDir: front ? side : -side, restOffset: 0.3, radius: 0.6, bodyZ0: zMin, bodyZ1: zMax,
      });

      // outer skin
      const skinGeo = gridGeo(14, 5, (u, v) => {
        const bodyZ = lerp(zMin, zMax, u);
        const botY = front ? 0.405 : archBottomAt(bodyZ, s.axleR, s.wheelR, 0.085, 0.405);
        const topY = s.beltY - 0.012;
        const y = lerp(botY, topY, v);
        const bulge = 0.007 * Math.sin(Math.PI * v) * Math.sin(Math.PI * clamp(u * 0.9 + 0.05));
        return [side * (-0.012 + bulge), y, bodyZ - hingeZ];
      });
      const skin = mkMesh(skinGeo, M.paintDS, { parent: pivot, name: 'skin' + def.key });
      this.registerPanel('skin' + def.key, skin, 'door', { side, hingeZ, front });

      const zLen = zMax - zMin, zMid = (zMin + zMax) / 2 - hingeZ;
      // inner door card
      const cardGeo = new THREE.BoxGeometry(0.034, s.beltY - 0.46, zLen * 0.94);
      cardGeo.translate(-side * 0.058, (0.425 + s.beltY - 0.03) / 2, zMid);
      const card = mkMesh(cardGeo, M.dash, { parent: pivot, cast: false });
      this.registerPanel('card' + def.key, card, 'door', { side, hingeZ, front });
      // belt weatherstrip
      const beltGeo = new THREE.BoxGeometry(0.03, 0.026, zLen * 0.99);
      beltGeo.translate(side * -0.007, s.beltY - 0.004, zMid);
      const belt = mkMesh(beltGeo, M.plastic, { parent: pivot, cast: false });
      this.registerPanel('belt' + def.key, belt, 'door', { side, hingeZ, front });
      // side moulding
      const is90 = s.style === '90s';
      const mouldL = zLen * 0.86;
      const mouldGeo = subdividedBox(0.015, 0.036, mouldL, 1, 1, 8);
      mouldGeo.translate(side * 0.003, is90 ? 0.66 : 0.475, zMid);
      const mould = mkMesh(mouldGeo, is90 ? M.chromeMat : M.plastic, { parent: pivot, cast: false });
      this.registerPanel('mould' + def.key, mould, 'door', { side, hingeZ, front });
      // door handle near the free edge
      const handleBodyZ = front ? zMax - 0.17 : zMin + 0.17;
      const handleGeo = new THREE.BoxGeometry(0.032, 0.034, 0.15);
      handleGeo.translate(side * 0.012, s.beltY - 0.088, handleBodyZ - hingeZ);
      const handle = mkMesh(handleGeo, is90 ? M.chromeMat : M.plastic, { parent: pivot, cast: false });
      this.registerPanel('handle' + def.key, handle, 'door', { side, hingeZ, front });

      // window frames (beams that bend with the door)
      const frame = (z, y, topness) => new THREE.Vector3(side * (lerp(hw - 0.048, s.roofHalf - 0.065, topness) - hw), y, z - hingeZ);
      const yBase = s.beltY + 0.004, yTop = s.roofY - 0.036;
      let fb0, fb1, ft0, ft1;
      if (front) {
        fb0 = [hingeZ + 0.1, yBase]; fb1 = [zMax - 0.012, yBase];
        ft0 = [s.roofFrontZ + 0.075, yTop]; ft1 = [s.bPillarZ - 0.03, yTop];
      } else {
        fb0 = [zMin + 0.012, yBase]; fb1 = [hingeZ - 0.045, yBase];
        ft0 = [s.bPillarZ + 0.036, yTop]; ft1 = [s.roofRearZ - 0.075, yTop];
      }
      const beams = [
        [frame(fb0[0], fb0[1], 0), frame(ft0[0], ft0[1], 1)],
        [frame(ft0[0], ft0[1], 1), frame(ft1[0], ft1[1], 1)],
        [frame(ft1[0], ft1[1], 1), frame(fb1[0], fb1[1], 0)],
      ];
      beams.forEach(([a, b], i) => {
        const bm = beamMesh(a, b, 0.048, 0.062, M.paintDS, 4, pivot);
        this.registerPanel('frame' + def.key + i, bm, 'doorBeam', { side, hingeZ, len: a.distanceTo(b) });
      });

      // side glass
      const gGeo = gridGeo(7, 5, (u, v) => {
        const zF = lerp(fb0[0], ft0[0] + 0.04, v);
        const zB = lerp(fb1[0], ft1[0] - 0.02, v);
        const z = lerp(zF, zB, u);
        const y = lerp(s.beltY + 0.012, yTop - 0.012, v);
        const xBody = side * lerp(hw - 0.052, s.roofHalf - 0.07, v);
        return [xBody - side * hw, y, z - hingeZ];
      });
      const gMesh = mkMesh(gGeo, M.glass, { parent: pivot, cast: false, receive: false });
      gMesh.renderOrder = 3;
      gMesh.frustumCulled = false;
      this.registerPanel('glass' + def.key, gMesh, 'sideGlass', { side, hingeZ });
      const overlay = mkMesh(gGeo, this.crackMats[crackSeed % 3], { parent: gMesh, cast: false, receive: false });
      overlay.position.x = side * 0.004;
      overlay.visible = false;
      overlay.renderOrder = 4;
      overlay.frustumCulled = false;
      const entry = {
        name: 'glass' + def.key, label: (front ? 'FRONT ' : 'REAR ') + (side < 0 ? 'LEFT' : 'RIGHT') + ' WINDOW',
        mesh: gMesh, overlay, crackIdx: crackSeed % 3, crack: 0, broken: false, hingeZ, side,
      };
      crackSeed++;
      this.glass.push(entry);
      this.glassSide[side < 0 ? 'left' : 'right'].push(entry);

      // door mirror (front doors only)
      if (front) {
        const mirrorMat = M.paint.clone();
        mirrorMat.side = THREE.DoubleSide;
        const hGeo = new THREE.BoxGeometry(0.17, 0.095, 0.08);
        hGeo.translate(side * 0.135, s.beltY + 0.075, 0.13);
        const housing = mkMesh(hGeo, mirrorMat, { parent: pivot });
        this.registerPanel('mirror' + def.key, housing, 'door', { side, hingeZ, front });
        const stGeo = new THREE.BoxGeometry(0.075, 0.032, 0.05);
        stGeo.translate(side * 0.052, s.beltY + 0.042, 0.115);
        const stalk = mkMesh(stGeo, M.black, { parent: pivot, cast: false });
        this.registerPanel('mirrorStalk' + def.key, stalk, 'door', { side, hingeZ, front });
        const glGeo = new THREE.BoxGeometry(0.135, 0.07, 0.012);
        glGeo.translate(side * 0.135, s.beltY + 0.075, 0.174);
        const glassM = mkMesh(glGeo, M.chromeMat, { parent: pivot, cast: false });
        this.registerPanel('mirrorGlass' + def.key, glassM, 'door', { side, hingeZ, front });
      }
    }
  }

  /* ================================================================== */
  /*  WINDSHIELD + REAR GLASS                                            */
  /* ================================================================== */

  _buildCanopyGlass() {
    const s = this.spec, M = this.materials, hw = s.width / 2;
    // windshield
    const wGeo = gridGeo(10, 8, (u, v) => {
      const ux = (u - 0.5) * 2;
      const half = lerp(hw - 0.112, s.roofHalf - 0.064, v);
      const x = ux * half;
      const z = lerp(s.cowlZ + 0.022, s.roofFrontZ + 0.024, v) - 0.028 * (1 - ux * ux) * Math.sin(Math.PI * v);
      const y = lerp(s.cowlY + 0.022, s.roofY - 0.024, v) + 0.014 * (1 - ux * ux) * Math.sin(Math.PI * v) + 0.005 * v;
      return [x, y, z];
    });
    const wGlass = mkMesh(wGeo, M.glass, { parent: this.body, cast: false, receive: false });
    wGlass.renderOrder = 3;
    wGlass.frustumCulled = false;
    this.registerPanel('windshield', wGlass, 'glassWind', { z0: s.cowlZ, z1: s.roofFrontZ });
    const wOverlay = mkMesh(wGeo, this.crackMats[0], { parent: wGlass, cast: false, receive: false });
    wOverlay.position.z = -0.006;
    wOverlay.visible = false;
    wOverlay.renderOrder = 4;
    wOverlay.frustumCulled = false;
    this.glass.push({ name: 'windshield', label: 'WINDSHIELD', mesh: wGlass, overlay: wOverlay, crackIdx: 0, crack: 0, broken: false, hingeZ: 0, side: 0 });

    // rear window
    const rGeo = gridGeo(9, 7, (u, v) => {
      const ux = (u - 0.5) * 2;
      const half = lerp(s.trunkHalfW - 0.078, s.roofHalf - 0.072, v);
      const x = ux * half;
      const z = lerp(s.trunkFrontZ + 0.034, s.roofRearZ - 0.032, v) + 0.026 * (1 - ux * ux) * Math.sin(Math.PI * v);
      const y = lerp(s.trunkY + 0.048, s.roofY - 0.034, v) - 0.008 * (1 - ux * ux) * Math.sin(Math.PI * v);
      return [x, y, z];
    });
    const rGlass = mkMesh(rGeo, M.glass, { parent: this.body, cast: false, receive: false });
    rGlass.renderOrder = 3;
    rGlass.frustumCulled = false;
    this.registerPanel('rearGlass', rGlass, 'glassRear', { z0: s.roofRearZ, z1: s.trunkFrontZ });
    const rOverlay = mkMesh(rGeo, this.crackMats[1], { parent: rGlass, cast: false, receive: false });
    rOverlay.position.z = 0.006;
    rOverlay.visible = false;
    rOverlay.renderOrder = 4;
    rOverlay.frustumCulled = false;
    this.glass.push({ name: 'rearGlass', label: 'REAR WINDOW', mesh: rGlass, overlay: rOverlay, crackIdx: 1, crack: 0, broken: false, hingeZ: 0, side: 0 });
  }

  /* ================================================================== */
  /*  FINAL DETAILS                                                      */
  /* ================================================================== */

  _buildFinalDetails() {
    const s = this.spec, M = this.materials, hw = s.width / 2;
    const is90 = s.style === '90s';

    // wipers
    this.wipers = [];
    for (const sx of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(sx * 0.36, s.cowlY + 0.058, s.cowlZ + 0.085);
      pivot.rotation.set(-0.3, sx * 0.26, sx * 0.03);
      this.body.add(pivot);
      boxMesh(0.52, 0.018, 0.026, M.black, -sx * 0.22, 0.012, 0, pivot, { cast: false });
      boxMesh(0.4, 0.03, 0.022, M.plastic, -sx * 0.27, 0.004, -0.02, pivot, { cast: false });
      this.wipers.push({ pivot, baseZ: pivot.rotation.z });
    }

    // antenna
    if (is90) {
      const base = new THREE.Vector3(hw - 0.075, s.beltY - 0.035, s.deckZ + 0.33);
      const tip = new THREE.Vector3(hw - 0.04, s.beltY + 0.86, s.deckZ + 0.62);
      const whip = beamMesh(base, tip, 0.014, 0.014, M.black, 4, this.body, { cast: false });
      this.registerPanel('antenna', whip, 'quarter', { side: 1, z0: s.deckZ, z1: s.tailZ });
      this.antenna = { mesh: whip, baseQuat: whip.quaternion.clone() };
    } else {
      const p0 = new THREE.Vector3(0, s.roofY + 0.02, s.roofRearZ - 0.11);
      const p1 = new THREE.Vector3(0, s.roofY + 0.32, s.roofRearZ - 0.015);
      const stub = beamMesh(p0, p1, 0.026, 0.026, M.black, 2, this.body, { cast: false });
      this.registerPanel('antenna', stub, 'roof', { roofHalf: s.roofHalf, zFront: s.roofFrontZ, zRear: s.roofRearZ });
      this.antenna = null;
    }

    // fuel filler door on right rear quarter
    const fuelGeo = new THREE.BoxGeometry(0.016, 0.15, 0.19);
    fuelGeo.translate(hw + 0.004, 0.855, s.deckZ + 0.165);
    const fuel = mkMesh(fuelGeo, M.paintDS, { parent: this.body, cast: false });
    this.registerPanel('fuelDoor', fuel, 'quarter', { side: 1, z0: s.deckZ, z1: s.tailZ });

    // fender badges + side sill trim
    for (const side of [-1, 1]) {
      const tag = side < 0 ? 'L' : 'R';
      const badgeGeo = new THREE.BoxGeometry(0.018, 0.036, 0.13);
      badgeGeo.translate(side * (hw + 0.001), 0.75, s.cowlZ - 0.24);
      const badge = mkMesh(badgeGeo, is90 ? M.chromeMat : M.plastic, { parent: this.body, cast: false });
      this.registerPanel('fenderBadge' + tag, badge, 'fender', { side, z0: s.cowlZ, z1: s.hoodFrontZ - 0.04 });
      // sill trim under the doors
      const sillGeo = subdividedBox(0.03, 0.055, s.deckZ - s.hingeFrontZ - 0.05, 1, 1, 8);
      sillGeo.translate(side * (hw - 0.045), 0.385, (s.deckZ + s.hingeFrontZ) / 2);
      const sill = mkMesh(sillGeo, M.black, { parent: this.body, cast: false });
      this.registerPanel('sill' + tag, sill, 'sill', { side });
    }

    // trunk badges
    const trunkLid = this.parts.trunk ? this.parts.trunk.pivot : null;
    if (trunkLid) {
      const t = 0.9, zl = lerp(s.trunkFrontZ - s.hingeRearZ, s.trunkRearZ - s.hingeRearZ, t);
      const yl = s.trunkY - 0.022 * 0.81 + 0.03 - (s.trunkY + 0.016);
      mkMesh(new THREE.CylinderGeometry(0.042, 0.042, 0.02, 16), M.chromeMat, { parent: trunkLid, pos: [0, yl, zl - 0.05], rot: [Math.PI / 2, 0, 0], cast: false });
      boxMesh(0.22, 0.028, 0.014, M.chromeMat, -0.42, yl - 0.004, zl - 0.03, trunkLid, { cast: false });
    }
    // front grille badge already built; add a small hood chrome spear for the 90s car
    if (is90 && this.parts.hood) {
      const hoodPivot = this.parts.hood.pivot;
      // sits on the hood crown, following the slope down to the nose
      const zc = (s.hoodRearZ + s.hoodFrontZ) / 2 - s.hingeFrontZ;
      const yc = (s.hoodY - 0.075 * 0.5 - 0.022 * 0.25 + 0.03 * (1 - 0.21)) - (s.hoodY + 0.012) + 0.008;
      const spear = boxMesh(0.03, 0.016, s.hoodRearZ - s.hoodFrontZ - 0.34, M.chromeMat, 0, yc, zc, hoodPivot, { cast: false });
      spear.rotation.x = -Math.atan2(0.075 + 0.011, Math.abs(s.hoodFrontZ - s.hoodRearZ));
    }
    this._resetDamageState();
  }

  /* ================================================================== */
  /*  DEFORMATION ENGINE                                                 */
  /* ================================================================== */

  _endWeight(kind, x) {
    const hits = this.d.endHits[kind];
    let sum = 0;
    for (let i = 0; i < hits.length; i++) {
      const h = hits[i], dx = x - h.pos;
      sum += h.amt * Math.exp(-(dx * dx) / (2 * h.sigma * h.sigma));
    }
    return sum;
  }

  _sideWeight(sideName, z) {
    const hits = this.d.sideHits[sideName];
    let sum = 0;
    for (let i = 0; i < hits.length; i++) {
      const h = hits[i], dz = z - h.pos;
      sum += h.amt * Math.exp(-(dz * dz) / (2 * h.sigma * h.sigma));
    }
    return sum;
  }

  _addHit(list, pos, amt, sigma) {
    for (const h of list) {
      if (Math.abs(h.pos - pos) < h.sigma * 0.9) {
        h.amt = Math.min(2.5, h.amt + amt);
        h.pos = lerp(h.pos, pos, 0.4);
        h.sigma = Math.max(h.sigma, sigma);
        list.sort((a, b) => b.amt - a.amt);
        return;
      }
    }
    list.push({ pos, amt, sigma });
    list.sort((a, b) => b.amt - a.amt);
    if (list.length > 4) list.pop();
  }

  _applyDeforms() {
    const s = this.spec, d = this.d, hw = s.width / 2;
    const rc = clamp(d.roof, 0, 1.25);
    for (const p of this.deformables.values()) {
      if (p.detached) continue;
      const kind = p.kind, ex = p.extra, seed = p.seed;
      const attr = p.mesh.geometry.attributes.position;
      const arr = attr.array, orig = p.orig;
      for (let i = 0; i < arr.length; i += 3) {
        const ox = orig[i], oy = orig[i + 1], oz = orig[i + 2];
        let x = ox, y = oy, z = oz;
        switch (kind) {
          case 'hood': {
            const hf = d.hoodFold, len = ex.len, hwH = ex.hw;
            const t = clamp(-oz / len, 0, 1);
            const u = clamp(ox / hwH, -1.15, 1.15);
            const w = Math.min(1.8, this._endWeight('front', ox));
            const tent = Math.pow(Math.sin(Math.PI * clamp(0.12 + t * 0.8)), 1.5) * (0.5 + 0.5 * Math.cos(u * Math.PI * 0.5));
            const crinkle = Math.sin(t * 16 + u * 6 + seed) * Math.sin(u * 11 - t * 7 + seed * 2.4);
            z = oz + w * (0.10 + 0.10 * t) * (0.35 + 0.65 * t);
            y = oy + hf * (0.27 * tent + 0.03 * crinkle * (0.3 + 0.7 * t)) + w * (0.08 * Math.sin(u * 9 + t * 12 + seed) + 0.035 * t);
            x = ox * (1 - 0.07 * hf * (0.3 + 0.7 * t)) + ox * w * 0.025 * Math.sin(t * 13 + seed);
            break;
          }
          case 'trunk': {
            const tf = d.trunkFold, len = ex.len, hwT = ex.hw;
            const t = clamp(oz / len, 0, 1);
            const u = clamp(ox / hwT, -1.15, 1.15);
            const w = Math.min(1.8, this._endWeight('rear', ox));
            const tent = Math.pow(Math.sin(Math.PI * clamp(0.12 + t * 0.8)), 1.5) * (0.52 + 0.48 * Math.cos(u * Math.PI * 0.5));
            const crinkle = Math.sin(t * 15 + u * 5 + seed) * Math.sin(u * 10 - t * 6 + seed * 2.1);
            z = oz - w * (0.10 + 0.10 * t) * (0.35 + 0.65 * t);
            y = oy + tf * (0.23 * tent + 0.028 * crinkle * (0.3 + 0.7 * t)) + w * (0.07 * Math.sin(u * 9 + t * 11 + seed) + 0.03 * t);
            x = ox * (1 - 0.06 * tf * (0.3 + 0.7 * t));
            break;
          }
          case 'fender': {
            const side = ex.side, sideName = side < 0 ? 'left' : 'right';
            const t = clamp((ex.z0 - oz) / (ex.z0 - ex.z1), 0, 1);
            const push = Math.min(1.8, this._endWeight('front', ox));
            const sp = Math.min(1.6, this._sideWeight(sideName, oz));
            const prof = 0.55 + 0.45 * Math.sin(Math.PI * clamp((oy - 0.38) / 0.56, 0, 1));
            x = ox + side * (push * (0.035 + 0.065 * t) - push * 0.03 * Math.sin(oy * 13 + t * 8 + seed)) - side * sp * 0.3 * prof;
            y = oy + push * (0.055 * Math.sin(t * 10 + oy * 9 + seed) + 0.04 * Math.pow(t, 1.5)) + sp * 0.03 * prof;
            z = oz + push * 0.2 * Math.pow(t, 0.8) * (0.35 + 0.65 * t) + sp * 0.06 * Math.sin((oy - 0.6) * 9 + seed) * t;
            break;
          }
          case 'door': {
            const side = ex.side, bodyZ = oz + ex.hingeZ;
            const inner = Math.min(1.8, this._sideWeight(side < 0 ? 'left' : 'right', bodyZ));
            const hgt = clamp((oy - 0.4) / (s.beltY - 0.4), 0, 1);
            const prof = 0.62 + 0.38 * Math.sin(Math.PI * hgt);
            const ridge = Math.sin(bodyZ * 8.2 + oy * 3.4 + seed) * Math.abs(Math.sin(bodyZ * 5.3 - oy * 2.1 + seed * 1.7));
            x = ox - side * inner * 0.3 * prof + side * inner * 0.055 * ridge;
            y = oy + inner * 0.035 * Math.sin(bodyZ * 12 + seed) * (hgt - 0.4);
            z = oz + inner * 0.03 * Math.sin(oy * 15 + bodyZ * 5 + seed);
            break;
          }
          case 'doorBeam': {
            const side = ex.side, bodyZ = oz + ex.hingeZ;
            const inner = Math.min(1.8, this._sideWeight(side < 0 ? 'left' : 'right', bodyZ));
            const t = clamp(oy / ex.len + 0.5, 0, 1);
            x = ox - side * inner * 0.29 * (0.72 + 0.28 * Math.sin(Math.PI * t));
            y = oy - inner * 0.03 * Math.sin(Math.PI * t);
            break;
          }
          case 'sideGlass': {
            const side = ex.side, bodyZ = oz + ex.hingeZ;
            const inner = Math.min(1.8, this._sideWeight(side < 0 ? 'left' : 'right', bodyZ));
            const hgt = clamp((oy - s.beltY) / 0.4, 0, 1);
            x = ox - side * inner * 0.27 * (0.72 + 0.28 * Math.sin(Math.PI * hgt));
            y = oy - inner * 0.03 * hgt + inner * 0.012 * Math.sin(bodyZ * 7 + seed);
            break;
          }
          case 'glassWind': {
            const t = clamp((oz - s.cowlZ) / (s.roofFrontZ - s.cowlZ), 0, 1);
            const u = clamp(ox / (hw - 0.05), -1, 1);
            const edge = Math.pow(1 - Math.abs(u), 0.8);
            const w = Math.min(1.8, this._endWeight('front', ox) + this._endWeight('front', 0) * 0.3);
            x = ox * (1 - 0.06 * rc * t);
            y = oy - rc * 0.1 * t + w * 0.03 * t * edge;
            z = oz + rc * 0.02 * t + w * 0.09 * (0.35 + 0.65 * t) * edge + w * 0.02 * Math.sin(u * 9 + t * 6 + seed);
            break;
          }
          case 'glassRear': {
            const t = clamp((oz - (s.roofRearZ - 0.03)) / ((s.trunkFrontZ + 0.03) - (s.roofRearZ - 0.03)), 0, 1);
            const u = clamp(ox / (hw - 0.05), -1, 1);
            const edge = Math.pow(1 - Math.abs(u), 0.8);
            const w = Math.min(1.8, this._endWeight('rear', ox) + this._endWeight('rear', 0) * 0.3);
            x = ox * (1 - 0.09 * rc * (1 - t));
            y = oy - rc * 0.1 * (0.35 + 0.65 * (1 - t)) + w * 0.03 * (1 - t) * edge;
            z = oz - w * 0.09 * (1 - 0.45 * t) * edge - w * 0.02 * Math.sin(u * 8 + t * 7 + seed) - rc * 0.02 * (1 - t);
            break;
          }
          case 'quarter': {
            const side = ex.side, sideName = side < 0 ? 'left' : 'right';
            const t = clamp((oz - ex.z0) / (ex.z1 - ex.z0), 0, 1);
            const push = Math.min(1.8, this._endWeight('rear', ox));
            const sp = Math.min(1.6, this._sideWeight(sideName, oz));
            const prof = 0.58 + 0.42 * Math.sin(Math.PI * clamp((oy - 0.38) / 0.58, 0, 1));
            x = ox + side * (push * (0.035 + 0.07 * t) - push * 0.03 * Math.sin(oy * 13 + t * 8 + seed)) - side * sp * 0.3 * prof;
            y = oy + push * (0.055 * Math.sin(t * 10 + oy * 9 + seed) + 0.04 * Math.pow(t, 1.5)) + sp * 0.03 * prof;
            z = oz - push * 0.2 * Math.pow(t, 0.8) * (0.35 + 0.65 * t) + sp * 0.06 * Math.sin((oy - 0.6) * 9 + seed) * t;
            break;
          }
          case 'rearDeck': {
            const side = ex.side, sideName = side < 0 ? 'left' : 'right';
            const t = clamp((oz - ex.z0) / (ex.z1 - ex.z0), 0, 1);
            const push = Math.min(1.8, this._endWeight('rear', ox));
            const sp = Math.min(1.6, this._sideWeight(sideName, oz));
            x = ox + side * push * 0.03 - side * sp * 0.25 * Math.exp(-Math.pow((oy - 0.95) / 0.13, 2));
            y = oy + push * (0.05 * Math.sin(t * 9 + ox * 6 + seed) + 0.03 * Math.pow(t, 1.4)) + sp * 0.02 * Math.exp(-Math.pow((oy - 0.95) / 0.13, 2));
            z = oz - push * 0.17 * Math.pow(t, 0.8) * (0.35 + 0.65 * t) + sp * 0.04 * Math.sin((oy - 0.8) * 9 + seed);
            break;
          }
          case 'tailPanel': {
            const w = Math.min(1.8, this._endWeight('rear', ox));
            const ax = Math.abs(ox) / (s.trunkHalfW + 0.03);
            z = oz - w * (0.19 * (0.65 + 0.35 * (1 - ax * ax)) + 0.05 * Math.sin(ox * 8 + oy * 13 + seed) * Math.sin(oy * 10 + seed));
            y = oy + w * (0.05 * Math.pow(ax, 2.2) + 0.025 * Math.sin(ox * 9 + seed) * Math.sin(oy * 10 + 1.7));
            x = ox * (1 - 0.05 * w);
            break;
          }
          case 'bumperF':
          case 'bumperR': {
            const front = ex.front === true;
            const w = Math.min(1.8, this._endWeight(front ? 'front' : 'rear', ox));
            const ax = Math.min(1, Math.abs(ox) / (hw + 0.025));
            const centered = 1 - ax * ax;
            z = oz + (front ? 1 : -1) * w * (0.19 * (0.65 + 0.35 * centered) + 0.055 * Math.sin(ox * 8 + oy * 14 + seed) * Math.sin(oy * 10 + seed));
            y = oy + w * (0.09 * Math.pow(ax, 2.2) + 0.03 * Math.sin(ox * 6.3 + seed) * Math.sin(oy * 9 + 1.7));
            x = ox * (1 - 0.055 * Math.min(1.4, w));
            break;
          }
          case 'roof': {
            const u = ox / ex.roofHalf;
            const t = clamp((oz - ex.zFront) / (ex.zRear - ex.zFront), 0, 1);
            const cu = Math.pow(Math.max(0, Math.cos(clamp(u, -1, 1) * Math.PI * 0.5)), 1.1);
            const sh = Math.pow(Math.sin(Math.PI * t), 0.8);
            const drop = rc * (0.1 + 0.26 * cu * sh);
            x = ox - ox * 0.09 * rc + rc * 0.02 * cu * sh * Math.sin(u * 5 + t * 7 + seed);
            y = oy - drop + rc * 0.03 * cu * sh * Math.sin(u * 9 + t * 10 + seed);
            z = oz + rc * 0.04 * (t - 0.5) * cu * sh;
            break;
          }
          case 'rail': {
            const bodyX = ex.side * (ex.roofHalf - 0.02);
            _v.set(-bodyX * 0.09 * rc, -0.1 * rc, 0).applyQuaternion(_q.copy(p.mesh.quaternion).invert());
            x = ox + _v.x; y = oy + _v.y; z = oz + _v.z;
            break;
          }
          case 'pillar': {
            const t = clamp(oy / ex.len + 0.5, 0, 1);
            const side = ex.side;
            let dxB = -ex.top.x * 0.09 * rc * t;
            const cTop = Math.pow(Math.max(0, Math.cos(clamp(Math.abs(ex.top.x) / s.roofHalf, 0, 1) * Math.PI * 0.5)), 1.1);
            const zt = clamp((ex.top.z - s.roofFrontZ) / (s.roofRearZ - s.roofFrontZ), 0, 1);
            let dyB = -rc * (0.1 + 0.26 * cTop * Math.pow(Math.sin(Math.PI * zt), 0.8)) * t;
            let dzB = 0;
            if (ex.role === 'A') {
              const f = Math.min(1.5, this._endWeight('front', side * hw));
              dzB += f * 0.12 * t; dyB -= f * 0.04 * t; dxB -= side * f * 0.025 * t;
            } else if (ex.role === 'C') {
              const r = Math.min(1.5, this._endWeight('rear', side * hw));
              dzB -= r * 0.12 * t; dyB -= r * 0.04 * t; dxB -= side * r * 0.025 * t;
            }
            const bodyZ = ex.base.z + (ex.top.z - ex.base.z) * t;
            const sw = Math.min(1.6, this._sideWeight(side < 0 ? 'left' : 'right', bodyZ));
            const prof = Math.pow(Math.sin(Math.PI * t), 0.85);
            dxB -= side * sw * (0.24 * prof + 0.06 * t);
            dyB -= sw * 0.035 * prof;
            _v.set(dxB, dyB, dzB).applyQuaternion(_q.copy(p.mesh.quaternion).invert());
            x = ox + _v.x; y = oy + _v.y; z = oz + _v.z;
            break;
          }
          case 'sill': {
            const sw = Math.min(1.6, this._sideWeight(ex.side < 0 ? 'left' : 'right', oz));
            x = ox - ex.side * sw * 0.1; y = oy - sw * 0.01;
            break;
          }
        }
        arr[i] = x; arr[i + 1] = y; arr[i + 2] = z;
      }
      attr.needsUpdate = true;
      p.mesh.geometry.computeVertexNormals();
    }
    this._updateRigidFromDamage();
    this._deformDirty = false;
  }

  _updateRigidFromDamage() {
    const s = this.spec, hw = s.width / 2;
    // hood / trunk latches pop open as the metal folds
    const hp = this.parts.hood;
    if (hp && hp.state === 'attached') hp.target = this.d.hoodFold > 0.012 ? clamp(0.02 + this.d.hoodFold * 0.42, 0, 0.62) : 0;
    const tp = this.parts.trunk;
    if (tp && tp.state === 'attached') tp.target = this.d.trunkFold > 0.012 ? clamp(0.02 + this.d.trunkFold * 0.4, 0, 0.6) : 0;

    // nose pieces
    const fL = Math.min(1.5, 0.45 * this._endWeight('front', -s.hoodHalfW * 0.74) + 0.55 * this._endWeight('front', -hw * 0.95));
    const fR = Math.min(1.5, 0.45 * this._endWeight('front', s.hoodHalfW * 0.74) + 0.55 * this._endWeight('front', hw * 0.95));
    const fAvg = clamp((fL + fR) * 0.5, 0, 1.5);
    if (this.grille) {
      this.grille.position.set(this.grilleBase.x, this.grilleBase.y - fAvg * 0.045, this.grilleBase.z + fAvg * 0.2);
      this.grille.rotation.x = -fAvg * 0.14;
    }
    if (this.headlights) {
      for (const key of ['L', 'R']) {
        const hl = this.headlights[key]; if (!hl) continue;
        const push = hl.side < 0 ? fL : fR;
        hl.group.position.set(hl.base.x - hl.side * push * 0.035, hl.base.y - push * 0.055, hl.base.z + push * 0.23);
        hl.group.rotation.set(-push * 0.12, hl.side * push * 0.07, hl.side * push * 0.15);
      }
    }
    const rL = Math.min(1.5, 0.45 * this._endWeight('rear', -s.trunkHalfW * 0.74) + 0.55 * this._endWeight('rear', -hw * 0.95));
    const rR = Math.min(1.5, 0.45 * this._endWeight('rear', s.trunkHalfW * 0.74) + 0.55 * this._endWeight('rear', hw * 0.95));
    if (this.taillights) {
      for (const key of ['L', 'R']) {
        const tl = this.taillights[key]; if (!tl) continue;
        const push = tl.side < 0 ? rL : rR;
        tl.group.position.set(tl.base.x - tl.side * push * 0.03, tl.base.y - push * 0.05, tl.base.z - push * 0.21);
        tl.group.rotation.set(push * 0.12, -tl.side * push * 0.07, -tl.side * push * 0.13);
      }
    }
  }

  /* ================================================================== */
  /*  IMPACT HANDLING                                                    */
  /* ================================================================== */

  _glassByName(name) {
    for (const g of this.glass) if (g.name === name) return g;
    return null;
  }

  _sideGlassAt(side, z) {
    const list = this.glassSide[side < 0 ? 'left' : 'right'];
    if (!list || !list.length) return null;
    return z < this.spec.bPillarZ + 0.02 ? list[0] : list[1];
  }

  _damageGlass(entry, amt, info) {
    if (!entry || entry.broken || amt <= 0.01) return;
    entry.crack = clamp(entry.crack + amt, 0, 1.2);
    if (entry.crack > 0.13) {
      entry.overlay.visible = true;
      if (entry.crack < 0.42 && amt > 0.18) this.emit('GLASS DAMAGE', entry.label + ' CRACKED', 2, false);
    }
    if (entry.crack >= 0.95) this._shatterGlass(entry, info);
  }

  _shatterGlass(entry, info) {
    if (entry.broken) return;
    entry.broken = true;
    entry.mesh.visible = false;
    entry.overlay.visible = false;
    if (this.fx) {
      const p = new THREE.Vector3();
      entry.mesh.getWorldPosition(p);
      const dir = new THREE.Vector3();
      if (info && info.dir) dir.set(info.dir.x, Math.abs(info.dir.y) + 0.35, info.dir.z);
      else dir.set(0, 0.35, 1);
      if (dir.lengthSq() < 1e-4) dir.set(0, 0.35, 1);
      dir.normalize();
      this.fx.shards.burst(p.x, p.y + 0.1, p.z, 15, dir, 2.5);
      this.fx.smoke.puff(p.x, p.y, p.z, 2, { color: 0xdfe8ee, size: 0.35, life: 0.5, opacity: 0.22, rise: 0.5 });
    }
    this.emit('GLASS FAILURE', entry.label + ' SHATTERED', 3, false);
  }

  damageWheel(index, amt) {
    const w = this.wheels[index];
    if (!w) return;
    w.bent = clamp(w.bent + amt * 0.8, 0, 1);
  }

  popHubcapAt(index, info = {}) {
    const w = this.wheels[index];
    if (!w || !w.hubAttached) return false;
    const s = this.spec, cap = w.cap;
    const wp = new THREE.Vector3();
    cap.getWorldPosition(wp);
    this.scene.attach(cap);
    const live = Math.max(0.8, info.speed || 6);
    const imp = new THREE.Vector3(w.side * 1.5, 1.7 + Math.random() * 1.3, 0.5 + Math.random() * 0.8)
      .applyQuaternion(this.group.quaternion).multiplyScalar(1.35 + live * 0.22);
    const cv = info.carVel || { x: 0, y: 0, z: 0 };
    const vel = new THREE.Vector3(cv.x * 0.62 + imp.x, Math.max(2.2, cv.y * 0.4 + imp.y), cv.z * 0.62 + imp.z);
    const spin = (5 + Math.random() * 6) * (Math.random() < 0.5 ? -1 : 1);
    initHubcapPhysics(cap, vel, spin, this.fx);
    w.hubAttached = false;
    this.poppedCaps.push(cap);
    this.emit('WHEEL DAMAGE', 'SILVER HUBCAP DETACHED', 3, false);
    return true;
  }

  _maybePopCap(index, info, amt) {
    const w = this.wheels[index];
    if (!w || !w.hubAttached) return;
    if (info.forceCap && info.capIndex === index) { this.popHubcapAt(index, info); return; }
    const chance = clamp((amt - 0.1) * 1.25, 0, 1);
    if (Math.random() <= chance) this.popHubcapAt(index, info);
  }

  _maybeDetachBumper(front, info, amt) {
    const key = front ? 'bumperF' : 'bumperR';
    const p = this.deformables.get(key);
    if (!p || p.detached) return;
    const total = this.d.endHits[front ? 'front' : 'rear'].reduce((a, h) => a + h.amt, 0);
    if (!(info.detach || total >= 1.32 || amt >= 1.06)) return;
    const mesh = p.mesh;
    this.scene.attach(mesh);
    const n = new THREE.Vector3(0, 0, front ? -1 : 1).applyQuaternion(this.group.quaternion);
    const cv = info.carVel || { x: 0, y: 0, z: 0 };
    const burst = 2 + (info.speed || 0) * 0.2;
    const vel = new THREE.Vector3(cv.x * 0.72 + n.x * burst, 2.1 + Math.random() * 1.4, cv.z * 0.72 + n.z * burst);
    const ang = new THREE.Vector3((Math.random() - 0.5) * 2.2, (Math.random() - 0.5) * 1.6, (Math.random() - 0.5) * 2.2);
    this.fx.debris.add(mesh, vel, ang, { radius: 0.6, restOffset: 0.16, sparks: true, kind: 'bumper' });
    p.detached = true;
    for (const [name, q] of this.deformables) {
      if (q === p) continue;
      if (name.startsWith(key) && (name.includes('Strip') || name.includes('Plate') || name.includes('Fog'))) {
        q.detached = true;
        q.mesh.visible = false;
      }
    }
    this.emit('STRUCTURAL FAILURE', (front ? 'FRONT' : 'REAR') + ' BUMPER TORN OFF', 4, true);
  }

  _detachDoor(key, info) {
    const part = this.parts[key];
    if (!part || part.state !== 'attached') return;
    const pivot = part.pivot;
    this.scene.attach(pivot);
    const fwd = new THREE.Vector3(part.side * 0.85, 0.55, part.front ? -0.35 : 0.35).applyQuaternion(this.group.quaternion);
    const cv = info.carVel || { x: 0, y: 0, z: 0 };
    const boost = 2.0 + (info.speed || 0) * 0.16;
    const vel = new THREE.Vector3(cv.x * 0.55 + fwd.x * boost, cv.y * 0.55 + fwd.y * boost, cv.z * 0.55 + fwd.z * boost);
    const ang = new THREE.Vector3((Math.random() - 0.5) * 1.4, part.side * 2.1, (Math.random() - 0.5) * 1.4);
    this.fx.debris.add(pivot, vel, ang, { radius: 0.55, restOffset: 0.3, sparks: true, kind: 'door' });
    part.state = 'detached';
    part.open = 0; part.openVel = 0; part.target = 0;
    this.emit('STRUCTURAL FAILURE', 'DOOR TORN FROM HINGES', 4, true);
  }

  applyImpact(info = {}) {
    const zone = info.zone;
    const amt = clamp(info.amount ?? 0, 0, 1.2);
    if (!zone || amt <= 0.015) return;
    const s = this.spec, d = this.d, hw = s.width / 2;
    const lx = info.localX ?? 0, lz = info.localZ ?? 0;
    const kind = info.kind || 'wall';

    if (zone === 'front') {
      this._addHit(d.endHits.front, lx, amt, 0.62);
      d.sumFront += amt;
      d.hoodFold = clamp(d.hoodFold + amt * 0.8, 0, 1.15);
      const ws = this._glassByName('windshield');
      if (ws && amt > 0.18) this._damageGlass(ws, (amt - 0.1) * 0.62, info);
      if (amt > 0.3) {
        const hl = this.headlights[lx < 0 ? 'L' : 'R'];
        if (hl && !hl.broken && (amt > 0.46 || Math.random() < 0.7)) {
          hl.broken = true;
          hl.lensMat.opacity = 0.22; hl.lensMat.color.setHex(0x565b60);
          hl.lampMat.emissiveIntensity = 0.04; hl.lampMat.color.setHex(0x6a6a66);
          this.emit('LAMP FAILURE', (lx < 0 ? 'LEFT' : 'RIGHT') + ' HEADLIGHT SHATTERED', 3, false);
        }
      }
      if (amt > 0.24) {
        this._maybePopCap(lx < 0 ? 0 : 1, info, amt);
        if (amt > 0.7) this._maybePopCap(lx < 0 ? 1 : 0, info, amt * 0.62);
      }
      if (amt > 0.3) {
        this.damageWheel(lx < 0 ? 0 : 1, amt * 0.45);
        if (amt > 0.72) this.damageWheel(lx < 0 ? 1 : 0, amt * 0.25);
      }
      this._maybeDetachBumper(true, info, amt);
      if (amt > 0.74) this.emit('HIGH-ENERGY IMPACT', 'FRONT STRUCTURE CRUSHED', 4, true);
      else if (amt > 0.44) this.emit('FRONT IMPACT', 'HOOD BUCKLED', 3, false);
      else if (amt > 0.17) this.emit('FRONT IMPACT', 'BUMPER CRUSHED', 2, false);
      else this.emit('LOW-SPEED CONTACT', 'FRONT BUMPER DENTED', 1, false);
    } else if (zone === 'rear') {
      this._addHit(d.endHits.rear, lx, amt, 0.62);
      d.sumRear += amt;
      d.trunkFold = clamp(d.trunkFold + amt * 0.82, 0, 1.15);
      const rg = this._glassByName('rearGlass');
      if (rg && amt > 0.2) this._damageGlass(rg, (amt - 0.12) * 0.62, info);
      if (amt > 0.3) {
        const tl = this.taillights[lx < 0 ? 'L' : 'R'];
        if (tl && !tl.broken && (amt > 0.46 || Math.random() < 0.7)) {
          tl.broken = true;
          tl.tailMat.emissiveIntensity = 0.04; tl.tailMat.color.setHex(0x3a1214);
          this.emit('LAMP FAILURE', (lx < 0 ? 'LEFT' : 'RIGHT') + ' TAILLIGHT SMASHED', 3, false);
        }
      }
      if (amt > 0.24) {
        this._maybePopCap(lx < 0 ? 2 : 3, info, amt);
        if (amt > 0.7) this._maybePopCap(lx < 0 ? 3 : 2, info, amt * 0.62);
      }
      if (amt > 0.3) {
        this.damageWheel(lx < 0 ? 2 : 3, amt * 0.45);
        if (amt > 0.72) this.damageWheel(lx < 0 ? 3 : 2, amt * 0.25);
      }
      this._maybeDetachBumper(false, info, amt);
      if (amt > 0.74) this.emit('HIGH-ENERGY IMPACT', 'REAR STRUCTURE CRUSHED', 4, true);
      else if (amt > 0.44) this.emit('REAR IMPACT', 'TRUNK LID BUCKLED', 3, false);
      else if (amt > 0.17) this.emit('REAR IMPACT', 'REAR BUMPER CRUSHED', 2, false);
      else this.emit('LOW-SPEED CONTACT', 'REAR BUMPER DENTED', 1, false);
    } else if (zone === 'left' || zone === 'right') {
      const side = zone === 'left' ? -1 : 1;
      const zc = clamp(lz, -s.length / 2 + 0.35, s.length / 2 - 0.35);
      this._addHit(d.sideHits[zone], zc, amt, kind === 'pole' ? 0.36 : 0.62);
      if (zone === 'left') d.sumLeft += amt; else d.sumRight += amt;
      const frontDoor = zc < s.bPillarZ;
      const doorKey = (frontDoor ? 'doorF' : 'doorR') + (side < 0 ? 'L' : 'R');
      const entry = this._sideGlassAt(side, zc);
      if (entry && amt > 0.1) this._damageGlass(entry, Math.min(1.05, (amt - 0.05) * 1.2), info);
      if (amt > 0.55) {
        const other = this._sideGlassAt(side, zc < s.bPillarZ ? 1.5 : -0.5);
        if (other && other !== entry) this._damageGlass(other, (amt - 0.5) * 0.5, info);
      }
      const wp = this.parts[doorKey];
      if (wp && wp.state === 'attached' && amt > 0.3) {
        wp.target = Math.max(wp.target, clamp(0.24 + amt * 0.95, 0, 1.15));
        wp.openVel = Math.max(wp.openVel, 1.1 + amt * 4.6);
      }
      if (amt > 0.66) {
        const prob = clamp(0.3 + (amt - 0.66) * 1.9, 0, 1);
        if (info.detach || Math.random() < prob) this._detachDoor(doorKey, info);
      }
      if (amt > 0.28) {
        const frontW = side < 0 ? 0 : 1, rearW = side < 0 ? 2 : 3;
        const frontBias = clamp(1 - Math.max(0, zc - 0.1) / 1.2, 0.2, 1);
        this._maybePopCap(frontW, info, amt * frontBias);
        this._maybePopCap(rearW, info, amt * (1 - 0.55 * frontBias));
        this.damageWheel(zc < 0.25 ? frontW : rearW, amt * 0.55);
      }
      if (kind === 'pole' && amt > 0.32) this.emit('POLE IMPACT', 'POLE WRAPPED · DOOR CAVITY', 4, amt > 0.55);
      else if (amt > 0.62) this.emit('SIDE IMPACT', 'DEEP SIDE INTRUSION', 4, true);
      else if (amt > 0.34) this.emit('SIDE IMPACT', frontDoor ? 'FRONT DOOR BUCKLED' : 'REAR DOOR BUCKLED', 3, false);
      else this.emit('GLANCING CONTACT', 'DOOR SKIN DENTED', 2, false);
    } else if (zone === 'roof') {
      d.roof = clamp(d.roof + amt * 0.85, 0, 1.2);
      const ws = this._glassByName('windshield'), rg = this._glassByName('rearGlass');
      if (amt > 0.12) {
        if (ws) this._damageGlass(ws, amt * 0.92, info);
        if (rg) this._damageGlass(rg, amt * 0.86, info);
        for (const g of this.glassSide.left) this._damageGlass(g, amt * 0.84, info);
        for (const g of this.glassSide.right) this._damageGlass(g, amt * 0.84, info);
      }
      if (amt > 0.25) {
        for (let i = 0; i < 4; i++) this._maybePopCap(i, info, amt * 0.95);
      }
      if (amt > 0.2) this.emit('ROOF IMPACT', amt > 0.5 ? 'ROOF CAVED IN · CABIN CRUSHED' : 'ROOF PANEL BUCKLED', 4, amt > 0.45);
    } else if (zone === 'bottom') {
      this.damageWheel(0, amt * 0.3); this.damageWheel(1, amt * 0.3);
      this.damageWheel(2, amt * 0.3); this.damageWheel(3, amt * 0.3);
      this.emit('HARD LANDING', 'SUSPENSION BOTTOMED OUT', 2, false);
    }
    this._deformDirty = true;
    this._updateRigidFromDamage();
  }

  /* ================================================================== */
  /*  PER-FRAME UPDATE                                                   */
  /* ================================================================== */

  update(dt, input = {}) {
    const s = this.spec;
    this._time = (this._time || 0) + dt;
    this._steer = damp(this._steer || 0, clamp(input.steer || 0, -0.62, 0.62), 11, dt);

    // hinged parts
    for (const key in this.parts) {
      const part = this.parts[key];
      if (part.state === 'detached') continue;
      const soft = part.type === 'door';
      const k = soft ? 46 : 72, c = soft ? 7.5 : 11;
      part.openVel += ((part.target - part.open) * k - part.openVel * c) * dt;
      part.open += part.openVel * dt;
      if (part.open < 0) { part.open = 0; if (part.openVel < 0) part.openVel = 0; }
      const maxOpen = soft ? 1.15 : 0.62;
      if (part.open > maxOpen) { part.open = maxOpen; if (part.openVel > 0) part.openVel = 0; }
      if (part.type === 'door') part.pivot.rotation.y = part.hingeDir * part.open + (part.open > 0.02 ? Math.sin(this._time * 9 + part.hingeZ) * 0.012 * part.open : 0);
      else if (part.type === 'hood') part.pivot.rotation.x = part.open;
      else if (part.type === 'trunk') part.pivot.rotation.x = -part.open;
    }

    // wheels
    const omega = input.wheelOmega || 0;
    const susp = input.susp || null;
    for (const w of this.wheels) {
      const target = susp ? susp[w.index] : 0;
      w.susp = damp(w.susp, clamp(target, -0.09, 0.125), 24, dt);
      w.spinAngle -= omega * dt;
      w.bentVisual = damp(w.bentVisual || 0, w.bent, w.bent > 0.001 ? 8 : 3, dt);
      const bent = w.bentVisual;
      const wobT = this._time * (9 + 11 * bent) + w.wobblePhase + w.spinAngle * 0.25;
      w.root.position.y = w.baseY + w.susp - bent * 0.018;
      w.root.position.x = w.x - w.side * bent * 0.02;
      w.root.rotation.y = (w.isFront ? this._steer : 0) + w.side * bent * 0.04 + Math.sin(wobT) * bent * 0.045;
      w.root.rotation.z = -w.side * bent * 0.085 + Math.sin(wobT * 1.27 + 0.8) * bent * 0.055;
      w.spin.rotation.x = w.spinAngle;
    }
    if (this.steeringSpin) this.steeringSpin.rotation.z = this._steer * 2.15;
    if (this.fan) this.fan.rotation.z += dt * (3.5 + (input.rpm || 0) * 7);
    if (this.wipers) {
      const sw = Math.sin(this._time * 2.6) * 0.11;
      for (const wp of this.wipers) wp.pivot.rotation.z = wp.baseZ + sw;
    }
    if (this.antenna) {
      const sp = clamp((input.speed || 0) / 30, 0, 1.6);
      _q.setFromEuler(_e.set(Math.sin(this._time * 17) * 0.012 * sp, 0, Math.sin(this._time * 23 + 1) * 0.018 * sp));
      this.antenna.mesh.quaternion.copy(this.antenna.baseQuat).multiply(_q);
    }
    if (this.poppedCaps.length) {
      for (const cap of this.poppedCaps) stepHubcapPhysics(cap, dt, this.fx);
    }
    if (this._deformDirty) this._applyDeforms();
  }

  repair() {
    const s = this.spec;
    this._resetDamageState();
    for (const [, p] of this.deformables) {
      if (p.mesh.userData.debrisItem) {
        this.fx.debris.removeObject(p.mesh);
        this.body.add(p.mesh);
        p.mesh.position.set(0, 0, 0);
        p.mesh.quaternion.identity();
        p.mesh.scale.set(1, 1, 1);
      }
      p.detached = false;
      p.mesh.visible = true;
      const attr = p.mesh.geometry.attributes.position, arr = attr.array, orig = p.orig;
      for (let i = 0; i < arr.length; i++) arr[i] = orig[i];
      attr.needsUpdate = true;
      p.mesh.geometry.computeVertexNormals();
    }
    for (const key in this.parts) {
      const part = this.parts[key];
      if (part.state === 'detached') {
        this.fx.debris.removeObject(part.pivot);
        this.body.add(part.pivot);
      }
      part.state = 'attached';
      part.open = 0; part.openVel = 0; part.target = 0; part.dmg = 0;
      part.pivot.position.copy(part.basePos);
      part.pivot.rotation.set(part.baseRot.x, part.baseRot.y, part.baseRot.z);
      part.pivot.visible = true;
    }
    for (const g of this.glass) {
      g.broken = false; g.crack = 0;
      g.mesh.visible = true;
      g.overlay.visible = false;
    }
    for (const k of ['L', 'R']) {
      const hl = this.headlights[k];
      if (hl) {
        hl.broken = false;
        hl.lensMat.opacity = 0.42; hl.lensMat.color.setHex(0xeaf4ff);
        hl.lampMat.emissiveIntensity = 1.05; hl.lampMat.color.setHex(0xfff8e9);
      }
      const tl = this.taillights[k];
      if (tl) {
        tl.broken = false;
        tl.tailMat.emissiveIntensity = 0.55; tl.tailMat.color.setHex(0x940d13);
      }
    }
    for (const w of this.wheels) {
      w.bent = 0; w.bentVisual = 0; w.susp = 0; w.suspVel = 0;
      w.root.position.x = w.x;
      if (!w.hubAttached) {
        if (w.cap.parent) w.cap.parent.remove(w.cap);
        w.face.add(w.cap);
        w.cap.position.set(s.tireW * 0.45, 0, 0);
        w.cap.quaternion.identity();
        w.cap.userData.hubState = null;
        w.hubAttached = true;
      }
    }
    this.poppedCaps.length = 0;
    this._steer = 0;
    this._deformDirty = false;
    this._updateRigidFromDamage();
    // settle hood/trunk targets to closed
    for (const key of ['hood', 'trunk']) if (this.parts[key]) this.parts[key].target = 0;
    this.group.updateMatrixWorld(true);
  }

  getHealth() {
    const d = this.d;
    let loss = 0;
    loss += 0.17 * clamp(d.sumFront, 0, 1);
    loss += 0.17 * clamp(d.sumRear, 0, 1);
    loss += 0.15 * clamp(d.sumLeft, 0, 1);
    loss += 0.15 * clamp(d.sumRight, 0, 1);
    loss += 0.28 * clamp(d.roof, 0, 1);
    loss += 0.04 * clamp(d.hoodFold, 0, 1) + 0.03 * clamp(d.trunkFold, 0, 1);
    let broken = 0;
    for (const g of this.glass) if (g.broken) broken++;
    loss += broken * 0.035;
    let bent = 0;
    for (const w of this.wheels) bent += w.bent;
    loss += bent * 0.02;
    let popped = 0;
    for (const w of this.wheels) if (!w.hubAttached) popped++;
    loss += popped * 0.004;
    return clamp(1 - loss, 0, 1);
  }
}
