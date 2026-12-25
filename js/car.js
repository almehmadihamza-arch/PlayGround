import * as THREE from 'three';
import { clamp, lerp, rand, TAU } from './utils.js';
import { buildCarModel } from './carBody.js';

const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _d = new THREE.Vector3(), _p = new THREE.Vector3();
const _m1 = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _m3 = new THREE.Matrix3(), _m4 = new THREE.Matrix4();
const _qb = new THREE.Quaternion(), _qm = new THREE.Quaternion(), _qi = new THREE.Quaternion();
const UP = new THREE.Vector3(0, 1, 0), AX = new THREE.Vector3(1, 0, 0);

export class Car {
  constructor(type, scene, effects, audio, heightAt) {
    this.type = type; this.scene = scene; this.effects = effects; this.audio = audio; this.heightAt = heightAt;
    this.model = buildCarModel(requireSpec(type));
    this.spec = this.model.spec; this.mats = this.model.mats;
    this.COM = 0.45;
    this.root = new THREE.Group(); this.root.name = 'vehicle-' + type; scene.add(this.root);
    this.bodyPivot = new THREE.Group(); this.root.add(this.bodyPivot);
    this.model.root.position.y = -this.COM; this.bodyPivot.add(this.model.root);
    this.wheelRoot = new THREE.Group(); this.wheelRoot.position.y = -this.COM; this.root.add(this.wheelRoot);

    this.deformables = this.model.deformables.map((d) => {
      d.geometry = d.mesh.geometry; d.mesh.geometry.computeBoundingBox();
      return d;
    });
    this.detachedMeshes = new Set();
    this.damage = 0; this.integrity = 100; this.axleBend = 0; this.maxImpact = 0;
    this.velocityWorld = new THREE.Vector3(); this.yaw = Math.PI; this.tumbleQuat = new THREE.Quaternion(); this.tumble = false;
    this.debris = []; this.hubcaps = [];
    this._setupHinges(); this._setupGlass(); this._setupWheels();
    this._tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');
    this._qAlign = new THREE.Quaternion(); this._qSpin = new THREE.Quaternion();
  }

  _setupHinges() {
    this.hingeStates = {};
    const H = this.model.hinges;
    const map = [['hood', H.hood, 140, 16], ['trunk', H.trunk, 150, 15], ['frontBumper', H.frontBumper, 180, 15], ['rearBumper', H.rearBumper, 180, 15]];
    for (const s of ['FL', 'FR', 'RL', 'RR']) map.push(['door' + s, H['door' + s], 170, 14]);
    for (const [key, h, k, d] of map) {
      this.hingeStates[key] = { key, group: h.group, restPos: h.group.position.clone(), restQuat: h.group.quaternion.clone(), angle: 0, vel: 0, target: 0, roll: 0, rollTarget: 0, detached: false, k, d, side: h.side || 0, kind: h.kind };
    }
    this.steerSpin = H.steeringSpin;
  }

  _setupGlass() {
    for (const w of this.model.glassWindows) {
      const bb = new THREE.Box3().setFromBufferAttribute(w.mesh.geometry.attributes.position);
      w.localCenter = bb.getCenter(new THREE.Vector3());
      w.state = 'clear'; w.damage = 0; w.mesh.visible = true; w.crack.visible = false;
    }
    this.glassWindows = this.model.glassWindows;
  }

  _setupWheels() {
    this.wheels = [];
    const spec = this.spec;
    const defs = [
      { name: 'FL', side: -1, front: true, x: -spec.track, z: spec.frontAxle },
      { name: 'FR', side: 1, front: true, x: spec.track, z: spec.frontAxle },
      { name: 'RL', side: -1, front: false, x: -spec.track, z: spec.rearAxle },
      { name: 'RR', side: 1, front: false, x: spec.track, z: spec.rearAxle },
    ];
    for (const def of defs) {
      const steerG = new THREE.Group(); this.wheelRoot.add(steerG);
      const bendG = new THREE.Group(); steerG.add(bendG);
      const spinG = new THREE.Group(); bendG.add(spinG);
      const wm = this.model.wheelModel.make();
      spinG.add(wm.group);
      const hub = wm.hubcap;
      hub.position.set(def.side * (spec.wheelW / 2 + 0.045), 0, 0);
      hub.rotation.y = def.side > 0 ? 0 : Math.PI;
      hub.userData.popped = false;
      steerG.position.set(def.x, spec.wheelR, def.z);
      this.wheels.push({
        ...def, steerG, bendG, spinG, hub, hubHome: { parent: wm.group, pos: hub.position.clone(), quat: hub.quaternion.clone() },
        spin: rand(TAU), sus: 0, susVel: 0, bend: 0, bendDir: 1, phase: rand(TAU), popCooldown: 0,
      });
    }
  }

