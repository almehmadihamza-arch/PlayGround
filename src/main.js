import * as THREE from 'three';
import { createTextures } from './textures.js';
import { buildWorld } from './world.js';
import { createEffects } from './effects.js';
import { CarVisual } from './carvisual.js';
import { CAR_SPECS } from './carspec.js';
import {
  PAD, CLIFF, START, WALLS, POLES, terrainHeightAt, terrainSlopeAt, surfaceAt, SURFACES, isOnPad,
} from './layout.js';
import { clamp, damp } from './util.js';

/* ================================================================== */
/*  CONSTANTS / STATE                                                  */
/* ================================================================== */

const GRAV = 21;
const SLOW_SCALE = 0.26;
const CAM_LABELS = ['CHASE', 'HOOD', 'INTERIOR'];
const HOME = [
  { x: START.x, z: START.z, yaw: START.yaw },
  { x: 3.1, z: 35.8, yaw: 0 },
];

/** How hard each obstacle family converts impact speed into body damage. */
const CRASH_SCALE = {
  wall: 1.0, pole: 0.94, gantry: 0.9, booth: 0.86, container: 0.84, tower: 0.88,
  barrier: 0.5, post: 0.32,
};

const STATE = {
  ready: false,
  time: 0,
  active: 0,
  vehicles: [],
  slowmo: false,
  timeScale: 1,
  world: null,
  fx: null,
  frames: 0,
};

const cam = {
  mode: 0, yawOffset: 0, pitch: 0.24, dist: 7.4, distNow: 7.4, fovZoom: 1,
  lookYaw: 0, lookPitch: 0, lastInteract: -10000, shake: 0, fov: 54,
  init: false, snap: true,
  pos: new THREE.Vector3(), tgt: new THREE.Vector3(),
  desiredPos: new THREE.Vector3(), desiredTgt: new THREE.Vector3(),
};

const input = { gas: false, brake: false, steer: 0, handbrake: false };
const keys = new Set();

/* ================================================================== */
/*  DOM                                                                */
/* ================================================================== */

const $ = (id) => document.getElementById(id);
const els = {};
let ui = null;

function collectDom() {
  for (const id of [
    'app', 'gl', 'boot', 'fatal', 'flash', 'speedo', 'speedVal', 'speedBar', 'gearVal', 'dmgVal', 'dmgBar',
    'vehTag', 'camLabel', 'vehLabel', 'btnRepair', 'btnSlow', 'btnCamera', 'btnVehicle', 'btnReset',
    'vehicle-card', 'vcIndex', 'vcYear', 'vcName', 'vcClass', 'event-toast', 'toastKicker', 'toastText',
    'toastSpeed', 'air-indicator', 'coach', 'coachText', 'btnLeft', 'btnRight', 'btnGas', 'btnBrake',
  ]) els[id] = $(id);
  els.canvas = els.gl;
  els.bootTitle = els.boot.querySelector('.boot-title');
  els.bootMeta = els.boot.querySelector('.boot-meta');
  els.toast = els['event-toast'];
  els.air = els['air-indicator'];
  els.vehicleCard = els['vehicle-card'];
}

function showFatal(message) {
  try {
    collectDomOnce();
    if (els.fatal) {
      els.fatal.hidden = false;
      els.fatal.textContent = 'CRUMPLE LAB FAILED TO START\n\n' + message;
    }
    if (els.boot) els.boot.classList.add('hidden');
  } catch (_) { /* nothing else we can do */ }
}
let domCollected = false;
function collectDomOnce() {
  if (domCollected) return;
  domCollected = true;
  collectDom();
}

function setBoot(title, meta) {
  if (els.bootTitle) els.bootTitle.textContent = title;
  if (els.bootMeta) els.bootMeta.textContent = meta;
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/* ================================================================== */
/*  COLLIDERS                                                          */
/* ================================================================== */

const AABB_COLLIDERS = [];
const POLE_COLLIDERS = [];

function buildColliders() {
  for (const w of WALLS) {
    AABB_COLLIDERS.push({ xMin: w.xMin, xMax: w.xMax, zMin: w.zMin, zMax: w.zMax, kind: 'wall', id: w.id });
  }
  for (const p of POLES) POLE_COLLIDERS.push({ x: p.x, z: p.z, r: p.r, kind: 'pole', id: p.id });

  const box = (x, z, hx, hz, kind, id) => AABB_COLLIDERS.push({ xMin: x - hx, xMax: x + hx, zMin: z - hz, zMax: z + hz, kind, id });
  const pole = (x, z, r, kind, id) => POLE_COLLIDERS.push({ x, z, r, kind, id });

  // Control booth and shipping containers on the service apron
  box(-22, 59.8, 5.3, 3.2, 'booth', 'booth');
  box(-62.0, 61.3, 3.12, 1.3, 'container', 'containerA');
  box(-55.6, 61.3, 3.12, 1.3, 'container', 'containerB');

  // Jersey barriers
  for (const [x, z] of [
    [-15.2, 59.7], [-13.2, 59.7], [-11.2, 59.7],
    [-67.5, 52.0], [-67.5, 49.8], [-67.5, 47.6],
    [-36.6, 28.0], [-36.6, 30.2],
  ]) box(x, z, 0.34, 1.04, 'barrier', 'barrier');

  // Floodlight tower feet
  for (const [x, z] of [[-15.5, -50.5], [21.5, -56.5], [-57.0, 43.0], [52.0, -28.0]]) {
    box(x, z, 0.74, 0.74, 'tower', 'tower');
  }

  // Start gantry legs
  for (const sx of [-1, 1]) box(sx * 6.35, 31.4, 0.55, 0.55, 'gantry', 'gantry');

  // Roadside feature board posts
  const signs = [
    { x: -34.5, z: 39.6, w: 4.15 }, { x: 20.9, z: 35.5, w: 3.1 },
    { x: 52.5, z: 40.6, w: 4.0 }, { x: 10.5, z: 40.2, w: 2.8 },
  ];
  for (const sg of signs) for (const sx of [-1, 1]) pole(sg.x + sx * sg.w * 0.34, sg.z, 0.1, 'post', 'signPost');
}

/* ================================================================== */
/*  VEHICLE SETUP                                                      */
/* ================================================================== */

function createVehicle(index, spec, visual) {
  const v = {
    index, spec, car: visual, home: HOME[index],
    x: HOME[index].x, z: HOME[index].z, yaw: HOME[index].yaw,
    y: 0, vy: 0, vx: 0, vz: 0, vF: 0, vR: 0,
    yawRate: 0, steer: 0,
    grounded: true, vyGround: 0,
    pitch: 0, roll: 0, pitchT: 0, rollT: 0, pitchDyn: 0, rollDyn: 0,
    longAccel: 0, latAccel: 0,
    rollover: null, tumbleX: 0, tumbleZ: 0,
    suspComp: 0, suspVel: 0, suspArr: [0, 0, 0, 0],
    freeSpin: 0,
    crashCool: 0, scrapeCool: 0,
    lastImpactKph: 0, lastImpactSpeed: 0,
    skidPrev: null, tireSmokeT: 0, dustT: 0, dmgSmokeT: 0,
  };
  v.y = terrainHeightAt(v.x, v.z);
  v.car.group.position.set(v.x, v.y + spec.pivotY, v.z);
  v.car.group.rotation.y = v.yaw;
  v.car.group.updateMatrixWorld(true);
  return v;
}

function resetDynamics(v, keepPose) {
  if (!keepPose) { v.x = v.home.x; v.z = v.home.z; v.yaw = v.home.yaw; }
  v.vx = 0; v.vz = 0; v.vF = 0; v.vR = 0; v.vy = 0; v.vyGround = 0;
  v.yawRate = 0; v.steer = 0;
  v.rollover = null; v.tumbleX = 0; v.tumbleZ = 0;
  v.suspComp = 0; v.suspVel = 0;
  v.pitchDyn = 0; v.rollDyn = 0; v.longAccel = 0; v.latAccel = 0;
  v.skidPrev = null; v.tireSmokeT = 0; v.dustT = 0; v.dmgSmokeT = 0;
  v.crashCool = 0; v.scrapeCool = 0; v.lastImpactKph = 0; v.lastImpactSpeed = 0;
  v.grounded = true;
  v.y = terrainHeightAt(v.x, v.z);
  v.vy = 0;
  const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw), rx = Math.cos(v.yaw), rz = -Math.sin(v.yaw);
  v.pitch = clamp(Math.atan(terrainSlopeAt(v.x, v.z, fx, fz)), -0.4, 0.4);
  v.roll = clamp(Math.atan(terrainSlopeAt(v.x, v.z, rx, rz)), -0.32, 0.32);
  v.pitchT = v.pitch; v.rollT = v.roll;
  v.freeSpin = 0;
}

