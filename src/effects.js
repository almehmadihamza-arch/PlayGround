import * as THREE from 'three';
import { terrainHeightAt } from './layout.js';
import { clamp, rand, randSign, lerp, TAU } from './util.js';

const _dummy = new THREE.Object3D();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _xAxis = new THREE.Vector3(1, 0, 0);
const _yAxis = new THREE.Vector3(0, 1, 0);
const _zAxis = new THREE.Vector3(0, 0, 1);

class SkidMarks {
  constructor(scene, max = 560) {
    this.max = max;
    this.cursor = 0;
    const geo = new THREE.PlaneGeometry(1, 1);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: 0x080a0c, transparent: true, opacity: 0.6, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    scene.add(this.mesh);
    _dummy.position.set(0, -999, 0);
    _dummy.scale.set(0.0001, 0.0001, 0.0001);
    _dummy.rotation.set(0, 0, 0);
    _dummy.updateMatrix();
    for (let i = 0; i < max; i++) this.mesh.setMatrixAt(i, _dummy.matrix);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.dirty = false;
  }

  add(x1, z1, x2, z2, width = 0.22) {
    const dx = x2 - x1, dz = z2 - z1;
    const len = Math.hypot(dx, dz);
    if (len < 0.12 || len > 3.5) return;
    const mx = (x1 + x2) / 2, mz = (z1 + z2) / 2;
    _dummy.position.set(mx, terrainHeightAt(mx, mz) + 0.022, mz);
    _dummy.rotation.set(0, Math.atan2(dx, dz), 0);
    _dummy.scale.set(width, 1, len + 0.06);
    _dummy.updateMatrix();
    this.mesh.setMatrixAt(this.cursor, _dummy.matrix);
    this.cursor = (this.cursor + 1) % this.max;
    this.dirty = true;
  }

  flush() {
    if (this.dirty) { this.mesh.instanceMatrix.needsUpdate = true; this.dirty = false; }
  }
}

class Sparks {
  constructor(scene, textures, max = 340) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.base = new Float32Array(max * 3);
    this.cursor = 0;
    this.anyActive = false;
    for (let i = 0; i < max; i++) this.pos[i * 3 + 1] = -999;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 100000);
    const mat = new THREE.PointsMaterial({
      size: 0.19, map: textures.spark, vertexColors: true, transparent: true,
      blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true, toneMapped: false,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    scene.add(this.points);
    this.geo = geo;
    this._lastSpawn = 0;
  }

  spawn(x, y, z, vx, vy, vz, life = 0.5, color = [1.0, 0.62, 0.2]) {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.max;
    const k = i * 3;
    this.pos[k] = x; this.pos[k + 1] = y; this.pos[k + 2] = z;
    this.vel[k] = vx; this.vel[k + 1] = vy; this.vel[k + 2] = vz;
    this.life[i] = life; this.maxLife[i] = life;
    this.base[k] = color[0]; this.base[k + 1] = color[1]; this.base[k + 2] = color[2];
    this.col[k] = color[0]; this.col[k + 1] = color[1]; this.col[k + 2] = color[2];
    this.anyActive = true;
  }

  burst(x, y, z, count = 10, opts = {}) {
    const dir = opts.dir || _v.set(0, 1, 0);
    const speed = opts.speed ?? 4;
    const spread = opts.spread ?? 3.2;
    const life = opts.life ?? 0.45;
    const upBias = opts.up ?? 0.6;
    const c = opts.color || [1.0, 0.64, 0.24];
    for (let n = 0; n < count; n++) {
      const s = speed * (0.35 + Math.random() * 0.95);
      const vx = dir.x * s + (Math.random() - 0.5) * spread * 2;
      const vy = dir.y * s + Math.random() * spread * upBias + 0.6;
      const vz = dir.z * s + (Math.random() - 0.5) * spread * 2;
      const hot = Math.random();
      const col = [c[0], c[1] * (0.7 + hot * 0.45), c[2] * (0.5 + hot * 0.7)];
      this.spawn(x + (Math.random() - 0.5) * 0.15, y + Math.random() * 0.12, z + (Math.random() - 0.5) * 0.15, vx, vy, vz, life * (0.45 + Math.random() * 0.85), col);
    }
  }

  update(dt) {
    if (!this.anyActive) return;
    let any = false;
    const g = 17;
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) continue;
      any = true;
      this.life[i] -= dt;
      const k = i * 3;
      if (this.life[i] <= 0) {
        this.pos[k + 1] = -999;
        this.col[k] = this.col[k + 1] = this.col[k + 2] = 0;
        continue;
      }
      this.vel[k + 1] -= g * dt;
      this.pos[k] += this.vel[k] * dt;
      this.pos[k + 1] += this.vel[k + 1] * dt;
      this.pos[k + 2] += this.vel[k + 2] * dt;
      const gy = terrainHeightAt(this.pos[k], this.pos[k + 2]) + 0.025;
      if (this.pos[k + 1] < gy) {
        this.pos[k + 1] = gy;
        this.vel[k + 1] = Math.abs(this.vel[k + 1]) * 0.32;
        this.vel[k] *= 0.72; this.vel[k + 2] *= 0.72;
      }
      const f = clamp(this.life[i] / this.maxLife[i]);
      const b = 0.3 + f * 0.9;
      this.col[k] = this.base[k] * b;
      this.col[k + 1] = this.base[k + 1] * b * f;
      this.col[k + 2] = this.base[k + 2] * b * f * f;
    }
    // Dead points must not flash at origin
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) this.col[i * 3] = this.col[i * 3 + 1] = this.col[i * 3 + 2] = 0;
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.color.needsUpdate = true;
    this.anyActive = any;
  }
}