  placeAt(x, z, yaw, ground = 0) {
    this.yaw = yaw; this.root.position.set(x, ground + this.COM, z); this.root.rotation.set(0, yaw, 0);
    this.tumble = false; this.tumbleQuat.identity(); this.bodyPivot.quaternion.identity(); this.bodyPivot.position.y = 0;
    this.wheelRoot.quaternion.identity(); this.wheelRoot.position.y = -this.COM;
  }

  // ============================================================
  //  DAMAGE / DEFORMATION
  // ============================================================
  applyImpact({ localPoint, localDir, penetration = 0, normalSpeed = 0, kind = 'box', poleRadius = 0.2, raw = false }) {
    const s = clamp((normalSpeed - 1.4) / 13.5 + penetration * 0.42, 0, 1.55);
    if (s < 0.045) return 0;
    // Callers pass the local direction pointing from the car into the obstacle.
    // Flip it so deformations push body vertices inward, away from the impact face.
    const p = localPoint.clone(); const dir = localDir.clone().setY(0).normalize().multiplyScalar(-1);
    const front = dir.z < -0.45 && p.z > 0.9;
    const rear = dir.z > 0.45 && p.z < -0.9;
    const side = Math.abs(dir.x) > 0.45;
    const poleFront = kind === 'pole' && front;
    const seed = rand(0, 100);
    this._deformPass((v, delta, i, d) => this._field(v, delta, p, dir, s, d, { front, rear, side, poleFront, poleRadius, seed }));
    // glass
    this._damageGlass(p, dir, s, { front, rear, side, poleFront });
    // body hardware targets
    this._applyHardware(p, dir, s, { front, rear, side, poleFront });
    // wheels: hubcaps + axle bend
    this._applyWheelDamage(p, dir, s, { front, rear, side, poleFront });
    // damage meter (super-linear with impact severity; extras charged on part loss)
    this.damage = clamp(this.damage + 0.02 + s * s * 0.135 + (s > 1 ? (s - 1) * 0.07 : 0), 0, 1);
    this.integrity = Math.round((1 - this.damage) * 100);
    this.maxImpact = Math.max(this.maxImpact, s);
    this.root.updateMatrixWorld(true);
    if (this.audio) { this.audio.crash(s, kind); if (s > 0.42) this.audio.glass(s); }
    if (s > 0.55) { // knock loose dust + glass near the hit
      const wc = this._modelToWorld(p); this.effects.emitDust(wc, Math.floor(3 + s * 6), [0.68, 0.66, 0.62], 0.7, 1.6 + s, 0.36);
    }
    return s;
  }

  _modelToWorld(v) { return this.model.root.localToWorld(v.clone()); }
  _designToWorld(v) { return this.model.root.localToWorld(v.clone()); }

  _deformPass(fieldFn) {
    this.root.updateMatrixWorld(true);
    const bc = this.model.root; _m1.copy(bc.matrixWorld).invert();
    bc.getWorldQuaternion(_qb);
    let touchedCount = 0;
    for (const d of this.deformables) {
      const m = d.mesh;
      if (!m.visible || this.detachedMeshes.has(m)) continue;
      _m2.multiplyMatrices(_m1, m.matrixWorld);
      m.getWorldQuaternion(_qm);
      _qi.copy(_qm).invert().multiply(_qb);
      _m4.makeRotationFromQuaternion(_qi); _m3.setFromMatrix4(_m4);
      const pos = d.geometry.attributes.position; let touched = false;
      for (let i = 0; i < pos.count; i++) {
        _v.fromBufferAttribute(pos, i).applyMatrix4(_m2);
        _d.set(0, 0, 0); fieldFn(_v, _d, i, d);
        if (_d.lengthSq() > 1e-7) {
          _v2.copy(_d).applyMatrix3(_m3);
          pos.setXYZ(i, pos.getX(i) + _v2.x, pos.getY(i) + _v2.y, pos.getZ(i) + _v2.z); touched = true;
        }
      }
      if (touched) { pos.needsUpdate = true; d.geometry.computeVertexNormals(); d.geometry.attributes.normal.needsUpdate = true; d.geometry.computeBoundingSphere(); touchedCount++; }
    }
    return touchedCount;
  }

