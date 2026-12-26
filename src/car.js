import * as THREE from 'three';
import { CAR_SPECS, CAR_ORDER } from './carspecs.js';
import { buildCarModel, crackGlass } from './carmodel.js';
import { clamp, lerp, damp, TAU } from './utils.js';

/**
 * Soft-body vehicle: arcade planar vehicle dynamics, ramp launching, and
 * contact-driven panel crumpling / glass cracking / bumper & hubcap loss.
 */
export class Car {
  constructor(specId, opts = {}) {
    this.specId = CAR_SPECS[specId] ? specId : 'classic';
    this.spec = CAR_SPECS[this.specId];
    this.isAI = !!opts.isAI;
    this.index = opts.index ?? 0;
    this.name = opts.name ?? this.spec.name;
    this.model = buildCarModel(this.spec, { lowDetail: this.isAI, paint: opts.paint, seed: this.index });
    this.root = this.model.root;
    this.shape = this.model.shape;
    this.debrisRoot = opts.debrisRoot || null;
    this.onDebris = opts.onDebris || null;
    this.onImpact = opts.onImpact || null;
    this.onLand = opts.onLand || null;
    this.softness = this.isAI ? 1.08 : 1.0;
    this.halfW = this.spec.W * 0.47;
    this.halfL = this.spec.L * 0.48;

    // transform
    this.x = opts.x ?? 0; this.z = opts.z ?? 0; this.y = 0; this.yaw = opts.yaw ?? 0;
    this.vx = 0; this.vy = 0; this.vz = 0; this.yawRate = 0;
    this.grounded = true; this.groundY = 0; this.pitch = 0; this.roll = 0;
    this.suspension = 0; this.suspensionVel = 0; this.suspensionRoll = 0; this.suspensionRollVel = 0;
    this.steerAngle = 0; this.steer = 0; this.throttle = 0; this.brake = 0; this.handbrake = false;
    this.controls = { steer: 0, throttle: 0, brake: 0, handbrake: false };
    this.wheelSpin = 0;
    this.forwardSpeed = 0; this.lateralSpeed = 0;
    this.airTime = 0; this.lastGroundDrop = 0;
    this.damage = 0; this.wrecked = false;
    this.crashCooldown = 0;
    this.hitFlash = 0;
    this.lastHitSpeed = 0;
    this.firstMove = false;
    this.stuckTime = 0;
    this.aiStun = 0; this.aiMode = 'drive'; this.aiTargetSpeed = 0; this.aiBrake = 0;
    this.speedMul = 1;
    this.frozen = false;
    this.groundY = opts.groundY ?? 0;
    this.y = this.groundY;
    this.syncRoot(0);
    this.updateVisual(0, 0);
  }

  get fwd() { return { x: Math.sin(this.yaw), z: Math.cos(this.yaw) }; }
  get right() { return { x: Math.cos(this.yaw), z: -Math.sin(this.yaw) }; }
  get speed() { return Math.hypot(this.vx, this.vz); }
  get speedKmh() { return Math.abs(this.forwardSpeed) * 3.6; }

  worldToLocalPoint(wx, wy, wz) {
    const dx = wx - this.x, dz = wz - this.z;
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    return { x: dx * c - dz * s, y: wy - this.y, z: dx * s + dz * c };
  }
  localToWorldPoint(lx, ly, lz) {
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    return { x: this.x + lx * c + lz * s, y: this.y + ly, z: this.z - lx * s + lz * c };
  }
  localDirToWorld(dx, dy, dz) {
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    return { x: dx * c + dz * s, y: dy, z: -dx * s + dz * c };
  }
  worldDirToLocal(dx, dy, dz) {
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    return { x: dx * c - dz * s, y: dy, z: dx * s + dz * c };
  }

