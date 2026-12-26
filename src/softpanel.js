import * as THREE from 'three';
import { clamp, hash1 } from './utils.js';

/**
 * A deformable sheet-metal panel. Every vertex carries:
 *   base + permanent crumple + damped elastic spring offset.
 * Impacts only affect vertices within a radius of the exact contact point.
 */
export class SoftPanel {
  constructor(vehicle, name, geometry, material, opts = {}) {
    this.vehicle = vehicle;
    this.name = name;
    this.geometry = geometry;
    this.material = material;
    this.origin = (opts.origin || new THREE.Vector3()).clone();
    this.bumper = opts.bumper || null;
    this.maxDent = opts.maxDent ?? 0.4;
    this.radiusScale = opts.radiusScale ?? 1;
    this.plasticity = opts.plasticity ?? 0.84;
    this.k = opts.k ?? 185;
    this.c = opts.c ?? 12.5;
    this.active = true;
    this.springing = false;
    this.dirty = true;
    this.hitCount = 0;
    this.totalDent = 0;

    const parent = opts.parent || vehicle.body;
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.castShadow = opts.castShadow !== false;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.userData.panel = name;
    this.mesh.userData.vehicle = vehicle;
    parent.add(this.mesh);

    const pos = geometry.attributes.position;
    this.base = new Float32Array(pos.array);
    const n = pos.count;
    this.perm = new Float32Array(n * 3);
    this.sp = new Float32Array(n * 3);
    this.sv = new Float32Array(n * 3);
    this.noise = new Float32Array(n);
    let seed = 0;
    for (let i = 0; i < name.length; i++) seed += name.charCodeAt(i);
    for (let i = 0; i < n; i++) {
      this.noise[i] = 0.55 + 0.9 * hash1(i * 2.713 + seed * 1.37);
    }
    this.attachments = [];
    this.crumpleColor = new THREE.Color();
  }

  /** Attach a trim group so it moves with the local deformation under its anchor. */
  addAttachment(object, maxDent = 0.3) {
    this.attachments.push({
      object, base: object.position.clone(), perm: new THREE.Vector3(), sp: new THREE.Vector3(),
      sv: new THREE.Vector3(), maxDent, active: true,
    });
    return object;
  }

  /**
   * @param hitLocal  contact point in vehicle space
   * @param dirLocal  direction the struck surface is pushed, in vehicle space
   * @param amount    peak inward travel in metres
   * @param radius    influence radius in metres (before panel radiusScale)
   */
  applyDent(hitLocal, dirLocal, amount, radius, seed = 1) {
    if (!this.active || amount <= 0.0005) return 0;
    const hx = hitLocal.x - this.origin.x;
    const hy = hitLocal.y - this.origin.y;
    const hz = hitLocal.z - this.origin.z;
    const dx0 = dirLocal.x, dy0 = dirLocal.y * 0.9, dz0 = dirLocal.z;
    const dl = Math.hypot(dx0, dy0, dz0) || 1;
    const dx = dx0 / dl, dy = dy0 / dl, dz = dz0 / dl;
    // perpendicular axis used for buckled folds and creases
    let px = -dz, py = 0.42, pz = dx;
    const pl = Math.hypot(px, py, pz) || 1;
    px /= pl; py /= pl; pz /= pl;

    const R = radius * this.radiusScale;
    const base = this.base, perm = this.perm, sv = this.sv, noise = this.noise;
    let affected = 0, maxW = 0;

    for (let i = 0, n = this.noise.length; i < n; i++) {
      const i3 = i * 3;
      const bx = base[i3], by = base[i3 + 1], bz = base[i3 + 2];
      const rx = bx - hx, ry = by - hy, rz = bz - hz;
      const d = Math.sqrt(rx * rx + ry * ry * 1.12 + rz * rz);
      if (d >= R) continue;
      let w = 1 - d / R;
      w = w * w * (3 - 2 * w);
      const nz = noise[i];
      const fold = Math.sin(bx * 9.3 + bz * 7.1 + by * 4.7 + seed * 2.1) *
                   Math.cos(bz * 6.2 - by * 11.4 + seed * 1.3);
      const k = amount * w * nz * this.plasticity;
      const foldAmt = amount * w * 0.24 * fold;
      let ox = perm[i3] + dx * k + px * foldAmt;
      let oy = perm[i3 + 1] + dy * k + py * foldAmt;
      let oz = perm[i3 + 2] + dz * k + pz * foldAmt;
      const len = Math.hypot(ox, oy, oz);
      if (len > this.maxDent) {
        const s = this.maxDent / len;
        ox *= s; oy *= s; oz *= s;
      }
      perm[i3] = ox; perm[i3 + 1] = oy; perm[i3 + 2] = oz;

      const ev = amount * w * 4.6 * (0.65 + 0.35 * nz);
      const jig = amount * w * 1.9 * Math.sin(seed * 3.7 + i * 0.91);
      sv[i3] += (dx + px * 0.34 * fold) * ev + px * jig * 0.35;
      sv[i3 + 1] += (dy + py * 0.34 * fold) * ev + py * jig * 0.35;
      sv[i3 + 2] += (dz + pz * 0.34 * fold) * ev + pz * jig * 0.35;
      affected++;
      if (w > maxW) maxW = w;
    }

    // move connected trim (lights, grille, handles, mirrors…) with the metal
    for (const a of this.attachments) {
      if (!a.active) continue;
      const rx = a.base.x - hx, ry = a.base.y - hy, rz = a.base.z - hz;
      const d = Math.sqrt(rx * rx + ry * ry * 1.12 + rz * rz);
      if (d >= R) continue;
      let w = 1 - d / R;
      w = w * w * (3 - 2 * w);
      const k = amount * w * 0.86;
      a.perm.x += dx * k + px * amount * w * 0.12;
      a.perm.y += dy * k + py * amount * w * 0.12;
      a.perm.z += dz * k + pz * amount * w * 0.12;
      if (a.perm.length() > a.maxDent) a.perm.setLength(a.maxDent);
      const ev = amount * w * 4.6;
      a.sv.x += dx * ev; a.sv.y += dy * ev; a.sv.z += dz * ev;
      affected++;
    }

    if (affected > 0) {
      this.springing = true;
      this.dirty = true;
      this.hitCount++;
      this.totalDent += amount * maxW;
    }
    return maxW;
  }