  _field(v, delta, p, dir, s, d, ctx) {
    const part = d.part || '';
    if (part.startsWith('glass') && this.glassWindows.some((w) => 'glass' + w.name === part && w.state === 'shattered')) return;
    const dx = v.x - p.x, dy = v.y - p.y, dz = v.z - p.z;
    const r2 = dx * dx + dy * dy + dz * dz;
    const R = 1.05 + s * 0.42;
    const f = Math.exp(-r2 / (R * R));
    if (f < 0.003) return;
    const { front, rear, side, poleFront, poleRadius, seed } = ctx;
    const A = s * 0.46;
    const sinA = Math.sin(v.x * 17 + v.y * 11 + v.z * 13 + seed) * Math.cos(v.z * 24 - v.x * 9 + seed * 1.7);
    const sinB = Math.sin(v.x * 33 + v.z * 29 + seed * 2.3) * Math.cos(v.y * 27 - v.z * 19 + seed);
    const crease = sinA * 0.65 + sinB * 0.45;
    const headZone = (part.startsWith('hood') || part.startsWith('trunk') || part.startsWith('fender') || part.startsWith('quarter') || part.startsWith('nose') || part.startsWith('tail') || part.startsWith('grille') || part.startsWith('head') || part.startsWith('tail') || part.startsWith('bumper') || part.startsWith('pillar') || part.startsWith('roof') || part.startsWith('door') || part.startsWith('mirror') || part.startsWith('trim') || part.startsWith('glass'));
    if (!headZone) return;
    // primary dent
    const amp = A * f;
    delta.addScaledVector(dir, amp * (0.88 + 0.38 * crease));
    // jagged secondary fold
    delta.addScaledVector(dir, amp * 0.34 * Math.max(0, sinB) * f);
    if (part.startsWith('glass')) { delta.multiplyScalar(0.6); return; }

    if (ctx.poleFront) {
      const gx = Math.exp(-Math.pow(dx / (0.32 + s * 0.24), 2));
      const gw = Math.exp(-Math.pow(dx / (1.05 + s * 0.25), 2));
      const gz = Math.exp(-Math.pow(dz / 0.95, 2));
      delta.z -= s * 0.34 * gx * gz;
      delta.x -= dx * s * 0.26 * gw * gz;                 // pinch the skin around the pole
      if (v.y > 0.55) delta.x += Math.sign(v.x - p.x || 1) * s * 0.075 * gx * gz * (1 + sinA * 0.5);
      if (part.startsWith('hood')) {
        const hx = Math.exp(-Math.pow((v.x - p.x) / 0.5, 2)), hz = Math.exp(-Math.pow((v.z - (p.z - 0.55)) / 0.8, 2));
        delta.y += s * (0.3 + 0.13 * s) * hx * hz * (1 + sinB * 1.1);
        delta.z -= s * 0.22 * hx * hz;
      }
    } else if (front) {
      if (part.startsWith('hood')) {
        // hood: absorb energy, buckle UP in the centre with jagged creases
        const hx = Math.exp(-Math.pow((v.x - p.x * 0.35) / 0.52, 2));
        const zc = clamp(p.z - 0.58, 1.06, 1.72);
        const hz = Math.exp(-Math.pow((v.z - zc) / 0.78, 2));
        const jag = 0.52 + 0.4 * sinB + 0.3 * sinA;
        delta.y += s * (0.2 + 0.19 * s) * hx * hz * jag;
        delta.z -= s * 0.13 * f;
        delta.x += -dx * s * 0.09 * f;
      } else if (part.startsWith('fender')) {
        delta.x += Math.sign(v.x || 1) * s * 0.11 * f;
        delta.y += s * 0.045 * f * (0.5 + sinA);
      } else if (part.startsWith('door')) {
        delta.y += s * 0.035 * f * sinB;
      }
    } else if (rear) {
      if (part.startsWith('trunk')) {
        const tx = Math.exp(-Math.pow(v.x / 0.55, 2)), tz = Math.exp(-Math.pow((v.z - (p.z + 0.55)) / 0.6, 2));
        delta.y += s * 0.16 * tx * tz * (0.7 + sinB * 0.6);
      }
    } else if (side) {
      if (part.startsWith('door')) {
        const creaseBand = Math.exp(-Math.pow((v.y - 0.55) / 0.085, 2)) * Math.exp(-Math.pow((v.z - p.z) / 0.82, 2));
        delta.addScaledVector(dir, s * 0.19 * creaseBand * (1 + sinA * 0.5));
        delta.y += s * 0.04 * f * sinB;
      } else if (part.startsWith('pillar') || part.startsWith('roof')) {
        // bend roof pillars / rail inward above the belt line
        const rise = clamp((v.y - 0.9) / 0.5, 0, 1.2);
        delta.addScaledVector(dir, s * 0.24 * f * rise);
        delta.y -= s * 0.055 * f * Math.abs(dx) * 2;
      } else if (part.startsWith('quarter') || part.startsWith('fender')) {
        delta.y += s * 0.035 * f * sinA;
      }
    }
    // mirrors snap backwards / inward
    if (part.startsWith('mirror')) delta.addScaledVector(dir, s * 0.12 * f);
  }