  reset(x, z, yaw = 0) {
    this.x = x; this.z = z; this.yaw = yaw; this.y = 0;
    this.vx = this.vy = this.vz = 0; this.yawRate = 0;
    this.grounded = true; this.groundY = 0; this.pitch = 0; this.roll = 0;
    this.steerAngle = 0; this.steer = 0; this.forwardSpeed = 0; this.lateralSpeed = 0;
    this.throttle = this.brake = 0; this.handbrake = false; this.wheelSpin = 0;
    this.airTime = 0; this.stuckTime = 0; this.syncRoot(0); this.updateVisual(0, 0);
  }

  /* ───────────── physics ───────────── */

  step(dt, map) {
    if (this.frozen) { this.stepSoft(dt); return; }
    const perf = this.spec.perf;
    const c = this.controls;
    const loc = this.worldDirToLocal(this.vx, 0, this.vz);
    let vLong = loc.z, vLat = loc.x;
    const wasGrounded = this.grounded;
    const prevY = this.y;

    // steering input smoothing
    const speedRatio = clamp(Math.abs(vLong) / perf.topSpeed, 0, 1);
    const maxSteer = perf.steerMax * lerp(1, 0.46, Math.pow(speedRatio, 0.8));
    const targetSteer = clamp(c.steer, -1, 1) * maxSteer;
    this.steerAngle = damp(this.steerAngle, targetSteer, c.steer ? 9.5 : 13, dt);
    const dragK = 0.32 * perf.accel / (perf.topSpeed * perf.topSpeed);

    if (this.grounded) {
      const drive = this.throttle;
      const brake = this.brake;
      const hb = this.handbrake;
      const anyInput = drive > 0.01 || brake > 0.01 || hb;

      // engine / throttle (cuts power when heavily damaged)
      const health = 1 - clamp(this.damage / 100, 0, 0.82) * 0.55;
      if (drive > 0.01) {
        const x = clamp(vLong / (perf.topSpeed * 1.03), 0, 1);
        let a = perf.accel * health * drive * (1 - Math.pow(x, 2.15));
        if (vLong < -0.3) a *= 1.7; // braking out of reverse
        vLong += a * dt;
      }
      // brake / reverse
      if (brake > 0.01) {
        if (vLong > 0.55) {
          vLong -= Math.min(vLong, perf.brake * brake * dt);
        } else {
          const revMax = perf.reverse;
          if (vLong > -revMax) {
            const x = clamp(-vLong / revMax, 0, 1);
            vLong -= perf.accel * 0.66 * health * brake * (1 - Math.pow(x, 1.6)) * dt;
          }
        }
      }
      // handbrake
      if (hb) {
        const decel = perf.brake * 0.72 * dt;
        if (Math.abs(vLong) <= decel) vLong = 0; else vLong -= Math.sign(vLong) * decel;
      }
      // rolling / engine braking resistance
      if (!anyInput) {
        const roll = (0.55 + Math.abs(vLong) * 0.035) * dt;
        if (Math.abs(vLong) <= roll) vLong = 0; else vLong -= Math.sign(vLong) * roll;
      }
      // aerodynamic drag
      vLong -= dragK * vLong * Math.abs(vLong) * dt;
      // gravity along ramp slope (no creep when parked)
      if (Math.abs(vLong) > 0.25 || anyInput) {
        const f = this.fwd;
        const hF = map.groundHeight(this.x + f.x * 0.7, this.z + f.z * 0.7);
        const hR = map.groundHeight(this.x - f.x * 0.7, this.z - f.z * 0.7);
        const slope = (hF - hR) / 1.4;
        vLong -= 9.81 * Math.sin(Math.atan(slope)) * dt;
      }
      if (drive < 0.01 && brake < 0.01 && Math.abs(vLong) < 0.035) vLong = 0;

      // lateral grip (handbrake lets the tail slide)
      let grip = hb ? perf.handbrakeGrip : perf.grip;
      if (hb) grip *= 1.0;
      vLat *= Math.exp(-grip * dt);
      // limit extreme lateral speeds
      vLat = clamp(vLat, -22, 22);

      // yaw from bicycle model
      const yawTarget = (vLong / this.spec.wb) * Math.tan(this.steerAngle) * perf.turn * (hb ? 1.2 : 1.0);
      this.yawRate = damp(this.yawRate, yawTarget, 14, dt);
      // extra rotation help at very low speed so the car can maneuver
      const lowTurn = clamp(vLong / 6, -1, 1) * this.steerAngle * 0.35 * perf.turn;
      this.yawRate = damp(this.yawRate, yawTarget + (Math.abs(vLong) < 5 ? lowTurn : 0), 14, dt);

      if (drive > 0.01) this.firstMove = true;
    } else {
      // airborne: a little air steering, no engine force
      this.yawRate = damp(this.yawRate, this.yawRate * 0.6 + c.steer * 0.35, 1.2, dt);
      vLat *= Math.exp(-0.15 * dt);
      vLong -= dragK * vLong * Math.abs(vLong) * dt * 0.6;
    }

    // integrate planar motion
    this.yaw += this.yawRate * dt;
    const f = this.fwd, r = this.right;
    this.vx = f.x * vLong + r.x * vLat;
    this.vz = f.z * vLong + r.z * vLat;
    this.forwardSpeed = vLong; this.lateralSpeed = vLat;
    this.x += this.vx * dt; this.z += this.vz * dt;

    // vertical / ground handling
    const gy = map.groundHeight(this.x, this.z);
    if (this.grounded) {
      const drop = prevY - gy;
      if (drop > 0.085 && Math.abs(vLong) > 1.2) {
        // left a ramp lip / ledge → launch
        this.grounded = false;
        this.airTime = 0;
        this.vy = Math.max(0.4, this.vy * 0.9);
        this.y = prevY + this.vy * dt - 4.905 * dt * dt;
      } else if (gy - prevY > 0.5) {
        // entered a steep ramp lip from the side: don't teleport on top, let ground settle
        this.y = lerp(prevY, gy, clamp(dt * 8, 0, 1));
        this.vy = 0;
      } else {
        const prevGy = this.groundY;
        this.y = gy;
        this.vy = clamp((gy - prevGy) / Math.max(dt, 0.001), -15, 16);
        if (Math.abs(gy - prevGy) < 1e-5) this.vy = 0;
      }
      if (this.grounded) {
        this.groundY = gy;
        this.vy = clamp(this.vy, -15, 17);
        // recompute pitch/roll from terrain samples
        const hF = map.groundHeight(this.x + f.x * this.spec.wb * 0.5, this.z + f.z * this.spec.wb * 0.5);
        const hR = map.groundHeight(this.x - f.x * this.spec.wb * 0.5, this.z - f.z * this.spec.wb * 0.5);
        const hRt = map.groundHeight(this.x + r.x * this.spec.track * 0.5, this.z + r.z * this.spec.track * 0.5);
        const hLt = map.groundHeight(this.x - r.x * this.spec.track * 0.5, this.z - r.z * this.spec.track * 0.5);
        // ignore wheels hanging over ramp sides: clamp extreme sample jumps
        const pitchT = Math.atan2(clamp(hF - hR, -1.4, 1.4), this.spec.wb);
        const rollT = Math.atan2(clamp(hRt - hLt, -1.1, 1.1), this.spec.track);
        this.pitch = damp(this.pitch, pitchT, 14, dt);
        this.roll = damp(this.roll, rollT, 14, dt);
      }
    } else {
      this.airTime += dt;
      this.vy -= 9.81 * dt;
      this.y += this.vy * dt;
      const pitchT = clamp(this.vy * 0.045, -0.42, 0.4);
      this.pitch = damp(this.pitch, pitchT, 3.2, dt);
      this.roll = damp(this.roll, 0, 2.5, dt);
      if (this.y <= gy) {
        const landImpact = Math.max(0, -this.vy);
        this.y = gy; this.groundY = gy; this.vy = 0; this.grounded = true; this.airTime = 0;
        this.suspensionVel -= Math.min(landImpact, 9) * 0.42;
        if (landImpact > 2.2 && this.onLand) this.onLand(this, landImpact);
        if (landImpact > 6.5) {
          this.takeHit({
            normalSpeed: landImpact * 0.55, contactWorld: { x: this.x, y: this.y + 0.15, z: this.z },
            pushWorld: { x: 0, y: -1, z: 0 }, source: 'landing', hardness: 0.6, noBumper: true, seed: Math.random() * 10,
          });
        }
      }
    }
    if (!this.grounded) this.groundY = gy;

    // body suspension spring
    this.suspensionVel += (-110 * this.suspension - 13 * this.suspensionVel) * dt;
    this.suspension += this.suspensionVel * dt;
    this.suspensionRollVel += (-95 * this.suspensionRoll - 11 * this.suspensionRollVel) * dt;
    this.suspensionRoll += this.suspensionRollVel * dt;
    // body roll from lateral g
    const leanTarget = clamp(vLat * 0.014 + this.yawRate * vLong * 0.0018, -0.09, 0.09);
    this.suspensionRoll = damp(this.suspensionRoll, leanTarget, 7, dt);

    this.wheelSpin += (vLong / this.spec.wheelR) * dt;
    this.crashCooldown = Math.max(0, this.crashCooldown - dt);
    this.hitFlash = Math.max(0, this.hitFlash - dt * 2.6);
    if (this.aiStun > 0) this.aiStun -= dt;

    this.stepSoft(dt);
  }