class SmokeSystem {
  constructor(scene, textures, max = 26) {
    this.max = max;
    this.items = [];
    this.cursor = 0;
    for (let i = 0; i < max; i++) {
      const mat = new THREE.SpriteMaterial({ map: textures.smoke, transparent: true, opacity: 0, depthWrite: false, color: 0xd9d4ca, fog: true });
      const sp = new THREE.Sprite(mat);
      sp.visible = false;
      sp.renderOrder = 4;
      scene.add(sp);
      this.items.push({ sprite: sp, active: false, vel: new THREE.Vector3(), life: 0, maxLife: 1, s0: 1, s1: 3, op: 0.6, rot: 0, rotV: 0, drag: 1.2 });
    }
  }

  puff(x, y, z, count = 1, opts = {}) {
    const col = new THREE.Color(opts.color ?? 0xd6cfc3);
    for (let n = 0; n < count; n++) {
      const it = this.items[this.cursor];
      this.cursor = (this.cursor + 1) % this.max;
      it.active = true;
      it.sprite.visible = true;
      it.sprite.position.set(x + (Math.random() - 0.5) * (opts.width ?? 0.7), y + Math.random() * 0.15, z + (Math.random() - 0.5) * (opts.width ?? 0.7));
      const v = opts.vel || { x: 0, y: 0, z: 0 };
      it.vel.set(v.x + (Math.random() - 0.5) * (opts.spread ?? 1.2), (opts.rise ?? 0.8) * (0.5 + Math.random()), v.z + (Math.random() - 0.5) * (opts.spread ?? 1.2));
      it.maxLife = (opts.life ?? 1.1) * (0.6 + Math.random() * 0.8);
      it.life = it.maxLife;
      it.s0 = (opts.size ?? 0.8) * (0.6 + Math.random() * 0.7);
      it.s1 = it.s0 * (opts.grow ?? 3.2);
      it.op = (opts.opacity ?? 0.42) * (0.65 + Math.random() * 0.5);
      it.rot = Math.random() * TAU;
      it.rotV = (Math.random() - 0.5) * 0.7;
      it.drag = opts.drag ?? 1.4;
      it.sprite.material.color.copy(col);
      it.sprite.material.rotation = it.rot;
      it.sprite.scale.setScalar(it.s0);
      it.sprite.material.opacity = 0;
      it.sprite.material.needsUpdate = true;
    }
  }

  update(dt) {
    for (const it of this.items) {
      if (!it.active) continue;
      it.life -= dt;
      if (it.life <= 0) { it.active = false; it.sprite.visible = false; continue; }
      const t = 1 - it.life / it.maxLife;
      it.vel.y += 0.55 * dt;
      it.vel.multiplyScalar(Math.exp(-it.drag * dt));
      it.sprite.position.addScaledVector(it.vel, dt);
      const s = lerp(it.s0, it.s1, Math.sqrt(t));
      it.sprite.scale.set(s, s * 0.85, 1);
      it.rot += it.rotV * dt;
      it.sprite.material.rotation = it.rot;
      it.sprite.material.opacity = it.op * Math.sin(Math.min(1, t * 1.15) * Math.PI) * (1 - t * 0.25);
    }
  }
}