/* ================================================================== */
/*  COLLISION HELPERS                                                  */
/* ================================================================== */

const _hit = { zone: 'front', localX: 0, localZ: 0 };

function classifyHit(v, nx, nz, px, pz, fx, fz, rx, rz) {
  const nf = nx * fx + nz * fz;
  const nr = nx * rx + nz * rz;
  const dx = px - v.x, dz = pz - v.z;
  const lf = dx * fx + dz * fz;
  const lr = dx * rx + dz * rz;
  _hit.localX = lr;
  _hit.localZ = -lf;
  if (nf < -0.58) _hit.zone = 'front';
  else if (nf > 0.58) _hit.zone = 'rear';
  else _hit.zone = nr > 0 ? 'left' : 'right';
  return _hit;
}

function resolveContact(v, nx, nz, depth, px, pz, cullKind, kind, fx, fz, rx, rz) {
  const vn = v.vx * nx + v.vz * nz;
  const hit = vn < 0 ? classifyHit(v, nx, nz, px, pz, fx, fz, rx, rz) : null;
  const zone = hit ? hit.zone : '';
  const localX = hit ? hit.localX : 0;
  const localZ = hit ? hit.localZ : 0;

  // Positional separation
  v.x += nx * (depth + 0.004);
  v.z += nz * (depth + 0.004);

  if (vn < 0) {
    const oldX = v.x, oldZ = v.z; // lever arm is tiny after separation; use contact relative to pushed centre
    const leverX = px - (oldX - nx * depth), leverZ = pz - (oldZ - nz * depth);

    const e = kind === 'pole' ? 0.2 : kind === 'barrier' || kind === 'post' ? 0.12 : 0.15;
    const jn = -(1 + e) * vn; // normal delta-v (positive)
    v.vx += nx * jn;
    v.vz += nz * jn;

    // Tangential friction
    const tx = -nz, tz = nx;
    const vt0 = v.vx * tx + v.vz * tz;
    const vtAbs = Math.abs(vt0);
    const lose = Math.min(vtAbs, Math.abs(vn) * 0.24 + 0.2);
    if (vtAbs > 1e-5) {
      const sign = vt0 > 0 ? 1 : -1;
      v.vx -= tx * sign * lose;
      v.vz -= tz * sign * lose;
    }

    // Yaw kick from off-centre hits
    const dwy = ((leverZ * nx - leverX * nz) * jn) / 9.2;
    v.yawRate = clamp(v.yawRate + dwy, -4.6, 4.6);

    const impactSpeed = -vn;
    if (impactSpeed > 1.0 && STATE.time >= v.crashCool) {
      v.crashCool = STATE.time + 0.28;
      handleCrash(v, { zone, localX, localZ, nx, nz, px, pz, impactSpeed, kind, fx, fz, rx, rz });
    }

    // Scrape sparks on sustained contact
    if (impactSpeed > 2.4 && STATE.time >= v.scrapeCool && kind !== 'post' && kind !== 'barrier') {
      v.scrapeCool = STATE.time + 0.05;
      const sgn = vt0 >= 0 ? 1 : -1;
      _fxDir.set(tx * sgn * 0.7 + nx * 0.3, 0.55, tz * sgn * 0.7 + nz * 0.3);
      STATE.fx.sparks.burst(px, v.y + 0.42 + Math.random() * 0.25, pz, 2 + Math.round(Math.min(4, impactSpeed * 0.14)), {
        dir: _fxDir, speed: 2.2 + Math.min(3, impactSpeed * 0.08), spread: 1.5, life: 0.32, up: 0.35,
      });
      if (Math.random() < 0.35) {
        STATE.fx.smoke.puff(px, v.y + 0.4, pz, 1, { color: 0xbfb6a8, size: 0.34, life: 0.55, opacity: 0.2, rise: 0.3, spread: 0.6 });
      }
    }
  }
}

function collideAabb(v, box) {
  const s = v.spec;
  const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw), rx = Math.cos(v.yaw), rz = -Math.sin(v.yaw);
  const hl = s.length * 0.5 * 0.97, hw = s.width * 0.5 * 0.98;
  const cx = (box.xMin + box.xMax) * 0.5, cz = (box.zMin + box.zMax) * 0.5;
  const hx = (box.xMax - box.xMin) * 0.5, hz = (box.zMax - box.zMin) * 0.5;

  let best = Infinity, nx = 0, nz = 0;
  // SAT axes: world X, world Z, car forward, car right
  for (let k = 0; k < 4; k++) {
    let ax, az;
    if (k === 0) { ax = 1; az = 0; }
    else if (k === 1) { ax = 0; az = 1; }
    else if (k === 2) { ax = fx; az = fz; }
    else { ax = rx; az = rz; }
    const rO = Math.abs(fx * ax + fz * az) * hl + Math.abs(rx * ax + rz * az) * hw;
    const rB = hx * Math.abs(ax) + hz * Math.abs(az);
    const dist = (v.x - cx) * ax + (v.z - cz) * az;
    const overlap = rO + rB - Math.abs(dist);
    if (overlap <= 0) return false;
    if (overlap < best) {
      best = overlap;
      const sg = dist >= 0 ? 1 : -1;
      nx = ax * sg; nz = az * sg;
    }
  }
  const support = Math.abs(fx * nx + fz * nz) * hl + Math.abs(rx * nx + rz * nz) * hw;
  const px = v.x - nx * support, pz = v.z - nz * support;
  resolveContact(v, nx, nz, best, px, pz, box.kind, box.kind, fx, fz, rx, rz);
  return true;
}

function collidePole(v, c, dt = 0) {
  const s = v.spec;
  const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw), rx = Math.cos(v.yaw), rz = -Math.sin(v.yaw);
  const hl = s.length * 0.5 * 0.97, hw = s.width * 0.5 * 0.98;
  const dx = c.x - v.x, dz = c.z - v.z;
  const lr = dx * rx + dz * rz, lf = dx * fx + dz * fz;
  const cr = clamp(lr, -hw, hw), cf = clamp(lf, -hl, hl);
  const dr = lr - cr, df = lf - cf;
  const dist = Math.hypot(dr, df);
  const r = c.r;
  if (dist > r) return false;

  let nx, nz, depth;
  let px = v.x + rx * cr + fx * cf, pz = v.z + rz * cr + fz * cf;
  if (dist > 1e-4) {
    nx = -(rx * dr + fx * df) / dist;
    nz = -(rz * dr + fz * df) / dist;
    depth = r - dist;
  } else {
    // Pole centre is inside the footprint (rare): push out along shortest local axis.
    const penR = hw - Math.abs(lr), penF = hl - Math.abs(lf);
    if (penR < penF) {
      const sg = lr >= 0 ? -1 : 1;
      nx = rx * sg; nz = rz * sg; depth = penR + r + 0.02;
    } else {
      const sg = lf >= 0 ? -1 : 1;
      nx = fx * sg; nz = fz * sg; depth = penF + r + 0.02;
    }
  }

  // Swept glance: at speed a pole can slip past the front corner and already be
  // beside the car by the time the substep lands. There the pure-lateral normal
  // carries no closing speed, so a shallow side clip would otherwise silently
  // shove the car sideways instead of crumpling the door. Rewind the substep to
  // the first-touch geometry and use that normal / contact point for the hit.
  if (dt > 0 && dist > 1e-4) {
    const vnNow = v.vx * nx + v.vz * nz;
    if (vnNow > -0.5) {
      const vLr = v.vx * rx + v.vz * rz, vLf = v.vx * fx + v.vz * fz;
      const gapAt = (tau) => {
        const lr2 = lr + vLr * tau, lf2 = lf + vLf * tau;
        const cr2 = clamp(lr2, -hw, hw), cf2 = clamp(lf2, -hl, hl);
        const dr2 = lr2 - cr2, df2 = lf2 - cf2;
        return { g: Math.hypot(dr2, df2) - r, cr2, cf2, dr2, df2 };
      };
      let tauIn = 0, tauOut = -1;
      const N = 8;
      for (let k = 1; k <= N; k++) {
        const tau = dt * k / N;
        if (gapAt(tau).g > 0) { tauOut = tau; tauIn = dt * (k - 1) / N; break; }
      }
      if (tauOut > 0) {
        let lo = tauIn, hi = tauOut;
        for (let i = 0; i < 6; i++) {
          const mid = (lo + hi) * 0.5;
          if (gapAt(mid).g > 0) hi = mid; else lo = mid;
        }
        const cc = gapAt(hi);
        const dS = Math.hypot(cc.dr2, cc.df2);
        if (dS > 1e-4) {
          const sxn = -(rx * cc.dr2 + fx * cc.df2) / dS;
          const szn = -(rz * cc.dr2 + fz * cc.df2) / dS;
          const vnS = v.vx * sxn + v.vz * szn;
          if (vnS < vnNow - 0.05) {
            nx = sxn; nz = szn;
            px = v.x + rx * cc.cr2 + fx * cc.cf2;
            pz = v.z + rz * cc.cr2 + fz * cc.cf2;
          }
        }
      }
    }
  }

  resolveContact(v, nx, nz, depth, px, pz, c.kind, c.kind === 'pole' ? 'pole' : c.kind, fx, fz, rx, rz);
  return true;
}

