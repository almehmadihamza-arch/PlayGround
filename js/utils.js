import * as THREE from 'three';

export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const damp = (current, target, lambda, dt) => current + (target - current) * (1 - Math.exp(-lambda * dt));
export const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const rand = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
export const signNoise = (x, y, z) => {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return (s - Math.floor(s)) * 2 - 1;
};
export const fract = (x) => x - Math.floor(x);
export const TAU = Math.PI * 2;

/** Create a CanvasTexture from a draw callback. */
export function canvasTexture(w, h, draw, opts = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  draw(ctx, w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = opts.linear ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  tex.anisotropy = opts.anisotropy ?? 8;
  if (opts.repeat) {
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(opts.repeat[0], opts.repeat[1]);
  }
  tex.needsUpdate = true;
  return tex;
}

/** Draw text centered on a canvas, optionally with a background pill. */
export function drawText(ctx, text, x, y, opts = {}) {
  const { font = '700 40px "Barlow Condensed", sans-serif', fill = '#fff', align = 'center', baseline = 'middle', stroke, lineWidth = 6, strokeFirst = true, bg, padX = 20, padY = 12 } = opts;
  ctx.save();
  ctx.font = font; ctx.textAlign = align; ctx.textBaseline = baseline;
  if (bg) {
    const m = ctx.measureText(text);
    const w = m.width + padX * 2, h = (opts.bgH || 54);
    let bx = x - w / 2;
    if (align === 'left') bx = x - padX; else if (align === 'right') bx = x - w + padX;
    ctx.fillStyle = bg;
    ctx.beginPath(); ctx.roundRect(bx, y - h / 2, w, h, opts.bgR ?? 4); ctx.fill();
  }
  if (stroke) {
    ctx.lineJoin = 'round'; ctx.strokeStyle = stroke; ctx.lineWidth = lineWidth;
    if (strokeFirst) ctx.strokeText(text, x, y);
  }
  ctx.fillStyle = fill; ctx.fillText(text, x, y);
  if (stroke && !strokeFirst) ctx.strokeText(text, x, y);
  ctx.restore();
}

export function makeTextTexture(text, opts = {}) {
  const w = opts.width || 512, h = opts.height || 128;
  return canvasTexture(w, h, (ctx) => {
    if (opts.bg) { ctx.fillStyle = opts.bg; ctx.fillRect(0, 0, w, h); }
    if (opts.border) { ctx.strokeStyle = opts.border; ctx.lineWidth = opts.borderWidth || 6; ctx.strokeRect(5, 5, w - 10, h - 10); }
    if (opts.draw) { opts.draw(ctx, w, h); return; }
    drawText(ctx, text, w / 2, h / 2 + (opts.offsetY || 0), {
      font: opts.font || `800 ${Math.floor(h * 0.62)}px "Barlow Condensed", sans-serif`,
      fill: opts.color || '#ffffff', stroke: opts.stroke, lineWidth: opts.lineWidth || 8, bg: opts.pill, padX: 26, padY: 10, bgH: h * 0.8,
    });
  });
}

/**
 * Indexed parametric grid. fn(u, v, out) with u,v in [0,1]; returns Vector3-like; set out.x/y/z.
 */
export function gridGeometry(cols, rows, fn, opts = {}) {
  const positions = new Float32Array((cols + 1) * (rows + 1) * 3);
  const uvs = new Float32Array((cols + 1) * (rows + 1) * 2);
  const p = new THREE.Vector3();
  let k = 0, t = 0;
  for (let j = 0; j <= rows; j++) {
    const v = j / rows;
    for (let i = 0; i <= cols; i++) {
      const u = i / cols;
      fn(u, v, p);
      positions[k++] = p.x; positions[k++] = p.y; positions[k++] = p.z;
      uvs[t++] = u; uvs[t++] = v;
    }
  }
  const indices = [];
  const stride = cols + 1;
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const a = j * stride + i, b = a + 1, c = a + stride, d = c + 1;
      if (opts.flip) indices.push(a, d, b, a, c, d); else indices.push(a, b, d, a, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

/**
 * Tube/beam with elliptical cross-section following a centerline.
 * fn(t, out) -> center; radX(t) sideways radius, radN(t) in-plane radius.
 */
export function tubeGeometry(fn, radX, radN, opts = {}) {
  const segs = opts.segs || 12, radial = opts.radial || 8;
  const cols = segs, rows = radial;
  const positions = new Float32Array((cols + 1) * (rows + 1) * 3);
  const uvs = new Float32Array((cols + 1) * (rows + 1) * 2);
  const centers = [], inNormals = [];
  const c = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3();
  const X = new THREE.Vector3(1, 0, 0);
  for (let i = 0; i <= cols; i++) {
    const t = i / cols;
    fn(t, c); centers.push(c.clone());
    fn(Math.max(0, t - 0.01), a); fn(Math.min(1, t + 0.01), b);
    const tan = b.clone().sub(a).normalize();
    // side (X) is used directly; in-plane normal is perpendicular to both tangent and X
    const inN = new THREE.Vector3().crossVectors(tan, X).normalize();
    inNormals.push(inN);
  }
  let k = 0, t = 0;
  for (let i = 0; i <= cols; i++) {
    const tt = i / cols;
    const rx = typeof radX === 'function' ? radX(tt) : radX;
    const rn = typeof radN === 'function' ? radN(tt) : radN;
    for (let j = 0; j <= rows; j++) {
      const ang = (j / rows) * TAU;
      const cs = Math.cos(ang) * rx, sn = Math.sin(ang) * rn;
      positions[k++] = centers[i].x + cs;
      positions[k++] = centers[i].y + inNormals[i].y * sn;
      positions[k++] = centers[i].z + inNormals[i].z * sn;
      uvs[t++] = tt; uvs[t++] = j / rows;
    }
  }
  const indices = [];
  const stride = rows + 1;
  for (let i = 0; i < cols; i++) {
    for (let j = 0; j < rows; j++) {
      const p0 = i * stride + j, p1 = p0 + 1, p2 = p0 + stride, p3 = p2 + 1;
      indices.push(p0, p1, p3, p0, p3, p2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

/** Simple soft disc sprite texture. */
export function makeCircleTexture(size = 64, inner = 'rgba(255,255,255,1)', outer = 'rgba(255,255,255,0)') {
  return canvasTexture(size, size, (ctx, w, h) => {
    const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    g.addColorStop(0, inner); g.addColorStop(0.45, inner); g.addColorStop(1, outer);
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  });
}

/** Rounded rectangle shape helper. */
export function roundedRectShape(w, h, r) {
  const s = new THREE.Shape();
  const x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

/** Extrude a shape symmetrically around z=0, centered. */
export function extrudeCentered(shape, depth, bevel = 0.02, curveSegments = 12) {
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: depth - bevel * 2, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments,
  });
  g.translate(0, 0, -(depth - bevel * 2) / 2);
  return g;
}