  /** Rollover: flatten roof, pillars and glass; called once per roof ground slam. */
  applyRoofImpact(speed, roofLocalX = 0, roofLocalZ = 0.1) {
    const s = clamp((speed - 2.5) / 9.5, 0.06, 1.25);
    const S = clamp(0.06 + s * 0.27, 0.05, 0.37);
    const px = roofLocalX, pz = roofLocalZ;
    const field = (v, delta) => {
      if (v.y < 0.82) return;
      const gx = Math.exp(-Math.pow((v.x - px) / 0.72, 4));
      const gz = Math.exp(-Math.pow((v.z - pz) / 1.18, 4));
      const g = gx * gz;
      if (g < 0.01) return;
      const h = clamp((v.y - 0.82) / 0.6, 0, 1);
      const jag = 0.84 + 0.2 * Math.sin(v.x * 21 + v.z * 15 + px * 9) * Math.cos(v.z * 19 - 3);
      delta.y -= S * g * h * jag * 1.15;
      delta.x += v.x * S * 0.34 * g * h;
      delta.z += (v.z - pz) * S * 0.16 * g * h;
      // roof rails curl downward
      if (Math.abs(v.x) > 0.55) delta.y -= S * 0.36 * g * h;
    };
    this._deformPass(field);
    this.damage = clamp(this.damage + 0.14 + s * 0.13, 0, 1); this.integrity = Math.round((1 - this.damage) * 100);
    for (const w of this.glassWindows) this._shatterGlass(w, true);
    // roof collapse makes hood pop and doors spring ajar
    const hs = this.hingeStates; hs.hood.target = Math.max(hs.hood.target, 0.22 + 0.3 * s);
    for (const k of ['doorFL', 'doorFR', 'doorRL', 'doorRR']) hs[k].target = Math.max(hs[k].target, 0.12 + 0.25 * s * rand(0.6, 1));
    this.root.updateMatrixWorld(true);
    if (this.audio) { this.audio.crash(0.6 + s * 0.4, 'roof'); this.audio.glass(1.5); }
  }

  _damageGlass(p, dir, S, ctx) {
    const { front, rear, side } = ctx;
    for (const w of this.glassWindows) {
      if (w.state === 'shattered') continue;
      const c = w.center; let amount = 0; const name = w.name;
      const isSide = name.startsWith('front') || name.startsWith('rear') && name.length > 4; // frontL / rearR / windshield / rear
      const sideWindow = name === 'frontL' || name === 'frontR' || name === 'rearL' || name === 'rearR';
      if (sideWindow) {
        const cs = Math.sign(c.x), dz = Math.abs(c.z - p.z);
        if (side && cs === -Math.sign(dir.x) && dz < 1.65) amount += S * (1.65 - dz) * 1.05;
        else if (side && S > 1.15 && dz < 1.8) amount += S * 0.18; // far-side stress flex
        if (front && S > 0.85) amount += S * 0.42;
        if (rear && S > 0.85) amount += S * 0.5;
        if (ctx.poleFront && S > 0.55) amount += S * 0.38;
      } else if (name === 'windshield') {
        if (front) amount += S * (S > 0.42 ? 1.5 : 0.4);
        if (ctx.poleFront) amount += S * 0.8;
        if (side && S > 0.9) amount += S * 0.24;
      } else if (name === 'rear') {
        if (rear) amount += S * (S > 0.42 ? 1.3 : 0.4);
        if (front && S > 0.9) amount += S * 0.45;
        if (side && S > 0.9) amount += S * 0.2;
      }
      if (amount > 0.02) {
        w.damage += amount;
        if (w.damage > 1.5 + S * 0.45) this._shatterGlass(w);
        else this._crackGlass(w);
      }
    }
  }

  _crackGlass(w) {
    if (w.state === 'shattered') return;
    if (w.state === 'clear') { w.mesh.material = w.level === 2 && w.name === 'windshield' ? this.mats.glass : this.mats.glass; }
    w.state = 'cracked'; w.crack.visible = true;
    const mats = this._crackMats || (this._crackMats = getCracks());
    w.crack.material = mats[w.damage > 0.85 ? 1 : 0];
  }

  _shatterGlass(w, silent = false) {
    if (w.state === 'shattered') return;
    w.state = 'shattered'; w.damage = Math.max(w.damage, 2);
    this.root.updateMatrixWorld(true);
    const wc = w.mesh.localToWorld(w.localCenter.clone());
    w.mesh.visible = false;
    const n = 14 + Math.floor(rand(0, 10));
    this.effects.emitGlass(wc, n, this.velocityWorld.clone().multiplyScalar(0.55), [0.76, 0.92, 1.0]);
    if (!silent && this.audio) this.audio.glass(0.6);
  }