const _fxDir = new THREE.Vector3();

function collideVehicle(v, dt = 0) {
  for (let pass = 0; pass < 2; pass++) {
    let any = false;
    for (let i = 0; i < AABB_COLLIDERS.length; i++) {
      const b = AABB_COLLIDERS[i];
      if (v.x < b.xMin - 3.1 || v.x > b.xMax + 3.1 || v.z < b.zMin - 3.3 || v.z > b.zMax + 3.3) continue;
      if (collideAabb(v, b)) any = true;
    }
    for (let i = 0; i < POLE_COLLIDERS.length; i++) {
      const c = POLE_COLLIDERS[i];
      const dx = v.x - c.x, dz = v.z - c.z;
      const rr = c.r + 2.95 + Math.hypot(v.vx, v.vz) * dt;
      if (dx * dx + dz * dz > rr * rr) continue;
      if (collidePole(v, c, dt)) any = true;
    }
    if (!any) break;
  }
}

function applyWorldBounds(v) {
  const EPS = 0.25;
  // Cliff face can only be touched from the basin side (below the rim)
  if (v.y < -6 && v.x < CLIFF.x + 1.15) {
    v.x = CLIFF.x + 1.15;
    if (v.vx < 0) v.vx = -v.vx * 0.16;
    v.vz *= 0.82;
  }
  if (v.x < -148) { v.x = -148; if (v.vx < 0) v.vx = -v.vx * EPS; }
  if (v.x > 205) { v.x = 205; if (v.vx > 0) v.vx = -v.vx * EPS; }
  if (v.z < -168) { v.z = -168; if (v.vz < 0) v.vz = -v.vz * EPS; }
  if (v.z > 150) { v.z = 150; if (v.vz > 0) v.vz = -v.vz * EPS; }
}

/* ================================================================== */
/*  CRASH / LANDING EVENTS                                             */
/* ================================================================== */

function activeVehicle() { return STATE.vehicles[STATE.active]; }

function handleCrash(v, info) {
  const { zone, impactSpeed, kind } = info;
  const scale = CRASH_SCALE[kind] ?? 0.8;
  const amount = clamp(impactSpeed / 23 * scale + 0.02, 0.02, 1.2);
  const speed = Math.hypot(v.vx, v.vz);
  v.lastImpactKph = Math.round(speed * 3.6);
  v.lastImpactSpeed = impactSpeed;

  v.car.applyImpact({
    zone, amount, localX: info.localX, localZ: info.localZ,
    speed, kind: kind === 'pole' ? 'pole' : 'wall',
    carVel: { x: v.vx, y: v.vy, z: v.vz },
  });

  const fx = STATE.fx;
  const y = v.y + 0.4 + Math.random() * 0.35;
  if (impactSpeed > 2.2) {
    const n = clamp(Math.round(impactSpeed * 0.7), 3, 20);
    _fxDir.set(info.nx * 0.5, 0.85, info.nz * 0.5);
    fx.sparks.burst(info.px, y, info.pz, n, {
      dir: _fxDir, speed: 2.6 + Math.min(4.5, impactSpeed * 0.1), spread: 2.4, life: 0.42, up: 0.55,
    });
    fx.smoke.puff(info.px, y - 0.1, info.pz, 2, {
      color: 0xd8d0c4, size: 0.55, life: 0.9, opacity: 0.3, rise: 0.55, spread: 1.5,
    });
  }

  const isActive = v === activeVehicle();
  if (isActive) {
    cam.shake = Math.min(1.45, cam.shake + clamp(impactSpeed / 21, 0.07, 1.15));
    if (impactSpeed > 11 || amount > 0.78) triggerFlash();
  }

  // Hard side loads trip the shell onto its side (glancing pole clips lose some of the
  // impact speed to the normal direction, so use a slightly lower bar than roof drops)
  if (v.grounded && !v.rollover && impactSpeed > 12.0 && (zone === 'left' || zone === 'right')) {
    triggerRollover(v, zone === 'left' ? -1 : 1, 'side');
  }
}

function triggerRollover(v, dir, mode) {
  if (v.rollover) return;
  const dz = (mode === 'roof' ? Math.PI : Math.PI * 0.5) * (dir >= 0 ? 1 : -1);
  // Tipping onto the flank loads the roof rail and pillars before the shell settles
  if (mode === 'side') {
    v.car.applyImpact({
      zone: 'roof', amount: 0.78, kind: 'ground', speed: Math.hypot(v.vx, v.vz),
      carVel: { x: v.vx, y: 0, z: v.vz },
    });
  }
  v.rollover = { t: 0, dur: mode === 'roof' ? 1.05 : 1.25, z: dz, x: mode === 'roof' ? -0.06 : 0, rest: false };
  v.tumbleZ = 0; v.tumbleX = 0;
  v.yawRate *= 0.3;
  v.vx *= 0.7; v.vz *= 0.7;
  v.car.emit(
    mode === 'roof' ? 'CATASTROPHIC LANDING' : 'ROLLOVER',
    mode === 'roof' ? 'SHELL FLIPPED ONTO ITS ROOF' : 'SHELL ROLLED ONTO ITS SIDE',
    6, true,
  );
  v.lastImpactKph = Math.round(Math.hypot(v.vx, v.vz) * 3.6);
  if (v === activeVehicle()) {
    cam.shake = Math.min(1.6, cam.shake + 0.75);
    triggerFlash();
  }
}

function onLand(v, impact) {
  if (impact < 1.2) return;
  const fx = STATE.fx;
  const amount = clamp((impact - 1.2) / 18, 0.04, 1.2);
  v.lastImpactKph = Math.round(impact * 3.6);
  v.lastImpactSpeed = impact;
  v.suspVel += Math.min(impact, 32) * 0.09;

  // Dust + sparks around the contact patch
  fx.smoke.puff(v.x, v.y + 0.12, v.z, clamp(Math.round(1.5 + amount * 4), 2, 6), {
    color: 0xcfc5b4, size: 0.85, life: 1.2, opacity: 0.32, rise: 0.55, spread: 2.2, width: 1.6,
  });
  if (impact > 6) {
    _fxDir.set(-Math.sin(v.yaw), 0.55, -Math.cos(v.yaw));
    fx.sparks.burst(v.x, v.y + 0.14, v.z, clamp(Math.round(impact * 0.5), 4, 16), {
      dir: _fxDir, speed: 3.2, spread: 3.2, life: 0.4, up: 0.5,
    });
  }

  v.car.applyImpact({
    zone: 'bottom', amount, speed: Math.abs(v.vF),
    carVel: { x: v.vx, y: v.vy, z: v.vz }, kind: 'ground',
  });
  if (v === activeVehicle()) {
    cam.shake = Math.min(1.5, cam.shake + clamp(impact / 24, 0.06, 0.9));
    if (impact > 9) triggerFlash();
  }

  if (impact > 15 && !v.rollover) {
    // A fall from height crushes the roof before the shell flips onto it
    const roofAmt = clamp((impact - 6) / 19, 0.3, 1.15);
    v.car.applyImpact({
      zone: 'roof', amount: roofAmt, localX: 0, localZ: 0, kind: 'ground',
      speed: Math.hypot(v.vx, v.vz), carVel: { x: v.vx, y: 0, z: v.vz },
    });
    triggerRollover(v, Math.random() < 0.5 ? -1 : 1, 'roof');
  }
}

