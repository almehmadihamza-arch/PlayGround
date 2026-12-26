import * as THREE from 'three';
import { clamp, lerp, damp } from './utils.js';
import { wrapPi } from './collision.js';

/** Third-person chase camera with full 360° orbit, zoom, auto-recenter and shake. */
export class ChaseCamera {
  constructor(camera) {
    this.camera = camera;
    this.orbitYaw = 0;
    this.orbitPitch = 0.26;
    this.dist = 7.4;
    this.distTarget = 7.4;
    this.yaw = 0;
    this.dragIdle = 10;
    this.shake = 0;
    this.fov = 58;
    this.target = new THREE.Vector3(0, 1, 0);
    this.pos = new THREE.Vector3(0, 4, -8);
    this._desired = new THREE.Vector3();
    this._look = new THREE.Vector3();
    this.snap = true;
  }

  baseDist(car) {
    return clamp(car.spec.L * 1.36 + 0.95, 6.6, 9.6);
  }

  reset(car) {
    this.orbitYaw = 0;
    this.orbitPitch = 0.26;
    this.distTarget = this.baseDist(car);
    this.dist = this.distTarget;
    this.yaw = car.yaw;
    this.dragIdle = 10;
    this.shake = 0;
    this.snap = true;
  }

  onDrag(dx, dy) {
    this.orbitYaw = wrapPi(this.orbitYaw - dx * 0.0058);
    this.orbitPitch = clamp(this.orbitPitch + dy * 0.0042, -0.04, 1.12);
    this.dragIdle = 0;
  }

  onZoom(delta) {
    this.distTarget = clamp(this.distTarget + delta, 4.4, 15.5);
  }

  addShake(v) {
    this.shake = Math.min(1.5, Math.max(this.shake, v));
  }

  update(dt, car, map) {
    const speed = Math.abs(car.forwardSpeed);
    const perf = car.spec.perf;
    const speedRatio = clamp(speed / perf.topSpeed, 0, 1);

    // Follow heading; slow down while airborne so jumps read clearly.
    const follow = car.grounded ? 3.9 + speedRatio * 2.2 : 1.2;
    this.yaw += wrapPi(car.yaw - this.yaw) * (1 - Math.exp(-follow * dt));

    // Gently recenter the user orbit once driving resumes.
    this.dragIdle += dt;
    if (this.dragIdle > 2.4 && speed > 5) {
      this.orbitYaw = damp(this.orbitYaw, 0, 0.85, dt);
    }

    this.dist = damp(this.dist, this.distTarget, 6, dt);

    // Target sits on the car with a slight velocity look-ahead.
    const f = car.fwd;
    const lookAhead = Math.min(speed * 0.075, 2.1) * (car.forwardSpeed >= 0 ? 1 : -1);
    const tx = car.x + f.x * lookAhead * 0.35;
    const ty = car.y + 1.06;
    const tz = car.z + f.z * lookAhead * 0.35;
    if (this.snap) {
      this.target.set(tx, ty, tz);
      this.pos.set(tx - Math.sin(this.yaw) * this.dist * Math.cos(this.orbitPitch),
        ty + Math.sin(this.orbitPitch) * this.dist + 0.5,
        tz - Math.cos(this.yaw) * this.dist * Math.cos(this.orbitPitch));
      this.snap = false;
    }
    const tl = 1 - Math.exp(-11 * dt);
    this.target.x = lerp(this.target.x, tx, tl);
    this.target.y = lerp(this.target.y, ty, 1 - Math.exp(-7 * dt));
    this.target.z = lerp(this.target.z, tz, tl);

    const camYaw = this.yaw + this.orbitYaw;
    const hDist = Math.cos(this.orbitPitch) * this.dist;
    const dx = Math.sin(camYaw) * hDist;
    const dz = Math.cos(camYaw) * hDist;
    let desiredX = this.target.x - dx;
    let desiredZ = this.target.z - dz;
    let desiredY = this.target.y + Math.sin(this.orbitPitch) * this.dist + 0.55;
    const floor = map.groundHeight(desiredX, desiredZ) + 0.55;
    if (desiredY < floor) desiredY = floor;

    const pl = 1 - Math.exp(-16 * dt);
    this.pos.x = lerp(this.pos.x, desiredX, pl);
    this.pos.y = lerp(this.pos.y, desiredY, pl);
    this.pos.z = lerp(this.pos.z, desiredZ, pl);

    // look slightly ahead of the car
    this._look.set(car.x + f.x * lookAhead, car.y + 1.0, car.z + f.z * lookAhead);

    const cam = this.camera;
    cam.position.copy(this.pos);
    if (this.shake > 0.002) {
      const s = this.shake * this.shake;
      cam.position.x += (Math.random() - 0.5) * 0.42 * s;
      cam.position.y += (Math.random() - 0.5) * 0.32 * s;
      cam.position.z += (Math.random() - 0.5) * 0.42 * s;
      this.shake = Math.max(0, this.shake - dt * 2.6);
    }
    cam.lookAt(this._look);

    const targetFov = 57 + speedRatio * 8.5;
    if (Math.abs(targetFov - this.fov) > 0.03) {
      this.fov = damp(this.fov, targetFov, 4, dt);
      cam.fov = this.fov;
      cam.updateProjectionMatrix();
    }
  }
}
