/* ============================================================================
   CarSession — arcade-sim vehicle physics, articulated soft-body damage,
   breakage, detached-part debris and wheel/skid visuals.
   ========================================================================== */

import * as THREE from 'three';
import { CarModel } from './carModel.js';
import { GRID } from './carSpecs.js';

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const damp = (a, b, lambda, dt) => a + (b - a) * (1 - Math.exp(-lambda * dt));
export const rand = (a, b) => a + Math.random() * (b - a);

const PHYS_H = 1 / 120;
const GRAV = 9.81;
const WHEEL_KEYS = ['FL', 'FR', 'RL', 'RR'];
const SAMPLE_D = [1.46, 0, -1.46]; // collision circle centres along forward axis

const UP = new THREE.Vector3(0, 1, 0);

const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _m4 = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _nrm = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _sv = new THREE.Vector3();
const _c = new THREE.Vector3();
const _rc = new THREE.Vector3();
const _axis = new THREE.Vector3();
const _dq = new THREE.Quaternion();
const _e = new THREE.Euler();

/* ------------------------- helpers (labels, names) ------------------------ */

const PART_LABELS = {
  bumperF: 'FRONT BUMPER', bumperR: 'REAR BUMPER', hood: 'HOOD', trunk: 'TRUNK LID',
  nose: 'FRONT FASCIA', tail: 'REAR PANEL', core: 'FRONT RAIL', roof: 'ROOF',
  pillars: 'PILLAR FRAME',
};

export function partLabel(name) {
  if (PART_LABELS[name]) return PART_LABELS[name];
  if (name.startsWith('door')) return 'DOOR';
  if (name.startsWith('fender')) return 'FENDER';
  if (name.startsWith('quarter')) return 'QUARTER PANEL';
  if (name.startsWith('hub')) return 'HUBCAP';
  return name.toUpperCase();
}

function detachLimit(name) {
  if (name.startsWith('bumper')) return 0.6;
  if (name.startsWith('door')) return 0.84;
  if (name === 'trunk') return 0.86;
  if (name === 'hood') return 0.88;
  if (name.startsWith('quarter')) return 0.9;
  if (name.startsWith('fender')) return 0.88;
  return 2;
}

function partMultiplier(name) {
  if (name === 'bumperF') return 1.28;
  if (name === 'bumperR') return 1.22;
  if (name === 'nose' || name === 'tail') return 1.12;
  if (name === 'core') return 0.95;
  if (name === 'hood') return 0.92;
  if (name.startsWith('fender')) return 1.12;
  if (name.startsWith('door')) return 0.84;
  if (name === 'trunk') return 0.88;
  if (name.startsWith('quarter')) return 0.8;
  if (name === 'roof' || name === 'pillars') return 0.78;
  return 0.9;
}

export function disposeObject(root) {
  root.traverse((o) => {
    if (o.isMesh) {
      if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose();
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) if (m && m.dispose) m.dispose();
    }
  });
}

/* --------------------------- metal deformation ---------------------------- */

function deformMesh(df, pointWorld, dirWorld, power, factor) {
  const mesh = df.mesh;
  mesh.updateWorldMatrix(true, false);
  _m4.copy(mesh.matrixWorld).invert();
  _v.copy(pointWorld).applyMatrix4(_m4);
  _v2.copy(pointWorld).addScaledVector(dirWorld, 0.5).applyMatrix4(_m4);
  _v2.sub(_v).normalize();
  const lx = _v.x, ly = _v.y, lz = _v.z;
  const dlx = _v2.x, dly = _v2.y, dlz = _v2.z;
  const R = (0.52 + 0.4 * power) * (0.72 + 0.32 * factor);
  if (lx < df.min.x - R || lx > df.max.x + R || ly < df.min.y - R || ly > df.max.y + R ||
      lz < df.min.z - R || lz > df.max.z + R) return false;
  const base = df.base, orig = df.orig, arr = mesh.geometry.attributes.position.array;
  const cx = (df.min.x + df.max.x) * 0.5, cy = (df.min.y + df.max.y) * 0.5, cz = (df.min.z + df.max.z) * 0.5;
  const amp = 0.23 * power * (0.5 + 0.5 * factor);
  const R2 = R * R;
  let changed = false;
  for (let i = 0; i < base.length; i += 3) {
    const x = base[i], y = base[i + 1], z = base[i + 2];
    const dx = x - lx, dy = y - ly, dz = z - lz;
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 >= R2) continue;
    const w = 1 - Math.sqrt(d2) / R;
    const w2 = w * w;
    const h = 0.78 + 0.44 * (((i * 2654435761) >>> 0) / 4294967295);
    const disp = amp * w2 * (0.55 + 0.45 * w) * h;
    const pull = 0.16 * w2 * amp;
    let nx = x + dlx * disp + (cx - x) * pull;
    let ny = y + dly * disp + (cy - y) * pull;
    let nz = z + dlz * disp + (cz - z) * pull;
    // Cap total travel from the factory shape so panels never fold through themselves.
    const ox = nx - orig[i], oy = ny - orig[i + 1], oz = nz - orig[i + 2];
    const olen = Math.sqrt(ox * ox + oy * oy + oz * oz);
    if (olen > 0.62) {
      const s = 0.62 / olen;
      nx = orig[i] + ox * s; ny = orig[i + 1] + oy * s; nz = orig[i + 2] + oz * s;
    }
    base[i] = nx; base[i + 1] = ny; base[i + 2] = nz;
    arr[i] = nx; arr[i + 1] = ny; arr[i + 2] = nz;
    changed = true;
  }
  if (changed) {
    const g = mesh.geometry;
    g.attributes.position.needsUpdate = true;
    g.computeVertexNormals();
    g.computeBoundingSphere();
    if (g.computeBoundingBox) g.computeBoundingBox();
  }
  return changed;
}

/* ================================ CarSession ============================== */

