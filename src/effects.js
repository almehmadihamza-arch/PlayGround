import * as THREE from 'three';
import { clamp, lerp, TAU, makeCanvas, canvasTexture } from './utils.js';

function particleTexture(kind) {
  return canvasTexture(64, 64, (ctx, w, h) => {
    const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    if (kind === 'dust') {
      g.addColorStop(0, 'rgba(255,255,255,0.9)');
      g.addColorStop(0.45, 'rgba(255,255,255,0.42)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
    } else if (kind === 'spark') {
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.3, 'rgba(255,235,170,0.95)');
      g.addColorStop(0.65, 'rgba(255,150,40,0.5)');
      g.addColorStop(1, 'rgba(255,100,0,0)');
    } else {
      g.addColorStop(0, 'rgba(255,255,255,0.95)');
      g.addColorStop(0.5, 'rgba(220,245,255,0.55)');
      g.addColorStop(1, 'rgba(190,230,255,0)');
    }
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  }, { anisotropy: 1 });
}

class ParticlePool {
  constructor(scene, max, tex, blending, gravity, drag) {
    this.max = max; this.gravity = gravity; this.drag = drag;
    this.particles = [];
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.size = new Float32Array(max);
    this.alpha = new Float32Array(max);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setDrawRange(0, 0);
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 100000);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: tex }, uPixelScale: { value: 450 } },
      vertexShader: `
        attribute vec3 aColor; attribute float aSize; attribute float aAlpha;
        varying vec3 vColor; varying float vAlpha; uniform float uPixelScale;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = aSize * uPixelScale * projectionMatrix[1][1] / max(0.2, -mv.z);
          vColor = aColor; vAlpha = aAlpha;
        }`,
      fragmentShader: `
        uniform sampler2D map; varying vec3 vColor; varying float vAlpha;
        void main() {
          vec4 t = texture2D(map, gl_PointCoord);
          gl_FragColor = vec4(vColor, t.a * vAlpha);
          if (gl_FragColor.a < 0.006) discard;
        }`,
      transparent: true, depthWrite: false, blending,
    });
    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 8;
    scene.add(this.points);
    this.geo = geo;
  }
  spawn(p) {
    if (this.particles.length >= this.max) this.particles.shift();
    this.particles.push(p);
  }
  update(dt) {
    const arr = this.particles;
    for (let i = arr.length - 1; i >= 0; i--) {
      const p = arr[i];
      p.age += dt;
      if (p.age >= p.life) { arr.splice(i, 1); continue; }
      p.vy += this.gravity * dt;
      const d = Math.exp(-this.drag * dt);
      p.vx *= d; p.vy *= d; p.vz *= d;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.floor !== undefined && p.y < p.floor) {
        p.y = p.floor; p.vy = -p.vy * 0.32; p.vx *= 0.72; p.vz *= 0.72;
      }
    }
    const n = Math.min(arr.length, this.max);
    for (let i = 0; i < n; i++) {
      const p = arr[i];
      const t = p.age / p.life;
      this.pos[i * 3] = p.x; this.pos[i * 3 + 1] = p.y; this.pos[i * 3 + 2] = p.z;
      this.col[i * 3] = p.r; this.col[i * 3 + 1] = p.g; this.col[i * 3 + 2] = p.b;
      this.size[i] = lerp(p.size0, p.size1, t);
      this.alpha[i] = p.alpha * (1 - t * t);
    }
    this.geo.setDrawRange(0, n);
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.aColor.needsUpdate = true;
    this.geo.attributes.aSize.needsUpdate = true;
    this.geo.attributes.aAlpha.needsUpdate = true;
  }
}

