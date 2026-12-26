import * as THREE from 'three';

export const TAU = Math.PI * 2;
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const invLerp = (a, b, v) => clamp((v - a) / (b - a), 0, 1);
export const smoothstep = (a, b, v) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
export const damp = (cur, target, lambda, dt) => lerp(cur, target, 1 - Math.exp(-lambda * dt));
export const sign = (v) => (v < 0 ? -1 : 1);

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hash1(n) {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

export function canvasTexture(w, h, draw, opts = {}) {
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  draw(ctx, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = opts.anisotropy ?? 8;
  if (opts.wrap) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(opts.repeatX ?? 1, opts.repeatY ?? 1);
  }
  if (opts.nearest) t.magFilter = THREE.NearestFilter;
  return t;
}

export function roundedRectShape(w, h, r) {
  const s = new THREE.Shape();
  const x = -w / 2, y = -h / 2;
  r = Math.min(r, w / 2, h / 2);
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

/** Rounded box centered on origin. Axes: width X, height Y, depth Z. */
export function roundedBoxGeometry(w, h, d, r = 0.08, bevel = 0.02) {
  const b = Math.min(bevel, d * 0.24, w * 0.2, h * 0.2);
  const shape = roundedRectShape(Math.max(0.01, w - 2 * b), Math.max(0.01, h - 2 * b), Math.max(0.005, r - b));
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.005, d - 2 * b), bevelEnabled: true, bevelThickness: b, bevelSize: b,
    bevelSegments: 2, curveSegments: 4, steps: 1,
  });
  geo.translate(0, 0, -(d - 2 * b) / 2);
  geo.computeVertexNormals();
  return geo;
}

export function roundedBoxMesh(w, h, d, r, material, bevel) {
  return new THREE.Mesh(roundedBoxGeometry(w, h, d, r, bevel), material);
}

/** Extruded flat polygon in XY, centered in Z, for lights / trim badges. */
export function polygonGeometry(points, depth = 0.03, bevel = 0.006) {
  const shape = new THREE.Shape();
  points.forEach(([x, y], i) => (i ? shape.lineTo(x, y) : shape.moveTo(x, y)));
  shape.closePath();
  const b = Math.min(bevel, depth * 0.45);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.004, depth - 2 * b), bevelEnabled: true, bevelThickness: b, bevelSize: b,
    bevelSegments: 1, steps: 1,
  });
  geo.translate(0, 0, -(depth - 2 * b) / 2);
  geo.computeVertexNormals();
  return geo;
}

/** Regular grid surface from fn(u,v) -> [x,y,z]. Rows = v, cols = u. Includes UVs. */
export function gridGeometry(cols, rows, fn) {
  const positions = [], uvs = [], indices = [];
  for (let r = 0; r < rows; r++) {
    const v = r / (rows - 1);
    for (let c = 0; c < cols; c++) {
      const u = c / (cols - 1);
      const p = fn(u, v);
      positions.push(p[0], p[1], p[2]);
      uvs.push(u, v);
    }
  }
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c, b = a + 1, d = a + cols, e = d + 1;
      indices.push(a, d, b, b, d, e);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Remove all children of a group and dispose render resources. */
export function disposeObject(obj) {
  const seen = new Set();
  obj.traverse((o) => {
    if (o.geometry && !seen.has(o.geometry)) { seen.add(o.geometry); o.geometry.dispose(); }
    const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    for (const m of mats) {
      if (seen.has(m)) continue;
      seen.add(m);
      for (const k in m) {
        const v = m[k];
        if (v && v.isTexture && !seen.has(v)) { seen.add(v); v.dispose(); }
      }
      m.dispose();
    }
  });
  if (obj.parent) obj.parent.remove(obj);
}

export function projectToScreen(vec3, camera, w, h) {
  const p = vec3.clone().project(camera);
  return { x: (p.x * 0.5 + 0.5) * w, y: (-p.y * 0.5 + 0.5) * h, visible: p.z < 1 && p.z > -1 };
}

/** 2D helpers (x,z plane) */
export function rot2(x, z, yaw) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return [x * c + z * s, -x * s + z * c];
}
export function invRot2(x, z, yaw) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return [x * c - z * s, x * s + z * c];
}

export function formatScore(n) {
  return Math.round(n).toLocaleString('en-US');
}
