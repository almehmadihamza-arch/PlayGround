import * as THREE from 'three';

export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const invLerp = (a, b, v) => clamp((v - a) / (b - a));
export const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const damp = (cur, target, lambda, dt) => lerp(cur, target, 1 - Math.exp(-lambda * dt));
export const rand = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
export const randSign = () => (Math.random() < 0.5 ? -1 : 1);
export const pick = (arr) => arr[(Math.random() * arr.length) | 0];
export const TAU = Math.PI * 2;

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

export function canvasTexture(canvas, { srgb = true, repeat = null, aniso = 8, wrap = false } = {}) {
  const t = new THREE.CanvasTexture(canvas);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  if (wrap) {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
  }
  if (repeat) t.repeat.set(repeat[0], repeat[1]);
  t.needsUpdate = true;
  return t;
}

/** A flat, textured plane laid on the XZ plane. UV v=1 maps to -Z. */
export function groundDecal(texture, x, z, w, d, y = 0.012, opts = {}) {
  const geo = new THREE.PlaneGeometry(w, d);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshStandardMaterial({
    map: texture,
    transparent: opts.transparent ?? true,
    opacity: opts.opacity ?? 1,
    roughness: opts.roughness ?? 0.86,
    metalness: 0,
    depthWrite: opts.depthWrite ?? false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    side: THREE.DoubleSide,
    toneMapped: opts.toneMapped ?? true,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(x, y, z);
  mesh.rotation.y = opts.rotation ?? 0;
  mesh.receiveShadow = opts.receiveShadow ?? false;
  mesh.renderOrder = opts.renderOrder ?? 1;
  return mesh;
}

/** Extrude a flat polygon shape (x = width axis, y = height axis) and center it along Z. */
export function extrudePoly(points, depth, bevel = 0.0, bevelSegments = 1) {
  const shape = new THREE.Shape();
  points.forEach(([x, y], i) => (i === 0 ? shape.moveTo(x, y) : shape.lineTo(x, y)));
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevel > 0,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments,
    curveSegments: 4,
  });
  geo.translate(0, 0, -depth / 2);
  return geo;
}

/** Box with evenly subdivided sides, suitable for plastic deformation. */
export function subdividedBox(w, h, d, sw = 8, sh = 3, sd = 3) {
  return new THREE.BoxGeometry(w, h, d, sw, sh, sd);
}

export function disposeObject(root) {
  root.traverse((o) => {
    if (o.isMesh || o.isPoints || o.isLine) {
      if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose();
    }
  });
}

/** A shared yellow/black hazard material helper is in textures.js */

export function clampLength(v, max) {
  const l = v.length();
  if (l > max && l > 1e-5) v.multiplyScalar(max / l);
  return v;
}

export const _v1 = new THREE.Vector3();
export const _v2 = new THREE.Vector3();
export const _v3 = new THREE.Vector3();
export const _q1 = new THREE.Quaternion();