  _applyHardware(p, dir, s, ctx) {
    const hs = this.hingeStates, { front, rear, side } = ctx;
    if (front) {
      hs.hood.target = Math.min(1.35, hs.hood.target + 0.16 + 0.52 * s);
      hs.frontBumper.target = Math.min(1.4, hs.frontBumper.target + 0.1 + 0.38 * s);
      hs.frontBumper.rollTarget += rand(-0.22, 0.22) * s;
      if (s > 0.58) hs.trunk.target = Math.min(0.4, hs.trunk.target + 0.12 * s);
      if (s > 0.62) { const k = p.x > 0.25 ? 'FR' : p.x < -0.25 ? 'FL' : (Math.random() > 0.5 ? 'FR' : 'FL'); hs['doorF' + k[1]].target = Math.min(0.55, hs['doorF' + k[1]].target + 0.14 + 0.2 * s); }
    }
    if (rear) {
      hs.trunk.target = Math.min(1.25, hs.trunk.target + 0.14 + 0.46 * s);
      hs.rearBumper.target = Math.min(1.3, hs.rearBumper.target + 0.1 + 0.36 * s);
      hs.rearBumper.rollTarget += rand(-0.22, 0.22) * s;
      if (s > 0.7) hs.hood.target = Math.min(0.3, hs.hood.target + 0.08 * s);
    }
    if (side) {
      const hitSide = dir.x < 0 ? 'R' : 'L'; // pushing inward from that side
      const zc = p.z;
      let nearest = zc > (this.spec.frontDoorZ[0] + this.spec.rearDoorZ[1]) / 2 ? 'F' : 'R';
      if (Math.abs(zc - this.spec.bPillarZ) < 0.35) {
        // B-pillar hit folds both doors on that side
        for (const row of ['F', 'R']) this._hitDoor(row + hitSide, s * 0.85, p);
      } else {
        this._hitDoor(nearest + hitSide, s, p);
        if (s > 0.45) this._hitDoor((nearest === 'F' ? 'R' : 'F') + hitSide, s * 0.48, p);
      }
      if (s > 0.62) { hs.frontBumper.rollTarget += rand(-0.14, 0.14) * s; hs.hood.target = Math.min(0.35, hs.hood.target + 0.1 * s); }
    }
    // detach decisions
    if (hs.hood.target > 1.08 || (front && s > 1.16)) this._detach('hood', s, dir);
    if (hs.frontBumper.target > 1.16 || (front && s > 1.26)) this._detach('frontBumper', s, dir);
    if (hs.trunk.target > 1.02 || (rear && s > 1.2)) this._detach('trunk', s, dir);
    if (hs.rearBumper.target > 1.12 || (rear && s > 1.28)) this._detach('rearBumper', s, dir);
    for (const k of ['doorFL', 'doorFR', 'doorRL', 'doorRR']) { const st = hs[k]; if (!st.detached && (st.target > 1.02 || (side && st.target > 0.9))) this._detach(k, s, dir); }
  }

  _hitDoor(key, s, p) {
    if (!key.startsWith('door')) key = 'door' + key;
    const st = this.hingeStates[key]; if (!st || st.detached) return;
    const add = 0.14 + 0.48 * s;
    st.target = Math.min(1.3, st.target + add);
    st.vel += 1.4 + s * 3.2;
    if (s > 0.52) { // knock out the side glass on that door
      const sideLetter = key[key.length - 1], row = key[4] === 'F' ? 'front' : 'rear';
      const w = this.glassWindows.find((g) => g.name === row + sideLetter);
      if (w && w.state !== 'shattered') { w.damage += s * 1.1; if (s > 0.82) this._shatterGlass(w); else this._crackGlass(w); }
    }
  }

  _detach(key, s, dir) {
    const st = this.hingeStates[key]; if (!st || st.detached) return;
    st.detached = true;
    this.damage = clamp(this.damage + (key.includes('Bumper') || key === 'hood' || key === 'trunk' ? 0.05 : 0.04), 0, 1);
    this.integrity = Math.round((1 - this.damage) * 100);
    this.scene.attach(st.group);
    st.group.traverse((o) => { if (o.isMesh) this.detachedMeshes.add(o); });
    const fwd = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const v = this.velocityWorld.clone().multiplyScalar(0.78);
    const g = st.group;
    if (key === 'hood') {
      v.addScaledVector(UP, 2.2 + s * 2.4).addScaledVector(fwd, -0.4 * s).addScaledVector(right, rand(-1, 1)); st.w = new THREE.Vector3(rand(-3.5, 3.5), rand(-1, 1), rand(-2, 2));
    } else if (key === 'trunk') {
      v.addScaledVector(UP, 1.8 + s * 1.8).addScaledVector(fwd, -1.2 * s).addScaledVector(right, rand(-0.8, 0.8)); st.w = new THREE.Vector3(rand(-3, 3), rand(-1, 1), rand(-3, 3));
    } else if (key.includes('Bumper')) {
      const front = key === 'frontBumper';
      v.addScaledVector(fwd, front ? 1.0 + s * 1.2 : -(1.0 + s * 1.2)).addScaledVector(UP, 1.2 + s * 1.2).addScaledVector(right, rand(-1.3, 1.3)); st.w = new THREE.Vector3(rand(-3, 3), rand(-2, 2), rand(-4, 4));
    } else {
      const sd = st.side;
      v.addScaledVector(right, sd * (1.6 + s * 2.0)).addScaledVector(UP, 1.0 + s * 1.3).addScaledVector(fwd, rand(-1.2, 1.2)); st.w = new THREE.Vector3(rand(-2.5, 2.5), rand(-3, 3), rand(-2.5, 2.5));
      // door glass pops as the door rips away
      const row = key[4] === 'F' ? 'front' : 'rear', col = st.side < 0 ? 'L' : 'R';
      const w = this.glassWindows.find((g) => g.name === row + col); if (w) this._shatterGlass(w, true);
    }
    this.debris.push({ group: g, v, w: st.w, radius: 0.14, rest: 0.12, bounces: 0 });
    if (this.audio) this.audio.crash(0.7, 'detach');
    this.effects.emitSparks(g.position.clone(), new THREE.Vector3(rand(-1, 1), 0.6, rand(-1, 1)).normalize(), 10, 5, 0.8, 0.4);
  }

