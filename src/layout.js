import { clamp } from './util.js';

export const PAD = { xMin: -78, xMax: 62, zMin: -98, zMax: 72, cx: -8, cz: -13, width: 140, depth: 170 };
export const CLIFF = { x: 62, drop: -22 };
export const START = { x: 0, z: 35, yaw: 0 };

export const RAMP = { x: -29, halfW: 3.9, zStart: 25, zEnd: 8.5, height: 2.9 };
export const BUMPS = { x: 27.5, halfW: 3.9, zs: [25, 18, 11, 4, -3, -10], halfLen: 0.95, height: 0.17 };

/** Solid crash-test walls, axis aligned in XZ. */
export const WALLS = [
  { id: 'wall01', xMin: -12.2, xMax: 12.2, zMin: -43.1, zMax: -41.2, height: 3.7, label: '01' },
  { id: 'wall02', xMin: -51.3, xMax: -49.4, zMin: -33.5, zMax: -12.5, height: 3.3, label: '02' },
  { id: 'wall03', xMin: 32.0, xMax: 47.5, zMin: -56.0, zMax: -54.1, height: 3.2, label: '03' },
];

/** Solid vertical steel impact poles. */
export const POLES = [
  { x: 7.6, z: 7.0, r: 0.33, height: 6.8, id: 'A' },
  { x: -7.4, z: -15.0, r: 0.33, height: 6.8, id: 'B' },
  { x: 4.6, z: -27.0, r: 0.29, height: 6.4, id: 'C' },
  { x: 17.4, z: 3.6, r: 0.33, height: 6.8, id: 'D' },
];

/** Decorative measurement signs, also used for wall text. */
export const SIGNS = {
  wall01: { x: 0, y: 2.55, z: -41.12, w: 11.5, h: 1.6, title: 'TEST WALL 01', sub: 'REINFORCED CONCRETE · 24 T', accent: 'orange' },
  wall02: { x: -49.32, y: 2.3, z: -23.0, rotY: Math.PI / 2, w: 8.5, h: 1.3, title: 'TEST WALL 02', sub: 'BARRIER IMPACT · SIDE LOAD', accent: 'orange' },
  wall03: { x: 39.75, y: 2.2, z: -54.02, w: 9.5, h: 1.25, title: 'TEST WALL 03', sub: 'OFFSET IMPACT · 35°', accent: 'white' },
};

export function rampHeightAt(x, z) {
  if (Math.abs(x - RAMP.x) > RAMP.halfW) return 0;
  if (z > RAMP.zStart || z < RAMP.zEnd) return 0;
  return RAMP.height * clamp((RAMP.zStart - z) / (RAMP.zStart - RAMP.zEnd));
}

export function bumpHeightAt(x, z) {
  if (Math.abs(x - BUMPS.x) > BUMPS.halfW) return 0;
  let h = 0;
  for (const bz of BUMPS.zs) {
    const d = Math.abs(z - bz);
    if (d < BUMPS.halfLen) {
      const t = (1 + Math.cos((d / BUMPS.halfLen) * Math.PI)) * 0.5;
      h = Math.max(h, BUMPS.height * t);
    }
  }
  return h;
}

export function terrainHeightAt(x, z) {
  let h = x >= CLIFF.x ? CLIFF.drop : 0;
  if (x < CLIFF.x) {
    const r = rampHeightAt(x, z);
    if (r > 0) h += r;
    else h += bumpHeightAt(x, z);
  }
  return h;
}

export function isOnPad(x, z) {
  return x >= PAD.xMin && x <= PAD.xMax && z >= PAD.zMin && z <= PAD.zMax;
}

export function surfaceAt(x, z) {
  if (x >= CLIFF.x) return 'basin';
  if (x < PAD.xMin || x > PAD.xMax || z < PAD.zMin || z > PAD.zMax) return 'gravel';
  if (rampHeightAt(x, z) > 0.02) return 'ramp';
  if (Math.abs(x - BUMPS.x) < BUMPS.halfW && z > -16 && z < 30) return 'asphalt';
  return 'asphalt';
}

/** Ground grip + drag modifiers. */
export const SURFACES = {
  asphalt: { grip: 1.0, drag: 0.028, roll: 0.35 },
  ramp: { grip: 1.0, drag: 0.025, roll: 0.3 },
  gravel: { grip: 0.72, drag: 0.1, roll: 1.1 },
  basin: { grip: 0.78, drag: 0.09, roll: 1.0 },
};

/** Approximate slope at an XZ point along a direction. */
export function terrainSlopeAt(x, z, dx, dz) {
  const e = 0.35;
  return (terrainHeightAt(x + dx * e, z + dz * e) - terrainHeightAt(x - dx * e, z - dz * e)) / (2 * e);
}