  /** Integrate elastic rebound. Call once per physics substep. */
  step(dt) {
    if (!this.active) return;
    if (this.springing) {
      const n = this.noise.length;
      const base = this.base, perm = this.perm, sp = this.sp, sv = this.sv;
      const k = this.k, c = this.c;
      let alive = false;
      for (let i = 0; i < n; i++) {
        const i3 = i * 3;
        let x = sp[i3], y = sp[i3 + 1], z = sp[i3 + 2];
        let vx = sv[i3], vy = sv[i3 + 1], vz = sv[i3 + 2];
        vx += (-k * x - c * vx) * dt; vy += (-k * y - c * vy) * dt; vz += (-k * z - c * vz) * dt;
        x += vx * dt; y += vy * dt; z += vz * dt;
        if (Math.abs(x) + Math.abs(y) + Math.abs(z) < 0.00035 && Math.abs(vx) + Math.abs(vy) + Math.abs(vz) < 0.006) {
          x = y = z = vx = vy = vz = 0;
        } else alive = true;
        sp[i3] = x; sp[i3 + 1] = y; sp[i3 + 2] = z;
        sv[i3] = vx; sv[i3 + 1] = vy; sv[i3 + 2] = vz;
      }
      this.springing = alive;
      this.dirty = true;
    }
    if (this.attachments.length) {
      let any = this.springing;
      for (const a of this.attachments) {
        if (!a.active) continue;
        const sv = a.sv, sp = a.sp;
        if (sv.lengthSq() + sp.lengthSq() > 1e-8) {
          sv.x += (-this.k * sp.x - this.c * sv.x) * dt;
          sv.y += (-this.k * sp.y - this.c * sv.y) * dt;
          sv.z += (-this.k * sp.z - this.c * sv.z) * dt;
          sp.x += sv.x * dt; sp.y += sv.y * dt; sp.z += sv.z * dt;
          if (sp.lengthSq() < 1e-8 && sv.lengthSq() < 1e-7) { sp.set(0, 0, 0); sv.set(0, 0, 0); }
          any = true;
        }
        a.object.position.copy(a.base).add(a.perm).add(a.sp);
      }
      if (any) this.dirty = true;
    }
  }

  /** Push deformed vertices & normals into the GPU buffer. */
  flush() {
    if (!this.dirty || !this.active) return;
    const pos = this.geometry.attributes.position;
    const arr = pos.array;
    const n = this.noise.length;
    const base = this.base, perm = this.perm, sp = this.sp;
    const maxSoft = this.maxDent * 1.12;
    for (let i = 0; i < n; i++) {
      const i3 = i * 3;
      let ox = perm[i3] + sp[i3], oy = perm[i3 + 1] + sp[i3 + 1], oz = perm[i3 + 2] + sp[i3 + 2];
      const len = Math.hypot(ox, oy, oz);
      if (len > maxSoft) { const s = maxSoft / len; ox *= s; oy *= s; oz *= s; }
      arr[i3] = base[i3] + ox; arr[i3 + 1] = base[i3 + 1] + oy; arr[i3 + 2] = base[i3 + 2] + oz;
    }
    pos.needsUpdate = true;
    this.geometry.computeVertexNormals();
    this.geometry.attributes.normal.needsUpdate = true;
    this.dirty = false;
  }

  dispose() {
    this.geometry.dispose();
  }
}