  _applyWheelDamage(p, dir, s, ctx) {
    const spec = this.spec; const pop = [];
    for (let i = 0; i < this.wheels.length; i++) {
      const w = this.wheels[i]; const wx = w.x, wz = w.z;
      const dist = Math.hypot(p.x - wx, p.z - wz);
      const close = dist < 0.95 + s * 0.55;
      if (close) {
        w.bend = Math.min(0.52, w.bend + s * (ctx.side ? 0.3 : 0.17));
        w.bendDir = Math.random() > 0.3 ? w.side : -w.side;
      }
      let shouldPop = false;
      if (s > 0.62 && close) shouldPop = true;
      if (ctx.front && p.z > 1.2 && !w.front && s > 1.2) shouldPop = true;
      if (ctx.front && p.z > 1.2 && w.front && s > 0.82) shouldPop = true;
      if (ctx.rear && p.z < -1.2 && w.front && s > 1.1) shouldPop = true;
      if (ctx.side && w.side === (ctx.hitSide || (dir.x < 0 ? 1 : -1)) && s > 0.72) shouldPop = true;
      if (shouldPop) pop.push(w);
    }
    for (const w of pop) this.popHubcap(w);
    this.axleBend = Math.max(...this.wheels.map((w) => w.bend));
  }

  popHubcap(w, kick = 1) {
    if (w.hub.userData.popped) return;
    const hub = w.hub;
    w.hub.userData.popped = true;
    this.damage = clamp(this.damage + 0.012, 0, 1);
    this.integrity = Math.round((1 - this.damage) * 100);
    this.scene.attach(hub);
    const fwd = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const v = this.velocityWorld.clone().multiplyScalar(0.86);
    v.addScaledVector(right, w.side * rand(1.0, 2.6) * kick).addScaledVector(UP, rand(1.6, 3.4) * kick).addScaledVector(fwd, rand(-0.6, 2.0));
    this.hubcaps.push({ obj: hub, v, mode: 'fly', rollAngle: 0, align: new THREE.Quaternion(), spin: rand(8, 18) * (Math.random() > 0.5 ? 1 : -1), flatSpin: rand(-10, 10), r: 0.245, smoke: 0 });
    if (this.audio) this.audio.clank();
  }

  /** Scrape event from wall grinding: light local deformation + sparks handled by caller. */
  applyScrape(localPoint, localDir, amount = 0.35, kind = 'concrete') {
    const inward = localDir.clone().setY(0).normalize().multiplyScalar(-1);
    this._deformPass((v, delta, i, d) => {
      const part = d.part || ''; if (!(part.startsWith('bumper') || part.startsWith('door') || part.startsWith('quarter') || part.startsWith('fender') || part.startsWith('nose') || part.startsWith('tail') || part.startsWith('pillar'))) return;
      const dx = v.x - localPoint.x, dy = v.y - localPoint.y, dz = v.z - localPoint.z;
      const f = Math.exp(-(dx * dx + dy * dy + dz * dz) / (0.36 * 0.36));
      if (f < 0.02) return;
      const n = 0.55 + 0.45 * Math.sin(v.x * 36 + v.y * 22 + v.z * 29 + this.damage * 10) * Math.cos(v.z * 31);
      delta.addScaledVector(inward, amount * 0.055 * f * n);
    });
    this.damage = clamp(this.damage + amount * 0.006, 0, 1); this.integrity = Math.round((1 - this.damage) * 100);
  }