/* ================================================================== */
/*  VEHICLE DYNAMICS                                                   */
/* ================================================================== */

function stepAir(v, dt, newGround, slopeF, slopeR, fx, fz, rx, rz, integrate) {
  if (integrate) {
    v.vy -= GRAV * dt;
    v.y += v.vy * dt;
  }
  if (v.y <= newGround + 0.002) {
    const impact = Math.max(0, -v.vy);
    v.y = newGround;
    v.grounded = true;
    v.vy = 0;
    const vFnow = v.vx * fx + v.vz * fz;
    v.vyGround = clamp(slopeF * vFnow, -12, 12);
    v.pitchT = clamp(Math.atan(slopeF), -0.46, 0.46);
    v.rollT = clamp(Math.atan(slopeR), -0.36, 0.36);
    onLand(v, impact);
  } else {
    const spH = Math.hypot(v.vx, v.vz);
    v.pitchT = clamp(Math.atan2(v.vy, Math.max(spH, 4)) * 0.5, -0.5, 0.32);
    v.rollT = 0;
  }
}

function stepVehicle(v, ctrl, dt) {
  const s = v.spec;
  const locked = !!v.rollover;
  const gas = locked ? 0 : clamp(ctrl.gas || 0, 0, 1);
  const brake = locked ? 0 : clamp(ctrl.brake || 0, 0, 1);
  const steerIn = locked ? 0 : clamp(ctrl.steer || 0, -1, 1);
  const hb = locked || !!ctrl.handbrake;

  v.steer = damp(v.steer, steerIn, 7.5, dt);

  let fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw), rx = Math.cos(v.yaw), rz = -Math.sin(v.yaw);
  let vF = v.vx * fx + v.vz * fz;
  let vR = v.vx * rx + v.vz * rz;
  v.vF = vF; v.vR = vR;

  const surf = SURFACES[surfaceAt(v.x, v.z)] || SURFACES.asphalt;

  // ---- steering / yaw ----
  const speedAbs = Math.abs(vF);
  let yawT = 0;
  if (v.grounded && Math.abs(v.steer) > 1e-4 && speedAbs > 0.05) {
    const steerSpeed = clamp(speedAbs / 2.4, 0, 1);
    const cap = Math.min(2.0 / (1 + speedAbs * 0.07), 11.5 / Math.max(speedAbs, 1.6));
    yawT = -v.steer * cap * steerSpeed * (vF >= 0 ? 1 : -1) * (hb ? 1.28 : 1);
    yawT *= 0.55 + 0.45 * surf.grip;
  }
  v.yawRate = damp(v.yawRate, yawT, v.grounded ? (hb ? 4.2 : 8.5) : 0.9, dt);
  v.yaw += v.yawRate * dt;

  // ---- re-project velocity onto the new heading ----
  fx = -Math.sin(v.yaw); fz = -Math.cos(v.yaw); rx = Math.cos(v.yaw); rz = -Math.sin(v.yaw);
  vF = v.vx * fx + v.vz * fz;
  vR = v.vx * rx + v.vz * rz;

  // ---- longitudinal + lateral forces ----
  if (v.grounded) {
    let aF = 0;
    const traction = surf.grip < 0.95 ? 0.78 : 1;
    if (gas > 0) {
      if (vF < -0.6) aF += s.brakeDecel * 0.55 * gas;
      else {
        const r = clamp(vF / s.maxSpeed, 0, 1);
        aF += s.engineAccel * traction * gas * (1 - r * r * 0.82);
      }
    }
    if (brake > 0) {
      if (vF > 0.6) aF -= s.brakeDecel * brake;
      else if (!(gas > 0) && vF > -s.maxSpeed * 0.3) aF -= s.engineAccel * 0.58 * brake;
    }
    const delta = aF * dt;
    vF += delta;
    const coast = gas > 0 || brake > 0 ? 0 : 0.28;
    const fr = (surf.roll * 0.52 + coast + (hb ? 12.5 : 0)) * dt;
    if (Math.abs(vF) <= fr) vF = 0;
    else vF -= Math.sign(vF) * fr;
    vF -= vF * Math.abs(vF) * (0.00105 + surf.drag * 0.02) * dt;
    vF = clamp(vF, -s.maxSpeed * 0.3, s.maxSpeed);

    const grip = (hb ? 1.45 : 8.8) * surf.grip * (speedAbs < 2 ? 1.3 : 1);
    vR *= Math.exp(-grip * dt);

    // Damp small residuals so the car comes to a true rest
    if (Math.abs(vF) < 0.03 && gas === 0 && brake === 0) vF = 0;
    if (Math.abs(vR) < 0.02) vR = 0;
    v.longAccel = damp(v.longAccel, delta / Math.max(dt, 1e-4), 7, dt);
    v.latAccel = damp(v.latAccel, vF * v.yawRate, 6, dt);
  } else {
    vF -= vF * Math.abs(vF) * 0.0008 * dt;
    vR *= Math.exp(-0.08 * dt);
    v.longAccel = damp(v.longAccel, 0, 2.5, dt);
    v.latAccel = damp(v.latAccel, 0, 2.5, dt);
  }

  v.vx = fx * vF + rx * vR;
  v.vz = fz * vF + rz * vR;

  // ---- integrate horizontal position ----
  v.x += v.vx * dt;
  v.z += v.vz * dt;

  // ---- vertical / terrain following ----
  const newGround = terrainHeightAt(v.x, v.z);
  const slopeF = terrainSlopeAt(v.x, v.z, fx, fz);
  const slopeR = terrainSlopeAt(v.x, v.z, rx, rz);
  if (v.grounded) {
    const dy = newGround - v.y;
    const spH = Math.hypot(v.vx, v.vz);
    const ledgeDrop = -(0.26 + spH * dt * 0.28);
    if (dy < ledgeDrop) {
      // Drove off a lip: keep altitude and carry the climb rate into the air
      v.grounded = false;
      v.vy = clamp(v.vyGround, -2, 12);
    } else {
      v.y = newGround;
      v.vyGround = clamp(slopeF * vF, -12, 12);
      v.vy = v.vyGround;
      v.pitchT = clamp(Math.atan(slopeF), -0.46, 0.46);
      v.rollT = clamp(Math.atan(slopeR), -0.36, 0.36);
    }
  } else {
    stepAir(v, dt, newGround, slopeF, slopeR, fx, fz, rx, rz, true);
  }

  // Smooth attitude toward terrain / flight target
  const attK = v.grounded ? 12 : 2.6;
  v.pitch = damp(v.pitch, v.pitchT, attK, dt);
  v.roll = damp(v.roll, v.rollT, attK, dt);

  // Suspension spring (positive = compressed / body squats)
  v.suspVel += (-170 * v.suspComp - 16 * v.suspVel) * dt;
  v.suspComp = clamp(v.suspComp + v.suspVel * dt, -0.05, 0.17);

  // Rollover tumble progression
  if (v.rollover && !v.rollover.rest) {
    const ro = v.rollover;
    ro.t += dt;
    const e = clamp(ro.t / ro.dur, 0, 1);
    const k = 1 - Math.pow(1 - e, 3);
    v.tumbleZ = ro.z * k;
    v.tumbleX = (ro.x || 0) * Math.sin(k * Math.PI);
    if (e >= 1) { ro.rest = true; v.tumbleZ = ro.z; v.tumbleX = 0; }
  }

  // ---- collisions ----
  collideVehicle(v, dt);
  applyWorldBounds(v);

  // ---- cached outputs for HUD / visuals ----
  fx = -Math.sin(v.yaw); fz = -Math.cos(v.yaw); rx = Math.cos(v.yaw); rz = -Math.sin(v.yaw);
  v.vF = v.vx * fx + v.vz * fz;
  v.vR = v.vx * rx + v.vz * rz;
  v.freeSpin = v.grounded ? v.vF / s.wheelR : v.freeSpin;
}

/* ================================================================== */
/*  VISUALS / DRIVING FX                                               */
/* ================================================================== */

const _m4 = new THREE.Matrix4();
const _p = new THREE.Vector3();

