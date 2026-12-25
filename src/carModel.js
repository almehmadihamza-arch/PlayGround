import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/utils/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/* ============================================================================
   CRASH LAB — articulated, procedurally built 1990s/2000s sedans.
   Model space: +X right, +Y up, -Z forward, origin on the ground under the
   centre of the car (rest pose). The root is offset by -H0 so the physics group
   origin is the centre of mass.
   ========================================================================== */

const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _m4 = new THREE.Matrix4();
const _inv = new THREE.Matrix4();
const _up = new THREE.Vector3(0, 1, 0);

/* ------------------------------ texture cache ----------------------------- */

let TEX = null;

function lampCanvas(kind) {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 64;
  const x = c.getContext('2d');
  if (kind === 'head') {
    const g = x.createLinearGradient(0, 0, 0, 64);
    g.addColorStop(0, '#f7f9fb');
    g.addColorStop(0.45, '#cdd6dd');
    g.addColorStop(1, '#7f8a94');
    x.fillStyle = g;
    x.fillRect(0, 0, 128, 64);
    // prismatic fluting
    for (let i = 0; i < 128; i += 8) {
      x.fillStyle = i % 16 === 0 ? 'rgba(255,255,255,0.38)' : 'rgba(25,35,45,0.24)';
      x.fillRect(i, 4, 3, 56);
    }
    // dual reflector bowls
    for (const cx of [38, 92]) {
      for (const cy of [32]) {
        const rg = x.createRadialGradient(cx, cy, 2, cx, cy, 30);
        rg.addColorStop(0, 'rgba(255,252,240,0.95)');
        rg.addColorStop(0.45, 'rgba(206,218,228,0.55)');
        rg.addColorStop(1, 'rgba(28,34,40,0.45)');
        x.fillStyle = rg;
        x.beginPath();
        x.arc(cx, cy, 28, 0, Math.PI * 2);
        x.fill();
        x.strokeStyle = 'rgba(20,26,32,0.55)';
        x.lineWidth = 3;
        x.stroke();
      }
    }
    x.strokeStyle = 'rgba(15,18,22,0.85)';
    x.lineWidth = 5;
    x.strokeRect(2, 2, 124, 60);
  } else if (kind === 'tail') {
    const g = x.createLinearGradient(0, 0, 0, 64);
    g.addColorStop(0, '#d1261c');
    g.addColorStop(0.5, '#9d110e');
    g.addColorStop(1, '#5d0908');
    x.fillStyle = g;
    x.fillRect(0, 0, 128, 64);
    // horizontal prismatic ribs
    for (let y = 6; y < 64; y += 9) {
      x.fillStyle = 'rgba(255,130,100,0.32)';
      x.fillRect(4, y, 120, 2);
      x.fillStyle = 'rgba(40,0,0,0.35)';
      x.fillRect(4, y + 3, 120, 3);
    }
    // amber indicator outer segment
    const ag = x.createLinearGradient(0, 0, 0, 64);
    ag.addColorStop(0, '#ffbd5a');
    ag.addColorStop(1, '#c36a0c');
    x.fillStyle = ag;
    x.fillRect(84, 7, 36, 50);
    x.strokeStyle = 'rgba(30,10,4,0.6)';
    x.lineWidth = 2;
    x.strokeRect(84, 7, 36, 50);
    // reverse lamp inner segment
    x.fillStyle = '#e9ecec';
    x.fillRect(8, 12, 27, 18);
    x.strokeStyle = 'rgba(80,20,15,0.5)';
    x.strokeRect(8, 12, 27, 18);
    x.strokeStyle = 'rgba(24,4,4,0.85)';
    x.lineWidth = 5;
    x.strokeRect(2, 2, 124, 60);
  } else {
    // amber corner marker / indicator
    const g = x.createLinearGradient(0, 0, 0, 64);
    g.addColorStop(0, '#ffd083');
    g.addColorStop(0.5, '#f6a02b');
    g.addColorStop(1, '#b25f0d');
    x.fillStyle = g;
    x.fillRect(0, 0, 128, 64);
    for (let y = 5; y < 64; y += 8) {
      x.fillStyle = 'rgba(255,244,214,0.35)';
      x.fillRect(4, y, 120, 2);
    }
    x.strokeStyle = 'rgba(45,22,4,0.8)';
    x.lineWidth = 5;
    x.strokeRect(2, 2, 124, 60);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function plateTexture(year) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 96;
  const x = c.getContext('2d');
  x.fillStyle = '#eef0ea';
  x.fillRect(0, 0, 256, 96);
  x.strokeStyle = '#1b2530';
  x.lineWidth = 6;
  x.strokeRect(4, 4, 248, 88);
  x.fillStyle = '#1c3a63';
  x.fillRect(12, 12, 232, 16);
  x.fillStyle = '#f3f6f8';
  x.font = '800 11px Arial, sans-serif';
  x.textAlign = 'center';
  x.fillText('CRASH LAB · PROVING GROUND', 128, 24);
  x.fillStyle = '#131a21';
  x.font = '900 46px "Arial Narrow", Arial, sans-serif';
  x.fillText(`TEST ${String(year).slice(2)}7`, 128, 74);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function gaugeTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 100;
  const x = c.getContext('2d');
  x.fillStyle = '#0a0d11';
  x.fillRect(0, 0, 256, 100);
  x.strokeStyle = 'rgba(255,255,255,0.12)';
  x.lineWidth = 3;
  x.strokeRect(2, 2, 252, 96);
  for (const cx of [68, 188]) {
    x.fillStyle = '#12171d';
    x.beginPath();
    x.arc(cx, 52, 38, 0, Math.PI * 2);
    x.fill();
    x.strokeStyle = 'rgba(180,215,240,0.65)';
    x.lineWidth = 3;
    x.beginPath();
    x.arc(cx, 52, 34, Math.PI * 0.75, Math.PI * 2.25);
    x.stroke();
    for (let i = 0; i <= 8; i++) {
      const a = Math.PI * 0.75 + (i / 8) * Math.PI * 1.5;
      x.strokeStyle = 'rgba(230,240,248,0.65)';
      x.lineWidth = 2;
      x.beginPath();
      x.moveTo(cx + Math.cos(a) * 26, 52 + Math.sin(a) * 26);
      x.lineTo(cx + Math.cos(a) * 32, 52 + Math.sin(a) * 32);
      x.stroke();
    }
    x.fillStyle = '#ff7a2a';
    x.beginPath();
    x.arc(cx + 12, 42, 4, 0, Math.PI * 2);
    x.fill();
    x.strokeStyle = '#ff9a3e';
    x.lineWidth = 3;
    x.beginPath();
    x.moveTo(cx, 52);
    x.lineTo(cx + 20, 34);
    x.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function getTextures() {
  if (TEX) return TEX;
  TEX = {
    head: lampCanvas('head'),
    tail: lampCanvas('tail'),
    amber: lampCanvas('amber'),
    gauge: gaugeTexture(),
    plates: new Map(),
    plate(year) {
      if (!this.plates.has(year)) this.plates.set(year, plateTexture(year));
      return this.plates.get(year);
    },
  };
  return TEX;
}

/* ------------------------------ geo helpers ------------------------------- */

function nonIndexed(geo) {
  return geo.index ? geo.toNonIndexed() : geo;
}

/** Subdivided, flat-shaded panel geometry intended for metal crumpling. */
function panelGeo(w, h, d, nx = 4, ny = 2, nz = 4) {
  return nonIndexed(new THREE.BoxGeometry(w, h, d, nx, ny, nz));
}

function rbox(w, h, d, radius = 0.04, seg = 1) {
  return new RoundedBoxGeometry(w, h, d, seg, Math.min(radius, w * 0.49, h * 0.49, d * 0.49));
}

function cyl(rt, rb, h, seg = 12, open = false) {
  return new THREE.CylinderGeometry(rt, rb, h, seg, 1, open);
}

function mesh(geo, mat, x = 0, y = 0, z = 0, cast = true, receive = true) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = cast;
  m.receiveShadow = receive;
  return m;
}

function place(geo, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  if (rx) geo.rotateX(rx);
  if (ry) geo.rotateY(ry);
  if (rz) geo.rotateZ(rz);
  geo.translate(x, y, z);
  return geo;
}

/** Flag a pre-built mesh as crash-deformable metal/plastic for `part`. */
function deformPart(m, part) {
  m.userData.deform = true;
  m.userData.part = part;
  return m;
}

/** Merge a list of pre-positioned indexed geometries into one mesh. */
function merged(group, geos, mat, cast = true, receive = true) {
  if (!geos.length) return null;
  // Mixing indexed and non-indexed primitives is not allowed by mergeGeometries
  const list = geos.map((g) => (g.index ? g.toNonIndexed() : g));
  const g = list.length === 1 ? list[0] : mergeGeometries(list, false);
  if (!g) return null;
  if (geos.length > 1) for (const it of geos) it.dispose();
  const m = new THREE.Mesh(g, mat);
  m.castShadow = cast;
  m.receiveShadow = receive;
  group.add(m);
  return m;
}

function barGeo(wx, wz, len) {
  // unit-height bar with base at y=0, top at y=1
  const g = nonIndexed(new THREE.BoxGeometry(wx, 1, wz, 1, 6, 1));
  g.translate(0, 0.5, 0);
  return g;
}

function quadGeo(a, b, c, d) {
  // a=bottom-left, b=bottom-right, c=top-right, d=top-left
  const g = new THREE.BufferGeometry();
  const pos = new Float32Array([
    a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z,
    a.x, a.y, a.z, c.x, c.y, c.z, d.x, d.y, d.z,
  ]);
  const uv = new Float32Array([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1]);
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

/* ================================ CarModel ================================ */

export class CarModel {
  constructor(spec) {
    this.spec = spec;
    this.tex = getTextures();
    const d = spec.dims;
    const p = spec.perf;
    this.d = d;
    this.p = p;

    // Derived layout (model units: metres, ground at y=0)
    this.zF = d.wb / 2 + d.fo;
    this.zR = d.wb / 2 + d.ro;
    this.axleZ = d.wb / 2;
    this.halfW = d.W / 2;
    this.archR = d.wheelR + 0.085;
    this.T = 0.3;
    this.x0 = 0.1;
    this.H0 = d.wheelR + this.T - this.x0;
    this.trackHalf = this.halfW - d.tireW / 2 - 0.03;
    this.mountX = this.trackHalf - 0.015;
    this.gwB = d.beltHalfW;
    this.gwR = d.roofHalfW;
    this.hoodFrontZ = -this.zF + 0.155;
    this.hoodRearZ = d.cowlZ - 0.03;
    this.hoodRearY = d.beltY - 0.016;
    this.hoodFrontY = this.hoodRearY - d.hoodDrop;
    this.hoodLen = this.hoodRearZ - this.hoodFrontZ;
    this.bZ = d.cowlZ + 0.84;
    this.rearDoorEnd = this.axleZ - (d.wheelR + 0.15);
    this.roofLen = d.roofRearZ - d.roofFrontZ;

    this.root = new THREE.Group();
    this.root.name = `car-${spec.id}`;
    this.root.position.set(0, -this.H0, 0);

    this.parts = {};
    this.deformables = [];
    this.glassPanes = [];
    this.pillars = [];
    this.wheelObjs = [];
    this.lamps = { headL: null, headR: null, tailL: null, tailR: null };
    this.brokenLamps = { headL: false, headR: false, tailL: false, tailR: false };
    this.roof = { crush: 0, roll: 0, pitch: 0 };
    this.openAngle = { hood: 0, trunk: 0, doorFL: 0, doorFR: 0, doorRL: 0, doorRR: 0 };
    this.brakeLit = 0;
    this.detachedList = [];

    this.buildMaterials();
    this.chassis = new THREE.Group();
    this.root.add(this.chassis);
    this.buildChassis();
    this.buildEngineBay();
    this.buildFrontClip();
    this.buildHood();
    this.buildRearClip();
    this.buildDoors();
    this.buildGreenhouse();
    this.buildInterior();
    this.buildWheels();
    this.finalize();
  }

  /* ----------------------------- materials ------------------------------- */

  buildMaterials() {
    const s = this.spec;
    const M = (this.mats = {});
    M.paint = new THREE.MeshPhysicalMaterial({
      color: s.paint, metalness: s.paintMetal, roughness: s.paintRough,
      clearcoat: s.paintClear, clearcoatRoughness: 0.07,
      envMapIntensity: 1.08, reflectivity: 0.55,
    });
    M.bumper = s.bumperBody
      ? M.paint
      : new THREE.MeshStandardMaterial({ color: 0x54595d, metalness: 0.32, roughness: 0.48 });
    M.bumperAccent = new THREE.MeshStandardMaterial({ color: 0x2b2f33, metalness: 0.4, roughness: 0.5 });
    M.black = new THREE.MeshStandardMaterial({ color: 0x121518, roughness: 0.7, metalness: 0.12 });
    M.blackGloss = new THREE.MeshStandardMaterial({ color: 0x0b0d10, roughness: 0.22, metalness: 0.35 });
    M.rubber = new THREE.MeshStandardMaterial({ color: 0x0c0e10, roughness: 0.95, metalness: 0.0 });
    M.chrome = new THREE.MeshStandardMaterial({ color: 0xd8dee3, roughness: 0.14, metalness: 1.0, envMapIntensity: 1.5 });
    M.satin = new THREE.MeshStandardMaterial({ color: 0x929aa1, roughness: 0.34, metalness: 0.82 });
    M.under = new THREE.MeshStandardMaterial({ color: 0x14161a, roughness: 0.72, metalness: 0.45 });
    M.carpet = new THREE.MeshStandardMaterial({ color: 0x131416, roughness: 1.0, metalness: 0.0 });
    M.dash = new THREE.MeshStandardMaterial({ color: 0x181b1f, roughness: 0.82, metalness: 0.05 });
    M.interior = new THREE.MeshStandardMaterial({ color: s.interior, roughness: 0.93, metalness: 0.0 });
    M.interiorAccent = new THREE.MeshStandardMaterial({ color: s.interiorAccent, roughness: 0.88, metalness: 0.02 });
    M.headliner = new THREE.MeshStandardMaterial({ color: s.headliner, roughness: 0.97, metalness: 0.0 });
    M.iron = new THREE.MeshStandardMaterial({ color: 0x3a3e43, roughness: 0.62, metalness: 0.72 });
    M.aluminum = new THREE.MeshStandardMaterial({ color: 0xb8bfc5, roughness: 0.42, metalness: 0.88 });
    M.valveCover = new THREE.MeshStandardMaterial({
      color: s.bumperBody ? 0x252a2f : 0x4a1512,
      roughness: 0.38, metalness: 0.7,
    });
    M.battery = new THREE.MeshStandardMaterial({ color: 0x1c1f22, roughness: 0.6, metalness: 0.15 });
    M.red = new THREE.MeshStandardMaterial({ color: 0xa6241d, roughness: 0.5, metalness: 0.2 });
    M.hose = new THREE.MeshStandardMaterial({ color: 0x0f1113, roughness: 0.85 });
    M.radiator = new THREE.MeshStandardMaterial({ color: 0x4b5156, roughness: 0.55, metalness: 0.75 });
    M.glass = new THREE.MeshPhysicalMaterial({
      color: 0x22323c, metalness: 0.12, roughness: 0.035,
      transparent: true, opacity: 0.46, envMapIntensity: 1.9,
      clearcoat: 1, clearcoatRoughness: 0.03, side: THREE.DoubleSide,
      depthWrite: false, specularIntensity: 1.0,
    });
    M.tire = new THREE.MeshStandardMaterial({ color: 0x111315, roughness: 0.93, metalness: 0.0 });
    M.steelWheel = new THREE.MeshStandardMaterial({ color: 0x3c4146, roughness: 0.45, metalness: 0.8 });
    M.hubcap = new THREE.MeshStandardMaterial({
      color: s.hubcap, roughness: 0.2, metalness: 1.0, envMapIntensity: 1.55,
    });
    M.lug = new THREE.MeshStandardMaterial({ color: 0x8d949a, roughness: 0.3, metalness: 0.95 });
    M.gauge = new THREE.MeshBasicMaterial({ map: this.tex.gauge, toneMapped: false });
    M.reverse = new THREE.MeshStandardMaterial({
      color: 0xe9ecec, roughness: 0.28, metalness: 0.2,
      emissive: 0xfff6e6, emissiveIntensity: 0,
    });
    M.amber = new THREE.MeshStandardMaterial({
      map: this.tex.amber, emissiveMap: this.tex.amber, emissive: 0xff9a2a,
      emissiveIntensity: 0.5, roughness: 0.25, metalness: 0.2, color: 0xffffff,
    });
    M.chmsl = new THREE.MeshStandardMaterial({
      color: 0x8c1410, emissive: 0xff2a17, emissiveIntensity: 0.15, roughness: 0.4, metalness: 0.1,
    });

    const makeLamp = (kind, emissive, intensity) => new THREE.MeshStandardMaterial({
      map: this.tex[kind], emissiveMap: this.tex[kind], emissive,
      emissiveIntensity: intensity, roughness: 0.18, metalness: 0.25, color: 0xffffff,
    });
    this.headMatProto = { emissive: 0xffe9bd, intensity: 1.15 };
    this.tailMatProto = { emissive: 0xff2c18, intensity: 0.5 };
    M.headL = makeLamp('head', 0xffe9bd, 1.15);
    M.headR = M.headL.clone();
    M.tailL = makeLamp('tail', 0xff2c18, 0.5);
    M.tailR = M.tailL.clone();

    // licence plates
    M.plateF = new THREE.MeshStandardMaterial({ map: this.tex.plate(s.year), roughness: 0.5, metalness: 0.1 });
    M.plateR = M.plateF.clone();
  }

  registerPart(name, group, opts = {}) {
    const rec = {
      name, group, damage: 0, detached: false, detachable: !!opts.detachable,
      radius: opts.radius ?? 1.0, bounce: opts.bounce ?? 0.28, mass: opts.mass ?? 12,
      rest: null,
    };
    this.parts[name] = rec;
    return rec;
  }

  /** Add a deformable, flat-shaded metal panel that belongs to `partName`. */
  addPanel(parent, partName, geo, mat, x, y, z, opts = {}) {
    const m = mesh(geo, mat, x, y, z, opts.cast !== false, true);
    if (opts.rx) m.rotation.x = opts.rx;
    if (opts.ry) m.rotation.y = opts.ry;
    if (opts.rz) m.rotation.z = opts.rz;
    m.userData.deform = true;
    m.userData.part = partName;
    parent.add(m);
    return m;
  }

  /* ------------------------------ chassis -------------------------------- */

  buildChassis() {
    const { chassis, mats, d, halfW, zF, zR, axleZ } = this;
    const gc = d.groundClear;
    const underGeos = [];
    // floor pan + tunnel + suspension / crash structure
    underGeos.push(place(new THREE.BoxGeometry(d.W - 0.28, 0.1, zR + zF - 0.95), 0, gc + 0.06, 0));
    underGeos.push(place(new THREE.BoxGeometry(0.26, 0.2, d.cowlZ * -1 + this.rearDoorEnd + 0.6), 0, gc + 0.13, 0.2));
    underGeos.push(place(new THREE.BoxGeometry(1.16, 0.09, this.hoodLen + 0.2), 0, gc + 0.05, (this.hoodFrontZ + d.cowlZ) / 2));
    underGeos.push(place(new THREE.BoxGeometry(1.2, 0.3, 0.5), 0, gc + 0.1, zR - 0.52)); // fuel tank / spare well
    mountedExhaust: {
      const pipe = place(cyl(0.034, 0.034, 2.3, 8), 0.34, gc + 0.015, 0.35, Math.PI / 2, 0, 0);
      const muf = place(rbox(0.26, 0.13, 0.5, 0.04, 1), 0.3, gc + 0.02, 1.25);
      const tail = place(cyl(0.038, 0.042, 0.55, 10), 0.42, gc + 0.0, zR - 0.34, Math.PI / 2 + 0.1, 0, 0);
      underGeos.push(pipe, muf, tail);
    }
    // wheel-well liners (dark tubs behind each wheel)
    for (const z of [-axleZ, axleZ]) {
      underGeos.push(place(new THREE.BoxGeometry(0.5, 0.09, this.archR * 2 + 0.12), 0, d.wheelR + this.archR * 0.72, z));
    }
    for (const sx of [-1, 1]) {
      for (const z of [-axleZ, axleZ]) {
        underGeos.push(place(new THREE.BoxGeometry(0.035, d.wheelR + 0.6, this.archR * 2 + 0.1), sx * (this.trackHalf - 0.145), d.wheelR + 0.22, z));
      }
    }
    merged(chassis, underGeos, mats.under, true, true);

    // Chrome exhaust tip
    chassis.add(mesh(place(cyl(0.045, 0.048, 0.16, 12, true), 0.445, gc + 0.0, zR - 0.11, Math.PI / 2 + 0.08, 0, 0), mats.chrome, 0, 0, 0, false));

    // Painted rocker sills between the wheel arches
    const sillLen = 2 * (axleZ - this.archR) - 0.04;
    const sillGeos = [];
    for (const s of [-1, 1]) {
      sillGeos.push(place(new THREE.BoxGeometry(0.07, 0.17, sillLen), s * (halfW - 0.035), gc + 0.1, 0));
    }
    sillGeos.push(place(new THREE.BoxGeometry(1.5, 0.07, 0.14), 0, 0.54, d.cowlZ - 0.03)); // firewall top
    merged(chassis, sillGeos, mats.paint, true, true);

    // Firewall + rear bulkhead (dark, inside tub)
    const walls = [];
    walls.push(place(new THREE.BoxGeometry(1.48, 0.5, 0.045), 0, 0.68, d.cowlZ - 0.03));
    walls.push(place(new THREE.BoxGeometry(1.48, 0.5, 0.045), 0, 0.7, this.rearDoorEnd + 0.08));
    walls.push(place(new THREE.BoxGeometry(0.05, 0.25, d.cowlZ * -1 + 1.2), 0.74, 0.55, -0.1));
    walls.push(place(new THREE.BoxGeometry(0.05, 0.25, d.cowlZ * -1 + 1.2), -0.74, 0.55, -0.1));
    merged(chassis, walls, mats.under, false, true);

    // Front lower rails + core support (deformable front structure)
    this.core = new THREE.Group();
    this.chassis.add(this.core);
    this.registerPart('core', this.core, { radius: 1.2 });
    for (const s of [-1, 1]) {
      this.addPanel(this.core, 'core',
        panelGeo(0.085, 0.12, 1.55, 1, 1, 6), mats.paint,
        s * 0.46, 0.56, -(this.zF - 0.32) + 0.78, {});
    }
    this.addPanel(this.core, 'core',
      panelGeo(1.4, 0.08, 0.09, 6, 1, 1), mats.under,
      0, 0.62, -zF + 0.33, {});
  }

  /* ------------------------------ engine bay ------------------------------ */

  buildEngineBay() {
    const { mats, d, zF, axleZ } = this;
    const g = new THREE.Group();
    this.root.add(g);
    const iron = [];
    const alu = [];
    const black = [];
    const red = [];
    const chrome = [];

    // Long block + heads
    iron.push(place(new THREE.BoxGeometry(0.46, 0.3, 0.6), 0, 0.53, -1.4));
    iron.push(place(new THREE.BoxGeometry(0.58, 0.12, 0.42), 0, 0.4, -1.42));
    // strut towers
    for (const s of [-1, 1]) {
      iron.push(place(cyl(0.12, 0.14, 0.16, 14), s * 0.58, 0.74, -axleZ));
      iron.push(place(new THREE.BoxGeometry(0.3, 0.1, 0.3), s * 0.68, 0.6, -axleZ));
    }
    // radiator + fans + core support
    alu.push(place(new THREE.BoxGeometry(1.02, 0.34, 0.07), 0, 0.58, -zF + 0.31));
    alu.push(place(new THREE.BoxGeometry(1.06, 0.05, 0.12), 0, 0.77, -zF + 0.31));
    const radTank = place(new THREE.BoxGeometry(1.04, 0.05, 0.1), 0, 0.4, -zF + 0.31);
    black.push(radTank);
    for (const x of [-0.26, 0.26]) {
      black.push(place(cyl(0.19, 0.19, 0.035, 16), x + 0.08, 0.58, -zF + 0.36, Math.PI / 2, 0, 0));
      black.push(place(cyl(0.05, 0.05, 0.05, 10), x + 0.08, 0.58, -zF + 0.335, Math.PI / 2, 0, 0));
    }
    // intake plenum + runners
    alu.push(place(rbox(0.2, 0.11, 0.56, 0.04, 1), 0.35, 0.7, -1.4));
    for (let i = 0; i < 4; i++) {
      alu.push(place(cyl(0.035, 0.035, 0.18, 8), 0.25, 0.62, -1.62 + i * 0.15));
    }
    // airbox + intake hose
    black.push(place(rbox(0.3, 0.17, 0.28, 0.04, 1), -0.46, 0.68, -1.74));
    black.push(place(cyl(0.055, 0.07, 0.36, 10), -0.33, 0.7, -1.6, 0, 0, -1.0));
    // battery + terminals
    black.push(place(new THREE.BoxGeometry(0.27, 0.19, 0.2), 0.48, 0.62, -1.72));
    red.push(place(new THREE.BoxGeometry(0.06, 0.04, 0.06), 0.55, 0.735, -1.72));
    red.push(place(cyl(0.018, 0.018, 0.04, 8), 0.57, 0.75, -1.72));
    // coolant reservoir + washer bottle
    alu.push(place(rbox(0.2, 0.15, 0.18, 0.04, 1), -0.52, 0.68, -1.08));
    black.push(place(new THREE.BoxGeometry(0.14, 0.16, 0.16), 0.56, 0.66, -1.06));
    // pulleys / accessory drive at the front of the engine
    for (const [px, py, pr] of [[0, 0.54, 0.1], [-0.2, 0.64, 0.06], [0.2, 0.64, 0.06]]) {
      black.push(place(cyl(pr, pr, 0.045, 14), px, py, -1.745, Math.PI / 2, 0, 0));
    }
    chrome.push(place(cyl(0.04, 0.04, 0.04, 10), -0.36, 0.8, -1.3)); // oil filler cap
    // exhaust manifold
    alu.push(place(new THREE.BoxGeometry(0.09, 0.09, 0.52), -0.31, 0.48, -1.4));
    // cowl / wiper tray
    black.push(place(new THREE.BoxGeometry(2 * this.gwB - 0.12, 0.045, 0.11), 0, d.beltY - 0.004, d.cowlZ + 0.045));

    merged(g, iron, mats.iron);
    merged(g, alu, mats.aluminum);
    merged(g, black, mats.blackGloss);
    merged(g, red, mats.red);
    merged(g, chrome, mats.chrome);
    // valve cover (shiny, sits on top)
    const vc = mesh(rbox(0.26, 0.085, 0.6, 0.03, 1), mats.valveCover, 0, 0.745, -1.4);
    g.add(vc);
    // wipers
    for (const s of [-1, 1]) {
      const w = mesh(new THREE.BoxGeometry(0.56, 0.012, 0.02), mats.black, s * 0.33, d.beltY + 0.012, d.cowlZ + 0.085);
      w.rotation.y = s * 0.3;
      w.rotation.z = 0.06;
      w.castShadow = false;
      g.add(w);
    }
  }

  /* ----------------------------- front clip ------------------------------- */

  buildFrontClip() {
    const { mats, d, zF, halfW, gwB } = this;
    const lampIn = this.halfW * 0.33 + 0.06;
    const lampOut = halfW - 0.155;
    const lampW = lampOut - lampIn;
    const lampX = (lampIn + lampOut) / 2;
    const amberW = halfW - 0.022 - (lampOut + 0.015);
    const amberX = lampOut + 0.015 + amberW / 2;
    const grilleHalf = this.halfW * 0.33;
    const faceZ = -zF + 0.03;

    // ---- nose / fascia ----
    const nose = new THREE.Group();
    this.root.add(nose);
    this.registerPart('nose', nose, { radius: 0.85 });
    this.addPanel(nose, 'nose', panelGeo(halfW * 2 - 0.07, 0.205, 0.09, 8, 2, 1), mats.paint, 0, 0.668, -zF + 0.115);

    // grille
    const grille = new THREE.Group();
    nose.add(grille);
    grille.add(mesh(rbox(grilleHalf * 2 + 0.05, 0.17, 0.035, 0.014, 1), mats.chrome, 0, 0.702, -zF + 0.036));
    grille.add(mesh(new THREE.BoxGeometry(grilleHalf * 2 - 0.02, 0.132, 0.03), mats.blackGloss, 0, 0.702, -zF + 0.026));
    for (let i = 0; i < 4; i++) {
      grille.add(mesh(new THREE.BoxGeometry(grilleHalf * 2 - 0.07, 0.012, 0.03), mats.satin, 0, 0.654 + i * 0.032, -zF + 0.014, false));
    }
    grille.add(mesh(rbox(0.1, 0.042, 0.03, 0.01, 1), mats.chrome, 0, 0.752, -zF + 0.01, false));

    // rectangle headlamps + corner indicators
    for (const s of [-1, 1]) {
      const key = s > 0 ? 'headL' : 'headR'; // left-hand drive: car's left = -X
      const lampMat = s < 0 ? mats.headL : mats.headR;
      const lampKey = s < 0 ? 'headL' : 'headR';
      nose.add(mesh(rbox(lampW + 0.036, 0.148, 0.055, 0.018, 1), mats.blackGloss, s * lampX, 0.695, -zF + 0.04));
      const lens = mesh(rbox(lampW, 0.114, 0.036, 0.016, 1), lampMat, s * lampX, 0.695, faceZ, false);
      lens.renderOrder = 1;
      nose.add(lens);
      this.lamps[lampKey] = lens;
      void key;
      // amber rectangular corner lamp
      nose.add(mesh(rbox(amberW, 0.126, 0.05, 0.014, 1), mats.amber, s * amberX, 0.69, -zF + 0.03, false));
      nose.add(mesh(new THREE.BoxGeometry(0.02, 0.125, 0.13), mats.amber, s * (halfW + 0.006), 0.69, -zF + 0.098, false));
      // tiny lamp underliner
      nose.add(mesh(new THREE.BoxGeometry(lampW, 0.012, 0.05), mats.satin, s * lampX, 0.632, -zF + 0.05, false));
    }

    // ---- front bumper ----
    const bf = new THREE.Group();
    this.root.add(bf);
    this.registerPart('bumperF', bf, { detachable: true, radius: 1.0, mass: 11, bounce: 0.24 });
    const bfW = halfW * 2 + 0.035;
    bf.add(deformPart(mesh(rbox(bfW, 0.285, 0.30, 0.075, 2), mats.bumper, 0, 0.432, -zF + 0.146), 'bumperF'));
    bf.add(deformPart(mesh(rbox(bfW * 0.94, 0.10, 0.2, 0.035, 1), mats.bumperAccent, 0, 0.297, -zF + 0.165), 'bumperF'));
    bf.add(mesh(new THREE.BoxGeometry(bfW + 0.006, 0.056, 0.028), mats.blackGloss, 0, 0.474, -zF - 0.006, false));
    bf.add(mesh(new THREE.BoxGeometry(bfW * 0.5, 0.068, 0.025), mats.blackGloss, 0, 0.372, -zF - 0.004, false));
    bf.add(mesh(new THREE.BoxGeometry(bfW * 0.46, 0.016, 0.03), mats.satin, 0, 0.414, -zF - 0.005, false));
    // number plate
    const plate = mesh(new THREE.PlaneGeometry(0.37, 0.115), mats.plateF, 0, 0.496, -zF - 0.008, false, false);
    plate.rotation.y = Math.PI;
    bf.add(plate);
    bf.add(mesh(new THREE.BoxGeometry(0.39, 0.13, 0.018), mats.blackGloss, 0, 0.496, -zF + 0.002, false));
    // tow hook
    bf.add(mesh(new THREE.BoxGeometry(0.05, 0.05, 0.05), mats.red, halfW * 0.5, 0.34, -zF - 0.004, false));

    // ---- front fenders ----
    const slope = -Math.atan2(d.hoodDrop, this.hoodLen);
    for (const s of [-1, 1]) {
      const tag = s < 0 ? 'FL' : 'FR';
      const fg = new THREE.Group();
      this.root.add(fg);
      this.registerPart(`fender${tag}`, fg, { detachable: true, radius: 0.85, mass: 8, bounce: 0.2 });
      const fx = s * (halfW - 0.036);
      this.addPanel(fg, `fender${tag}`, panelGeo(0.068, 0.2, this.hoodLen + 0.01, 1, 2, 8), mats.paint,
        fx, (this.hoodRearY + this.hoodFrontY) / 2 - 0.095, (this.hoodFrontZ + this.hoodRearZ) / 2 - 0.004, { rx: slope });

      const zA0 = -zF + 0.105;
      const zA1 = -this.axleZ - this.archR + 0.04;
      this.addPanel(fg, `fender${tag}`, panelGeo(0.066, 0.165, Math.max(0.08, zA1 - zA0), 1, 2, 4), mats.paint,
        fx, 0.625, (zA0 + zA1) / 2);

      const zB0 = -this.axleZ + this.archR - 0.035;
      const zB1 = d.cowlZ - 0.004;
      this.addPanel(fg, `fender${tag}`, panelGeo(0.066, 0.29, Math.max(0.08, zB1 - zB0), 1, 3, 3), mats.paint,
        fx, 0.56, (zB0 + zB1) / 2);

      // wheel arch eyebrow
      const arch = mesh(new THREE.TorusGeometry(this.archR, 0.038, 6, 18, Math.PI), mats.paint, s * (halfW + 0.003), d.wheelR + 0.012, -this.axleZ);
      arch.rotation.y = Math.PI / 2;
      arch.rotation.z = 0;
      arch.userData.deform = true;
      arch.userData.part = `fender${tag}`;
      fg.add(arch);

      // rectangular side marker + fender pinstripe
      fg.add(mesh(new THREE.BoxGeometry(0.016, 0.036, 0.1), mats.amber, s * (halfW + 0.001), 0.595, -zF + 0.36, false));
      if (this.spec.stripes) {
        fg.add(mesh(new THREE.BoxGeometry(0.01, 0.022, 0.19), mats.satin, s * (halfW - 0.001), 0.53, -zF + 0.57, false));
      }
    }
    void gwB;
  }

  /* --------------------------------- hood --------------------------------- */

  buildHood() {
    const { mats, d, halfW } = this;
    const hoodW = 2 * (halfW - 0.068);
    const L = this.hoodLen + 0.015;
    const drop = d.hoodDrop + 0.008;
    const hingeY = this.hoodRearY;
    const hingeZ = this.hoodRearZ;
    const theta = Math.atan2(drop, L);
    const slope = -theta;

    const hg = new THREE.Group();
    hg.position.set(0, hingeY, hingeZ);
    this.root.add(hg);
    this.registerPart('hood', hg, { detachable: true, radius: 0.85, mass: 11, bounce: 0.18 });
    this.hoodHinge = { y: hingeY, z: hingeZ };

    // The skin hangs from the cowl hinge and pitches down toward the nose.
    const skin = new THREE.Group();
    skin.position.set(0, -0.013 - d.hoodDrop / 2, -L / 2);
    skin.rotation.x = slope;
    hg.add(skin);
    this.addPanel(skin, 'hood', panelGeo(hoodW, 0.046, L, 6, 1, 9), mats.paint, 0, 0, 0);
    // Underside frame + latch striker (not part of the crumple skin)
    hg.add(mesh(new THREE.BoxGeometry(hoodW - 0.2, 0.02, L - 0.28), mats.under, 0, -0.036 - d.hoodDrop / 2, -L / 2, false));
    hg.add(mesh(new THREE.BoxGeometry(hoodW - 0.34, 0.016, 0.06), mats.under, 0, -0.05 - d.hoodDrop / 2, -L / 2 + 0.2, false));
    // Shut lines along both fender edges
    for (const s of [-1, 1]) {
      skin.add(mesh(new THREE.BoxGeometry(0.012, 0.007, L - 0.035), mats.blackGloss, s * (hoodW / 2 - 0.008), 0.024, 0, false));
      // Washer nozzles toward the windshield end
      skin.add(mesh(new THREE.BoxGeometry(0.036, 0.014, 0.03), mats.black, s * 0.3, 0.028, -0.29 * L, false));
    }
  }

  /* ------------------------------ rear clip ------------------------------- */

  buildRearClip() {
    const { mats, d, zR, halfW, zF } = this;
    void zF;
    const trimHalf = Math.min(0.33, halfW * 0.36);
    const tailIn = trimHalf + 0.045;
    const tailOut = halfW - 0.11;
    const tailW = tailOut - tailIn;
    const tailX = (tailIn + tailOut) / 2;

    // ---- trunk deck panel + rear panel + lamps ----
    const tail = new THREE.Group();
    this.root.add(tail);
    this.registerPart('tail', tail, { radius: 0.9 });
    this.addPanel(tail, 'tail', panelGeo(halfW * 2 - 0.075, 0.245, 0.085, 8, 2, 1), mats.paint, 0, 0.8, zR - 0.092);
    // deck lip joining trunk cut-out and rear panel
    this.addPanel(tail, 'tail', panelGeo(halfW * 2 - 0.2, 0.035, 0.16, 6, 1, 2), mats.paint, 0, d.beltY - 0.031, zR - 0.15);

    for (const s of [-1, 1]) {
      const key = s < 0 ? 'tailL' : 'tailR';
      const lampMat = s < 0 ? mats.tailL : mats.tailR;
      tail.add(mesh(rbox(tailW + 0.03, 0.16, 0.055, 0.016, 1), mats.blackGloss, s * tailX, 0.793, zR - 0.056));
      const lens = mesh(rbox(tailW, 0.132, 0.038, 0.016, 1), lampMat, s * tailX, 0.793, zR - 0.025, false);
      lens.renderOrder = 1;
      tail.add(lens);
      this.lamps[key] = lens;
      // reverse / indicator strip below main lamp
      tail.add(mesh(new THREE.BoxGeometry(tailW * 0.42, 0.03, 0.02), mats.reverse, s * (tailX - tailW * 0.2), 0.714, zR - 0.014, false));
      tail.add(mesh(new THREE.BoxGeometry(tailW * 0.28, 0.03, 0.02), mats.amber, s * (tailX + tailW * 0.26), 0.714, zR - 0.014, false));
    }

    // centre garnish, chrome strip, badge, plate
    tail.add(mesh(rbox(trimHalf * 2, 0.2, 0.05, 0.018, 1), mats.blackGloss, 0, 0.79, zR - 0.036));
    tail.add(mesh(new THREE.BoxGeometry(trimHalf * 2 - 0.08, 0.018, 0.02), mats.chrome, 0, 0.862, zR - 0.006, false));
    tail.add(mesh(rbox(0.1, 0.045, 0.026, 0.01, 1), mats.chrome, 0, 0.846, zR - 0.004, false));
    tail.add(mesh(new THREE.BoxGeometry(0.385, 0.125, 0.02), mats.blackGloss, 0, 0.762, zR - 0.006, false));
    tail.add(mesh(new THREE.PlaneGeometry(0.365, 0.112), mats.plateR, 0, 0.762, zR + 0.006, false, false));

    // ---- rear bumper ----
    const br = new THREE.Group();
    this.root.add(br);
    this.registerPart('bumperR', br, { detachable: true, radius: 1.0, mass: 10, bounce: 0.24 });
    const bw = halfW * 2 + 0.035;
    br.add(deformPart(mesh(rbox(bw, 0.285, 0.30, 0.075, 2), mats.bumper, 0, 0.432, zR - 0.146), 'bumperR'));
    br.add(deformPart(mesh(rbox(bw * 0.94, 0.1, 0.2, 0.035, 1), mats.bumperAccent, 0, 0.297, zR - 0.165), 'bumperR'));
    br.add(mesh(new THREE.BoxGeometry(bw + 0.006, 0.056, 0.028), mats.blackGloss, 0, 0.474, zR + 0.006, false));
    for (const s of [-1, 1]) {
      br.add(mesh(new THREE.BoxGeometry(0.13, 0.036, 0.024), mats.red, s * (halfW - 0.2), 0.42, zR + 0.004, false));
    }

    // ---- trunk lid ----
    const hingeY = d.beltY - 0.045;
    const hingeZ = d.deckZ + 0.035;
    const tg = new THREE.Group();
    tg.position.set(0, hingeY, hingeZ);
    this.root.add(tg);
    this.registerPart('trunk', tg, { detachable: true, radius: 0.9, mass: 14, bounce: 0.2 });
    const lidLen = zR - 0.15 - hingeZ;
    this.trunkLidLen = lidLen;
    this.addPanel(tg, 'trunk', panelGeo(halfW * 2 - 0.235, 0.062, lidLen, 6, 1, 7), mats.paint, 0, 0, lidLen / 2);
    tg.add(mesh(new THREE.BoxGeometry(halfW * 2 - 0.27, 0.018, 0.05), mats.satin, 0, 0.036, lidLen - 0.015, false));
    if (this.spec.spoilerLip) {
      tg.add(mesh(rbox(halfW * 2 - 0.3, 0.035, 0.11, 0.014, 1), mats.paint, 0, 0.04, lidLen - 0.055));
    }
    tg.add(mesh(new THREE.BoxGeometry(halfW * 2 - 0.44, 0.012, lidLen - 0.24), mats.under, 0, -0.037, lidLen / 2));
    // rear badge on the lid's trailing edge
    tg.add(mesh(rbox(0.11, 0.035, 0.024, 0.01, 1), mats.chrome, 0, -0.002, lidLen + 0.002, false));

    // ---- rear quarter panels ----
    for (const s of [-1, 1]) {
      const tag = s < 0 ? 'RL' : 'RR';
      const qg = new THREE.Group();
      this.root.add(qg);
      this.registerPart(`quarter${tag}`, qg, { detachable: true, radius: 0.95, mass: 12, bounce: 0.18 });
      const qx = s * (halfW - 0.036);
      const z0 = this.rearDoorEnd - 0.004;
      const z1 = zR - 0.09;
      this.addPanel(qg, `quarter${tag}`, panelGeo(0.068, 0.205, z1 - z0, 1, 2, 8), mats.paint, qx, d.beltY - 0.118, (z0 + z1) / 2);

      const zA0 = zR - 0.2;
      this.addPanel(qg, `quarter${tag}`, panelGeo(0.066, 0.3, 0.6, 1, 3, 3), mats.paint, qx, 0.57, zR - 0.48 > this.axleZ + this.archR ? zR - 0.46 : this.axleZ + this.archR + 0.2);
      const zB0 = this.rearDoorEnd;
      const zB1 = this.axleZ - this.archR + 0.03;
      if (zB1 - zB0 > 0.02) {
        this.addPanel(qg, `quarter${tag}`, panelGeo(0.066, 0.29, zB1 - zB0, 1, 3, 2), mats.paint, qx, 0.56, (zB0 + zB1) / 2);
      }
      const arch = mesh(new THREE.TorusGeometry(this.archR, 0.038, 6, 18, Math.PI), mats.paint, s * (halfW + 0.003), d.wheelR + 0.012, this.axleZ);
      arch.rotation.y = Math.PI / 2;
      arch.userData.deform = true;
      arch.userData.part = `quarter${tag}`;
      qg.add(arch);

      // red side marker on the rear quarter
      qg.add(mesh(new THREE.BoxGeometry(0.016, 0.034, 0.09), mats.red, s * (halfW + 0.001), 0.6, zR - 0.48, false));
      if (this.spec.antenna && s < 0) {
        const ant = mesh(cyl(0.004, 0.009, 0.82, 6), mats.black, s * (halfW - 0.16), d.beltY + 0.3, zR - 0.34, false, false);
        ant.rotation.x = 0.22;
        ant.rotation.z = -0.1;
        qg.add(ant);
      }
    }
    // fuel filler door
    const fuel = mesh(rbox(0.012, 0.14, 0.17, 0.03, 1), mats.satin, -(halfW + 0.006), d.beltY - 0.19, this.axleZ + 0.28, false);
    this.root.add(fuel);
  }

  /* -------------------------------- doors --------------------------------- */

  addPane(parent, name, a, b, c, d, threshold) {
    const geo = quadGeo(a, b, c, d);
    const m = new THREE.Mesh(geo, this.mats.glass);
    m.renderOrder = 2;
    m.castShadow = false;
    m.receiveShadow = false;
    parent.add(m);
    const center = new THREE.Vector3().addVectors(a, b).add(c).add(d).multiplyScalar(0.25);
    const bottomMid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
    const topMid = new THREE.Vector3().addVectors(c, d).multiplyScalar(0.5);
    const pane = {
      name, mesh: m, broken: false, threshold,
      width: a.distanceTo(b), height: bottomMid.distanceTo(topMid),
      centerLocal: center, door: parent.userData.door || null,
    };
    this.glassPanes.push(pane);
    return pane;
  }

  buildDoors() {
    const { mats, d, halfW } = this;
    const fzHinge = d.cowlZ - 0.012;
    const rzHinge = this.rearDoorEnd;
    this.doorHinge = { front: fzHinge, rear: rzHinge };

    for (const s of [-1, 1]) {
      for (const front of [true, false]) {
        const tag = `${front ? 'F' : 'R'}${s < 0 ? 'L' : 'R'}`;
        const name = `door${tag}`;
        const dir = front ? 1 : -1;
        const hingeZ = front ? fzHinge : rzHinge;
        const len = front ? (this.bZ - 0.022) - hingeZ : hingeZ - (this.bZ + 0.022);
        const px = s * (halfW - 0.034);
        const dg = new THREE.Group();
        dg.position.set(px, 0, hingeZ);
        this.root.add(dg);
        dg.userData.door = name;
        this.registerPart(name, dg, { detachable: true, radius: 0.85, mass: 21, bounce: 0.15 });

        const y0 = 0.405;
        const y1 = d.beltY - 0.022;
        const zc = dir * (len / 2 + 0.004);
        this.addPanel(dg, name, panelGeo(0.064, y1 - y0, len - 0.012, 1, 4, 8), mats.paint, 0, (y0 + y1) / 2, zc);

        // rub strip + pinstripe
        dg.add(mesh(new THREE.BoxGeometry(0.022, 0.05, len - 0.03), mats.blackGloss, s * 0.039, 0.53, zc, false));
        if (this.spec.stripes) {
          dg.add(mesh(new THREE.BoxGeometry(0.012, 0.018, len - 0.05), mats.satin, s * 0.036, 0.585, zc, false));
        }
        if (this.spec.bodySideTrim) {
          dg.add(mesh(new THREE.BoxGeometry(0.014, 0.034, len - 0.05), mats.bumperAccent, s * 0.037, 0.33, zc, false));
        }
        // weatherstrip on top of the door shell
        dg.add(mesh(new THREE.BoxGeometry(0.068, 0.026, len - 0.02), mats.black, 0, y1 + 0.005, zc, false));

        // handle near trailing edge
        const hz = dir * (len - 0.165);
        dg.add(mesh(new THREE.BoxGeometry(0.02, 0.052, 0.16), mats.black, s * 0.036, d.beltY - 0.09, hz, false));
        dg.add(mesh(rbox(0.022, 0.028, 0.125, 0.008, 1), mats.chrome, s * 0.048, d.beltY - 0.082, hz, false));

        // inner door card + armrest
        dg.add(mesh(new THREE.BoxGeometry(0.03, 0.36, len - 0.13), mats.interior, -s * 0.04, 0.69, zc, false));
        dg.add(mesh(rbox(0.078, 0.06, len * 0.46, 0.022, 1), mats.interiorAccent, -s * 0.09, 0.715, dir * len * 0.5, false));

        // glass pane (local to door pivot)
        const offX = -px;
        const offZ = -hingeZ;
        const V = (x, y, z) => new THREE.Vector3(x + offX, y, z + offZ);
        let pane;
        if (front) {
          const xb = s * (this.gwB - 0.05);
          const xt = s * (this.gwR - 0.05);
          pane = this.addPane(dg, `glass${tag}`,
            V(xb, d.beltY + 0.02, d.cowlZ + 0.165),
            V(xb, d.beltY + 0.02, this.bZ - 0.035),
            V(xt, d.roofY - 0.09, this.bZ - 0.035),
            V(xt, d.roofY - 0.09, d.roofFrontZ + 0.105), 5.6);
          // door mirror
          const mz = dir * 0.2;
          const mh = mesh(rbox(0.09, 0.11, 0.17, 0.032, 1), mats.paint, s * 0.158, d.beltY + 0.088, mz);
          dg.add(mh);
          dg.add(mesh(new THREE.BoxGeometry(0.118, 0.078, 0.012), mats.blackGloss, s * 0.158, d.beltY + 0.088, mz + 0.087, false));
          dg.add(mesh(new THREE.BoxGeometry(0.075, 0.026, 0.07), mats.black, s * 0.095, d.beltY + 0.045, mz - 0.01, false));
        } else {
          const xb = s * (this.gwB - 0.055);
          const xt = s * (this.gwR - 0.055);
          pane = this.addPane(dg, `glass${tag}`,
            V(xb, d.beltY + 0.02, this.bZ + 0.035),
            V(xb, d.beltY + 0.02, this.rearDoorEnd - 0.065),
            V(xt, d.roofY - 0.09, d.roofRearZ - 0.05),
            V(xt, d.roofY - 0.09, this.bZ + 0.035), 5.6);
        }
        pane.door = name;
      }
    }
  }

  /* ----------------------------- greenhouse ------------------------------- */

  buildGreenhouse() {
    const { mats, d } = this;

    // Roof skin + rails + headliner (a single articulated part)
    const rg = new THREE.Group();
    this.root.add(rg);
    this.registerPart('roof', rg, { radius: 1.05 });
    const roofW = 2 * this.gwR + 0.035;
    const roofDepth = this.roofLen + 0.135;
    const rz = (d.roofFrontZ + d.roofRearZ) / 2 - 0.012;
    this.roofCenter = new THREE.Vector3(0, d.roofY - 0.036, rz);
    this.addPanel(rg, 'roof', panelGeo(roofW, 0.072, roofDepth, 6, 1, 8), mats.paint, 0, d.roofY - 0.036, rz);

    const railMat = this.spec.year < 2000 ? mats.chrome : mats.black;
    for (const s of [-1, 1]) {
      for (const dx of [-0.016, 0.016]) {
        rg.add(mesh(new THREE.BoxGeometry(0.02, 0.03, roofDepth + 0.01), railMat, s * (this.gwR + 0.012) + dx * 0.2, d.roofY - 0.05, rz, false));
      }
    }
    // headliner + dome light + sun visors
    rg.add(mesh(new THREE.BoxGeometry(roofW - 0.13, 0.02, roofDepth - 0.15), mats.headliner, 0, d.roofY - 0.088, rz, false));
    rg.add(mesh(new THREE.BoxGeometry(0.17, 0.016, 0.085), mats.blackGloss, 0, d.roofY - 0.102, rz + 0.16, false));
    for (const s of [-1, 1]) {
      const visor = mesh(rbox(0.34, 0.018, 0.15, 0.02, 1), mats.headliner, s * 0.34, d.roofY - 0.098, d.roofFrontZ + 0.2, false);
      visor.rotation.x = -0.08;
      rg.add(visor);
    }
    // rear-view mirror hangs from the roof header
    const rvm = new THREE.Group();
    rvm.position.set(0, d.roofY - 0.115, d.roofFrontZ + 0.13);
    rvm.add(mesh(new THREE.BoxGeometry(0.03, 0.07, 0.04), mats.black, 0, 0.02, 0, false));
    rvm.add(mesh(rbox(0.25, 0.065, 0.035, 0.018, 1), mats.blackGloss, 0, -0.025, 0.012, false));
    rvm.add(mesh(new THREE.BoxGeometry(0.215, 0.048, 0.006), mats.chrome, 0, -0.025, 0.031, false));
    rg.add(rvm);

    // Pillars (unit bars, re-aimed when the roof crushes)
    const pg = new THREE.Group();
    this.root.add(pg);
    this.registerPart('pillars', pg, { radius: 1.2 });
    const addPillar = (name, side, base, top, wx, wz, mat) => {
      const geo = barGeo(wx, wz);
      const m = new THREE.Mesh(geo, mat);
      m.position.copy(base);
      const dir = _v.copy(top).sub(base);
      const len = dir.length();
      m.quaternion.setFromUnitVectors(_up, dir.normalize());
      m.scale.set(1, len, 1);
      m.castShadow = true;
      m.receiveShadow = true;
      m.userData.deform = true;
      m.userData.part = 'pillars';
      pg.add(m);
      this.pillars.push({ name, side, mesh: m, base: base.clone(), restTop: top.clone(), len, wx, wz, bow: 0, partName: 'pillars' });
    };
    for (const s of [-1, 1]) {
      const tag = s < 0 ? 'L' : 'R';
      addPillar(`A_${tag}`, s,
        new THREE.Vector3(s * (this.gwB - 0.012), d.beltY - 0.012, d.cowlZ + 0.1),
        new THREE.Vector3(s * (this.gwR - 0.005), d.roofY - 0.035, d.roofFrontZ + 0.035),
        0.075, 0.085, mats.paint);
      addPillar(`B_${tag}`, s,
        new THREE.Vector3(s * (this.gwB - 0.02), d.beltY - 0.02, this.bZ),
        new THREE.Vector3(s * (this.gwR - 0.014), d.roofY - 0.04, this.bZ),
        0.086, 0.1, this.spec.bPillarBlack ? mats.black : mats.paint);
      addPillar(`C_${tag}`, s,
        new THREE.Vector3(s * (this.gwB - 0.01), d.beltY - 0.02, d.deckZ - 0.015),
        new THREE.Vector3(s * (this.gwR - 0.008), d.roofY - 0.035, d.roofRearZ - 0.02),
        0.1, 0.17, mats.paint);
    }

    // Windshield + frit strip
    const xb = this.gwB - 0.055;
    const xt = this.gwR - 0.055;
    this.addPane(this.root, 'windshield',
      new THREE.Vector3(-xb, d.beltY + 0.024, d.cowlZ + 0.078),
      new THREE.Vector3(xb, d.beltY + 0.024, d.cowlZ + 0.078),
      new THREE.Vector3(xt, d.roofY - 0.074, d.roofFrontZ + 0.065),
      new THREE.Vector3(-xt, d.roofY - 0.074, d.roofFrontZ + 0.065), 10.5);
    this.root.add(mesh(new THREE.BoxGeometry(2 * xb + 0.02, 0.03, 0.09), mats.black, 0, d.beltY + 0.003, d.cowlZ + 0.085, false));

    // Rear window
    const rxb = this.gwB - 0.07;
    const rxt = this.gwR - 0.06;
    this.addPane(this.root, 'rearglass',
      new THREE.Vector3(-rxb, d.beltY + 0.022, d.deckZ - 0.03),
      new THREE.Vector3(rxb, d.beltY + 0.022, d.deckZ - 0.03),
      new THREE.Vector3(rxt, d.roofY - 0.072, d.roofRearZ + 0.035),
      new THREE.Vector3(-rxt, d.roofY - 0.072, d.roofRearZ + 0.035), 8.5);
    this.root.add(mesh(new THREE.BoxGeometry(2 * rxb + 0.02, 0.028, 0.07), mats.black, 0, d.beltY + 0.004, d.deckZ - 0.045, false));
  }

  /* ------------------------------- interior -------------------------------- */

  buildInterior() {
    const { mats, d } = this;
    const g = new THREE.Group();
    g.name = 'interior';
    this.root.add(g);
    const cowl = d.cowlZ;

    // floor + transmission tunnel + mats
    g.add(mesh(new THREE.BoxGeometry(1.5, 0.04, 1.78), mats.carpet, 0, 0.442, 0.04, false));
    g.add(mesh(new THREE.BoxGeometry(0.24, 0.12, 1.7), mats.carpet, 0, 0.5, 0.04, false));

    // dashboard
    g.add(mesh(rbox(1.58, 0.2, 0.36, 0.055, 1), mats.dash, 0, 0.805, cowl + 0.25, false));
    g.add(mesh(rbox(1.5, 0.075, 0.3, 0.035, 1), mats.dash, 0, 0.925, cowl + 0.245, false));
    g.add(mesh(rbox(0.48, 0.15, 0.2, 0.045, 1), mats.dash, -0.39, 0.94, cowl + 0.35, false));
    g.add(mesh(rbox(0.24, 0.3, 0.13, 0.03, 1), mats.dash, 0, 0.79, cowl + 0.415, false));
    // gauges + centre vents + trim
    const gauges = mesh(new THREE.PlaneGeometry(0.37, 0.12), mats.gauge, -0.39, 0.945, cowl + 0.468, false, false);
    g.add(gauges);
    for (const s of [-1, 1]) {
      g.add(mesh(new THREE.BoxGeometry(0.085, 0.045, 0.02), mats.blackGloss, s * 0.068, 0.895, cowl + 0.483, false));
    }
    g.add(mesh(new THREE.BoxGeometry(0.17, 0.07, 0.018), mats.blackGloss, 0, 0.812, cowl + 0.483, false));
    g.add(mesh(new THREE.BoxGeometry(0.05, 0.05, 0.02), mats.amber, 0, 0.812, cowl + 0.487, false));
    g.add(mesh(new THREE.BoxGeometry(0.46, 0.026, 0.02), mats.interiorAccent, 0.44, 0.87, cowl + 0.432, false));
    g.add(mesh(new THREE.BoxGeometry(0.44, 0.014, 0.018), mats.black, 0.44, 0.8, cowl + 0.432, false));

    // centre console, armrest, shifter
    g.add(mesh(rbox(0.24, 0.27, 0.78, 0.045, 1), mats.dash, 0, 0.575, 0.06, false));
    g.add(mesh(rbox(0.24, 0.065, 0.32, 0.025, 1), mats.interiorAccent, 0, 0.725, 0.25, false));
    const shifter = mesh(cyl(0.015, 0.024, 0.15, 10), mats.black, 0.015, 0.79, -0.08, false);
    shifter.rotation.x = 0.24;
    g.add(shifter);
    g.add(mesh(rbox(0.065, 0.058, 0.06, 0.022, 1), mats.blackGloss, 0.015, 0.862, -0.1, false));

    // steering column + wheel
    const col = new THREE.Group();
    col.position.set(-0.39, 0.955, cowl + 0.565);
    col.rotation.x = -0.3;
    g.add(col);
    const shaft = mesh(cyl(0.035, 0.045, 0.2, 12), mats.dash, 0, 0, -0.11, false);
    shaft.rotation.x = Math.PI / 2;
    col.add(shaft);
    const spin = new THREE.Group();
    col.add(spin);
    this.steerWheel = spin;
    const rim = mesh(new THREE.TorusGeometry(0.185, 0.022, 8, 30), mats.black, 0, 0, 0, false);
    spin.add(rim);
    for (const a of [0, Math.PI / 2, Math.PI]) {
      const sp = mesh(new THREE.BoxGeometry(0.17, 0.034, 0.024), mats.black, Math.cos(a + Math.PI / 2) * 0.08, Math.sin(a + Math.PI / 2) * 0.08, -0.006, false);
      sp.rotation.z = a + Math.PI / 2;
      spin.add(sp);
    }
    spin.add(mesh(rbox(0.09, 0.075, 0.045, 0.022, 1), mats.dash, 0, 0, 0, false));
    spin.add(mesh(new THREE.BoxGeometry(0.045, 0.022, 0.012), mats.chrome, 0, 0, 0.02, false));

    // front bucket seats
    for (const s of [-1, 1]) {
      const x = s * 0.4;
      g.add(mesh(new THREE.BoxGeometry(0.42, 0.07, 0.5), mats.black, x, 0.495, 0.03, false));
      g.add(mesh(rbox(0.5, 0.125, 0.52, 0.045, 1), mats.interior, x, 0.585, 0.03, false));
      g.add(mesh(new THREE.BoxGeometry(0.24, 0.02, 0.45), mats.interiorAccent, x, 0.65, 0.03, false));
      const back = mesh(rbox(0.5, 0.56, 0.15, 0.05, 1), mats.interior, x, 0.875, 0.285, false);
      back.rotation.x = 0.15;
      g.add(back);
      const insert = mesh(new THREE.BoxGeometry(0.24, 0.42, 0.02), mats.interiorAccent, x, 0.9, 0.375, false);
      insert.rotation.x = 0.15;
      g.add(insert);
      const head = mesh(rbox(0.27, 0.16, 0.11, 0.045, 1), mats.interior, x, 1.19, 0.345, false);
      head.rotation.x = 0.15;
      g.add(head);
      for (const hx of [-0.075, 0.075]) {
        g.add(mesh(cyl(0.008, 0.008, 0.08, 6), mats.chrome, x + hx, 1.115, 0.33, false));
      }
    }

    // rear bench + parcel shelf + high-mount stop lamp
    g.add(mesh(rbox(1.28, 0.13, 0.5, 0.05, 1), mats.interior, 0, 0.585, 0.68, false));
    g.add(mesh(new THREE.BoxGeometry(0.42, 0.02, 0.44), mats.interiorAccent, -0.4, 0.652, 0.68, false));
    g.add(mesh(new THREE.BoxGeometry(0.42, 0.02, 0.44), mats.interiorAccent, 0.4, 0.652, 0.68, false));
    const rearBack = mesh(rbox(1.28, 0.5, 0.15, 0.055, 1), mats.interior, 0, 0.84, 0.79, false);
    rearBack.rotation.x = 0.2;
    g.add(rearBack);
    for (const s of [-1, 1]) {
      const belt = mesh(new THREE.BoxGeometry(0.05, 0.44, 0.012), mats.black, s * 0.4, 0.88, 0.876, false);
      belt.rotation.x = 0.2;
      g.add(belt);
    }
    g.add(mesh(new THREE.BoxGeometry(1.44, 0.035, 0.22), mats.dash, 0, d.beltY - 0.048, d.deckZ - 0.125, false));
    this.chmsl = mesh(new THREE.BoxGeometry(0.42, 0.032, 0.036), mats.chmsl, 0, d.beltY + 0.068, d.deckZ - 0.075, false);
    g.add(this.chmsl);
  }

  /* -------------------------------- wheels -------------------------------- */

  buildWheels() {
    const { mats, d } = this;
    const R = d.wheelR;
    const hw = d.tireW / 2;
    const rh = R * 0.64;

    // Tire: lathe profile ordered from inboard bead to outboard bead.
    const tp = [
      [0.60, -0.86], [0.80, -1.0], [0.93, -0.97], [0.985, -0.82], [1.0, -0.64],
      [1.0, -0.22], [1.0, 0.22], [1.0, 0.64], [0.985, 0.82], [0.93, 0.97], [0.80, 1.0], [0.60, 0.86],
    ].map(([r, a]) => new THREE.Vector2(r * R, a * hw));
    const tireGeo = new THREE.LatheGeometry(tp, 30);
    tireGeo.rotateZ(Math.PI / 2);

    // Steel wheel barrel
    const steelGeo = new THREE.CylinderGeometry(rh * 0.985, rh * 0.985, d.tireW * 0.7, 26);
    steelGeo.rotateZ(Math.PI / 2);
    // subtle steel rim lip
    const lip = new THREE.TorusGeometry(rh * 0.97, 0.012, 5, 26);
    lip.rotateY(Math.PI / 2);
    const steelBarrel = mergeDispose([steelGeo, lip]);

    // Face details (hub + five lug nuts) in axis +Y, rotated to each side
    const facePts = [];
    facePts.push(place(cyl(0.052, 0.056, 0.03, 14), 0, hw * 0.72, 0));
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + 0.3;
      facePts.push(place(cyl(0.014, 0.014, 0.03, 6), Math.cos(a) * 0.079, hw * 0.73, Math.sin(a) * 0.079));
    }
    const faceR = mergeDispose(facePts.map((g) => g.clone()));
    faceR.rotateZ(-Math.PI / 2);
    const faceL = faceR.clone();
    faceL.rotateZ(Math.PI);

    // Hubcap lathe (rim -> dome centre)
    const hp = [
      [rh, 0.0], [rh * 0.97, 0.006], [rh * 0.86, 0.018], [rh * 0.62, 0.034],
      [rh * 0.3, 0.052], [rh * 0.1, 0.06], [0.0001, 0.062],
    ].map(([r, a]) => new THREE.Vector2(r, a));
    const hubGeo = new THREE.LatheGeometry(hp, 30);

    // Hubcap slot pattern per style (built in axis +Y space)
    const slotGeos = [];
    const style = this.spec.hubStyle;
    let count = 10, rr = 0.64, wRad = 0.075, dTan = 0.026, yFace = 0.031;
    if (style === 'ribs') { count = 9; rr = 0.58; wRad = 0.028; dTan = 0.06; yFace = 0.034; }
    else if (style === 'disc') { count = 6; rr = 0.62; wRad = 0.1; dTan = 0.036; yFace = 0.032; }
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + 0.16;
      const g = rbox(rh * wRad, 0.012, rh * dTan, 0.005, 1);
      g.rotateY(-a);
      g.translate(Math.cos(a) * rh * rr, yFace, Math.sin(a) * rh * rr);
      slotGeos.push(g);
    }
    if (style === 'ribs' || style === 'disc') {
      const ring = new THREE.TorusGeometry(rh * 0.93, 0.006, 5, 26);
      ring.rotateX(Math.PI / 2);
      ring.translate(0, 0.007, 0);
      slotGeos.push(ring);
    }
    const slotGeo = mergeDispose(slotGeos);

    const hubcapDefs = [];
    for (const s of [-1, 1]) hubcapDefs.push({ s });

    const defs = [
      { key: 'FL', side: -1, front: true },
      { key: 'FR', side: 1, front: true },
      { key: 'RL', side: -1, front: false },
      { key: 'RR', side: 1, front: false },
    ];
    for (const def of defs) {
      const wheelRoot = new THREE.Group();
      wheelRoot.position.set(def.side * this.trackHalf, R, def.front ? -this.axleZ : this.axleZ);
      this.root.add(wheelRoot);
      const spin = new THREE.Group();
      wheelRoot.add(spin);

      const tire = new THREE.Mesh(tireGeo, mats.tire);
      tire.castShadow = true;
      tire.receiveShadow = false;
      spin.add(tire);

      const barrel = new THREE.Mesh(steelBarrel, mats.steelWheel);
      barrel.castShadow = true;
      spin.add(barrel);

      const face = new THREE.Mesh(def.side > 0 ? faceR : faceL, mats.lug);
      spin.add(face);

      // hubcap
      const hubGroup = new THREE.Group();
      hubGroup.position.x = def.side * (hw + 0.012);
      const hubLocal = new THREE.Group();
      hubLocal.rotation.z = -def.side * Math.PI / 2;
      hubGroup.add(hubLocal);
      const cap = new THREE.Mesh(hubGeo, mats.hubcap);
      cap.castShadow = false;
      hubLocal.add(cap);
      const slots = new THREE.Mesh(slotGeo, mats.blackGloss);
      slots.castShadow = false;
      hubLocal.add(slots);
      const emblem = new THREE.Mesh(cyl(rh * 0.17, rh * 0.19, 0.014, 16), mats.chrome);
      emblem.position.y = 0.064;
      hubLocal.add(emblem);
      const badge = new THREE.Mesh(cyl(rh * 0.085, rh * 0.085, 0.012, 12), mats.blackGloss);
      badge.position.y = 0.072;
      hubLocal.add(badge);
      spin.add(hubGroup);

      const hubPart = `hub${def.key}`;
      const rec = this.registerPart(hubPart, hubGroup, { detachable: true, radius: 0.24, mass: 1.1, bounce: 0.45 });
      rec.isHub = true;

      this.wheelObjs.push({
        key: def.key, side: def.side, front: def.front,
        x: def.side * this.trackHalf, z: def.front ? -this.axleZ : this.axleZ,
        R, root: wheelRoot, spin, hub: hubGroup, hubPart,
      });
    }
    void hubcapDefs;
    void R;
  }

  finalize() {
    this.root.updateMatrixWorld(true);
    this.root.traverse((o) => {
      if (o.isMesh && o.userData.deform) {
        const geo = o.geometry;
        const base = new Float32Array(geo.attributes.position.array);
        const normals = geo.attributes.normal ? new Float32Array(geo.attributes.normal.array) : null;
        const min = new THREE.Vector3(Infinity, Infinity, Infinity);
        const max = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
        for (let i = 0; i < base.length; i += 3) {
          min.x = Math.min(min.x, base[i]); max.x = Math.max(max.x, base[i]);
          min.y = Math.min(min.y, base[i + 1]); max.y = Math.max(max.y, base[i + 1]);
          min.z = Math.min(min.z, base[i + 2]); max.z = Math.max(max.z, base[i + 2]);
        }
        this.deformables.push({
          mesh: o, partName: o.userData.part || '', base, orig: new Float32Array(base), normals, min, max,
          isPillar: o.userData.pillar === true,
        });
      }
    });
    for (const key in this.parts) {
      const rec = this.parts[key];
      rec.rest = {
        parent: rec.group.parent,
        pos: rec.group.position.clone(),
        quat: rec.group.quaternion.clone(),
        scale: rec.group.scale.clone(),
      };
    }
    // wheel collision/visual lookup by key
    this.wheelsByKey = {};
    for (const w of this.wheelObjs) this.wheelsByKey[w.key] = w;
  }
}

/* Merge indexed primitives into one non-indexed geometry and dispose sources. */
function mergeDispose(list) {
  const non = list.map((g) => (g.index ? g.toNonIndexed() : g));
  const mergedGeo = mergeGeometries(non, false);
  for (const g of list) g.dispose();
  for (const g of non) if (!list.includes(g)) g.dispose();
  return mergedGeo;
}