  stepSoft(dt) {
    const list = this.model.activePanels;
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      if (p.active) p.step(dt);
    }
  }

  flushPanels() {
    const list = this.model.activePanels;
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      if (p.active) p.flush();
    }
  }

  /** Apply impulses + kinematic response from an external collision. */
  applyCollisionImpulse(nx, nz, penetration, contactWorld, restitution = 0.18, extraSpin = 0, pushOnly = 0) {
    const vn = this.vx * nx + this.vz * nz;
    if (pushOnly > 0) {
      this.x += nx * penetration * pushOnly; this.z += nz * penetration * pushOnly;
      return 0;
    }
    if (vn < 0) {
      const j = -(1 + restitution) * vn;
      this.vx += nx * j; this.vz += nz * j;
      const rx = contactWorld.x - this.x, rz = contactWorld.z - this.z;
      const torque = (rz * nx - rx * nz) * j;
      const inertia = (this.spec.L * this.spec.L + this.spec.W * this.spec.W) / 12;
      this.yawRate = clamp(this.yawRate + torque / inertia * 0.58, -4.5, 4.5);
    }
    this.x += nx * penetration; this.z += nz * penetration;
    return Math.max(0, -vn);
  }

  /* ───────────── damage ───────────── */

  takeHit(info) {
    const ns = info.normalSpeed;
    if (ns < 0.7) return null;
    const source = info.source || 'wall';
    const pw = info.pushWorld || { x: 0, y: -0.2, z: -1 };
    const cw = info.contactWorld;
    const localHit = this.worldToLocalPoint(cw.x, cw.y, cw.z);
    const rawLocalDir = this.worldDirToLocal(pw.x, pw.y, pw.z);
    // bias sheet metal slightly downward + inward for a folding, sagging crumple
    let ldx = rawLocalDir.x, ldy = rawLocalDir.y - 0.14, ldz = rawLocalDir.z;
    const dl = Math.hypot(ldx, ldy, ldz) || 1;
    ldx /= dl; ldy /= dl; ldz /= dl;
    const hardness = info.hardness ?? (source === 'pole' ? 1.12 : source === 'car' ? 0.98 : source === 'crusher' ? 0.85 : 0.96);
    const amount = info.amount ?? clamp(((ns - 0.8) * 0.0205 + 0.016) * hardness * this.softness, 0.014, 0.43);
    const radius = clamp(0.74 + amount * 2.35, 0.8, 1.68) * (info.radiusScale ?? 1);
    const seed = (info.seed ?? Math.random() * 10) % 97;
    const dir = { x: ldx, y: ldy, z: ldz };

    const result = { cracked: 0, popped: 0, bumperDetached: false, bumperLoose: false, amount };
    const panels = this.model.activePanels;
    const hitLocalVec = { x: localHit.x, y: localHit.y, z: localHit.z };
    for (let i = 0; i < panels.length; i++) {
      const p = panels[i];
      if (!p.active) continue;
      const w = p.applyDent(hitLocalVec, dir, amount, radius, seed + i * 0.37);
      if (w > 0.02) result.hit = true;
    }

    // glass cracks when the impact zone reaches a window
    if (ns > 3.2) {
      const glass = this.model.glass;
      for (let i = 0; i < glass.length; i++) {
        const pane = glass[i];
        if (pane.level >= 5) continue;
        const dx = localHit.x - pane.centerLocal.x, dy = localHit.y - pane.centerLocal.y, dz = localHit.z - pane.centerLocal.z;
        const dist = Math.sqrt(dx * dx + dz * dz + dy * dy * 0.85);
        const reach = pane.radius + amount * 2.6 + (ns > 10 ? 0.34 : 0);
        if (dist < reach) {
          const strength = clamp((ns - 2.5) / 14 + amount * 0.9, 0.15, 1.2);
          if (crackGlass(pane, localHit, strength)) result.cracked++;
        }
      }
    }

    // bumpers: loosen, then hang, then tear off
    if (!info.noBumper) {
      const L = this.spec.L;
      const lz = localHit.z, dirZ = rawLocalDir.z;
      const frontAlign = -dirZ * 1, rearAlign = dirZ;
      let bump = null, align = 0;
      if (frontAlign > 0.24 && lz > L * 0.30) { bump = this.model.bumpers.front; align = frontAlign; }
      else if (rearAlign > 0.24 && lz < -L * 0.30) { bump = this.model.bumpers.rear; align = rearAlign; }
      if (bump && !bump.detached) {
        bump.energy += ns * align * hardness * (source === 'crusher' ? 0.6 : 1);
        bump.loose = clamp((bump.energy - 2.5) / 17.5, 0, 1);
        if (bump.loose > 0) result.bumperLoose = true;
        if (bump.energy >= 20) {
          this._detachBumper(bump, pw, ns, rawLocalDir);
          result.bumperDetached = true;
        }
      }
    }

    // hubcaps pop off when a wheel takes a hit
    if (!info.noHubcap) {
      const cands = [];
      for (const wh of this.model.wheels) {
        if (!wh.hubcap || wh.hubcap.detached || !wh.hubcap.group.parent) continue;
        const dx = localHit.x - wh.x;
        const dz = (localHit.z - wh.z) * 0.9;
        const dy = (localHit.y - 0.4) * 0.35;
        cands.push({ wh, d: Math.hypot(dx, dz, dy) });
      }
      cands.sort((a, b) => a.d - b.d);
      const reach1 = 1.06 + amount * 1.15 + (ns > 9 ? 0.24 : 0);
      let popped = 0;
      if (cands.length && cands[0].d < reach1) {
        this._popHubcap(cands[0].wh, pw, ns); popped++;
        if (ns > 11.5 && cands.length > 1 && cands[1].d < 1.45 + amount) { this._popHubcap(cands[1].wh, pw, ns); popped++; }
      }
      result.popped = popped;
    }

    // structural damage accumulator
    if (source !== 'landing') {
      this.damage = clamp(this.damage + ns * 2.15 * hardness * (this.isAI ? 1.12 : 1), 0, 100);
    } else {
      this.damage = clamp(this.damage + ns * 0.5, 0, 100);
    }
    this.hitFlash = 1;
    this.lastHitSpeed = ns;
    this.suspensionVel -= Math.min(ns * 0.11, 1.4);
    this.suspensionRollVel += (Math.random() - 0.5) * Math.min(ns * 0.12, 1.1);
    if (this.isAI && ns > 5.5) this.aiStun = Math.max(this.aiStun, 1.5 + ns * 0.12);
    if (this.damage >= 99.5) this.wrecked = true;
    if (this.onImpact) this.onImpact(this, { ...info, ...result, amount, localHit, normalSpeed: ns });
    return result;
  }

  /** Continuous hydraulic press crush; call at a throttled interval. */
  applyCrush(worldPoint, strength, seed) {
    const localHit = this.worldToLocalPoint(worldPoint.x, worldPoint.y, worldPoint.z);
    const amount = clamp(0.022 * strength, 0.008, 0.034);
    const dir = { x: 0, y: -1, z: 0 };
    const panels = this.model.activePanels;
    for (let i = 0; i < panels.length; i++) {
      const p = panels[i];
      if (!p.active) continue;
      p.applyDent(localHit, dir, amount, 1.38, seed + i * 0.21);
    }
    let cracked = 0;
    for (const pane of this.model.glass) {
      if (pane.level >= 5) continue;
      const dx = localHit.x - pane.centerLocal.x, dy = localHit.y - pane.centerLocal.y, dz = localHit.z - pane.centerLocal.z;
      const dist = Math.sqrt(dx * dx + dz * dz + dy * dy * 0.75);
      if (dist < pane.radius + 0.62 && Math.random() < 0.26) {
        if (crackGlass(pane, localHit, 0.75)) cracked++;
      }
    }
    this.damage = clamp(this.damage + 0.55 * strength, 0, 100);
    if (this.damage >= 99.5) this.wrecked = true;
    this.suspensionVel -= 0.4 * strength;
    this.hitFlash = Math.max(this.hitFlash, 0.6);
    return cracked;
  }

  _popHubcap(wheel, pushWorld, ns) {
    const hc = wheel.hubcap;
    if (!hc || hc.detached || !hc.group.parent) return;
    this.syncRoot();
    this.root.updateMatrixWorld(true);
    const g = hc.group;
    const wp = new THREE.Vector3(); g.getWorldPosition(wp);
    const wq = new THREE.Quaternion(); g.getWorldQuaternion(wq);
    hc.detached = true; wheel.hubcap = null;
    if (this.debrisRoot) this.debrisRoot.attach(g);
    else { g.parent && g.parent.remove(g); g.position.copy(wp); g.quaternion.copy(wq); }
    const f = this.fwd, r = this.right;
    const sd = hc.side;
    const vx = this.vx * 0.52 + r.x * sd * (2.0 + ns * 0.07) + f.x * this.forwardSpeed * 0.12 + pushWorld.x * 0.35;
    const vz = this.vz * 0.52 + r.z * sd * (2.0 + ns * 0.07) + f.z * this.forwardSpeed * 0.12 + pushWorld.z * 0.35;
    const vel = new THREE.Vector3(vx, 2.35 + Math.random() * 1.1 + Math.min(ns * 0.05, 1.0), vz);
    const ang = new THREE.Vector3((Math.random() - 0.5) * 15, (Math.random() - 0.5) * 8, (Math.random() - 0.5) * 15);
    if (this.onDebris) this.onDebris({
      object: g, kind: 'hubcap', radius: hc.radius * 0.86, vel, angVel: ang, source: this, side: sd,
      mass: 1.6, restitution: 0.42, friction: 2.0,
    });
  }

  _detachBumper(bump, pushWorld, ns, localPush) {
    if (bump.detached) return;
    this.syncRoot();
    this.root.updateMatrixWorld(true);
    const obj = bump.anchor;
    // Re-center on the bumper's centre of mass so the debris tumbles naturally.
    const wq = new THREE.Quaternion(); obj.getWorldQuaternion(wq);
    const comWorld = obj.localToWorld(new THREE.Vector3(0, 0.47, 0));
    const pivot = new THREE.Group();
    pivot.position.copy(comWorld); pivot.quaternion.copy(wq);
    if (this.debrisRoot) {
      this.debrisRoot.add(pivot);
      pivot.attach(obj);
    } else if (obj.parent) {
      obj.parent.remove(obj);
    }
    bump.detached = true; bump.loose = 1;
    for (const p of bump.panels) p.active = false;
    this.model.activePanels = this.model.activePanels.filter((p) => !bump.panels.includes(p));
    const f = this.fwd;
    const zs = bump.zSign;
    const side = (Math.random() - 0.5) * 1.8;
    // bumper is thrown outward from the car (away from the crumple direction)
    const vel = new THREE.Vector3(
      this.vx * 0.58 + f.x * zs * (1.2 + ns * 0.1) + pushWorld.x * ns * 0.22 + side * Math.cos(this.yaw),
      1.7 + Math.random() * 1.0 + Math.min(ns * 0.05, 0.9),
      this.vz * 0.58 + f.z * zs * (1.2 + ns * 0.1) + pushWorld.z * ns * 0.22 - side * Math.sin(this.yaw)
    );
    const ang = new THREE.Vector3((Math.random() - 0.5) * 5.5, (Math.random() - 0.5) * 4.5, (Math.random() - 0.5) * 5);
    if (this.onDebris) this.onDebris({
      object: pivot, kind: 'bumper', radius: 0.21, vel, angVel: ang, source: this, zSign: zs,
      mass: 7, restitution: 0.26, friction: 1.4,
    });
  }

  /* ───────────── visuals ───────────── */

  syncRoot(time = 0) {
    this.root.position.set(this.x, this.y, this.z);
    this.root.rotation.order = 'YXZ';
    this.root.rotation.y = this.yaw;
    this.root.rotation.x = -this.pitch;
    this.root.rotation.z = this.roll;
    this.bodyT = time;
  }

  updateVisual(time, dt = 0.016) {
    this.syncRoot(time);
    const body = this.model.body;
    // subtle sprung-body bounce + roll
    body.position.y = this.suspension * 0.55;
    body.rotation.x = 0;
    body.rotation.z = this.suspensionRoll;
    for (const wh of this.model.wheels) {
      if (wh.front) wh.pivot.rotation.y = this.steerAngle;
      wh.spin.rotation.x = this.wheelSpin;
    }
    for (const key of ['front', 'rear']) {
      const b = this.model.bumpers[key];
      if (!b || b.detached) continue;
      const loose = clamp((b.energy - 2.5) / 17.5, 0, 1);
      const wob = Math.sin(time * 14 + b.loosePhase) * loose;
      const wob2 = Math.sin(time * 9.3 + b.loosePhase * 1.7) * loose;
      b.anchor.position.set(
        wob2 * 0.022,
        b.base.y - loose * 0.048 + wob * 0.007,
        b.base.z + b.zSign * loose * (0.04 + 0.012 * wob)
      );
      b.anchor.rotation.set(b.zSign * loose * 0.085 + wob * 0.04 * loose, wob2 * 0.035 * loose, wob * 0.045 * loose);
    }
    if (this.model.shadowBlob) {
      const blob = this.model.shadowBlob;
      const h = Math.max(0, this.y - this.groundY);
      blob.position.y = this.groundY - this.y + 0.03;
      const sc = 1 + Math.min(h * 0.10, 0.5);
      blob.scale.set(sc, sc, 1);
      blob.material.opacity = 0.5 * clamp(1 - h * 0.16, 0.2, 1);
    }
  }

  dispose() {
    if (!this.onDispose) return;
  }
}

// Small helper used only for the constructor's initial syncRoot call before fields exist.
function dt0() { return 0; }