export class CarSession {
  constructor(spec, scene, world, effects, audio, hooks = {}) {
    this.spec = spec;
    this.scene = scene;
    this.world = world;
    this.effects = effects;
    this.audio = audio;
    this.hooks = hooks;
    this.d = spec.dims;
    this.p = spec.perf;

    this.rig = new THREE.Group();
    this.rig.name = 'car-rig';
    this.rig.rotation.order = 'YXZ';
    scene.add(this.rig);

    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.yaw = 0; this.yawRate = 0;
    this.steer = 0; this.steerInput = 0;
    this.throttle = 0; this.brake = 0; this.handbrake = false;
    this.vLong = 0; this.vLat = 0;
    this.pitch = 0; this.roll = 0; this.pitchVel = 0; this.rollVel = 0;
    this.grounded = true; this.airTime = 0; this.airVy = 0; this.slopeVy = 0;
    this.prevSupportY = 0; this.supportY = 0;
    this.terrainPitch = 0; this.terrainRoll = 0;
    this.accelLong = 0; this.accelLat = 0;
    this.shake = 0;
    this.acc = 0; this.time = 0;
    this.impactCooldown = 0;
    this.skidLevel = 0; this.smokeAcc = 0;
    this.wheelGH = [0, 0, 0, 0];
    this.wheelDroop = [0, 0, 0, 0];
    this.wheelAngle = [0, 0, 0, 0];
    this.wheelSpinVel = [0, 0, 0, 0];
    this.skidActive = [false, false, false, false];
    this.wheelDamage = { FL: 0, FR: 0, RL: 0, RR: 0 };
    this.wheelBroken = { FL: false, FR: false, RL: false, RR: false };
    this.lampDamage = { headL: 0, headR: 0, tailL: 0, tailR: 0 };
    this.debris = [];
    this.glassBrokenCount = 0;
    this.lastCrush = 0;
    this.debrisCount = 0;
    this.engineFactor = 1;
    this.lastAir = 0;
    this._lastGlassSfx = -1;
    this._groundFn = (x, z) => this.world.groundHeight(x, z);
    this.model = null;
    this.wheels = [];
    this.buildModel();
    this.placeAt(GRID.x, GRID.z, GRID.yaw);
  }

  /* ----------------------------- lifecycle -------------------------------- */

  buildModel() {
    this.removeCurrentModel();
    const model = new CarModel(this.spec);
    this.model = model;
    this.rig.add(model.root);
    model.root.updateMatrixWorld(true);
    this.wheels = WHEEL_KEYS.map((k) => {
      const w = model.wheelsByKey[k];
      w.baseY = w.root.position.y;
      w.rootBaseY = w.root.position.y;
      return w;
    });
    this.wheelDamage = { FL: 0, FR: 0, RL: 0, RR: 0 };
    this.wheelBroken = { FL: false, FR: false, RL: false, RR: false };
    this.lampDamage = { headL: 0, headR: 0, tailL: 0, tailR: 0 };
    this.wheelDroop = [0, 0, 0, 0];
    this.wheelAngle = [0, 0, 0, 0];
    this.wheelSpinVel = [0, 0, 0, 0];
    this.glassBrokenCount = 0;
    this.lastCrush = 0;
    this.engineFactor = 1;
    model.roof.crush = 0; model.roof.roll = 0; model.roof.pitch = 0;
    this.applyRoof();
  }