class ShardSystem {
  constructor(scene, textures, max = 150) {
    this.max = max;
    // Sliver of glass: a thin irregular triangle
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([
      -0.07, -0.045, 0, 0.085, -0.02, 0, -0.01, 0.075, 0.012,
    ], 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
    const mat = new THREE.MeshStandardMaterial({
      color: 0xcfeaf6, roughness: 0.06, metalness: 0.25, transparent: true, opacity: 0.8,
      side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 2.2, emissive: 0x1b3038, emissiveIntensity: 0.45,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
    scene.add(this.mesh);
    this.items = [];
    for (let i = 0; i < max; i++) {
      this.items.push({ active: false, pos: new THREE.Vector3(), vel: new THREE.Vector3(), quat: new THREE.Quaternion(), axis: new THREE.Vector3(), spin: 0, scale: 1, life: 0, maxLife: 1, rest: false });
      _dummy.position.set(0, -999, 0); _dummy.scale.setScalar(0.0001); _dummy.updateMatrix();
      this.mesh.setMatrixAt(i, _dummy.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.cursor = 0;
  }

  burst(x, y, z, count = 16, dir = _v.set(0, 0, 1), speed = 2.4) {
    for (let n = 0; n < count; n++) {
      const it = this.items[this.cursor];
      this.cursor = (this.cursor + 1) % this.max;
      it.active = true; it.rest = false;
      it.pos.set(x + (Math.random() - 0.5) * 0.9, y + (Math.random() - 0.5) * 0.35, z + (Math.random() - 0.5) * 0.45);
      const s = speed * (0.25 + Math.random() * 1.1);
      it.vel.set(dir.x * s + (Math.random() - 0.5) * 2.8, dir.y * s + 0.4 + Math.random() * 2.4, dir.z * s + (Math.random() - 0.5) * 2.8);
      it.quat.setFromEuler(new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6));
      it.axis.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
      it.spin = 4 + Math.random() * 14;
      it.scale = 0.65 + Math.random() * 1.35;
      it.maxLife = 2.2 + Math.random() * 2.8; it.life = it.maxLife;
    }
  }

  update(dt) {
    let any = false;
    for (let i = 0; i < this.max; i++) {
      const it = this.items[i];
      if (!it.active) continue;
      any = true;
      it.life -= dt;
      if (it.life <= 0) {
        it.active = false;
        _dummy.position.set(0, -999, 0); _dummy.scale.setScalar(0.0001); _dummy.quaternion.identity(); _dummy.updateMatrix();
        this.mesh.setMatrixAt(i, _dummy.matrix);
        continue;
      }
      if (!it.rest) {
        it.vel.y -= 15 * dt;
        it.pos.addScaledVector(it.vel, dt);
        _q.setFromAxisAngle(it.axis, it.spin * dt);
        it.quat.premultiply(_q);
        const gy = terrainHeightAt(it.pos.x, it.pos.z) + 0.018;
        if (it.pos.y <= gy) {
          it.pos.y = gy;
          if (it.vel.y < -0.9) { it.vel.y = -it.vel.y * 0.24; it.vel.x *= 0.62; it.vel.z *= 0.62; it.spin *= 0.55; }
          else {
            it.vel.y = 0; it.vel.x *= Math.exp(-7 * dt); it.vel.z *= Math.exp(-7 * dt); it.spin *= Math.exp(-7 * dt);
            if (Math.hypot(it.vel.x, it.vel.z) < 0.25) {
              it.rest = true;
              // lie flat
              it.quat.setFromEuler(new THREE.Euler(-Math.PI / 2 + (Math.random() - 0.5) * 0.2, Math.random() * TAU, 0, 'YXZ'));
            }
          }
        }
      }
      const fade = clamp(it.life / 0.5);
      _dummy.position.copy(it.pos);
      _dummy.quaternion.copy(it.quat);
      _dummy.scale.set(it.scale * fade, it.scale * fade, it.scale * fade);
      _dummy.updateMatrix();
      this.mesh.setMatrixAt(i, _dummy.matrix);
    }
    if (any || this.wasAny) this.mesh.instanceMatrix.needsUpdate = true;
    this.wasAny = any;
  }
}

class DebrisManager {
  constructor(scene, fx) {
    this.scene = scene;
    this.fx = fx;
    this.items = [];
    this.max = 18;
  }

  add(object, velocity, angularVelocity, opts = {}) {
    const item = {
      object, vel: velocity.clone(), angVel: angularVelocity.clone(),
      radius: opts.radius ?? 0.3, restOffset: opts.restOffset ?? 0.13,
      sparks: opts.sparks ?? true, kind: opts.kind ?? 'metal',
      resting: false, rested: 0, sparkTimer: 0, age: 0, firstHit: false,
    };
    object.userData.debrisItem = item;
    if (object.parent !== this.scene) this.scene.attach(object);
    this.items.push(item);
    while (this.items.length > this.max) {
      const old = this.items.shift();
      if (old.object.parent) old.object.parent.remove(old.object);
    }
    return item;
  }

  removeItem(item) {
    const i = this.items.indexOf(item);
    if (i >= 0) this.items.splice(i, 1);
    if (item.object.parent) item.object.parent.remove(item.object);
  }

  removeObject(object) {
    const it = object.userData.debrisItem;
    if (it) this.removeItem(it);
  }

  update(dt) {
    for (const it of this.items) {
      const o = it.object;
      it.age += dt;
      if (it.resting) { it.rested += dt; continue; }
      it.vel.y -= 19 * dt;
      o.position.addScaledVector(it.vel, dt);
      const w = it.angVel.length();
      if (w > 0.001) {
        _q.setFromAxisAngle(_v.copy(it.angVel).multiplyScalar(1 / w), w * dt);
        o.quaternion.premultiply(_q);
      }
      const gy = terrainHeightAt(o.position.x, o.position.z);
      const restY = gy + it.restOffset;
      if (o.position.y <= restY) {
        o.position.y = restY;
        const impact = -it.vel.y;
        if (impact > 1.25) {
          it.vel.y = impact * 0.3;
          it.vel.x *= 0.78; it.vel.z *= 0.78;
          it.angVel.multiplyScalar(0.7);
          it.angVel.x += (Math.random() - 0.5) * 1.8;
          it.angVel.z += (Math.random() - 0.5) * 1.8;
          if (it.sparks && !it.firstHit) {
            it.firstHit = true;
            this.fx.sparks.burst(o.position.x, restY, o.position.z, 10, { dir: _v.set(0, 1, 0), speed: 3.5, spread: 2.8, life: 0.4 });
            this.fx.smoke.puff(o.position.x, restY, o.position.z, 2, { color: 0xb3a798, size: 0.55, life: 0.8, opacity: 0.32, rise: 0.5 });
          }
        } else {
          it.vel.y = 0;
          const fr = Math.exp(-4.5 * dt);
          it.vel.x *= fr; it.vel.z *= fr;
          it.angVel.multiplyScalar(Math.exp(-3.2 * dt));
          const sp = Math.hypot(it.vel.x, it.vel.z);
          if (sp > 2.0) {
            it.sparkTimer -= dt;
            if (it.sparkTimer <= 0) {
              it.sparkTimer = 0.045;
              this.fx.sparks.burst(o.position.x - it.vel.x * 0.09, restY, o.position.z - it.vel.z * 0.09, 2, { dir: _v.set(-it.vel.x, 0.5, -it.vel.z).normalize(), speed: 3.2, spread: 1.9, life: 0.3, up: 0.3 });
            }
          }
          if (sp < 0.22 && it.angVel.length() < 0.5) {
            it.resting = true; it.vel.set(0, 0, 0); it.angVel.set(0, 0, 0);
          }
        }
      }
    }
  }
}

/* ------------------------------------------------------------------ */
/*  HUBCAP PHYSICS                                                     */
/* ------------------------------------------------------------------ */
export function initHubcapPhysics(cap, velocity, spin, fx) {
  cap.userData.hubState = {
    vel: velocity.clone(), spin, grounded: false, age: 0, bounces: 0, flat: false, yaw: Math.random() * TAU,
    smokeTimer: 0, impactCooldown: 0,
  };
  if (fx) fx.sparks.burst(cap.position.x, cap.position.y, cap.position.z, 7, { dir: _v.set(velocity.x * 0.2, 1, velocity.z * 0.2).normalize(), speed: 3.2, spread: 2.4, life: 0.35, color: [1, 0.8, 0.5] });
}

export function stepHubcapPhysics(cap, dt, fx) {
  const st = cap.userData.hubState;
  if (!st) return;
  st.age += dt;
  const pos = cap.position;
  const axis = _xAxis.clone().applyQuaternion(cap.quaternion);
  const support = Math.abs(axis.y) * 0.028 + (1 - Math.abs(axis.y)) * 0.208;
  const gy = terrainHeightAt(pos.x, pos.z) + support;

  if (!st.grounded) {
    st.vel.y -= 21 * dt;
    pos.addScaledVector(st.vel, dt);
    _q.setFromAxisAngle(_xAxis, st.spin * dt);
    cap.quaternion.multiply(_q);
    if (pos.y <= gy) {
      pos.y = gy;
      const impact = -st.vel.y;
      if (impact > 1.4 && st.bounces < 3) {
        st.vel.y = impact * 0.34;
        st.vel.x *= 0.84; st.vel.z *= 0.84;
        st.spin *= 0.74;
        st.bounces++;
        if (fx) {
          fx.sparks.burst(pos.x, gy - 0.05, pos.z, 5, { dir: _v.set(0, 1, 0), speed: 2.6, spread: 2.0, life: 0.3, color: [1, 0.78, 0.45] });
          fx.smoke.puff(pos.x, gy, pos.z, 1, { color: 0xb3a798, size: 0.35, life: 0.55, opacity: 0.22, rise: 0.35 });
        }
      } else {
        st.grounded = true;
        st.vel.y = 0;
        st.bounces = 4;
        // settle upright into a rolling plane
        const speed = Math.hypot(st.vel.x, st.vel.z);
        if (speed > 0.6) {
          const dx = st.vel.x / speed, dz = st.vel.z / speed;
          _m.makeBasis(_v.set(dz, 0, -dx), _yAxis, _v2.set(dx, 0, dz));
          _q.setFromRotationMatrix(_m);
          cap.quaternion.slerp(_q, 0.55);
        }
      }
    }
    return;
  }

  // Grounded: roll away or lie flat and rattle
  const speed = Math.hypot(st.vel.x, st.vel.z);
  if (speed > 0.75) {
    const dx = st.vel.x / speed, dz = st.vel.z / speed;
    // desired axis = perpendicular to velocity, horizontal
    _v.set(dz, 0, -dx);
    _v2.set(dx, 0, dz);
    _m.makeBasis(_v, _yAxis, _v2);
    _q.setFromRotationMatrix(_m);
    cap.quaternion.slerp(_q, 1 - Math.exp(-11 * dt));
    // roll spin around the hubcap's local X axis (which is close to perpendicular)
    _q2.setFromAxisAngle(_xAxis, (speed / 0.208) * dt);
    cap.quaternion.multiply(_q2);
    // rolling friction
    const decel = 2.5 + (1 - axis.y * axis.y) * 0.0;
    const ns = Math.max(0, speed - decel * dt);
    const f = speed > 0 ? ns / speed : 0;
    st.vel.x *= f; st.vel.z *= f;
    if (ns < 0.75) { st.flat = true; st.yaw = Math.atan2(dx, dz); st.flatTime = 0; }
    pos.x += st.vel.x * dt; pos.z += st.vel.z * dt;
    pos.y = terrainHeightAt(pos.x, pos.z) + support;
    if (speed > 2.0) {
      st.smokeTimer -= dt;
      if (st.smokeTimer <= 0) { st.smokeTimer = 0.2; if (fx) fx.smoke.puff(pos.x, terrainHeightAt(pos.x, pos.z) + 0.06, pos.z, 1, { color: 0xb6a996, size: 0.3, life: 0.5, opacity: 0.2, rise: 0.25 }); }
    }
  } else {
    // topple flat: hubcap axis goes from horizontal to vertical
    st.vel.x = 0; st.vel.z = 0;
    st.flat = true;
    _q.setFromEuler(new THREE.Euler(0, st.yaw || 0, Math.PI / 2, 'YXZ'));
    cap.quaternion.slerp(_q, 1 - Math.exp(-7 * dt));
    // small rocking settle
    pos.y = terrainHeightAt(pos.x, pos.z) + support;
    if (st.flatTime === undefined) st.flatTime = 0;
    st.flatTime += dt;
    if (st.flatTime < 0.7) {
      cap.quaternion.multiply(_q2.setFromAxisAngle(_xAxis, Math.sin(st.flatTime * 26) * 1.8 * dt));
    }
  }
}

/* ------------------------------------------------------------------ */
/*  EFFECTS FACADE                                                     */
/* ------------------------------------------------------------------ */
export function createEffects(scene, textures) {
  const fx = {};
  fx.skids = new SkidMarks(scene, textures.mobile ? 360 : 560);
  fx.sparks = new Sparks(scene, textures, textures.mobile ? 240 : 340);
  fx.smoke = new SmokeSystem(scene, textures, textures.mobile ? 20 : 28);
  fx.shards = new ShardSystem(scene, textures, textures.mobile ? 90 : 150);
  fx.debris = new DebrisManager(scene, fx);
  fx.update = (dt) => {
    fx.sparks.update(dt);
    fx.shards.update(dt);
    fx.smoke.update(dt);
    fx.debris.update(dt);
    fx.skids.flush();
  };
  return fx;
}