function syncVehicleVisual(v, dtSim) {
  const car = v.car, s = v.spec, g = car.group;

  // Body lean from acceleration + cornering
  const pT = v.grounded ? clamp(v.longAccel * 0.0038, -0.06, 0.055) : 0;
  const rT = v.grounded ? clamp(-v.latAccel * 0.0032, -0.068, 0.068) : 0;
  v.pitchDyn = damp(v.pitchDyn, pT, 4.5, dtSim);
  v.rollDyn = damp(v.rollDyn, rT, 4.5, dtSim);

  const tz = v.tumbleZ;
  const lift = tz !== 0 ? 0.22 * Math.abs(Math.sin(tz)) + 0.0425 * (1 - Math.cos(tz)) : 0;
  g.position.set(v.x, v.y + s.pivotY - v.suspComp + lift, v.z);
  g.rotation.set(v.pitch + v.pitchDyn + v.tumbleX, v.yaw, v.roll + v.rollDyn + tz);

  const suspT = v.grounded ? clamp(v.suspComp * 0.9, -0.085, 0.125) : -0.07;
  v.suspArr[0] = suspT; v.suspArr[1] = suspT; v.suspArr[2] = suspT; v.suspArr[3] = suspT;

  car.update(dtSim, {
    steer: v.steer * 0.6,
    wheelOmega: v.grounded ? v.vF / s.wheelR : v.freeSpin,
    susp: v.suspArr,
    speed: Math.abs(v.vF),
    rpm: v === activeVehicle() ? (input.gas ? 1 : 0.3) : 0.2,
  });
  g.updateMatrixWorld(true);

  if (dtSim > 0) emitDrivingFx(v, dtSim);
}

function emitDrivingFx(v, dt) {
  const s = v.spec, g = v.car.group, fx = STATE.fx;
  const fxV = -Math.sin(v.yaw), fzV = -Math.cos(v.yaw), rxV = Math.cos(v.yaw), rzV = -Math.sin(v.yaw);
  const speed = Math.abs(v.vF);
  const isActive = v === activeVehicle();
  const hb = isActive && input.handbrake;
  const brakingHard = isActive && input.brake && v.vF > 7;
  const sliding = v.grounded && !v.rollover && (Math.abs(v.vR) > 2.2 || (hb && speed > 3) || (brakingHard && speed > 8));
  const halfT = s.track * 0.5;

  if (sliding) {
    const rl = { x: v.x + rxV * halfT - fxV * s.axleR, z: v.z + rzV * halfT - fzV * s.axleR };
    const rr = { x: v.x - rxV * halfT - fxV * s.axleR, z: v.z - rzV * halfT - fzV * s.axleR };
    if (v.skidPrev) {
      fx.skids.add(v.skidPrev[0].x, v.skidPrev[0].z, rl.x, rl.z, 0.2);
      fx.skids.add(v.skidPrev[1].x, v.skidPrev[1].z, rr.x, rr.z, 0.2);
    }
    v.skidPrev = [rl, rr];
    v.tireSmokeT -= dt;
    if (v.tireSmokeT <= 0) {
      v.tireSmokeT = 0.055;
      for (const w of [rl, rr]) {
        fx.smoke.puff(w.x, terrainHeightAt(w.x, w.z) + 0.12, w.z, 1, {
          color: 0xd9d6cf, size: 0.6, life: 0.9, opacity: 0.28, rise: 0.6, spread: 0.5,
        });
      }
    }
  } else {
    v.skidPrev = null;
  }

  // Loose-surface dust
  const surfKey = surfaceAt(v.x, v.z);
  const loose = surfKey === 'gravel' || surfKey === 'basin';
  if (v.grounded && speed > 4.5 && (loose || (!v.rollover && Math.abs(v.vR) > 1.4))) {
    v.dustT -= dt;
    if (v.dustT <= 0) {
      v.dustT = 0.085;
      fx.smoke.puff(v.x - fxV * s.length * 0.42, v.y + 0.15, v.z - fzV * s.length * 0.42, 1, {
        color: loose ? 0xc9b08e : 0xd3cabd, size: 0.85, life: 1.25, opacity: 0.26, rise: 0.45, spread: 1.0, width: 1.2,
      });
    }
  } else {
    v.dustT = Math.min(v.dustT, 0.03);
  }

  // Rising smoke from a torn-up engine bay / rolled shell
  const d = v.car.d;
  if (v.grounded && (d.sumFront > 0.68 || d.roof > 0.55) && v.grounded && Math.abs(v.vF) < 40) {
    v.dmgSmokeT -= dt;
    if (v.dmgSmokeT <= 0) {
      v.dmgSmokeT = 0.13;
      _p.set(0, s.hoodY - s.pivotY + 0.06, s.hoodFrontZ + 0.55).applyMatrix4(g.matrixWorld);
      fx.smoke.puff(_p.x, _p.y, _p.z, 1, {
        color: d.sumFront > 0.95 ? 0x6c6762 : 0xa9a39b, size: 0.52, life: 1.35, opacity: 0.25, rise: 1.15, spread: 0.35, grow: 3.8,
      });
    }
  }
}

/* ================================================================== */
/*  CAMERA                                                             */
/* ================================================================== */

const _camA = new THREE.Vector3();
const _camP = new THREE.Vector3();
const _camD = new THREE.Vector3();
const _camT = new THREE.Vector3();

function defaultDist() { return STATE.textures && STATE.textures.mobile ? 8.3 : 7.4; }

function setCameraMode(mode, silent) {
  cam.mode = ((mode % CAM_LABELS.length) + CAM_LABELS.length) % CAM_LABELS.length;
  cam.snap = true;
  cam.yawOffset = 0;
  cam.pitch = 0.24;
  cam.dist = defaultDist();
  cam.distNow = cam.dist;
  cam.fovZoom = 1;
  cam.lookYaw = 0;
  cam.lookPitch = 0;
  cam.fov = -1;
  els.camLabel.textContent = CAM_LABELS[cam.mode];
  if (!silent) pulse(els.btnCamera);
}

function cycleCamera() { setCameraMode(cam.mode + 1); }

function orbitDrag(dx, dy) {
  cam.lastInteract = performance.now();
  if (cam.mode === 0) {
    cam.yawOffset -= dx * 0.0055;
    cam.pitch = clamp(cam.pitch + dy * 0.0035, -0.08, 0.95);
  } else {
    cam.lookYaw = clamp(cam.lookYaw - dx * 0.0042, -1.35, 1.35);
    cam.lookPitch = clamp(cam.lookPitch + dy * 0.003, -0.55, 0.5);
  }
}

function zoomCamera(factor) {
  cam.lastInteract = performance.now();
  if (cam.mode === 0) cam.dist = clamp(cam.dist * factor, 4.0, 15.5);
  else cam.fovZoom = clamp(cam.fovZoom * factor, 0.78, 1.24);
}

