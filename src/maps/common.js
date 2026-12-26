import * as THREE from 'three';
import { canvasTexture, roundedBoxGeometry, clamp, mulberry32 } from '../utils.js';

export function stdMat(opts) { return new THREE.MeshStandardMaterial(opts); }

/** Concrete / hazard textures shared by map builders. */
export function concreteTexture(seed = 1, base = '#a9afb3') {
  const rng = mulberry32(seed);
  return canvasTexture(256, 256, (ctx, w, h) => {
    ctx.fillStyle = base; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 2400; i++) {
      const g = 120 + Math.floor(rng() * 100);
      ctx.fillStyle = `rgba(${g},${g},${g},${0.05 + rng() * 0.07})`;
      const s = 1 + rng() * 3;
      ctx.fillRect(rng() * w, rng() * h, s, s);
    }
    // aggregate speckles
    for (let i = 0; i < 160; i++) {
      ctx.fillStyle = rng() > 0.5 ? 'rgba(255,255,255,0.16)' : 'rgba(30,35,40,0.14)';
      ctx.beginPath(); ctx.arc(rng() * w, rng() * h, 0.6 + rng() * 1.8, 0, 6.3); ctx.fill();
    }
    // form seams
    ctx.strokeStyle = 'rgba(40,46,52,0.28)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, h / 2); ctx.lineTo(w, h / 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.12)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(0, h / 2 + 2); ctx.lineTo(w, h / 2 + 2); ctx.stroke();
    // tie holes
    for (const y of [h * 0.25, h * 0.75]) for (const x of [w * 0.2, w * 0.5, w * 0.8]) {
      ctx.fillStyle = 'rgba(30,34,38,0.33)'; ctx.beginPath(); ctx.arc(x, y, 2.2, 0, 6.3); ctx.fill();
    }
  }, { wrap: true });
}

export function hazardStripeTexture(a = '#ffd327', b = '#16191d') {
  return canvasTexture(128, 128, (ctx, w, h) => {
    ctx.fillStyle = b; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = a;
    ctx.save(); ctx.translate(w / 2, h / 2); ctx.rotate(-Math.PI / 4); ctx.translate(-w, -h);
    for (let i = 0; i < 12; i++) ctx.fillRect(i * 32, 0, 16, h * 2.4);
    ctx.restore();
    ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 4; ctx.strokeRect(2, 2, w - 4, h - 4);
  }, { wrap: true });
}

export function warnStripeTexture() {
  return canvasTexture(64, 64, (ctx, w, h) => {
    ctx.fillStyle = '#14171a'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#ffd327';
    ctx.save(); ctx.rotate(-Math.PI / 4); ctx.translate(-w, -h);
    for (let i = 0; i < 14; i++) ctx.fillRect(i * 24, 0, 12, h * 3);
    ctx.restore();
  }, { wrap: true });
}

