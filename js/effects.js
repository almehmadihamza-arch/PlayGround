import * as THREE from 'three';
import { rand, clamp } from './utils.js';

const sparkVert = `
  attribute float aSize; attribute float aAlpha; attribute vec3 aColor;
  varying float vAlpha; varying vec3 vColor;
  uniform float uScale;
  void main(){
    vAlpha = aAlpha; vColor = aColor;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = clamp(aSize * uScale / max(0.5, -mv.z), 1.0, 90.0);
    gl_Position = projectionMatrix * mv;
  }`;
const sparkFrag = `
  varying float vAlpha; varying vec3 vColor;
  void main(){
    vec2 p = gl_PointCoord - 0.5; float d = length(p);
    float core = smoothstep(0.5, 0.02, d);
    float glow = smoothstep(0.5, 0.16, d);
    float a = (core * 0.75 + glow * 0.5) * vAlpha;
    if (a < 0.005) discard;
    gl_FragColor = vec4(vColor * (0.9 + core * 1.9), a);
  }`;

const dustVert = `
  attribute float aSize; attribute float aAlpha; attribute vec3 aColor;
  varying float vAlpha; varying vec3 vColor; uniform float uScale;
  void main(){
    vAlpha = aAlpha; vColor = aColor;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = clamp(aSize * uScale / max(0.5, -mv.z), 1.0, 260.0);
    gl_Position = projectionMatrix * mv;
  }`;
const dustFrag = `
  varying float vAlpha; varying vec3 vColor;
  void main(){
    vec2 p = gl_PointCoord - 0.5; float d = length(p);
    float a = smoothstep(0.5, 0.08, d) * vAlpha;
    if (a < 0.004) discard;
    gl_FragColor = vec4(vColor, a);
  }`;

class PointPool {
  constructor(scene, max, vertex, fragment, blending) {
    this.max = max; this.cursor = 0;
    this.pos = new Float32Array(max * 3); this.col = new Float32Array(max * 3);
    this.size = new Float32Array(max); this.alpha = new Float32Array(max);
    this.vel = new Float32Array(max * 3); this.life = new Float32Array(max); this.maxLife = new Float32Array(max);
    this.grav = new Float32Array(max); this.drag = new Float32Array(max); this.grow = new Float32Array(max);
    this.baseSize = new Float32Array(max); this.baseAlpha = new Float32Array(max);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    this.uniforms = { uScale: { value: 700 } };
    this.mat = new THREE.ShaderMaterial({ vertexShader: vertex, fragmentShader: fragment, uniforms: this.uniforms, transparent: true, depthWrite: false, blending });
    this.points = new THREE.Points(g, this.mat); this.points.frustumCulled = false; this.points.renderOrder = 8;
    scene.add(this.points);
    this.geo = g;
  }
  spawn(x, y, z, vx, vy, vz, life, size, color, gravity, drag, grow, alpha = 1) {
    const i = this.cursor; this.cursor = (this.cursor + 1) % this.max;
    const i3 = i * 3;
    this.pos[i3] = x; this.pos[i3 + 1] = y; this.pos[i3 + 2] = z;
    this.vel[i3] = vx; this.vel[i3 + 1] = vy; this.vel[i3 + 2] = vz;
    this.col[i3] = color[0]; this.col[i3 + 1] = color[1]; this.col[i3 + 2] = color[2];
    this.life[i] = life; this.maxLife[i] = life; this.baseSize[i] = size; this.size[i] = size; this.baseAlpha[i] = alpha; this.alpha[i] = alpha;
    this.grav[i] = gravity; this.drag[i] = drag; this.grow[i] = grow;
  }
  update(dt) {
    let any = false;
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) { if (this.alpha[i] !== 0) { this.alpha[i] = 0; this.size[i] = 0; any = true; } continue; }
      any = true;
      const i3 = i * 3; let l = this.life[i] - dt;
      if (l <= 0) { this.life[i] = 0; this.alpha[i] = 0; this.size[i] = 0; continue; }
      this.life[i] = l;
      const d = Math.exp(-this.drag[i] * dt);
      this.vel[i3] *= d; this.vel[i3 + 1] = this.vel[i3 + 1] * d - this.grav[i] * dt; this.vel[i3 + 2] *= d;
      this.pos[i3] += this.vel[i3] * dt; this.pos[i3 + 1] += this.vel[i3 + 1] * dt; this.pos[i3 + 2] += this.vel[i3 + 2] * dt;
      if (this.pos[i3 + 1] < 0.02 && this.grav[i] > 0) { this.pos[i3 + 1] = 0.02; this.vel[i3 + 1] *= -0.36; this.vel[i3] *= 0.7; this.vel[i3 + 2] *= 0.7; }
      const t = l / this.maxLife[i];
      this.alpha[i] = this.baseAlpha[i] * Math.min(1, t * 2.4) * (t > 0.7 ? (1 - t) / 0.3 : 1);
      this.size[i] = this.baseSize[i] * (1 + (1 - t) * this.grow[i]);
    }
    if (any) {
      this.geo.attributes.position.needsUpdate = true; this.geo.attributes.aColor.needsUpdate = true;
      this.geo.attributes.aSize.needsUpdate = true; this.geo.attributes.aAlpha.needsUpdate = true;
    }
  }
}