function updateCamera(v, dt) {
  const s = v.spec, g = v.car.group;
  const now = performance.now();

  // Shake decay (fast, based on real time)
  cam.shake = Math.max(0, cam.shake - dt * (1.8 + cam.shake * 3.2));
  const sh = cam.shake * cam.shake;
  const js = () => (Math.random() - 0.5) * 2;

  // Auto re-centre after the user stops dragging
  const idle = (now - cam.lastInteract) / 1000;
  if (cam.mode === 0) {
    if (idle > 2.4 && Math.abs(v.vF) > 4) cam.yawOffset = damp(cam.yawOffset, 0, 1.4, dt);
  } else if (idle > 2.6) {
    cam.lookYaw = damp(cam.lookYaw, 0, 2.2, dt);
    cam.lookPitch = damp(cam.lookPitch, 0, 2.2, dt);
  }

  const spd = Math.min(Math.abs(v.vF) / s.maxSpeed, 1);
  const snap = cam.snap || !cam.init;
  let fovT;

  if (cam.mode === 0) {
    cam.snap = false;
    cam.distNow = damp(cam.distNow, cam.dist, 8, dt);
    const yaw = v.yaw + cam.yawOffset;
    const cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
    const h = cp * cam.distNow;
    const up = 0.95 + sp * cam.distNow;
    const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw);
    const lead = clamp(v.vF * 0.055, -0.9, 1.35);
    const tx = v.x + fx * lead, tz = v.z + fz * lead;
    const gy = v.y + s.pivotY * 0.42;

    let dx = tx + Math.sin(yaw) * h;
    let dy = gy + up;
    let dz = tz + Math.cos(yaw) * h;
    const floor = terrainHeightAt(dx, dz) + 0.72;
    if (dy < floor) dy = floor;
    if (dx < CLIFF.x + 0.8 && dy < 0.85) dx = CLIFF.x + 0.8;

    cam.desiredPos.set(dx, dy, dz);
    cam.desiredTgt.set(tx, v.y + s.pivotY + 0.34, tz);
    if (snap) {
      cam.pos.copy(cam.desiredPos);
      cam.tgt.copy(cam.desiredTgt);
      cam.init = true;
    } else {
      cam.pos.lerp(cam.desiredPos, 1 - Math.exp(-dt * 6.5));
      cam.tgt.lerp(cam.desiredTgt, 1 - Math.exp(-dt * 10));
    }
    camera.position.copy(cam.pos);
    camera.position.x += js() * sh * 0.24;
    camera.position.y += js() * sh * 0.2;
    camera.position.z += js() * sh * 0.16;
    camera.up.set(0, 1, 0);
    camera.lookAt(cam.tgt.x + js() * sh * 0.22, cam.tgt.y + js() * sh * 0.18, cam.tgt.z + js() * sh * 0.12);
    fovT = 52 + spd * 10 - (STATE.slowmo ? 2 : 0);
  } else if (cam.mode === 1) {
    cam.snap = false;
    // Hood-mounted camera
    _camA.set(0, s.hoodY + 0.12 - s.pivotY, s.cowlZ - 0.36);
    _camP.copy(_camA).applyMatrix4(g.matrixWorld);
    const ly = cam.lookYaw, lp = cam.lookPitch - 0.055;
    const cl = Math.cos(lp);
    _camD.set(Math.sin(ly) * cl, Math.sin(lp), -Math.cos(ly) * cl).transformDirection(g.matrixWorld);
    _camT.copy(_camP).addScaledVector(_camD, 12);
    camera.position.copy(_camP);
    camera.position.x += js() * sh * 0.025;
    camera.position.y += js() * sh * 0.02;
    camera.up.set(0, 1, 0).transformDirection(g.matrixWorld);
    camera.lookAt(_camT.x + js() * sh * 0.3, _camT.y + js() * sh * 0.24, _camT.z);
    fovT = (60 + spd * 7) * cam.fovZoom - (STATE.slowmo ? 2 : 0);
    cam.init = true;
  } else {
    cam.snap = false;
    // Driver's-eye cockpit camera (left-hand drive)
    _camA.set(-0.37, s.roofY - 0.27 - s.pivotY, 0.075);
    _camP.copy(_camA).applyMatrix4(g.matrixWorld);
    const ly = cam.lookYaw, lp = clamp(cam.lookPitch - 0.07, -0.7, 0.55);
    const cl = Math.cos(lp);
    _camD.set(Math.sin(ly) * cl, Math.sin(lp), -Math.cos(ly) * cl).transformDirection(g.matrixWorld);
    _camT.copy(_camP).addScaledVector(_camD, 10);
    camera.position.copy(_camP);
    camera.position.x += js() * sh * 0.03;
    camera.position.y += js() * sh * 0.025;
    camera.up.set(0, 1, 0).transformDirection(g.matrixWorld);
    camera.lookAt(_camT.x + js() * sh * 0.32, _camT.y + js() * sh * 0.26, _camT.z);
    fovT = (67 + spd * 4) * cam.fovZoom - (STATE.slowmo ? 2 : 0);
    cam.init = true;
  }

  if (cam.fov < 0 || snap) cam.fov = fovT;
  else cam.fov = damp(cam.fov, fovT, 7, dt);
  if (Math.abs(camera.fov - cam.fov) > 0.005) {
    camera.fov = cam.fov;
    camera.updateProjectionMatrix();
  }
}

/* ================================================================== */
/*  UI / TOASTS                                                        */
/* ================================================================== */

let toastTimer = 0, lastToastAt = -9999, curPriority = 0, curShownAt = -9999, flashTimer = 0;
let coachTimer = 0, coachDimTimer = 0, vcTimer = 0;
const lastHud = { kmh: -1, gear: '', health: -1, air: null, danger: null, warn: null };

function pulse(el) {
  if (!el) return;
  el.classList.remove('pulse');
  void el.offsetWidth;
  el.classList.add('pulse');
}

function triggerFlash() {
  els.flash.classList.add('on');
  clearTimeout(flashTimer);
  flashTimer = setTimeout(() => els.flash.classList.remove('on'), 70);
}

function showToast(kicker, text, critical, speedKph, priority) {
  const now = performance.now();
  const pr = priority ?? (critical ? 4 : 2);
  if (now - curShownAt < 150 && pr <= curPriority) return;
  if (pr <= 1 && now - lastToastAt < 900) return;
  if (pr <= 2 && now - lastToastAt < 380) return;
  lastToastAt = now; curShownAt = now; curPriority = pr;
  els.toastKicker.textContent = kicker;
  els.toastText.textContent = text;
  els.toastSpeed.textContent = speedKph >= 4 ? `${Math.round(speedKph)} KM/H` : '';
  els.toast.classList.toggle('critical', !!critical);
  els.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    els.toast.classList.remove('show');
    curPriority = 0;
  }, critical ? 2700 : 1900);
}

function drainEvents(v) {
  const evs = v.car.events;
  if (!evs.length) return;
  let best = null;
  for (const e of evs) {
    if (!best || e.priority > best.priority || (e.priority === best.priority && e.critical && !best.critical)) best = e;
  }
  evs.length = 0;
  showToast(best.kicker, best.text, best.critical, v.lastImpactKph, best.priority);
  if (best.priority >= 4) coachPoke();
}

function setCoach(html, delay = 0) {
  clearTimeout(coachTimer);
  clearTimeout(coachDimTimer);
  const apply = () => {
    els.coachText.innerHTML = html;
    els.coach.classList.remove('dim');
  };
  if (delay > 0) coachTimer = setTimeout(apply, delay); else apply();
  coachDimTimer = setTimeout(() => els.coach.classList.add('dim'), 15000);
}

function coachPoke() {
  els.coach.classList.remove('dim');
  clearTimeout(coachDimTimer);
  coachDimTimer = setTimeout(() => els.coach.classList.add('dim'), 12000);
}

function applySpecUI(spec, animate) {
  const long = els.vehLabel.querySelector('.lbl-long'), short = els.vehLabel.querySelector('.lbl-short');
  if (long && short) {
    long.textContent = spec.label;
    short.textContent = spec.label.replace(/\s*SEDAN$/, '');
  } else {
    els.vehLabel.textContent = spec.label;
  }
  els.vehTag.textContent = spec.tag;
  const fill = () => {
    els.vcIndex.textContent = spec.uiIndex;
    els.vcYear.textContent = String(spec.year);
    els.vcName.textContent = spec.name;
    els.vcClass.textContent = spec.tag;
  };
  clearTimeout(vcTimer);
  if (animate) {
    els.vehicleCard.classList.add('swap');
    vcTimer = setTimeout(() => {
      fill();
      els.vehicleCard.classList.remove('swap');
    }, 190);
  } else {
    els.vehicleCard.classList.remove('swap');
    fill();
  }
}

function updateHUD(v) {
  const maxKph = v.spec.maxSpeed * 3.6;
  const kmh = Math.round(Math.abs(v.vF) * 3.6);
  if (kmh !== lastHud.kmh) {
    lastHud.kmh = kmh;
    els.speedVal.textContent = String(kmh).padStart(3, '0');
    els.speedBar.style.width = (clamp(kmh / maxKph, 0, 1) * 100).toFixed(1) + '%';
  }

  let gear;
  if (v.rollover && v.rollover.rest) gear = 'N';
  else if (v.vF < -0.4) gear = 'R';
  else if (Math.abs(v.vF) < 0.25 && !input.gas) gear = 'N';
  else gear = 'D';
  if (gear !== lastHud.gear) {
    lastHud.gear = gear;
    els.gearVal.textContent = gear;
    els.gearVal.style.background = gear === 'R' ? 'var(--amber)' : gear === 'N' ? 'rgba(255,255,255,0.22)' : 'var(--orange)';
    els.gearVal.style.color = gear === 'R' ? '#1d1203' : gear === 'N' ? 'rgba(255,255,255,0.72)' : '#190b05';
  }

  const health = v.car.getHealth();
  const pct = Math.max(0, Math.round(health * 100));
  if (pct !== lastHud.health) {
    lastHud.health = pct;
    const col = pct > 66 ? '#b7f26d' : pct > 33 ? '#ffb02e' : '#ff6c5f';
    els.dmgVal.textContent = pct + '%';
    els.dmgVal.style.color = col;
    els.dmgBar.style.width = pct + '%';
    els.dmgBar.style.background = col;
  }
  const danger = pct <= 30;
  const warn = !danger && (pct <= 62 || kmh > maxKph * 0.82);
  if (danger !== lastHud.danger) {
    lastHud.danger = danger;
    els.speedo.classList.toggle('danger', danger);
  }
  if (warn !== lastHud.warn) {
    lastHud.warn = warn;
    els.speedo.classList.toggle('warn', warn);
  }

  const air = !v.grounded;
  if (air !== lastHud.air) {
    lastHud.air = air;
    els.air.classList.toggle('show', air);
  }
}

