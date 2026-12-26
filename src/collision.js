import { clamp } from './utils.js';

/**
 * 2D collision helpers on the XZ plane. Orientations use the same convention
 * as cars: local +Z is the yaw forward axis (sin(yaw), cos(yaw)),
 * local +X is (cos(yaw), -sin(yaw)).
 */

export function obbFromCar(car) {
  return { x: car.x, z: car.z, hx: car.halfW, hz: car.halfL, yaw: car.yaw };
}

export function obbCorners(o) {
  const c = Math.cos(o.yaw), s = Math.sin(o.yaw);
  const ax = [c, -s], az = [s, c];
  const out = [];
  for (const sz of [-1, 1]) for (const sx of [-1, 1]) {
    out.push({
      x: o.x + ax[0] * o.hx * sx + az[0] * o.hz * sz,
      z: o.z + ax[1] * o.hx * sx + az[1] * o.hz * sz,
    });
  }
  return out;
}

function support(o, dx, dz) {
  const c = Math.cos(o.yaw), s = Math.sin(o.yaw);
  const axx = c, axz = -s, azx = s, azz = c;
  const sx = axx * dx + axz * dz >= 0 ? 1 : -1;
  const sz = azx * dx + azz * dz >= 0 ? 1 : -1;
  return {
    x: o.x + axx * o.hx * sx + azx * o.hz * sz,
    z: o.z + axz * o.hx * sx + azz * o.hz * sz,
  };
}

/**
 * Separating-axis test between two OBBs.
 * Returns { nx, nz, pen, cx, cz } where n points from B toward A (the push
 * direction for A), or null when separated.
 */
export function collideObbObb(a, b) {
  const ca = Math.cos(a.yaw), sa = Math.sin(a.yaw);
  const cb = Math.cos(b.yaw), sb = Math.sin(b.yaw);
  const axes = [
    [ca, -sa], [sa, ca],
    [cb, -sb], [sb, cb],
  ];
  const dx = a.x - b.x, dz = a.z - b.z;
  let minOverlap = Infinity, nx = 0, nz = 0;
  for (const [ux, uz] of axes) {
    const dist = dx * ux + dz * uz;
    const ra = a.hx * Math.abs(ca * ux - sa * uz) + a.hz * Math.abs(sa * ux + ca * uz);
    const rb = b.hx * Math.abs(cb * ux - sb * uz) + b.hz * Math.abs(sb * ux + cb * uz);
    const overlap = ra + rb - Math.abs(dist);
    if (overlap <= 0) return null;
    if (overlap < minOverlap) {
      minOverlap = overlap;
      const sg = dist >= 0 ? 1 : -1;
      nx = ux * sg; nz = uz * sg;
    }
  }
  const pa = support(a, -nx, -nz);
  const pb = support(b, nx, nz);
  return { nx, nz, pen: minOverlap, cx: (pa.x + pb.x) * 0.5, cz: (pa.z + pb.z) * 0.5 };
}

/** OBB vs circle. Returns normal pointing from the circle toward the OBB. */
export function collideObbCircle(o, c) {
  const cos = Math.cos(o.yaw), sin = Math.sin(o.yaw);
  const dx = c.x - o.x, dz = c.z - o.z;
  const lx = dx * cos - dz * sin;
  const lz = dx * sin + dz * cos;
  const qx = clamp(lx, -o.hx, o.hx);
  const qz = clamp(lz, -o.hz, o.hz);
  const ddx = lx - qx, ddz = lz - qz;
  const d2 = ddx * ddx + ddz * ddz;
  let nlx, nlz, pen;
  if (d2 > 1e-9) {
    const d = Math.sqrt(d2);
    if (d >= c.r) return null;
    pen = c.r - d;
    nlx = ddx / d; nlz = ddz / d;
  } else {
    const px = o.hx - Math.abs(lx), pz = o.hz - Math.abs(lz);
    if (px < pz) { nlx = lx >= 0 ? 1 : -1; nlz = 0; pen = px + c.r; }
    else { nlx = 0; nlz = lz >= 0 ? 1 : -1; pen = pz + c.r; }
  }
  const nx = nlx * cos + nlz * sin;
  const nz = -nlx * sin + nlz * cos;
  return { nx, nz, pen, cx: c.x - nx * c.r, cz: c.z - nz * c.r };
}

export function collideCarCollider(car, col) {
  const o = { x: car.x, z: car.z, hx: car.halfW, hz: car.halfL, yaw: car.yaw };
  if (col.type === 'circle') return collideObbCircle(o, col);
  return collideObbObb(o, col);
}

export function pointInObb(px, pz, o) {
  const cos = Math.cos(o.yaw), sin = Math.sin(o.yaw);
  const dx = px - o.x, dz = pz - o.z;
  const lx = dx * cos - dz * sin;
  const lz = dx * sin + dz * cos;
  return Math.abs(lx) <= o.hx && Math.abs(lz) <= o.hz;
}

export function wrapPi(a) {
  a = (a + Math.PI) % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  return a - Math.PI;
}