export class Effects {
  constructor(scene, debrisRoot) {
    this.scene = scene;
    this.debrisRoot = debrisRoot;
    this.debris = [];
    this._q = new THREE.Quaternion();
    this._q2 = new THREE.Quaternion();
    this._e = new THREE.Euler();
    this._tmp = new THREE.Vector3();

    const sparkTex = particleTexture('spark');
    const glassTex = particleTexture('glass');
    const dustTex = particleTexture('dust');
    this.sparks = new ParticlePool(scene, 220, sparkTex, THREE.AdditiveBlending, -17, 1.1);
    this.glassFx = new ParticlePool(scene, 180, glassTex, THREE.NormalBlending, -9.8, 0.5);
    this.dustFx = new ParticlePool(scene, 130, dustTex, THREE.NormalBlending, 0.35, 1.9);
    this.pools = [this.sparks, this.glassFx, this.dustFx];

    // skid mark instancing
    const max = 420;
    const mat = new THREE.MeshBasicMaterial({
      color: 0x101114, transparent: true, opacity: 0.5, depthWrite: false, toneMapped: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: THREE.DoubleSide,
    });
    this.skidMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.23, 0.6), mat, max);
    this.skidMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.skidMesh.count = 0;
    this.skidMesh.frustumCulled = false;
    this.skidMesh.renderOrder = 1;
    scene.add(this.skidMesh);
    this.skidMax = max; this.skidIdx = 0; this.skidCount = 0;
    this._dummy = new THREE.Object3D();
  }

  setViewport(height) {
    const s = height * 0.5;
    for (const p of this.pools) p.mat.uniforms.uPixelScale.value = s;
  }

  addDebris(rec) {
    const o = rec.object;
    rec.pos = o.position.clone();
    rec.quat = o.quaternion.clone();
    rec.radius = rec.radius ?? 0.2;
    rec.restitution = rec.restitution ?? 0.3;
    rec.friction = rec.friction ?? 2.0;
    rec.state = 'air';
    rec.age = 0;
    rec.rollSpeed = 0;
    rec.rollAngle = 0;
    rec.dirAngle = Math.atan2(rec.vel.x, rec.vel.z);
    if (rec.kind === 'hubcap') {
      // start fairly close to upright so it reads as a rolling hubcap from the first bounce
      rec.startUpright = true;
    }
    this.debris.push(rec);
    if (this.debris.length > 28) {
      const old = this.debris.shift();
      if (old.object.parent) old.object.parent.remove(old.object);
    }
    return rec;
  }

  clearDebris() {
    for (const d of this.debris) {
      if (d.object && d.object.parent) d.object.parent.remove(d.object);
    }
    this.debris.length = 0;
    for (const p of this.pools) { p.particles.length = 0; p.geo.setDrawRange(0, 0); }
    this.skidMesh.count = 0; this.skidIdx = 0; this.skidCount = 0;
  }

  spawnSparks(pos, dir = { x: 0, y: 0.4, z: 0 }, count = 14, power = 1) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * TAU, sp = (2.5 + Math.random() * 6) * power;
      const up = 1.5 + Math.random() * 4.5;
      const warm = Math.random();
      this.sparks.spawn({
        x: pos.x + (Math.random() - 0.5) * 0.25, y: pos.y + Math.random() * 0.15, z: pos.z + (Math.random() - 0.5) * 0.25,
        vx: Math.cos(a) * sp * 0.6 + dir.x * 3 * power, vy: up + dir.y * 2, vz: Math.sin(a) * sp * 0.6 + dir.z * 3 * power,
        age: 0, life: 0.22 + Math.random() * 0.36, size0: 0.05 + Math.random() * 0.045, size1: 0.015,
        alpha: 1, r: 1.0, g: 0.55 + warm * 0.35, b: 0.12 + warm * 0.15,
      });
    }
  }

  spawnGlass(pos, count = 18, power = 1) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * TAU, el = Math.random() * 1.2;
      const sp = (1.2 + Math.random() * 3.8) * power;
      this.glassFx.spawn({
        x: pos.x + (Math.random() - 0.5) * 0.5, y: pos.y + Math.random() * 0.35, z: pos.z + (Math.random() - 0.5) * 0.5,
        vx: Math.cos(a) * Math.cos(el) * sp, vy: 1.2 + Math.sin(el) * sp, vz: Math.sin(a) * Math.cos(el) * sp,
        age: 0, life: 0.45 + Math.random() * 0.55, size0: 0.045 + Math.random() * 0.055, size1: 0.025,
        alpha: 0.92, r: 0.78 + Math.random() * 0.2, g: 0.92, b: 1.0,
      });
    }
  }

  spawnDust(pos, count = 8, opts = {}) {
    const col = opts.color || [0.82, 0.78, 0.7];
    const spread = opts.spread ?? 1.4;
    for (let i = 0; i < count; i++) {
      const a = Math.random() * TAU, sp = Math.random() * spread;
      const s0 = (opts.size ?? 0.55) * (0.7 + Math.random() * 0.8);
      this.dustFx.spawn({
        x: pos.x + (Math.random() - 0.5) * 0.7, y: (pos.y ?? 0.15) + Math.random() * 0.25, z: pos.z + (Math.random() - 0.5) * 0.7,
        vx: Math.cos(a) * sp, vy: 0.4 + Math.random() * 1.0, vz: Math.sin(a) * sp,
        age: 0, life: 0.65 + Math.random() * 0.75, size0: s0, size1: s0 * 2.5,
        alpha: (opts.alpha ?? 0.42) * (0.7 + Math.random() * 0.5),
        r: col[0], g: col[1], b: col[2],
      });
    }
  }

  emitSkid(x, y, z, yaw, dark = 1) {
    const d = this._dummy;
    d.position.set(x, y + 0.035, z);
    d.rotation.set(0, 0, 0);
    d.rotation.order = 'YXZ';
    d.rotation.y = yaw;
    d.rotation.x = -Math.PI / 2;
    d.scale.set(dark, 1, 1);
    d.updateMatrix();
    this.skidMesh.setMatrixAt(this.skidIdx, d.matrix);
    this.skidIdx = (this.skidIdx + 1) % this.skidMax;
    this.skidCount = Math.min(this.skidMax, this.skidCount + 1);
    this.skidMesh.count = this.skidCount;
    this.skidMesh.instanceMatrix.needsUpdate = true;
  }

  update(dt, map) {
    for (const p of this.pools) p.update(dt);

    // debris physics
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      const o = d.object;
      d.age += dt;
      const gy = map.groundHeight(o.position.x, o.position.z);
      if (d.state === 'sleep') continue;
      if (d.kind === 'hubcap') {
        if (d.state === 'air') {
          d.vel.y -= 9.81 * dt;
          o.position.addScaledVector(d.vel, dt);
          this._integrateQuat(o.quaternion, d.angVel, dt);
          const floor = gy + d.radius;
          if (o.position.y <= floor && d.vel.y <= 0) {
            o.position.y = floor;
            const sp = Math.hypot(d.vel.x, d.vel.z);
            if (-d.vel.y > 1.15 && d.age < 2.2) {
              d.vel.y = -d.vel.y * 0.4;
              d.vel.x *= 0.8; d.vel.z *= 0.8;
              d.angVel.multiplyScalar(0.66);
              if (sp > 1.5) this.spawnDust({ x: o.position.x, y: gy + 0.05, z: o.position.z }, 2, { size: 0.3, spread: 0.7, alpha: 0.28 });
            } else {
              d.state = 'roll';
              d.rollSpeed = sp * 0.86;
              d.dirAngle = Math.atan2(d.vel.x, d.vel.z);
              d.rollAngle = 0;
              d.angVel.set(0, 0, 0);
              if (d.rollSpeed < 0.25) d.state = 'sleep';
            }
          }
        } else if (d.state === 'roll') {
          d.rollSpeed = Math.max(0, d.rollSpeed - (0.95 + d.rollSpeed * 0.16) * dt);
          const dx = Math.sin(d.dirAngle), dz = Math.cos(d.dirAngle);
          o.position.x += dx * d.rollSpeed * dt;
          o.position.z += dz * d.rollSpeed * dt;
          const gy2 = map.groundHeight(o.position.x, o.position.z);
          o.position.y = gy2 + d.radius;
          d.rollAngle += (d.rollSpeed / d.radius) * dt;
          // upright hubcap: local X is the axle, local Z points in rolling direction
          this._q.setFromAxisAngle(_Y, d.dirAngle);
          this._q2.setFromAxisAngle(_X, d.rollAngle);
          o.quaternion.copy(this._q).multiply(this._q2);
          if (d.rollSpeed < 0.16) d.state = 'sleep';
        }
      } else {
        // bumper chunk: sphere-ish rigid debris with bounce and ground friction
        d.vel.y -= 9.81 * dt;
        o.position.addScaledVector(d.vel, dt);
        this._integrateQuat(o.quaternion, d.angVel, dt);
        const floor = gy + d.radius;
        if (o.position.y <= floor) {
          o.position.y = floor;
          if (d.vel.y < 0) {
            if (-d.vel.y > 1.3) {
              d.vel.y = -d.vel.y * d.restitution;
              this.spawnDust({ x: o.position.x, y: gy + 0.06, z: o.position.z }, 3, { size: 0.45, spread: 1.0, alpha: 0.3 });
            } else d.vel.y = 0;
          }
          const fr = Math.exp(-d.friction * dt);
          d.vel.x *= fr; d.vel.z *= fr;
          d.angVel.multiplyScalar(Math.exp(-2.5 * dt));
          o.position.x += d.vel.x * dt; o.position.z += d.vel.z * dt;
          if (d.vel.lengthSq() < 0.08 && d.angVel.lengthSq() < 0.05) {
            d.state = 'sleep'; d.vel.set(0, 0, 0); d.angVel.set(0, 0, 0);
            // gently lay flat-ish if nearly resting on an edge
            o.position.y = gy + d.radius * 0.82;
          }
        } else {
          d.state = 'air';
        }
        if (d.age > 14 && d.state !== 'sleep') { d.state = 'sleep'; }
      }
    }
  }

  _integrateQuat(q, w, dt) {
    const wx = w.x, wy = w.y, wz = w.z;
    const qx = q.x, qy = q.y, qz = q.z, qw = q.w;
    const h = dt * 0.5;
    q.x += h * (wx * qw + wy * qz - wz * qy);
    q.y += h * (wy * qw + wz * qx - wx * qz);
    q.z += h * (wz * qw + wx * qy - wy * qx);
    q.w += h * (-wx * qx - wy * qy - wz * qz);
    q.normalize();
  }
}

const _X = new THREE.Vector3(1, 0, 0);
const _Y = new THREE.Vector3(0, 1, 0);