export class Effects {
  constructor(scene) {
    this.scene = scene;
    this.sparks = new PointPool(scene, 420, sparkVert, sparkFrag, THREE.AdditiveBlending);
    this.dust = new PointPool(scene, 150, dustVert, dustFrag, THREE.NormalBlending);

    // ---- glass shards (instanced) ----
    this.shardMax = 150;
    const sg = new THREE.TetrahedronGeometry(0.075, 0); sg.scale(1.1, 0.28, 1.6);
    const sMat = new THREE.MeshStandardMaterial({ color: 0xc7ecf8, roughness: 0.04, metalness: 0.35, transparent: true, opacity: 0.74, side: THREE.DoubleSide, envMapIntensity: 2.4, emissive: 0x274a5a, emissiveIntensity: 0.35, depthWrite: false });
    this.shards = new THREE.InstancedMesh(sg, sMat, this.shardMax); this.shards.frustumCulled = false; this.shards.renderOrder = 6; scene.add(this.shards);
    this.shardData = Array.from({ length: this.shardMax }, () => ({ life: 0, pos: new THREE.Vector3(), vel: new THREE.Vector3(), quat: new THREE.Quaternion(), axis: new THREE.Vector3(1, 0, 0), spin: 0, scale: 1 }));
    this.shardCursor = 0; this.shardDirty = false;
    this._dummy = new THREE.Object3D(); this._zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < this.shardMax; i++) this.shards.setMatrixAt(i, this._zero);
    this.shards.instanceMatrix.needsUpdate = true;