  removeCurrentModel() {
    const roots = [];
    if (this.model && this.model.root) roots.push(this.model.root);
    for (const b of this.debris) roots.push(b.group);
    const geos = new Set();
    const mats = new Set();
    for (const r of roots) {
      if (r.parent) r.parent.remove(r);
      r.traverse((o) => {
        if (o.isMesh) {
          if (o.geometry) geos.add(o.geometry);
          const list = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of list) if (m) mats.add(m);
        }
      });
    }
    for (const g of geos) g.dispose();
    for (const m of mats) m.dispose();
    this.debris.length = 0;
    this.model = null;
    this.wheels = [];
  }

  placeAt(x, z, yaw) {
    const m = this.model;
    const H0 = m ? m.H0 : this.d.wheelR + 0.2;
    this.pos.set(x, this.world.groundHeight(x, z) + H0, z);
    this.yaw = yaw; this.yawRate = 0;
    this.vel.set(0, 0, 0);
    this.vLong = 0; this.vLat = 0;
    this.steer = 0; this.steerInput = 0;
    this.throttle = 0; this.brake = 0; this.handbrake = false;
    this.pitch = 0; this.roll = 0; this.pitchVel = 0; this.rollVel = 0;
    this.grounded = true; this.airTime = 0; this.airVy = 0; this.slopeVy = 0;
    this.prevSupportY = this.pos.y; this.supportY = this.pos.y;
    this.terrainPitch = 0; this.terrainRoll = 0;
    this.accelLong = 0; this.accelLat = 0;
    this.acc = 0; this.shake = 0; this.impactCooldown = 0;
    this.skidLevel = 0; this.smokeAcc = 0;
    this.wheelSpinVel = [0, 0, 0, 0];
    this.wheelAngle = [0, 0, 0, 0];
    this.wheelDroop = [0, 0, 0, 0];
    this.skidActive = [false, false, false, false];
    if (this.effects && this.effects.skids) {
      for (const k of WHEEL_KEYS) this.effects.skids.resetWheel(k);
    }
    // prime ground heights so the first visual frame is already settled
    if (m) {
      const cy = Math.cos(yaw), sy = Math.sin(yaw);
      for (let i = 0; i < 4; i++) {
        const w = this.wheels[i];
        if (!w) continue;
        const wx = this.pos.x + w.x * cy + w.z * sy;
        const wz = this.pos.z - w.x * sy + w.z * cy;
        this.wheelGH[i] = this.world.groundHeight(wx, wz);
      }
    }
    this.applyRig();
    this.rig.updateMatrixWorld(true);
  }

  resetToGrid() {
    this.placeAt(GRID.x, GRID.z, GRID.yaw);
    this.notify('BACK ON THE GRID', `${this.spec.full} staged at the start line`, 'default');
  }

  repair() {
    const x = this.pos.x, z = this.pos.z, yaw = this.yaw;
    // Keep the car on the pad if it somehow got knocked outside the fences.
    const px = clamp(x, -57, 41), pz = clamp(z, -117, 65);
    this.removeCurrentModel();
    this.buildModel();
    this.placeAt(px, pz, yaw);
    this.notify('FACTORY RESTORED', `${this.spec.full} · panels, glass & wheels renewed`, 'good');
  }

  dispose() {
    this.removeCurrentModel();
    if (this.rig.parent) this.rig.parent.remove(this.rig);
  }

  notify(title, detail, kind = 'default') {
    this.hooks.notify?.(title, detail, kind);
  }

  /* ------------------------------- getters -------------------------------- */

  get speedKmh() {
    return Math.hypot(this.vel.x, this.vel.z) * 3.6;
  }

  get gear() {
    if (this.vLong < -0.45) return 'R';
    if (Math.abs(this.vLong) < 0.12 && this.throttle < 0.05) return 'N';
    return 'D';
  }

  get integrity() {
    const m = this.model;
    if (!m) return 0;
    const weights = {
      core: 1.15, pillars: 1.3, roof: 1.2, nose: 0.85, tail: 0.75,
      hood: 0.8, trunk: 0.65, bumperF: 0.65, bumperR: 0.6,
    };
    let sum = 0, wsum = 0;
    for (const key in m.parts) {
      const rec = m.parts[key];
      if (rec.isHub) continue;
      let w = weights[key];
      if (w === undefined) {
        if (key.startsWith('door')) w = 0.8;
        else if (key.startsWith('fender') || key.startsWith('quarter')) w = 0.65;
        else w = 0.6;
      }
      let dmg;
      if (rec.detached) dmg = 1;
      else {
        const limit = rec.detachable ? detachLimit(key) : 2.0;
        dmg = clamp(rec.damage / limit, 0, 1);
        if (rec.detachable) dmg *= 0.85;
      }
      sum += dmg * w; wsum += w;
    }
    const body = wsum > 0 ? sum / wsum : 0;
    const glass = m.glassPanes.length ? this.glassBrokenCount / m.glassPanes.length : 0;
    const roof = m.roof.crush * 0.05;
    return clamp(1 - (body * 0.88 + glass * 0.09 + roof), 0, 1);
  }

  /* ------------------------------ main update ----------------------------- */

  update(dt, input = {}) {
    if (!this.model) return;
    this.time += dt;

    // Driver controls (smoothed for keyboard / touch digital pedals)
    this.throttle = damp(this.throttle, clamp(input.throttle || 0, 0, 1), 11, dt);
    this.brake = damp(this.brake, clamp(input.brake || 0, 0, 1), 14, dt);
    if (this.throttle < 0.012) this.throttle = 0;
    if (this.brake < 0.012) this.brake = 0;
    this.steerInput = clamp(input.steer || 0, -1, 1);
    this.handbrake = !!input.handbrake;

    this.impactCooldown = Math.max(0, this.impactCooldown - dt);
    this.shake = Math.max(0, this.shake - dt * (2.1 + this.shake * 3.2));
    this.airVy = this.vel.y;

    this.acc += Math.min(dt, 0.1);
    let steps = 0;
    while (this.acc >= PHYS_H && steps < 8) {
      this.stepPhysics(PHYS_H);
      this.acc -= PHYS_H;
      steps++;
    }
    if (steps >= 8) this.acc = 0;

    this.applyRig();
    this.rig.updateMatrixWorld(true);
    this.updateWheelsVisual(dt);
    this.updateDebris(dt);
    this.updateLamps();
    this.updateSkids(dt);
    this.updateEngineState();
  }

  updateEngineState() {
    const core = this.model?.parts.core;
    const dmg = core ? core.damage : 0;
    this.engineFactor = 1 - 0.3 * clamp((dmg - 0.45) / 1.4, 0, 1);
  }

  /* ------------------------------- physics -------------------------------- */

  stepPhysics(dt) {
    const p = this.p, d = this.d, m = this.model;
    const grounded = this.grounded;
    const prevVLong = this.vLong;

    // ---- steering angle (speed sensitive) ----
    const speedAbs = Math.abs(this.vLong);
    let steerLimit = p.steerMax * (0.35 + 0.65 / (1 + Math.pow(speedAbs / 15, 1.35)));
    if (!grounded) steerLimit *= 0.55;
    const targetSteer = this.steerInput * steerLimit;
    this.steer = damp(this.steer, targetSteer, p.steerRate * (Math.abs(this.steerInput) > 0.05 ? 1 : 2.1), dt);

    // ---- longitudinal drivetrain ----
    let nv = this.vLong;
    const eng = this.engineFactor;
    if (grounded) {
      if (this.throttle > 0.001) {
        if (nv < -0.5) nv += this.throttle * (p.brakeForce / p.mass) * dt;
        else if (nv < p.vmax) nv += this.throttle * p.a0 * eng * (1.03 - 0.95 * clamp(nv / p.vmax, 0, 1)) * dt;
      }
      if (this.brake > 0.001) {
        // Brake pedal doubles as reverse once the car has almost stopped
        if (nv < 0.5 && nv > -p.reverseMax) {
          nv -= this.brake * p.a0 * 0.5 * eng * (1.02 - 0.94 * clamp(-nv / p.reverseMax, 0, 1)) * dt;
        }
      }
      let decel = 0;
      if (this.brake > 0.001 && nv > 0.5) decel += this.brake * p.brakeForce / p.mass;
      if (this.throttle > 0.001 && nv < -0.5) decel += this.throttle * p.brakeForce / p.mass;
      if (this.handbrake) decel += p.brakeForce * 0.52 / p.mass;
      decel += 0.00024 * nv * nv + (this.throttle < 0.02 ? 0.36 : 0.03);
      const dv = Math.min(Math.abs(nv), decel * dt);
      nv -= Math.sign(nv) * dv;
    } else {
      nv -= Math.sign(nv) * Math.min(Math.abs(nv), 0.00014 * nv * nv * dt);
    }
    this.vLong = nv;

    // ---- yaw / lateral grip (bicycle model capped by tyre grip) ----
    const maxLat = p.grip * 9.4 * (this.handbrake ? 0.68 : 1);
    let desiredYaw = 0;
    if (grounded) {
      desiredYaw = this.vLong * Math.tan(this.steer) / d.wb;
      const sa = Math.abs(this.vLong);
      if (sa > 2.4) {
        const cap = maxLat / sa;
        desiredYaw = clamp(desiredYaw, -cap, cap);
      }
      if (this.handbrake && sa > 4) desiredYaw *= 1.5;
    }
    const yawResp = grounded ? (this.handbrake ? 3.4 : 6.6) : 0.4;
    this.yawRate = damp(this.yawRate, desiredYaw, yawResp, dt);
    this.yaw += this.yawRate * dt;

    // ---- heading basis ----
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    const fx = -sy, fz = -cy;
    const rx = cy, rz = -sy;

    // ---- lateral slip in the new heading frame ----
    let vLat = this.vel.x * rx + this.vel.z * rz;
    if (grounded) {
      const latGrip = p.grip * (this.handbrake ? 0.26 : 1.0);
      let loss = latGrip * 9.3 * dt;
      if (this.throttle > 0.72 && this.vLong > 0.5 && this.vLong < 11) loss *= 0.84; // power oversteer hint
      if (Math.abs(vLat) <= loss) vLat = 0;
      else vLat -= Math.sign(vLat) * loss;
    } else {
      vLat *= Math.exp(-0.22 * dt);
    }
    this.vLat = vLat;
    this.vel.x = fx * this.vLong + rx * vLat;
    this.vel.z = fz * this.vLong + rz * vLat;

    // ---- integrate horizontal position, then resolve static world ----
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    this.resolveCollisions();

    // recompute local components after any collision impulses
    const sy2 = Math.sin(this.yaw), cy2 = Math.cos(this.yaw);
    const fx2 = -sy2, fz2 = -cy2, rx2 = cy2, rz2 = -sy2;
    this.vLong = this.vel.x * fx2 + this.vel.z * fz2;
    this.vLat = this.vel.x * rx2 + this.vel.z * rz2;

    this.accelLong = damp(this.accelLong, clamp((this.vLong - prevVLong) / dt, -24, 18), 10, dt);
    this.accelLat = damp(this.accelLat, -this.vLong * this.yawRate, 10, dt);

    // ---- vertical: follow terrain, launch off crests, land ----
    this.updateVertical(dt);
    this.updateSuspension(dt);
  }

  resolveCollisions() {
    const m = this.model, d = this.d;
    if (!m) return;
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    const fx = -sy, fz = -cy;
    const halfW = d.W * 0.5;
    const baseR = halfW * 0.93;
    const k2 = (d.L * d.L + d.W * d.W) / 12;
    const bottom = this.pos.y - m.H0 + 0.16;

    for (let s = 0; s < SAMPLE_D.length; s++) {
      const off = SAMPLE_D[s];
      const rad = baseR * (s === 1 ? 1.02 : 0.94);
      for (const c of this.world.colliders) {
        if (c.active && !c.active(this)) continue;
        if (c.type === 'box' && bottom > c.maxY) continue;
        if (c.type === 'pole' && bottom - 0.16 > c.h) continue;

        let sx = this.pos.x + fx * off, sz = this.pos.z + fz * off;
        let nx = 0, nz = 0, pen = 0, hit = false;
        if (c.type === 'box') {
          const cx = clamp(sx, c.minX, c.maxX), cz = clamp(sz, c.minZ, c.maxZ);
          const dx = sx - cx, dz = sz - cz;
          const d2 = dx * dx + dz * dz;
          if (d2 >= rad * rad) continue;
          if (d2 > 1e-9) {
            const dist = Math.sqrt(d2);
            nx = dx / dist; nz = dz / dist; pen = rad - dist;
          } else {
            const dl = sx - c.minX, dr = c.maxX - sx, db = sz - c.minZ, df = c.maxZ - sz;
            const mn = Math.min(dl, dr, db, df);
            if (mn === dl) { nx = -1; nz = 0; pen = dl + rad; }
            else if (mn === dr) { nx = 1; nz = 0; pen = dr + rad; }
            else if (mn === db) { nx = 0; nz = -1; pen = db + rad; }
            else { nx = 0; nz = 1; pen = df + rad; }
          }
          hit = true;
        } else if (c.type === 'pole') {
          const dx = sx - c.x, dz = sz - c.z;
          const rr = rad + c.r;
          const d2 = dx * dx + dz * dz;
          if (d2 >= rr * rr) continue;
          const dist = Math.sqrt(d2) || 1e-4;
          nx = dx / dist; nz = dz / dist; pen = rr - dist;
          hit = true;
        }
        if (!hit) continue;

        // positional correction
        this.pos.x += nx * pen; this.pos.z += nz * pen;
        sx = this.pos.x + fx * off; sz = this.pos.z + fz * off;

        // contact point on the car's perimeter circle
        const cxw = sx - nx * rad, czw = sz - nz * rad;
        _rc.set(cxw - this.pos.x, 0, czw - this.pos.z);
        const vcx = this.vel.x + this.yawRate * _rc.z;
        const vcz = this.vel.z - this.yawRate * _rc.x;
        const vn = vcx * nx + vcz * nz;
        if (vn < 0) {
          const e = c.type === 'pole' ? 0.24 : (c.hard ? 0.14 : 0.1);
          const dv = -(1 + e) * vn;
          this.vel.x += dv * nx;
          this.vel.z += dv * nz;
          this.yawRate += ((_rc.z * nx - _rc.x * nz) * dv * 0.9) / k2;
          const speedIn = -vn;
          if (speedIn > 1.0) {
            _v.set(cxw, this.pos.y - m.H0 + 0.5, czw);
            _nrm.set(nx, 0, nz);
            this.onImpact(_v, _nrm, speedIn, c.label || 'BARRIER', s);
          }
        }
      }
    }
  }

  updateVertical(dt) {
    const m = this.model;
    if (!m) return;
    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw);
    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i];
      if (!w) continue;
      const wx = this.pos.x + w.x * cy + w.z * sy;
      const wz = this.pos.z - w.x * sy + w.z * cy;
      this.wheelGH[i] = this.world.groundHeight(wx, wz);
    }
    const gh = this.wheelGH;
    const ghF = (gh[0] + gh[1]) * 0.5;
    const ghR = (gh[2] + gh[3]) * 0.5;
    const ghL = (gh[0] + gh[2]) * 0.5;
    const ghRt = (gh[1] + gh[3]) * 0.5;
    this.supportY = (ghF + ghR) * 0.5 + m.H0;
    this.terrainPitch = Math.atan2(ghF - ghR, this.d.wb);
    this.terrainRoll = Math.atan2(ghRt - ghL, 2 * m.trackHalf);

    const supportY = this.supportY;
    const dSupp = supportY - this.prevSupportY;

    if (this.grounded) {
      if (dSupp < -0.2 && Math.abs(this.vLong) > 1.2) {
        // Ground fell away faster than the wheels can follow → launch
        this.grounded = false;
        this.airTime = 0;
        this.vel.y = clamp(this.slopeVy, -1.5, 16);
      } else {
        const rawSlope = dSupp / dt;
        this.slopeVy = damp(this.slopeVy, clamp(rawSlope, -9, 17), 18, dt);
        this.pos.y = supportY;
        this.vel.y = this.slopeVy;
      }
    }
    if (!this.grounded) {
      this.airTime += dt;
      this.vel.y -= GRAV * dt;
      this.pos.y += this.vel.y * dt;
      if (this.pos.y <= supportY + 0.004) {
        const impact = -this.vel.y;
        this.pos.y = supportY;
        this.vel.y = 0;
        this.grounded = true;
        this.slopeVy = 0;
        const landedAir = this.airTime;
        this.airTime = 0;
        if (landedAir > 0.06 && impact > 2.0) this.onLanding(impact, landedAir);
      }
    }
    this.prevSupportY = supportY;
  }

  updateSuspension(dt) {
    let pT, rT;
    if (this.grounded) {
      pT = this.terrainPitch + clamp(this.accelLong * 0.0075, -0.085, 0.075);
      rT = this.terrainRoll + clamp(this.accelLat * 0.0085, -0.1, 0.1);
    } else {
      pT = clamp(this.vel.y * 0.016, -0.22, 0.22);
      rT = this.roll * 0.35;
    }
    this.pitchVel += ((pT - this.pitch) * 62 - this.pitchVel * 9.4) * dt;
    this.pitch += this.pitchVel * dt;
    this.rollVel += ((rT - this.roll) * 78 - this.rollVel * 10.2) * dt;
    this.roll += this.rollVel * dt;
    this.pitch = clamp(this.pitch, -0.42, 0.42);
    this.roll = clamp(this.roll, -0.36, 0.36);
  }

  applyRig() {
    this.rig.position.copy(this.pos);
    this.rig.rotation.set(this.pitch, this.yaw, this.roll, 'YXZ');
  }

  /* ------------------------------ crash damage ---------------------------- */

  onImpact(point, normal, speed, label, sampleIndex = 1) {
    if (!this.model) return;
    if (this.impactCooldown > 0) return;
    this.impactCooldown = 0.085;
    this.applyRig();
    this.rig.updateMatrixWorld(true);

    const m = this.model, d = this.d;
    _p.copy(point); _nrm.copy(normal);
    const speedKmh = speed * 3.6;
    const power = clamp(speed / 9.5, 0.15, 2.7);
    this.shake = Math.min(1.6, this.shake + 0.1 + speed * 0.05);

    // ---- FX & audio ----
    this.world.flashLight?.(_p, 0xffc98a, 26 + power * 46);
    this.audio?.impact(clamp(0.34 + power * 0.75, 0.3, 2.2), 'metal');
    _dir.copy(_nrm).multiplyScalar(0.7); _dir.y += 0.55; _dir.normalize();
    this.effects.sparks.burst(_p, _dir, Math.round(5 + power * 9), power, {
      speed: 4.5 + power * 2.5, gravity: 15,
      size: 0.9 + Math.min(0.6, power * 0.25),
      life: 0.45 + Math.min(0.3, power * 0.1), spread: 0.8, up: 0.55,
    });
    _sv.copy(this.vel).multiplyScalar(0.22);
    this.effects.smoke.puff(_p, _sv, Math.round(2 + power * 2), {
      size: 0.45 + power * 0.35, alpha: 0.26, tone: 0.62, rise: 0.9,
      spread: 1.0, life: 1.2, grow: 2.8, drag: 1.2,
    });

    const baseDmg = clamp((speed - 0.6) / 18, 0.02, 0.62);

    // ---- glass shock before panels fly ----
    this.applyGlassShock(_p, _nrm, speed, power);

    // ---- metal crumple across every deformable mesh in reach ----
    const partHits = new Map();
    for (const df of m.deformables) {
      const owner = m.parts[df.partName];
      if (owner && owner.detached) continue;
      const factor = df.isPillar ? 0.75 : 1;
      if (deformMesh(df, _p, _nrm, power, factor)) {
        _c.set(
          (df.min.x + df.max.x) * 0.5,
          (df.min.y + df.max.y) * 0.5,
          (df.min.z + df.max.z) * 0.5
        ).applyMatrix4(df.mesh.matrixWorld);
        const dist = _c.distanceTo(_p);
        const w = clamp(1.18 - dist / 1.9, 0.14, 1);
        if (w > (partHits.get(df.partName) || 0)) partHits.set(df.partName, w);
      }
    }

    // ---- panel damage accumulation & detachment ----
    for (const [name, w] of partHits) {
      const rec = m.parts[name];
      if (!rec || rec.detached) continue;
      rec.damage = Math.min(2.6, rec.damage + baseDmg * (0.35 + 0.65 * w) * partMultiplier(name));
      if (rec.detachable && rec.damage >= detachLimit(name)) {
        this.detachPart(name, _p, _nrm, speed);
      }
    }

    // ---- rectangular lamp breakage ----
    for (const key of ['headL', 'headR', 'tailL', 'tailR']) {
      const lamp = m.lamps[key];
      if (!lamp || m.brokenLamps[key]) continue;
      lamp.getWorldPosition(_c);
      const dist = _c.distanceTo(_p);
      if (dist < 0.95) {
        this.lampDamage[key] += baseDmg * (1.2 - dist) * 1.8 + (speed > 9 ? 0.2 : 0);
        if (this.lampDamage[key] > 0.55) {
          m.brokenLamps[key] = true;
          lamp.visible = false;
          _dir.set(_nrm.x, 0.5, _nrm.z).normalize();
          this.effects.sparks.burst(_c, _dir, 6, 0.8, { speed: 3.2, size: 0.7, life: 0.35 });
          this.effects.smoke.puff(_c, _sv.set(0, 0.4, 0), 2, { size: 0.35, alpha: 0.2, tone: 0.75, life: 0.8 });
        }
      }
    }

    // ---- wheels, hubs & suspension ----
    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i];
      if (!w) continue;
      w.root.getWorldPosition(_c);
      const dx = _c.x - _p.x, dz = _c.z - _p.z, dy = _c.y - _p.y;
      const dist = Math.sqrt(dx * dx + dz * dz + dy * dy * 0.35);
      if (dist < 0.92) {
        this.damageWheel(i, baseDmg * 1.05 * (1.12 - dist / 0.92), speed, _nrm);
      }
    }

    // ---- roof / pillar crush from upper-body or catastrophic frontal hits ----
    const beltWorldY = this.pos.y - m.H0 + d.beltY + 0.14;
    const upper = clamp((_p.y - beltWorldY) / 0.55, 0, 1);
    const frontalHeavy = speed > 14 && (partHits.has('core') || partHits.has('hood') || partHits.has('roof') || partHits.has('pillars'));
    if (upper > 0.04 || frontalHeavy) {
      const r = m.roof;
      const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
      _rc.copy(_p).sub(this.pos);
      const latC = _rc.x * cy - _rc.z * sy;
      const lonC = -_rc.x * sy - _rc.z * cy;
      const amt = frontalHeavy ? clamp((speed - 14) / 30, 0, 0.26) * (partHits.has('hood') ? 1 : 0.55) : 0.2 * power * upper;
      r.crush = clamp(r.crush + amt, 0, 1);
      r.roll = clamp(r.roll + latC * 0.05 * power * (upper + (frontalHeavy ? 0.15 : 0)), -0.22, 0.22);
      r.pitch = clamp(r.pitch + lonC * 0.02 * power * (upper + (frontalHeavy ? 0.1 : 0)), -0.14, 0.14);
      this.applyRoof();
      const pr = m.parts.pillars;
      if (pr) pr.damage = Math.min(2.4, pr.damage + baseDmg * 0.7 * (0.4 + upper));
      const rr = m.parts.roof;
      if (rr) rr.damage = Math.min(2.4, rr.damage + baseDmg * 0.45 * (0.4 + upper));
    }

    // ---- event readout ----
    let title, kind;
    if (speedKmh >= 85) { title = 'CATACLYSMIC IMPACT'; kind = 'danger'; }
    else if (speedKmh >= 52) { title = 'SEVERE COLLISION'; kind = 'danger'; }
    else if (speedKmh >= 26) { title = 'HEAVY IMPACT'; kind = 'danger'; }
    else if (speedKmh >= 10) { title = 'PANEL CRUMPLE'; kind = 'default'; }
    else { title = 'MINOR CONTACT'; kind = 'default'; }
    this.notify(title, `${Math.round(speedKmh)} KM/H · ${label}`, kind);
  }

  applyGlassShock(point, normal, speed, power) {
    const m = this.model;
    if (!m) return;
    for (const pane of m.glassPanes) {
      if (pane.broken) continue;
      _c.copy(pane.centerLocal);
      pane.mesh.localToWorld(_c);
      const dist = _c.distanceTo(point);
      const prox = clamp(1.12 - dist / 2.1, 0, 1);
      const shock = speed * (0.35 + 0.75 * prox);
      if (shock > pane.threshold) {
        this.breakPane(pane, this.vel, Math.round(14 + Math.min(14, power * 7)));
      }
    }
  }

  breakPane(pane, baseVel, count = 20) {
    if (!pane || pane.broken) return;
    pane.broken = true;
    pane.mesh.visible = false;
    pane.mesh.updateWorldMatrix(true, false);
    const center = new THREE.Vector3();
    pane.mesh.localToWorld(center.copy(pane.centerLocal));
    const quat = pane.mesh.getWorldQuaternion(new THREE.Quaternion());
    this.effects.glass.shatterPane(center, quat, pane.width, pane.height, baseVel, count);
    if (this.time - this._lastGlassSfx > 0.12) {
      this._lastGlassSfx = this.time;
      this.audio?.glass?.();
    }
    this.glassBrokenCount++;
  }

  damageWheel(i, amount, speed, normal) {
    const w = this.wheels[i];
    if (!w || amount <= 0) return;
    const key = w.key;
    this.wheelDamage[key] = clamp(this.wheelDamage[key] + amount, 0, 1.3);
    const rec = this.model.parts[w.hubPart];
    if (rec && !rec.detached && this.wheelDamage[key] >= 0.4) {
      w.hub.getWorldPosition(_c);
      _dir.copy(normal); _dir.y = 0.35; _dir.normalize();
      this.detachPart(w.hubPart, _c, _dir, speed);
    }
    if (!this.wheelBroken[key] && this.wheelDamage[key] >= 0.78) {
      this.wheelBroken[key] = true;
      w.root.getWorldPosition(_c);
      _dir.set(-w.side, 0.6, 0).normalize();
      this.effects.sparks.burst(_c, _dir, 10, 1.1, { speed: 4.5, size: 0.8, life: 0.5 });
      this.shake = Math.min(1.6, this.shake + 0.25);
      this.notify('WHEEL BROKEN', `${key} steel rim & suspension buckled`, 'danger');
    }
  }

  detachPart(name, point, normal, speed) {
    const m = this.model;
    if (!m) return;
    const rec = m.parts[name];
    if (!rec || rec.detached) return;
    rec.detached = true;
    if (!m.detachedList.includes(rec)) m.detachedList.push(rec);

    const grp = rec.group;
    this.rig.updateMatrixWorld(true);
    grp.getWorldPosition(_c);
    _rc.copy(_c).sub(this.pos);
    const vx = this.vel.x + this.yawRate * _rc.z;
    const vz = this.vel.z - this.yawRate * _rc.x;
    const kick = (rec.isHub ? 0.7 : 1.3) + Math.min(2.4, speed * 0.1 + rand(0, 0.6));
    const pop = rec.isHub ? rand(0.8, 1.8) : 0.8 + Math.min(2.4, speed * 0.12) + rand(0, 0.5);
    const vel = new THREE.Vector3(
      (rec.isHub ? 1 : 0.72) * vx + normal.x * kick + rand(-0.45, 0.45),
      Math.max(0.5, this.vel.y * 0.5) + pop,
      (rec.isHub ? 1 : 0.72) * vz + normal.z * kick + rand(-0.45, 0.45)
    );
    if (rec.isHub) vel.multiplyScalar(1.05);
    const spin = (rec.isHub ? 9 : 2.2) + speed * 0.25;
    const angVel = new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).multiplyScalar(spin);
    angVel.x += normal.z * spin * 0.8;
    angVel.z -= normal.x * spin * 0.8;

    // any remaining glass in a flying door goes with it
    if (name.startsWith('door')) {
      for (const pane of m.glassPanes) {
        if (!pane.broken && pane.door === name) this.breakPane(pane, vel, 10);
      }
    }

    this.scene.attach(grp);

    this.debris.push({
      group: grp, name, rec, vel, angVel,
      xzR: rec.isHub ? 0.2 : Math.min(0.9, rec.radius * 0.55),
      restH: rec.isHub ? 0.05 : 0.12,
      bounce: rec.bounce,
      hub: !!rec.isHub,
      settled: false, still: 0, grounded: false, sound: false,
      lastThud: 0,
    });
    this.debrisCount++;

    _dir.copy(normal).multiplyScalar(0.8); _dir.y = 0.45; _dir.normalize();
    this.effects.sparks.burst(_c, _dir, rec.isHub ? 4 : 12, 1.1, { speed: 4.2, size: 0.85, life: 0.5, up: 0.6 });
    this.effects.smoke.puff(_c, _sv.copy(vel).multiplyScalar(0.25), rec.isHub ? 2 : 5, {
      size: 0.62, alpha: 0.3, tone: 0.58, life: 1.4, grow: 2.6, rise: 0.8,
    });

    if (rec.isHub) {
      this.audio?.hubcap?.();
      this.notify('HUBCAP LOST', `${partLabel(name)} · steel wheel exposed`, 'default');
    } else {
      this.audio?.impact(0.7, 'metal');
      this.notify(`${partLabel(name)} SHEARED`, `${Math.round(speed * 3.6)} KM/H IMPACT`, 'danger');
    }
  }

  applyRoof() {
    const m = this.model;
    if (!m) return;
    const r = m.roof;
    const c = m.roofCenter;
    _e.set(r.pitch, 0, r.roll);
    _q.setFromEuler(_e);
    _v.copy(c).applyQuaternion(_q);
    const rg = m.parts.roof.group;
    rg.position.set(c.x - _v.x, c.y - _v.y - r.crush * 0.2, c.z - _v.z);
    rg.quaternion.copy(_q);
    const lower = r.crush * 0.2;
    for (const p of m.pillars) {
      _v.copy(p.restTop).sub(c).applyQuaternion(_q).add(c);
      _v.y -= lower;
      _v2.copy(_v).sub(p.base);
      const len = _v2.length();
      if (len > 0.12) {
        p.mesh.position.copy(p.base);
        p.mesh.quaternion.setFromUnitVectors(UP, _v2.normalize());
        p.mesh.scale.set(1, len, 1);
      }
    }
  }

  onLanding(impact, airTime) {
    if (!this.model) return;
    const m = this.model;
    const speedKmh = impact * 3.6;
    const power = clamp(impact / 10, 0.2, 1.6);
    this.shake = Math.min(1.5, this.shake + 0.12 + impact * 0.055);
    this.pitchVel -= Math.min(2.4, impact * 0.16);
    this.audio?.impact(clamp(0.3 + power * 0.8, 0.25, 1.8), 'metal');
    this.applyRig();
    this.rig.updateMatrixWorld(true);

    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw);
    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i];
      if (!w) continue;
      const wx = this.pos.x + w.x * cy + w.z * sy;
      const wz = this.pos.z - w.x * sy + w.z * cy;
      const gh = this.world.groundHeight(wx, wz);
      _c.set(wx, gh + 0.08, wz);
      this.effects.smoke.puff(_c, _sv.set(-this.vel.x * 0.12, 0.35, -this.vel.z * 0.12), impact > 5 ? 2 : 1, {
        size: 0.42 + power * 0.4, alpha: 0.24, tone: 0.7, rise: 0.5, spread: 0.8, life: 0.9, grow: 2.3, drag: 1.4,
      });
      if (impact > 5) {
        _dir.set(w.side * 0.4, 0.35, w.z < 0 ? -0.5 : 0.5).normalize();
        this.effects.sparks.burst(_c, _dir, Math.round(2 + power * 2), 0.8, { speed: 2.6, size: 0.7, life: 0.38, up: 0.3 });
      }
      if (impact > 4.5) this.wheelDamage[w.key] = clamp(this.wheelDamage[w.key] + power * 0.08, 0, 1.3);
    }
    if (impact > 10) {
      _p.set(this.pos.x, this.pos.y - m.H0 + 0.4, this.pos.z);
      _nrm.set(0, 1, 0);
      this.applyGlassShock(_p, _nrm, impact * 0.62, power);
    }
    if (impact > 5) {
      _p.set(this.pos.x, this.pos.y - m.H0 + 0.12, this.pos.z);
      this.effects.smoke.puff(_p, _sv.set(0, 0.2, 0), 3, {
        size: 0.6 + power * 0.5, alpha: 0.2, tone: 0.68, rise: 0.45, spread: 1.6, life: 1.1, grow: 3.0, drag: 1.6,
      });
    }
    if (impact > 6.5) {
      const title = impact > 13 ? 'BRUTAL LANDING' : impact > 9.5 ? 'HEAVY LANDING' : 'HARD LANDING';
      this.notify(title, `${Math.round(speedKmh)} KM/H DOWN · ${airTime.toFixed(1)} S AIRBORNE`, impact > 9.5 ? 'danger' : 'default');
    }
  }

  /* --------------------------- wheels, skids, debris ---------------------- */

  updateWheelsVisual(dt) {
    const m = this.model;
    if (!m) return;
    this.rig.updateMatrixWorld(true);
    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i];
      if (!w) continue;
      const broken = !!this.wheelBroken[w.key];

      // --- rolling ---
      let targetSpin;
      if (this.grounded) {
        targetSpin = this.vLong / w.R;
        if (this.handbrake && !w.front) targetSpin = 0;
        if (!w.front && this.throttle > 0.55 && this.vLong > -0.8 && this.vLong < 7) {
          targetSpin += this.throttle * (1 - clamp(this.vLong / 7, 0, 1)) * 17;
        }
      } else {
        targetSpin = this.wheelSpinVel[i];
      }
      this.wheelSpinVel[i] = damp(this.wheelSpinVel[i], targetSpin, this.grounded ? 22 : 1.8, dt);
      this.wheelAngle[i] -= this.wheelSpinVel[i] * dt;
      w.spin.rotation.x = this.wheelAngle[i];

      // --- steering & crash camber ---
      w.root.rotation.y = (w.front && !broken) ? this.steer : 0;
      if (broken) {
        w.root.rotation.z = -w.side * 0.2 + Math.sin(this.time * 27 + i * 2.1) * 0.022;
        w.root.rotation.x = Math.sin(this.time * 18 + i) * 0.03;
      } else {
        w.root.rotation.z = damp(w.root.rotation.z, 0, 9, dt);
        w.root.rotation.x = damp(w.root.rotation.x, 0, 9, dt);
      }

      // --- coil spring travel ---
      let targetDroop = -0.1;
      if (this.grounded) {
        _v.set(w.x, w.rootBaseY, w.z).applyMatrix4(this.rig.matrixWorld);
        const delta = (this.wheelGH[i] + w.R) - _v.y;
        targetDroop = clamp(delta, -0.1, 0.085);
      }
      this.wheelDroop[i] = damp(this.wheelDroop[i], targetDroop, 18, dt);
      w.root.position.y = w.baseY + this.wheelDroop[i];
    }
  }

  updateLamps() {
    const m = this.model;
    if (!m) return;
    const mt = m.mats;
    const braking = this.brake > 0.04 || this.handbrake;
    mt.tailL.emissiveIntensity = braking ? 3.4 : 0.55;
    mt.tailR.emissiveIntensity = braking ? 3.4 : 0.55;
    mt.chmsl.emissiveIntensity = braking ? 2.8 : 0.18;
    mt.reverse.emissiveIntensity = this.vLong < -0.4 ? 1.9 : 0.0;
    if (m.steerWheel) m.steerWheel.rotation.z = this.steer * 2.6;
  }

  updateSkids(dt) {
    const m = this.model;
    if (!m) return;
    const wheels = this.wheels;
    const speed = Math.hypot(this.vel.x, this.vel.z);
    const lat = Math.abs(this.vLat);
    const latSkid = clamp((lat - 1.5) / 5.0, 0, 1) * 0.9;
    const brakeSkid = (this.brake > 0.7 && this.vLong > 5) ? clamp((this.vLong - 5) / 16, 0.15, 0.8) : 0;
    const launchSkid = (this.throttle > 0.6 && this.vLong >= -0.5 && this.vLong < 6)
      ? (1 - clamp(this.vLong / 6, 0, 1)) * 0.55 * this.throttle : 0;
    const hbSkid = (this.handbrake && speed > 2.2) ? clamp(speed / 13, 0.3, 1) : 0;
    const overall = this.grounded ? Math.max(latSkid, brakeSkid, launchSkid, hbSkid) : 0;
    this.skidLevel = damp(this.skidLevel, overall, 9, dt);

    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw);
    const groundFn = this._groundFn;
    const halfW = this.d.tireW * 0.5;
    for (let i = 0; i < 4; i++) {
      const w = wheels[i];
      if (!w) { this.skidActive[i] = false; continue; }
      const wx = this.pos.x + w.x * cy + w.z * sy;
      const wz = this.pos.z - w.x * sy + w.z * cy;
      let s = 0;
      if (this.grounded) {
        if (w.front) s = Math.max(latSkid * 0.8, brakeSkid, hbSkid * 0.22);
        else s = Math.max(latSkid, brakeSkid * 0.85, launchSkid, hbSkid);
        if (w.key in this.wheelBroken && this.wheelBroken[w.key]) s = Math.max(s, 0.35 * clamp(speed / 8, 0, 1));
      }
      const active = s > 0.16;
      this.skidActive[i] = active;
      if (active) {
        this.world.groundNormal(wx, wz, _v2);
        this.effects.skids.add(w.key, wx, wz, _v2, halfW * 1.85, groundFn);
        this.smokeAcc += dt * s * (w.front ? 2.0 : 4.4);
      } else {
        this.effects.skids.updateWheel(w.key, wx, wz, UP, groundFn);
      }
    }

    if (this.smokeAcc >= 1) {
      const n = Math.min(3, Math.floor(this.smokeAcc));
      this.smokeAcc -= n;
      for (let k = 0; k < n; k++) {
        let wi = -1;
        for (const i of [2, 3, 0, 1]) if (this.skidActive[i]) { wi = i; break; }
        if (wi < 0) break;
        const w = wheels[wi];
        const wx = this.pos.x + w.x * cy + w.z * sy;
        const wz = this.pos.z - w.x * sy + w.z * cy;
        _v.set(wx, this.world.groundHeight(wx, wz) + 0.12, wz);
        _rc.set(-this.vel.x * 0.1, 0.5, -this.vel.z * 0.1);
        this.effects.smoke.puff(_v, _rc, 1, {
          size: 0.42 + this.skidLevel * 0.55,
          alpha: 0.17 + this.skidLevel * 0.2,
          tone: 0.84, rise: 0.75, spread: 0.55, grow: 2.4, life: 1.15, drag: 1.0,
        });
      }
    }
  }

  updateDebris(dt) {
    if (!this.debris.length) return;
    const colliders = this.world.colliders;
    for (const b of this.debris) {
      if (b.settled) continue;
      const g = b.group;

      b.vel.y -= GRAV * dt;
      const wlen = b.angVel.length();
      if (wlen > 0.01) {
        _axis.copy(b.angVel).multiplyScalar(1 / wlen);
        _dq.setFromAxisAngle(_axis, wlen * dt);
        g.quaternion.premultiply(_dq).normalize();
      }
      g.position.x += b.vel.x * dt;
      g.position.y += b.vel.y * dt;
      g.position.z += b.vel.z * dt;

      // static blockers (only always-active colliders for debris)
      for (const c of colliders) {
        if (c.active) continue;
        let nx = 0, nz = 0, pen = 0, hit = false;
        if (c.type === 'box') {
          if (g.position.y - b.restH > c.maxY) continue;
          const cx = clamp(g.position.x, c.minX, c.maxX), cz = clamp(g.position.z, c.minZ, c.maxZ);
          const dx = g.position.x - cx, dz = g.position.z - cz;
          const d2 = dx * dx + dz * dz;
          const rr = b.xzR;
          if (d2 >= rr * rr) continue;
          if (d2 > 1e-9) {
            const dist = Math.sqrt(d2);
            nx = dx / dist; nz = dz / dist; pen = rr - dist;
          } else {
            const dl = g.position.x - c.minX, dr = c.maxX - g.position.x;
            const db = g.position.z - c.minZ, df = c.maxZ - g.position.z;
            const mn = Math.min(dl, dr, db, df);
            if (mn === dl) { nx = -1; nz = 0; pen = dl + rr; }
            else if (mn === dr) { nx = 1; nz = 0; pen = dr + rr; }
            else if (mn === db) { nx = 0; nz = -1; pen = db + rr; }
            else { nx = 0; nz = 1; pen = df + rr; }
          }
          hit = true;
        } else if (c.type === 'pole') {
          if (g.position.y - b.restH > c.h) continue;
          const dx = g.position.x - c.x, dz = g.position.z - c.z;
          const rr = b.xzR + c.r;
          const d2 = dx * dx + dz * dz;
          if (d2 >= rr * rr) continue;
          const dist = Math.sqrt(d2) || 1e-4;
          nx = dx / dist; nz = dz / dist; pen = rr - dist;
          hit = true;
        }
        if (!hit) continue;
        g.position.x += nx * pen; g.position.z += nz * pen;
        const vn = b.vel.x * nx + b.vel.z * nz;
        if (vn < 0) {
          b.vel.x -= 1.35 * vn * nx;
          b.vel.z -= 1.35 * vn * nz;
          b.angVel.multiplyScalar(0.82);
        }
      }

      // ground impact / rolling to rest
      const gh = this.world.groundHeight(g.position.x, g.position.z);
      if (g.position.y < gh + b.restH) {
        g.position.y = gh + b.restH;
        if (b.vel.y < -1.4) {
          const hitSpeed = -b.vel.y;
          b.vel.y = hitSpeed * b.bounce;
          b.vel.x *= 0.72; b.vel.z *= 0.72;
          b.angVel.multiplyScalar(0.62);
          if (b.hub) {
            if (!b.sound) { b.sound = true; this.audio?.hubcap?.(); }
          } else if (this.time - b.lastThud > 0.18) {
            b.lastThud = this.time;
            this.audio?.impact(clamp(0.25 + hitSpeed * 0.05, 0.2, 0.9), 'metal');
            this.effects.smoke.puff(_v.set(g.position.x, gh + 0.1, g.position.z), null, 2, {
              size: 0.45, alpha: 0.22, tone: 0.66, life: 0.9, spread: 0.6, grow: 2.2,
            });
          }
        } else {
          b.vel.y = 0;
          b.grounded = true;
          const fr = Math.exp(-(b.hub ? 2.2 : 4.6) * dt);
          b.vel.x *= fr; b.vel.z *= fr;
          b.angVel.multiplyScalar(Math.exp(-(b.hub ? 2.0 : 4.2) * dt));
          if (b.vel.x * b.vel.x + b.vel.z * b.vel.z < 0.02 && b.angVel.lengthSq() < 0.25) {
            b.still += dt;
            if (b.still > 0.45) {
              b.settled = true;
              b.vel.set(0, 0, 0);
              b.angVel.set(0, 0, 0);
            }
          } else b.still = 0;
        }
      }
    }
  }
}