  // ============================================================
  //  RUNTIME UPDATE / DEBRIS / REPAIR
  // ============================================================
  updateVisuals(dt, st) {
    // body attitude
    if (this.tumble) {
      this.bodyPivot.quaternion.copy(this.tumbleQuat);
      this.wheelRoot.quaternion.copy(this.tumbleQuat);
    } else {
      this._tmpEuler.set(st.pitch || 0, 0, st.roll || 0, 'YXZ');
      this.bodyPivot.quaternion.setFromEuler(this._tmpEuler);
      this.bodyPivot.position.y = st.heave || 0;
      this.wheelRoot.quaternion.identity();
    }
    // hinge springs
    for (const key in this.hingeStates) {
      const h = this.hingeStates[key]; if (h.detached) continue;
      if (h.rollVel === undefined) h.rollVel = 0;
      for (let k = 0; k < 2; k++) {
        h.vel += ((h.target - h.angle) * h.k - h.vel * h.d) * (dt * 0.5); h.angle += h.vel * dt * 0.5;
        h.rollVel += ((h.rollTarget - h.roll) * h.k * 0.85 - h.rollVel * h.d * 0.85) * (dt * 0.5); h.roll += h.rollVel * dt * 0.5;
      }
      const g = h.group;
      if (key === 'hood') g.rotation.set(-h.angle, 0, h.roll);
      else if (key === 'trunk') g.rotation.set(h.angle, 0, h.roll);
      else if (key === 'frontBumper') g.rotation.set(-h.angle, 0, h.roll);
      else if (key === 'rearBumper') g.rotation.set(h.angle, 0, h.roll);
      else if (key.startsWith('door')) g.rotation.set(0, (h.kind === 'front' ? -h.side : h.side) * h.angle, 0);
    }
    // steering wheel
    if (this.steerSpin) this.steerSpin.rotation.z = -(st.steer || 0) * 2.6;
    // wheels
    const speed = st.speed || 0;
    for (let i = 0; i < this.wheels.length; i++) {
      const w = this.wheels[i];
      w.spin += (speed / this.spec.wheelR) * dt;
      w.sus = lerp(w.sus, st.wheelLift ? st.wheelLift[i] : 0, 1 - Math.exp(-18 * dt));
      w.steerG.position.y = this.spec.wheelR + w.sus;
      w.steerG.position.x = w.x; w.steerG.position.z = w.z;
      const steer = w.front ? (st.steer || 0) : 0;
      w.steerG.rotation.y = lerp(w.steerG.rotation.y, steer, 1 - Math.exp(-22 * dt));
      w.spinG.rotation.x = w.spin;
      // bent axle wobble
      const wob = w.bend * (0.55 + 0.45 * Math.sin(w.spin * 1.7 + w.phase));
      w.bendG.rotation.z = w.bendDir * wob;
      w.bendG.rotation.y = w.bend * 0.22 * Math.sin(w.spin * 0.9 + w.phase) * (w.front ? 1 : 0.3);
      w.bendG.position.y = w.bend * 0.035 * Math.sin(w.spin * 2.1 + w.phase) * clamp(Math.abs(speed) / 8, 0, 1);
      if (this.tumble) w.bendG.rotation.x = 0;
    }
  }