function resetHudCache() {
  lastHud.kmh = -1; lastHud.gear = ''; lastHud.health = -1; lastHud.air = null; lastHud.danger = null; lastHud.warn = null;
}

/* ================================================================== */
/*  ACTIONS                                                            */
/* ================================================================== */

function doRepair(silent) {
  const v = activeVehicle();
  v.car.repair();
  v.car.events.length = 0;
  resetDynamics(v, true);
  cam.shake = 0;
  cam.snap = true;
  if (!silent) {
    pulse(els.btnRepair);
    showToast('SHELL RESTORED', 'PANELS · GLASS · HUBCAPS RESET', false, 0, 3);
    setCoach('CLEAN SHEET METAL <b>·</b> SEND IT AGAIN <b>·</b> TRY THE CLIFF RUNWAY OR THE LAUNCH RAMP', 2000);
    coachPoke();
  }
}

function doReset(silent) {
  const v = activeVehicle();
  v.x = v.home.x; v.z = v.home.z; v.yaw = v.home.yaw;
  v.car.repair();
  v.car.events.length = 0;
  resetDynamics(v, false);
  cam.shake = 0;
  cam.snap = true;
  cam.yawOffset = 0;
  resetHudCache();
  if (!silent) {
    pulse(els.btnReset);
    showToast('BACK ON THE START LINE', `${v.spec.name} STAGED & READY`, false, 0, 3);
    setCoach('DRAG TO ORBIT <b>·</b> PINCH TO ZOOM <b>·</b> FIND THE TEST WALL AHEAD', 2000);
    coachPoke();
  }
}

function doSwitch() {
  const prev = activeVehicle();
  prev.car.group.visible = false;
  STATE.active = (STATE.active + 1) % STATE.vehicles.length;
  const v = activeVehicle();
  v.car.group.visible = true;
  syncVehicleVisual(v, 0);
  setCameraMode(0, true);
  cam.snap = true;
  applySpecUI(v.spec, true);
  resetHudCache();
  pulse(els.btnVehicle);
  showToast('VEHICLE SWITCHED', `${v.spec.year} ${v.spec.name} · STAGE READY`, false, 0, 3);
  setCoach(
    v.spec.id === '90s'
      ? 'KESTREL 220 <b>·</b> 1996 TEAL SEDAN <b>·</b> FIND THE TEST WALL AHEAD'
      : 'MERIDIAN 240 <b>·</b> 2006 CRIMSON SEDAN <b>·</b> FIND THE TEST WALL AHEAD',
    1900,
  );
  coachPoke();
}

function doSlow() {
  STATE.slowmo = !STATE.slowmo;
  els.btnSlow.classList.toggle('is-on', STATE.slowmo);
  els.btnSlow.setAttribute('aria-pressed', STATE.slowmo ? 'true' : 'false');
  els.app.classList.toggle('slowmo', STATE.slowmo);
  pulse(els.btnSlow);
  if (STATE.slowmo) setCoach('TIME DILATION <b>×0.26</b> · WATCH THE PANELS FOLD', 0);
  else setCoach('REAL TIME <b>·</b> SEND IT', 0);
}

/* ================================================================== */
/*  INPUT BINDINGS                                                     */
/* ================================================================== */

const orbitPtrs = new Map();
const holds = new Map();
const held = { left: false, right: false, gas: false, brake: false };
let pinchPrev = 0;

function syncHeld() {
  for (const prop of ['left', 'right', 'gas', 'brake']) {
    held[prop] = false;
  }
  for (const prop of holds.values()) held[prop] = true;
  els.btnLeft.classList.toggle('pressed', held.left);
  els.btnRight.classList.toggle('pressed', held.right);
  els.btnGas.classList.toggle('pressed', held.gas);
  els.btnBrake.classList.toggle('pressed', held.brake);
}

function pinchDistance() {
  const pts = [...orbitPtrs.values()];
  if (pts.length < 2) return 0;
  return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
}

function bindControls() {
  const cvs = els.canvas;

  // ---- orbit / pinch on the scene ----
  cvs.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    try { cvs.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
    orbitPtrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (orbitPtrs.size === 2) pinchPrev = pinchDistance();
    e.preventDefault();
  });
  cvs.addEventListener('pointermove', (e) => {
    const p = orbitPtrs.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;
    if (orbitPtrs.size === 1) orbitDrag(dx, dy);
    else if (orbitPtrs.size >= 2) {
      const d = pinchDistance();
      if (d > 8 && pinchPrev > 0) zoomCamera(pinchPrev / d);
      pinchPrev = d;
    }
    e.preventDefault();
  });
  const endOrbit = (e) => {
    if (orbitPtrs.delete(e.pointerId) && orbitPtrs.size < 2) pinchPrev = 0;
  };
  cvs.addEventListener('pointerup', endOrbit);
  cvs.addEventListener('pointercancel', endOrbit);
  cvs.addEventListener('lostpointercapture', endOrbit);
  cvs.addEventListener('contextmenu', (e) => e.preventDefault());
  cvs.addEventListener('wheel', (e) => {
    e.preventDefault();
    zoomCamera(Math.exp(e.deltaY * 0.0011));
  }, { passive: false });

  // ---- hold-to-drive touch pedals ----
  for (const [btn, prop] of [[els.btnLeft, 'left'], [els.btnRight, 'right'], [els.btnGas, 'gas'], [els.btnBrake, 'brake']]) {
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      try { btn.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
      holds.set(e.pointerId, prop);
      syncHeld();
    });
    const release = (e) => { if (holds.delete(e.pointerId)) syncHeld(); };
    btn.addEventListener('pointerup', release);
    btn.addEventListener('pointercancel', release);
    btn.addEventListener('lostpointercapture', release);
    btn.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  // ---- tool bar ----
  els.btnRepair.addEventListener('click', () => doRepair(false));
  els.btnSlow.addEventListener('click', doSlow);
  els.btnCamera.addEventListener('click', cycleCamera);
  els.btnVehicle.addEventListener('click', doSwitch);
  els.btnReset.addEventListener('click', () => doReset(false));

  // ---- keyboard ----
  const driveKeys = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space']);
  window.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const c = e.code;
    if (driveKeys.has(c)) {
      keys.add(c);
      e.preventDefault();
      if (e.repeat) return;
      return;
    }
    if (e.repeat) return;
    if (c === 'KeyR') { e.preventDefault(); doRepair(false); }
    else if (c === 'KeyT') { e.preventDefault(); doSlow(); }
    else if (c === 'KeyC') { e.preventDefault(); cycleCamera(); }
    else if (c === 'KeyV') { e.preventDefault(); doSwitch(); }
    else if (c === 'KeyX') { e.preventDefault(); doReset(false); }
  });
  window.addEventListener('keyup', (e) => { keys.delete(e.code); });

  // ---- focus loss: release everything ----
  const clearAll = () => {
    keys.clear(); holds.clear(); orbitPtrs.clear(); pinchPrev = 0; syncHeld();
  };
  window.addEventListener('blur', clearAll);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) clearAll();
    clockLast = performance.now();
  });
}

function readInput() {
  input.gas = keys.has('KeyW') || keys.has('ArrowUp') || held.gas;
  input.brake = keys.has('KeyS') || keys.has('ArrowDown') || held.brake;
  const left = keys.has('KeyA') || keys.has('ArrowLeft') || held.left;
  const right = keys.has('KeyD') || keys.has('ArrowRight') || held.right;
  input.steer = (right ? 1 : 0) - (left ? 1 : 0);
  input.handbrake = keys.has('Space');
}

/* ================================================================== */
/*  RENDERER / MAIN LOOP                                               */
/* ================================================================== */

let renderer, camera, scene, clockLast = 0, quality = 1, maxDpr = 2;
let perfAcc = 0, perfFrames = 0, perfCooldown = 0;