    // ---- skid marks (instanced ring buffer) ----
    this.skidMax = 720; this.skidCursor = 0;
    const kg = new THREE.PlaneGeometry(1, 1); kg.rotateX(-Math.PI / 2);
    const km = new THREE.MeshBasicMaterial({ color: 0x050608, transparent: true, opacity: 0.5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this.skids = new THREE.InstancedMesh(kg, km, this.skidMax); this.skids.frustumCulled = false; this.skids.renderOrder = 2; scene.add(this.skids);
    for (let i = 0; i < this.skidMax; i++) this.skids.setMatrixAt(i, this._zero);
    this.skids.instanceMatrix.needsUpdate = true;
    this._q = new THREE.Quaternion(); this._up = new THREE.Vector3(0, 1, 0);
    this.shakeBurst = 0;
  }

  emitSparks(pos, dir, count = 14, speed = 7, spread = 0.8, life = 0.55) {
    for (let i = 0; i < count; i++) {
      const vx = dir.x * speed * rand(0.3, 1) + rand(-spread, spread) * speed * 0.65;
      const vy = Math.abs(dir.y) * speed * rand(0.1, 0.7) + rand(0.6, 3.8);
      const vz = dir.z * speed * rand(0.3, 1) + rand(-spread, spread) * speed * 0.65;
      const heat = rand(0.7, 1);
      this.sparks.spawn(pos.x + rand(-0.12, 0.12), Math.max(0.04, pos.y + rand(-0.08, 0.1)), pos.z + rand(-0.12, 0.12), vx, vy, vz, life * rand(0.45, 1.15), rand(0.055, 0.11), [1.0, 0.55 + heat * 0.35, 0.2 + heat * 0.2], 12, 0.8, 0, 1);
    }
  }

  emitDust(pos, count = 6, color = [0.62, 0.56, 0.48], size = 0.9, spread = 1.2, alpha = 0.42) {
    for (let i = 0; i < count; i++) {
      this.dust.spawn(pos.x + rand(-0.4, 0.4), pos.y + rand(0.05, 0.35), pos.z + rand(-0.4, 0.4), rand(-spread, spread), rand(0.25, 1.3), rand(-spread, spread), rand(0.7, 1.6), size * rand(0.7, 1.25), color, -0.1, 1.6, 1.6, alpha);
    }
  }

  emitGlass(pos, count = 22, baseVel = new THREE.Vector3(), color = [0.78, 0.93, 1.0]) {
    for (let i = 0; i < count; i++) {
      const d = this.shardData[this.shardCursor]; const idx = this.shardCursor; this.shardCursor = (this.shardCursor + 1) % this.shardMax;
      d.pos.set(pos.x + rand(-0.25, 0.25), pos.y + rand(-0.15, 0.2), pos.z + rand(-0.25, 0.25));
      d.vel.set(rand(-2.6, 2.6) + baseVel.x * 0.55, rand(0.6, 4.6) + Math.max(0, baseVel.y) * 0.3, rand(-2.6, 2.6) + baseVel.z * 0.55);
      d.quat.set(rand(-1, 1), rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize();
      d.axis.set(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize(); d.spin = rand(6, 22);
      d.life = rand(0.9, 2.2); d.scale = rand(0.35, 1.1);
      if (i % 3 === 0) this.dust.spawn(d.pos.x, d.pos.y, d.pos.z, rand(-0.5, 0.5), rand(0.2, 0.7), rand(-0.5, 0.5), rand(0.3, 0.7), 0.22, color, 1, 2.0, 3.0, 0.35);
    }
  }

  addSkid(x, y, z, yaw, width, length) {
    const i = this.skidCursor; this.skidCursor = (this.skidCursor + 1) % this.skidMax;
    this._dummy.position.set(x, y + 0.016, z); this._dummy.rotation.set(0, yaw, 0); this._dummy.scale.set(width, 1, length); this._dummy.updateMatrix();
    this.skids.setMatrixAt(i, this._dummy.matrix); this.skids.instanceMatrix.needsUpdate = true;
  }

  clearSkids() { for (let i = 0; i < this.skidMax; i++) this.skids.setMatrixAt(i, this._zero); this.skids.instanceMatrix.needsUpdate = true; this.skidCursor = 0; }

  update(dt, camera, pixelHeight = 900) {
    const scale = pixelHeight * 0.9;
    this.sparks.uniforms.uScale.value = scale; this.dust.uniforms.uScale.value = scale;
    this.sparks.update(dt); this.dust.update(dt);
    // shards
    let dirty = false;
    const rot = new THREE.Quaternion();
    for (let i = 0; i < this.shardMax; i++) {
      const d = this.shardData[i];
      if (d.life <= 0) continue;
      dirty = true; d.life -= dt;
      if (d.life <= 0) { this.shards.setMatrixAt(i, this._zero); continue; }
      d.vel.y -= 9.8 * dt; d.pos.addScaledVector(d.vel, dt);
      const g = 0.04;
      if (d.pos.y < g) { d.pos.y = g; d.vel.y *= -0.28; d.vel.x *= 0.62; d.vel.z *= 0.62; d.spin *= 0.6; if (Math.abs(d.vel.y) < 0.4) d.vel.y = 0; }
      rot.setFromAxisAngle(d.axis, d.spin * dt); d.quat.premultiply(rot);
      const s = d.scale * Math.min(1, d.life * 4);
      this._dummy.position.copy(d.pos); this._dummy.quaternion.copy(d.quat); this._dummy.scale.setScalar(s); this._dummy.updateMatrix();
      this.shards.setMatrixAt(i, this._dummy.matrix);
    }
    if (dirty) this.shards.instanceMatrix.needsUpdate = true;
  }
}