export function labelTexture(text, opts = {}) {
  const w = opts.w ?? 512, h = opts.h ?? 128;
  return canvasTexture(w, h, (ctx) => {
    ctx.fillStyle = opts.bg ?? '#121a21'; ctx.fillRect(0, 0, w, h);
    if (opts.border !== false) {
      ctx.strokeStyle = opts.borderColor ?? '#ffd327'; ctx.lineWidth = 7; ctx.strokeRect(5, 5, w - 10, h - 10);
    }
    ctx.fillStyle = opts.color ?? '#ffffff';
    ctx.font = `${opts.weight ?? 900} ${opts.size ?? Math.floor(h * 0.55)}px "Arial Narrow", "Helvetica Neue", Arial, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(text, w / 2, h / 2 + (opts.dy ?? 3));
    if (opts.sub) {
      ctx.fillStyle = opts.subColor ?? '#ffd327';
      ctx.font = `800 ${Math.floor(h * 0.2)}px "Arial Narrow", Arial, sans-serif`;
      ctx.fillText(opts.sub, w / 2, h * 0.83);
    }
  }, { anisotropy: 8 });
}

export function addLabel(scene, text, width, height, pos, rot = [0, 0, 0], opts = {}) {
  const tex = labelTexture(text, opts);
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: !!opts.transparent, toneMapped: false, side: THREE.DoubleSide });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(width, height), mat);
  m.position.set(pos[0], pos[1], pos[2]); m.rotation.set(rot[0], rot[1], rot[2]);
  scene.add(m);
  return m;
}

/** Axis-aligned box mesh helper with optional castShadow. */
export function addBox(scene, w, h, d, x, y, z, material, { cast = true, receive = true, ry = 0, rounded = 0 } = {}) {
  const geo = rounded > 0 ? roundedBoxGeometry(w, h, d, rounded, Math.min(rounded * 0.35, 0.04)) : new THREE.BoxGeometry(w, h, d);
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z); m.rotation.y = ry;
  m.castShadow = cast; m.receiveShadow = receive;
  scene.add(m);
  return m;
}

export const obb = (x, z, hx, hz, yaw, kind, extra = {}) => ({ type: 'obb', x, z, hx, hz, yaw, kind, ...extra });
export const circle = (x, z, r, kind, extra = {}) => ({ type: 'circle', x, z, r, kind, ...extra });

/** Ramp definition: u = horizontal direction, v = along ramp, h = height. */
export function makeRamp(x, z, yaw, length, width, height) {
  return { x, z, yaw, length, width, height, halfLen: length / 2, halfW: width / 2 };
}

/** Height of the given ramp at world (x,z), or 0 if outside. Rises toward local +z. */
export function rampHeight(ramp, x, z) {
  const dx = x - ramp.x, dz = z - ramp.z;
  const c = Math.cos(ramp.yaw), s = Math.sin(ramp.yaw);
  const lx = dx * c - dz * s;
  const lz = dx * s + dz * c;
  if (Math.abs(lx) > ramp.halfW || Math.abs(lz) > ramp.halfLen) return 0;
  const t = (lz + ramp.halfLen) / ramp.length; // 0 at start, 1 at lip
  if (t <= 0 || t >= 1) return t <= 0 ? 0 : ramp.height;
  return Math.pow(t, 1.08) * ramp.height;
}

/** True if (x,z) is inside the ramp footprint (for launch / side logic). */
export function rampLocal(ramp, x, z) {
  const dx = x - ramp.x, dz = z - ramp.z;
  const c = Math.cos(ramp.yaw), s = Math.sin(ramp.yaw);
  return { x: dx * c - dz * s, z: dx * s + dz * c };
}

/** Build an up-ramp mesh (wedge with a curved transition near the base) + hazard edges. */
export function buildRampMesh(scene, ramp) {
  const g = new THREE.Group();
  g.position.set(ramp.x, 0, ramp.z);
  g.rotation.y = ramp.yaw;
  const { width: w, length: L, height: H } = ramp;
  const segs = 10;
  const positions = [], uvs = [], indices = [];
  // top surface with slight curve (ease-in at the base)
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const z = -L / 2 + t * L;
    const h = H * Math.pow(t, 1.08);
    positions.push(-w / 2, h, z, w / 2, h, z);
    uvs.push(0, t * 3, 1, t * 3);
    if (i < segs) {
      const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
      indices.push(a, c, b, b, c, d);
    }
  }
  const topGeo = new THREE.BufferGeometry();
  topGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  topGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  topGeo.setIndex(indices); topGeo.computeVertexNormals();
  const topTex = canvasTexture(256, 256, (ctx, cw, ch) => {
    ctx.fillStyle = '#48515a'; ctx.fillRect(0, 0, cw, ch);
    const rng = mulberry32(77 + Math.round(ramp.x * 3 + ramp.z));
    for (let i = 0; i < 800; i++) { ctx.fillStyle = `rgba(${rng() > 0.5 ? 255 : 0},${rng() > 0.5 ? 255 : 0},${rng() > 0.5 ? 255 : 0},0.035)`; ctx.fillRect(rng() * cw, rng() * ch, 2 + rng() * 4, 2 + rng() * 4); }
    ctx.strokeStyle = 'rgba(255,255,255,0.33)'; ctx.lineWidth = 5;
    for (let i = 1; i < 4; i++) { ctx.beginPath(); ctx.moveTo(0, i * ch / 4); ctx.lineTo(cw, i * ch / 4); ctx.stroke(); }
    ctx.strokeStyle = 'rgba(255,211,39,0.9)'; ctx.lineWidth = 8;
    ctx.beginPath(); ctx.moveTo(8, ch); ctx.lineTo(8, 0); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cw - 8, ch); ctx.lineTo(cw - 8, 0); ctx.stroke();
    // chevrons
    ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.lineWidth = 12; ctx.lineJoin = 'miter';
    for (let k = 0; k < 2; k++) {
      const y = ch * (0.72 - k * 0.3);
      ctx.beginPath(); ctx.moveTo(cw * 0.24, y + 28); ctx.lineTo(cw * 0.5, y); ctx.lineTo(cw * 0.76, y + 28); ctx.stroke();
    }
  }, { wrap: false });
  const topMat = new THREE.MeshStandardMaterial({ map: topTex, roughness: 0.72, metalness: 0.25 });
  const topMesh = new THREE.Mesh(topGeo, topMat); topMesh.receiveShadow = true; topMesh.castShadow = true;
  g.add(topMesh);

  // solid sides (triangular) + back wall
  const sideMat = new THREE.MeshStandardMaterial({ color: 0x2d343b, roughness: 0.8, metalness: 0.15, side: THREE.DoubleSide });
  for (const sd of [-1, 1]) {
    const sp = [], si = [];
    for (let i = 0; i <= segs; i++) {
      const t = i / segs; const z = -L / 2 + t * L; const h = H * Math.pow(t, 1.08);
      sp.push(sd * w / 2, 0, z, sd * w / 2, h, z);
      if (i < segs) { const a = i * 2, b = a + 1, c = a + 2, d = a + 3; si.push(a, b, c, b, d, c); }
    }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3)); sg.setIndex(si); sg.computeVertexNormals();
    const sm = new THREE.Mesh(sg, sideMat); sm.castShadow = true; g.add(sm);
  }
  // back wall at the lip
  const back = new THREE.Mesh(new THREE.PlaneGeometry(w, H), sideMat);
  back.position.set(0, H / 2, L / 2); back.rotation.y = 0; g.add(back);
  // hazard stripe trims on the ramp edges
  const hazTex = hazardStripeTexture(); hazTex.repeat.set(5, 1);
  const hazMat = new THREE.MeshStandardMaterial({ map: hazTex, roughness: 0.65 });
  for (const sd of [-1, 1]) {
    const trim = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.12, L * 0.98), hazMat);
    trim.position.set(sd * (w / 2 + 0.11), 0.1, 0.02); trim.rotation.x = -Math.atan2(H, L) * 0.55;
    g.add(trim);
  }
  scene.add(g);
  return g;
}

/** Create a text-decal plane lying on the ground. */
export function addGroundDecal(scene, text, w, h, x, z, yaw, opts = {}) {
  const tex = labelTexture(text, { w: 512, h: 128, bg: opts.bg ?? 'rgba(0,0,0,0)', border: opts.border ?? false, color: opts.color ?? '#ffffff', size: opts.size ?? 72, ...opts });
  if (opts.bg === 'transparent' || opts.bg === 'rgba(0,0,0,0)') {
    // redraw with transparent background
    const c = tex.image; const ctx = c.getContext('2d'); ctx.clearRect(0, 0, c.width, c.height);
    ctx.fillStyle = opts.color ?? '#ffffff';
    ctx.font = `900 ${opts.size ?? 72}px "Arial Narrow", Arial, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(text, c.width / 2, c.height / 2 + 3);
    if (opts.sub) { ctx.fillStyle = opts.subColor ?? '#ffd327'; ctx.font = '800 26px "Arial Narrow", Arial, sans-serif'; ctx.fillText(opts.sub, c.width / 2, c.height * 0.82); }
    tex.needsUpdate = true;
  }
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: opts.opacity ?? 0.9, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  m.rotation.order = 'YXZ'; m.rotation.y = yaw; m.rotation.x = -Math.PI / 2;
  m.position.set(x, opts.y ?? 0.035, z);
  m.renderOrder = 2;
  scene.add(m);
  return m;
}

/** A-frame sign / pillar sign board for scene dressing. */
export function buildBillboard(scene, text, sub, width, height, x, y, z, ry, opts = {}) {
  const g = new THREE.Group();
  g.position.set(x, y, z); g.rotation.y = ry;
  const tex = labelTexture(text, { w: 640, h: 192, bg: opts.bg ?? '#0f1922', color: opts.color ?? '#ffffff', sub, subColor: opts.subColor ?? '#ffd327', borderColor: opts.borderColor ?? '#ffd327', size: 86 });
  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6, metalness: 0.1, emissive: 0x111111, emissiveIntensity: 0.4 });
  const board = new THREE.Mesh(new THREE.PlaneGeometry(width, height), mat);
  board.position.z = 0.08; g.add(board);
  const back = new THREE.Mesh(new THREE.BoxGeometry(width + 0.18, height + 0.18, 0.14), new THREE.MeshStandardMaterial({ color: 0x1a2229, roughness: 0.6, metalness: 0.3 }));
  back.castShadow = true; g.add(back);
  if (opts.posts !== false) {
    const postMat = new THREE.MeshStandardMaterial({ color: 0x4a525a, roughness: 0.55, metalness: 0.55 });
    for (const sd of [-1, 1]) {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, (y - height / 2) + 0.1, 8), postMat);
      p.position.set(sd * width * 0.32, -(height / 2 + (y - height / 2) / 2 - 0.05), -0.02); p.castShadow = true; g.add(p);
    }
  }
  scene.add(g);
  return g;
}