function setupRenderer() {
  renderer = new THREE.WebGLRenderer({
    canvas: els.canvas, antialias: true, alpha: false, stencil: false, powerPreference: 'high-performance',
  });
  maxDpr = STATE.textures && STATE.textures.mobile ? 1.5 : 2;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr) * quality);
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.04;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = STATE.textures && STATE.textures.mobile ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
  renderer.info.autoReset = true;

  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x9cc0de);
  camera = new THREE.PerspectiveCamera(54, window.innerWidth / window.innerHeight, 0.08, 1200);
  camera.position.set(0, 3, 42);
}

function onResize() {
  if (!renderer) return;
  const w = Math.max(1, window.innerWidth), h = Math.max(1, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr) * quality);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  if (STATE.ready) cam.snap = cam.mode === 0;
}

function updateFpsGuard(dtReal) {
  // Only adapt on touch devices: keep the frame budget near 60 fps on high-DPR phones.
  if (!STATE.textures.mobile) return;
  perfAcc += dtReal; perfFrames++;
  perfCooldown -= dtReal;
  if (perfFrames >= 50) {
    const avg = perfAcc / perfFrames;
    perfAcc = 0; perfFrames = 0;
    if (avg > 0.024 && quality > 0.62 && perfCooldown <= 0) {
      quality = Math.max(0.62, quality - 0.12);
      perfCooldown = 1.2;
      onResize();
    }
  }
}

function frame(now) {
  requestAnimationFrame(frame);
  let dtReal = (now - clockLast) / 1000;
  clockLast = now;
  if (!(dtReal > 0)) return;
  dtReal = Math.min(dtReal, 0.05);

  readInput();

  // Slow-motion time scale (smooth real-time transition)
  const targetScale = STATE.slowmo ? SLOW_SCALE : 1;
  STATE.timeScale = damp(STATE.timeScale, targetScale, 9, dtReal);
  if (Math.abs(STATE.timeScale - targetScale) < 0.003) STATE.timeScale = targetScale;
  const dtSim = dtReal * STATE.timeScale;

  const active = activeVehicle();
  const ctrlActive = { gas: input.gas ? 1 : 0, brake: input.brake ? 1 : 0, steer: input.steer, handbrake: input.handbrake };
  const ctrlIdle = { gas: 0, brake: 0, steer: 0, handbrake: true };

  // Fixed-ish substepping keeps collision and spring integration stable at any frame rate
  const steps = Math.max(1, Math.min(4, Math.ceil(dtSim / 0.0175)));
  const h = dtSim / steps;
  for (let i = 0; i < steps; i++) {
    STATE.time += h;
    for (let k = 0; k < STATE.vehicles.length; k++) {
      const v = STATE.vehicles[k];
      stepVehicle(v, k === STATE.active ? ctrlActive : ctrlIdle, h);
    }
  }

  // Visuals + effects at frame rate. Only the active car is drawn and animated;
  // the parked spare stays out of the scene graph's render list so it never
  // costs draw calls or per-frame deformation work until it is swapped in.
  for (let k = 0; k < STATE.vehicles.length; k++) {
    const v = STATE.vehicles[k];
    const isActive = v === active;
    v.car.group.visible = isActive;
    if (!isActive) { v.car.events.length = 0; continue; }
    syncVehicleVisual(v, dtSim);
    if (v.car.events.length) drainEvents(v);
  }

  // A rollover always pulls the view back to the chase camera
  if (active.rollover && cam.mode !== 0) setCameraMode(0, true);

  updateCamera(active, dtReal);
  STATE.world.update(dtSim, active.car.group.position, camera);
  STATE.fx.update(dtSim);
  updateHUD(active);
  updateFpsGuard(dtReal);

  renderer.render(scene, camera);
  STATE.frames++;
}

/* ================================================================== */
/*  BOOT SEQUENCE                                                      */
/* ================================================================== */

async function init() {
  collectDomOnce();
  collectDom();
  STATE.textures = null;

  setBoot('SPOOLING SOFT-BODY SOLVER', 'DEFORMABLE SHELLS · SUSPENSION · GLASS · HUBCAPS');
  await wait(40);

  if (!window.WebGLRenderingContext && !window.WebGL2RenderingContext) {
    throw new Error('WebGL is not available in this browser.');
  }

  // Renderer first: texture resolution + anisotropy depend on device capability
  setupRenderer();
  const textures = await createTextures(renderer);
  STATE.textures = textures;
  maxDpr = textures.mobile ? 1.5 : 2;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr) * quality);
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.shadowMap.type = textures.mobile ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;

  setBoot('CASTING CRUMPLE SHELLS', '1996 KESTREL 220  ·  2006 MERIDIAN 240');
  await wait(40);

  STATE.world = buildWorld(scene, renderer, textures);
  STATE.fx = createEffects(scene, textures);

  const owner = { scene };
  for (let i = 0; i < CAR_SPECS.length; i++) {
    const spec = CAR_SPECS[i];
    const visual = new CarVisual(owner, spec, textures, STATE.fx);
    STATE.vehicles.push(createVehicle(i, spec, visual));
  }
  buildColliders();
  STATE.active = 0;
  for (let i = 0; i < STATE.vehicles.length; i++) STATE.vehicles[i].car.group.visible = i === STATE.active;

  setBoot('CALIBRATING PROVING GROUND', 'TEST WALLS · IMPACT POLES · RAMP · AXLE BREAKERS · CLIFF');
  await wait(40);

  bindControls();
  window.addEventListener('resize', onResize);
  window.addEventListener('orientationchange', () => setTimeout(onResize, 250));

  // Restore cached HUD initial values
  applySpecUI(STATE.vehicles[STATE.active].spec, false);
  resetHudCache();
  setCameraMode(0, true);
  cam.dist = defaultDist(); cam.distNow = cam.dist; cam.snap = true;
  updateCamera(activeVehicle(), 1 / 60);

  // Expose a small debug/automation surface
  window.__crumple = {
    STATE, cam, input,
    get camera() { return camera; },
    get active() { return activeVehicle(); },
    get renderer() { return renderer; },
    get scene() { return scene; },
    teleport(x, z, yaw = 0, speedKph = 0) {
      const v = activeVehicle();
      resetDynamics(v, true);
      v.x = x; v.z = z; v.yaw = yaw; v.x = x; v.z = z;
      v.y = terrainHeightAt(x, z); v.grounded = true;
      const sp = speedKph / 3.6;
      v.vx = -Math.sin(yaw) * sp; v.vz = -Math.cos(yaw) * sp; v.vF = sp;
      v.steer = 0; v.yawRate = 0;
      cam.snap = true;
    },
    damage(zone = 'front', amount = 0.6, localX = 0.2) {
      const v = activeVehicle();
      v.lastImpactKph = 70;
      v.car.applyImpact({ zone, amount, kind: zone === 'left' || zone === 'right' ? 'wall' : 'wall', speed: 19, localX, localZ: 0, carVel: { x: 0, y: 0, z: 0 } });
    },
    switchVehicle: doSwitch,
    repair: () => doRepair(false),
    reset: () => doReset(false),
    slow: doSlow,
    setCamera: (i) => setCameraMode(i, false),
    key(code, down) { if (down) keys.add(code); else keys.delete(code); },
  };

  STATE.ready = true;
  const bootStart = performance.now();

  // First frame before lifting the curtain so the world is fully compiled and lit
  readInput();
  syncVehicleVisual(STATE.vehicles[0], 0);
  syncVehicleVisual(STATE.vehicles[1], 0);
  updateCamera(activeVehicle(), 1 / 60);
  STATE.world.update(0, activeVehicle().car.group.position, camera);
  renderer.render(scene, camera);

  const elapsed = performance.now() - bootStart;
  const remain = Math.max(0, 520 - elapsed);
  if (remain > 0) await wait(remain);
  els.boot.classList.add('hidden');

  clockLast = performance.now();
  requestAnimationFrame(frame);

  setCoach(els.coachText.innerHTML, 0);
}

collectDomOnce();
window.addEventListener('error', (e) => {
  if (!STATE.ready) showFatal(e.message || 'Unknown script error');
});
window.addEventListener('unhandledrejection', (e) => {
  if (!STATE.ready) showFatal((e.reason && (e.reason.stack || e.reason.message)) || String(e.reason));
});

init().catch((err) => {
  console.error(err);
  showFatal((err && (err.stack || err.message)) || String(err));
});