  updateDebris(dt) {
    // popped hubcaps: fly, tumble, land and roll away
    for (const h of this.hubcaps) {
      const o = h.obj;
      if (h.mode === 'fly') {
        h.v.y -= 9.81 * dt; o.position.addScaledVector(h.v, dt);
        const sp = Math.hypot(h.v.x, h.v.z) + Math.abs(h.v.y);
        if (sp > 0.1) { _v.set(-h.v.z, 0.25 * Math.sin(h.spin * 3 + o.id), h.v.x).normalize(); o.rotateOnWorldAxis(_v, h.spin * dt); }
        const g = this.heightAt(o.position.x, o.position.z);
        if (o.position.y - h.r < g) {
          o.position.y = g + h.r;
          const hs = Math.hypot(h.v.x, h.v.z);
          if (h.v.y < -2.2) { this.effects.emitSparks(o.position.clone(), UP, 5, 2.2, 0.9, 0.35); if (this.audio) this.audio.clank(0.5); h.v.y *= -0.36; h.v.x *= 0.8; h.v.z *= 0.8; }
          else {
            if (hs > 1.1) {
              h.mode = 'roll'; h.align.setFromUnitVectors(AX, _v.set(-h.v.z / hs, 0, h.v.x / hs).normalize());
              h.rollAngle = 0; h.spin = hs / h.r;
            } else { h.mode = 'flat'; o.quaternion.setFromUnitVectors(AX, UP); o.position.y = g + 0.045; h.spin = (Math.random() > 0.5 ? 1 : -1) * 6; }
            h.v.y = 0;
          }
        }
      } else if (h.mode === 'roll') {
        const hs = Math.hypot(h.v.x, h.v.z);
        if (hs < 0.45) { h.mode = 'flat'; o.quaternion.setFromUnitVectors(AX, UP); h.v.set(0, 0, 0); h.spin *= 0.6; continue; }
        const decel = 0.85 + hs * 0.06; const ns = Math.max(0, hs - decel * dt); const k = ns / hs;
        h.v.x *= k; h.v.z *= k; o.position.x += h.v.x * dt; o.position.z += h.v.z * dt;
        h.rollAngle += (ns / h.r) * dt;
        this._qSpin.setFromAxisAngle(AX, h.rollAngle); o.quaternion.copy(h.align).multiply(this._qSpin);
        const g = this.heightAt(o.position.x, o.position.z);
        if (g < o.position.y - h.r - 0.25) { h.mode = 'fly'; h.v.y = 0; h.v.x = h.v.x || 0.5; }
        else o.position.y = g + h.r + 0.002;
        h.smoke -= dt; if (h.smoke < 0 && ns > 1.2) { h.smoke = 0.1; this.effects.emitDust(o.position.clone().setY(g + 0.05), 1, [0.6, 0.56, 0.5], 0.35, 0.4, 0.22); }
      } else { // flat spinning disc
        h.spin *= Math.exp(-3.2 * dt);
        this._qSpin.setFromAxisAngle(UP, h.spin * dt); o.quaternion.premultiply(this._qSpin);
        const g = this.heightAt(o.position.x, o.position.z); o.position.y = g + 0.045;
      }
    }
    // large detached parts
    for (const d of this.debris) {
      const o = d.group;
      d.v.y -= 9.81 * dt; o.position.addScaledVector(d.v, dt);
      const wl = d.w.length(); if (wl > 0.01) { _v.copy(d.w).multiplyScalar(1 / wl); o.rotateOnWorldAxis(_v, wl * dt); }
      const g = this.heightAt(o.position.x, o.position.z);
      if (o.position.y < g + d.radius) {
        o.position.y = g + d.radius;
        if (d.v.y < -2.6 && d.bounces < 2) { d.v.y *= -0.3; d.v.x *= 0.7; d.v.z *= 0.7; d.w.multiplyScalar(0.62); d.bounces++; this.effects.emitSparks(o.position.clone(), UP, 6, 3.2, 0.9, 0.4); if (this.audio) this.audio.clank(0.7); }
        else { d.v.y = 0; d.v.x *= Math.exp(-3.5 * dt); d.v.z *= Math.exp(-3.5 * dt); d.w.multiplyScalar(Math.exp(-3 * dt)); }
      }
    }
  }

  repair() {
    // restore every deformed vertex
    for (const d of this.deformables) {
      const pos = d.geometry.attributes.position;
      pos.array.set(d.base); pos.needsUpdate = true; d.geometry.computeVertexNormals(); d.geometry.attributes.normal.needsUpdate = true; d.geometry.computeBoundingSphere();
    }
    // restore glass
    for (const w of this.glassWindows) { w.mesh.visible = true; w.crack.visible = false; w.state = 'clear'; w.damage = 0; }
    // hinges & detached body parts
    for (const key in this.hingeStates) {
      const h = this.hingeStates[key];
      if (h.detached) { this.model.root.add(h.group); h.detached = false; }
      h.group.position.copy(h.restPos); h.group.quaternion.copy(h.restQuat);
      h.angle = 0; h.vel = 0; h.target = 0; h.roll = 0; h.rollTarget = 0; h.rollVel = 0;
    }
    this.detachedMeshes.clear(); this.debris.length = 0;
    // hubcaps
    for (const w of this.wheels) {
      const hub = w.hub;
      if (hub.userData.popped) { w.hubHome.parent.add(hub); hub.userData.popped = false; }
      hub.position.copy(w.hubHome.pos); hub.quaternion.copy(w.hubHome.quat);
      w.bend = 0; w.sus = 0; w.susVel = 0; w.spin = 0; w.bendDir = 1;
      w.steerG.rotation.set(0, 0, 0); w.bendG.rotation.set(0, 0, 0); w.bendG.position.set(0, 0, 0);
      w.steerG.position.set(w.x, this.spec.wheelR, w.z);
    }
    this.hubcaps.length = 0;
    this.damage = 0; this.integrity = 100; this.axleBend = 0; this.maxImpact = 0;
    this.tumble = false; this.tumbleQuat.identity();
    this.bodyPivot.quaternion.identity(); this.bodyPivot.position.y = 0; this.wheelRoot.quaternion.identity(); this.wheelRoot.position.y = -this.COM;
  }

  dispose() {
    this.scene.remove(this.root);
    for (const d of this.debris) this.scene.remove(d.group);
    for (const h of this.hubcaps) this.scene.remove(h.obj);
    for (const w of this.wheels) if (w.hub.parent) w.hub.parent.remove(w.hub);
  }
}

// Specs live in carModel; imported lazily to avoid a circular import at module init.
import { SPECS } from './carModel.js';
import { getCrackMaterials } from './carModel.js';
function requireSpec(type) { return SPECS[type]; }
let _crackMats = null;
function getCracks() { return _crackMats || (_crackMats = getCrackMaterials()); }
