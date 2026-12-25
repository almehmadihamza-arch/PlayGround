import * as THREE from 'three';

/* ============================================================================
   Pooled crash FX: weld sparks, hot glass, tire smoke and rubber skid marks.
   Every pool is fixed-size and pre-allocated — no runtime garbage collection.
   ========================================================================== */

const _m4 = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _s = new THREE.Vector3();
const _e = new THREE.Euler();
const _z = new THREE.Vector3(0, 0, 1);
const _up = new THREE.Vector3(0, 1, 0);
const _col = new THREE.Color();

function rand(a, b) {
  return a + Math.random() * (b - a);
}

/* -------------------------------------------------------------------------- */

export class SparkSystem {
  constructor(scene, max = 180) {
    this.max = max;
    this.cursor = 0;
    const geo = new THREE.BoxGeometry(0.028, 0.028, 0.18);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      blending: THREE.AdditiveBlending,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      toneMapped: false,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.renderOrder = 5;
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < max; i++) {
      this.mesh.setMatrixAt(i, zero);
      this.mesh.setColorAt(i, _col.setRGB(1, 0.6, 0.2));
    }
    this.mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    scene.add(this.mesh);

    this.p = [];
    for (let i = 0; i < max; i++) {
      this.p.push({ life: 0, max: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, size: 1, gravity: 12, drag: 0.6, bounce: 0.35 });
    }
  }

  burst(origin, dir, count = 12, power = 1, opts = {}) {
    const speed = opts.speed ?? 5;
    const gravity = opts.gravity ?? 15;
    const size = opts.size ?? 1;
    const life = opts.life ?? 0.55;
    const spread = opts.spread ?? 0.85;
    const upBias = opts.up ?? 0.55;
    for (let k = 0; k < count; k++) {
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % this.max;
      const p = this.p[i];
      p.life = p.max = life * rand(0.45, 1.25);
      p.x = origin.x + rand(-0.08, 0.08);
      p.y = origin.y + rand(-0.06, 0.08);
      p.z = origin.z + rand(-0.08, 0.08);
      const sp = speed * rand(0.35, 1.25) * Math.sqrt(power);
      p.vx = dir.x * sp + rand(-1, 1) * spread * speed * 0.45;
      p.vy = dir.y * sp + rand(0.1, 1.2) * upBias * speed * 0.55;
      p.vz = dir.z * sp + rand(-1, 1) * spread * speed * 0.45;
      p.size = size * rand(0.55, 1.35);
      p.gravity = gravity;
      p.drag = 0.45;
      p.bounce = 0.32;
      // hot white-yellow flash cooling to orange
      const t = Math.random();
      if (t > 0.72) _col.setRGB(1.0, 0.93, 0.72);
      else if (t > 0.36) _col.setRGB(1.0, 0.68, 0.28);
      else _col.setRGB(1.0, 0.42, 0.12);
      this.mesh.setColorAt(i, _col);
    }
    this.mesh.instanceColor.needsUpdate = true;
  }

  update(dt, groundHeight) {
    const { p, mesh } = this;
    let any = false;
    for (let i = 0; i < this.max; i++) {
      const s = p[i];
      if (s.life <= 0) continue;
      any = true;
      s.life -= dt;
      if (s.life <= 0) {
        mesh.setMatrixAt(i, _m4.makeScale(0, 0, 0));
        continue;
      }
      s.vy -= s.gravity * dt;
      const drag = Math.exp(-s.drag * dt);
      s.vx *= drag;
      s.vz *= drag;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;
      const gh = groundHeight ? groundHeight(s.x, s.z) : 0;
      if (s.y < gh + 0.025 && s.vy < 0) {
        s.y = gh + 0.025;
        s.vy = -s.vy * s.bounce;
        s.vx *= 0.72;
        s.vz *= 0.72;
        if (Math.abs(s.vy) < 0.5) s.vy = 0;
      }
      const k = Math.min(1, s.life / s.max);
      const width = s.size * (0.4 + 0.6 * k);
      const len = s.size * (0.35 + 1.25 * Math.min(1, Math.hypot(s.vx, s.vy, s.vz) / 10));
      _v.set(s.vx, s.vy, s.vz);
      if (_v.lengthSq() > 0.0001) _v.normalize();
      else _v.copy(_z);
      _q.setFromUnitVectors(_z, _v);
      _v2.set(s.x, s.y, s.z);
      _s.set(width, width, len);
      _m4.compose(_v2, _q, _s);
      mesh.setMatrixAt(i, _m4);
    }
    if (any) mesh.instanceMatrix.needsUpdate = true;
  }

  clear() {
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < this.max; i++) {
      this.p[i].life = 0;
      this.mesh.setMatrixAt(i, zero);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

/* -------------------------------------------------------------------------- */

export class SmokeSystem {
  constructor(scene, max = 110) {
    this.max = max;
    this.cursor = 0;
    this.p = [];
    const positions = new Float32Array(max * 3);
    const aAlpha = new Float32Array(max);
    const aSize = new Float32Array(max);
    const aTone = new Float32Array(max);
    for (let i = 0; i < max; i++) {
      this.p.push({ life: 0, max: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, size: 1, grow: 2.5, drag: 0.8, alpha: 0.35, tone: 0.8 });
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(aAlpha, 1));
    geo.setAttribute('aSize', new THREE.BufferAttribute(aSize, 1));
    geo.setAttribute('aTone', new THREE.BufferAttribute(aTone, 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uScale: { value: 640 } },
      vertexShader: /* glsl */ `
        attribute float aAlpha;
        attribute float aSize;
        attribute float aTone;
        varying float vAlpha;
        varying float vTone;
        uniform float uScale;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp(aSize * uScale / max(1.0, -mv.z), 1.0, 110.0);
          vAlpha = aAlpha;
          vTone = aTone;
        }
      `,
      fragmentShader: /* glsl */ `
        varying float vAlpha;
        varying float vTone;
        void main() {
          vec2 c = gl_PointCoord - 0.5;
          float r = length(c) * 2.0;
          float a = smoothstep(1.0, 0.22, r);
          a *= a;
          if (a * vAlpha < 0.004) discard;
          vec3 col = mix(vec3(0.40, 0.40, 0.40), vec3(0.92, 0.90, 0.86), vTone);
          gl_FragColor = vec4(col, a * vAlpha);
        }
      `,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 3;
    scene.add(this.points);
    this.geo = geo;
    this.mat = mat;
  }

  setViewportHeight(h) {
    // Keep point sizes resolution independent. Assumes ~50° FOV.
    this.mat.uniforms.uScale.value = h * 0.92;
  }

  puff(origin, vel, count = 4, opts = {}) {
    for (let k = 0; k < count; k++) {
      const p = this.p[this.cursor];
      this.cursor = (this.cursor + 1) % this.max;
      p.life = p.max = (opts.life ?? 1.1) * rand(0.65, 1.35);
      p.x = origin.x + rand(-0.16, 0.16);
      p.y = origin.y + rand(-0.05, 0.12);
      p.z = origin.z + rand(-0.16, 0.16);
      p.vx = (vel?.x || 0) + rand(-0.55, 0.55) + (opts.spread ?? 0.7) * rand(-1, 1);
      p.vy = (vel?.y || 0) + rand(0.45, 1.5) * (opts.rise ?? 1);
      p.vz = (vel?.z || 0) + rand(-0.55, 0.55) + (opts.spread ?? 0.7) * rand(-1, 1);
      p.size = (opts.size ?? 0.55) * rand(0.65, 1.4);
      p.grow = opts.grow ?? 2.6;
      p.drag = opts.drag ?? 1.1;
      p.alpha = opts.alpha ?? 0.32;
      p.tone = opts.tone ?? 0.7;
    }
  }

  update(dt) {
    const pos = this.geo.attributes.position.array;
    const aA = this.geo.attributes.aAlpha.array;
    const aS = this.geo.attributes.aSize.array;
    const aT = this.geo.attributes.aTone.array;
    for (let i = 0; i < this.max; i++) {
      const p = this.p[i];
      if (p.life > 0) {
        p.life -= dt;
        const drag = Math.exp(-p.drag * dt);
        p.vx *= drag;
        p.vz *= drag;
        p.vy = p.vy * drag + 0.32 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        p.size += p.grow * dt;
        const k = Math.max(0, p.life / p.max);
        // fade in quickly, then out
        const fade = Math.min(1, (1 - k) * 7) * k * k;
        pos[i * 3] = p.x;
        pos[i * 3 + 1] = p.y;
        pos[i * 3 + 2] = p.z;
        aA[i] = p.alpha * fade;
        aS[i] = p.size;
        aT[i] = p.tone;
      } else {
        aA[i] = 0;
      }
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.aAlpha.needsUpdate = true;
    this.geo.attributes.aSize.needsUpdate = true;
    this.geo.attributes.aTone.needsUpdate = true;
  }

  clear() {
    for (const p of this.p) p.life = 0;
    this.geo.attributes.aAlpha.array.fill(0);
    this.geo.attributes.aAlpha.needsUpdate = true;
  }
}

/* -------------------------------------------------------------------------- */

export class GlassSystem {
  constructor(scene, max = 300) {
    this.max = max;
    this.cursor = 0;
    const geo = new THREE.BufferGeometry();
    // Irregular triangular shard with a little thickness/fold
    const verts = new Float32Array([
      0, 0, 0, 0.105, 0.012, 0.01, 0.028, 0.125, 0.018,
      0, 0, 0, 0.028, 0.125, 0.018, 0.012, 0.05, -0.022,
      0.105, 0.012, 0.01, 0.028, 0.125, 0.018, 0.07, 0.07, 0.025,
    ]);
    geo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
    geo.computeVertexNormals();
    const mat = new THREE.MeshPhysicalMaterial({
      color: 0xcfeaff,
      roughness: 0.06,
      metalness: 0.15,
      transparent: true,
      opacity: 0.58,
      side: THREE.DoubleSide,
      envMapIntensity: 2.4,
      clearcoat: 1,
      clearcoatRoughness: 0.04,
      depthWrite: false,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.renderOrder = 4;
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < max; i++) this.mesh.setMatrixAt(i, zero);
    scene.add(this.mesh);
    this.p = [];
    for (let i = 0; i < max; i++) {
      this.p.push({ life: 0, max: 4, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, size: 1, rx: 0, ry: 0, rz: 0, wx: 0, wy: 0, wz: 0, resting: false });
    }
  }

  /** Shatter a pane. `center` + quaternion describe the pane's world frame (local XY = pane plane). */
  shatterPane(center, quat, width, height, baseVel, count = 26) {
    for (let k = 0; k < count; k++) {
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % this.max;
      const p = this.p[i];
      p.life = p.max = rand(4.5, 8.0);
      const lx = rand(-0.5, 0.5) * width;
      const ly = rand(-0.5, 0.5) * height;
      _v.set(lx, ly, 0).applyQuaternion(quat);
      p.x = center.x + _v.x;
      p.y = center.y + _v.y;
      p.z = center.z + _v.z;
      _v2.set(rand(-1, 1), rand(-0.2, 1.2), rand(-1, 1)).applyQuaternion(quat);
      p.vx = (baseVel?.x || 0) + _v2.x * rand(1.1, 3.8);
      p.vy = (baseVel?.y || 0) + _v2.y * rand(1.2, 3.8) + rand(0.2, 1.4);
      p.vz = (baseVel?.z || 0) + _v2.z * rand(1.1, 3.8);
      p.size = rand(0.7, 2.3);
      p.rx = rand(0, 6.28);
      p.ry = rand(0, 6.28);
      p.rz = rand(0, 6.28);
      p.wx = rand(-11, 11);
      p.wy = rand(-11, 11);
      p.wz = rand(-11, 11);
      p.resting = false;
    }
  }

  update(dt, groundHeight) {
    const { p, mesh } = this;
    let any = false;
    for (let i = 0; i < this.max; i++) {
      const s = p[i];
      if (s.life <= 0) continue;
      any = true;
      s.life -= dt;
      if (s.life <= 0) {
        mesh.setMatrixAt(i, _m4.makeScale(0, 0, 0));
        continue;
      }
      const gh = groundHeight ? groundHeight(s.x, s.z) : 0;
      if (!s.resting) {
        s.vy -= 14.5 * dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.z += s.vz * dt;
        s.rx += s.wx * dt;
        s.ry += s.wy * dt;
        s.rz += s.wz * dt;
        if (s.y < gh + 0.03) {
          s.y = gh + 0.03;
          if (Math.abs(s.vy) > 1.4) {
            s.vy = -s.vy * 0.28;
            s.vx *= 0.55;
            s.vz *= 0.55;
            s.wx *= 0.5;
            s.wy *= 0.5;
            s.wz *= 0.5;
          } else {
            s.vy = 0;
            s.vx *= 0.8;
            s.vz *= 0.8;
            s.wx *= 0.75;
            s.wy *= 0.75;
            s.wz *= 0.75;
            if (Math.hypot(s.vx, s.vz) < 0.12) {
              s.resting = true;
              s.rx = -Math.PI / 2;
              s.ry = 0;
              s.rz = 0;
            }
          }
        }
      }
      const fade = Math.min(1, s.life / 0.8);
      _e.set(s.rx, s.ry, s.rz);
      _q.setFromEuler(_e);
      _v2.set(s.x, s.y, s.z);
      const sc = s.size * fade;
      _s.set(sc, sc, sc);
      _m4.compose(_v2, _q, _s);
      mesh.setMatrixAt(i, _m4);
    }
    if (any) mesh.instanceMatrix.needsUpdate = true;
  }

  clear() {
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < this.max; i++) {
      this.p[i].life = 0;
      this.mesh.setMatrixAt(i, zero);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

/* -------------------------------------------------------------------------- */

export class SkidMarks {
  constructor(scene, max = 720) {
    this.max = max;
    this.cursor = 0;
    this.prev = new Map();
    const tex = this.makeTexture();
    const geo = new THREE.PlaneGeometry(1, 1);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      opacity: 0.86,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
      color: 0x1b1d20,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.receiveShadow = false;
    this.zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < max; i++) this.mesh.setMatrixAt(i, this.zero);
    scene.add(this.mesh);
  }

  makeTexture() {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 128;
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, 64, 128);
    // rubber band with soft edges and longitudinal tread grooves
    for (let y = 0; y < 128; y++) {
      const g = ctx.createLinearGradient(0, 0, 64, 0);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(0.18, 'rgba(0,0,0,0.78)');
      g.addColorStop(0.5, 'rgba(0,0,0,0.94)');
      g.addColorStop(0.82, 'rgba(0,0,0,0.78)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, y, 64, 1);
    }
    ctx.globalCompositeOperation = 'destination-out';
    for (const x of [18, 32, 46]) {
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      ctx.fillRect(x, 0, 3, 128);
    }
    // break up the band a little so it doesn't look like printed stripes
    for (let i = 0; i < 46; i++) {
      ctx.fillStyle = `rgba(0,0,0,${0.05 + Math.random() * 0.12})`;
      ctx.fillRect(Math.random() * 64, Math.random() * 128, 2 + Math.random() * 5, 4 + Math.random() * 14);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 4;
    return tex;
  }

  resetWheel(key) {
    this.prev.delete(key);
  }

  add(key, x, z, normal, width, groundHeight) {
    const y = groundHeight(x, z);
    const p = this.prev.get(key);
    if (!p) {
      this.prev.set(key, { x, y, z, nx: normal.x, ny: normal.y, nz: normal.z });
      return;
    }
    const dx = x - p.x;
    const dz = z - p.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.075) return;
    if (dist > 1.5 || Math.abs(y - p.y) > 0.5) {
      this.prev.set(key, { x, y, z, nx: normal.x, ny: normal.y, nz: normal.z });
      return;
    }
    const mx = (x + p.x) * 0.5;
    const mz = (z + p.z) * 0.5;
    const my = (y + p.y) * 0.5 + 0.018;
    _v.set((normal.x + p.nx) * 0.5, (normal.y + p.ny) * 0.5, (normal.z + p.nz) * 0.5).normalize();
    _q.setFromUnitVectors(_up, _v);
    _e.set(0, Math.atan2(dx, dz), 0, 'YXZ');
    _q2.setFromEuler(_e);
    _q.multiply(_q2);
    _v2.set(mx, my, mz);
    _s.set(width, 1, dist + 0.06);
    _m4.compose(_v2, _q, _s);
    this.mesh.setMatrixAt(this.cursor, _m4);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.cursor = (this.cursor + 1) % this.max;
    this.prev.set(key, { x, y, z, nx: normal.x, ny: normal.y, nz: normal.z });
  }

  updateWheel(key, x, z, normal, groundHeight) {
    this.prev.set(key, { x, y: groundHeight(x, z), z, nx: normal.x, ny: normal.y, nz: normal.z });
  }

  clear() {
    for (let i = 0; i < this.max; i++) this.mesh.setMatrixAt(i, this.zero);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.cursor = 0;
    this.prev.clear();
  }
}

/* -------------------------------------------------------------------------- */

export class Effects {
  constructor(scene) {
    this.sparks = new SparkSystem(scene, 190);
    this.smoke = new SmokeSystem(scene, 110);
    this.glass = new GlassSystem(scene, 300);
    this.skids = new SkidMarks(scene, 760);
  }

  update(dt, groundHeight) {
    this.sparks.update(dt, groundHeight);
    this.smoke.update(dt);
    this.glass.update(dt, groundHeight);
  }

  clearMarks() {
    this.sparks.clear();
    this.smoke.clear();
    this.glass.clear();
    this.skids.clear();
  }
}
