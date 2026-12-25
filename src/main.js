/* ============================================================================
   CRASH LAB — main loop: renderer, camera rig, controls, HUD & audio glue.
   ========================================================================== */

import * as THREE from 'three';
import { World } from './world.js';
import { Effects } from './effects.js';
import { GameAudio } from './audio.js';
import { CarSession, clamp, damp } from './vehicle.js';
import { CAR_SPECS } from './carSpecs.js';

const $ = (id) => document.getElementById(id);

const CAM_MODES = [
  { id: 'chase', label: 'Chase', readout: 'CHASE CAM', fov: 52 },
  { id: 'cockpit', label: 'Cockpit', readout: 'COCKPIT CAM', fov: 64 },
  { id: 'bumper', label: 'Bumper', readout: 'BUMPER CAM', fov: 68 },
  { id: 'drone', label: 'Drone', readout: 'DRONE CAM', fov: 46 },
];

const _desiredPos = new THREE.Vector3();
const _lookTarget = new THREE.Vector3();
const _camPos = new THREE.Vector3();
const _camLook = new THREE.Vector3();
const _camDir = new THREE.Vector3();
const _bufSize = new THREE.Vector2();

function angleDelta(from, to) {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function boot() {
  /* ------------------------------- DOM refs ------------------------------ */
  const canvas = $('scene');
  const speedEl = $('speed-value');
  const gearEl = $('gear-value');
  const damageFill = $('damage-fill');
  const damageLabel = $('damage-label');
  const btnRepair = $('btn-repair');
  const btnSlowmo = $('btn-slowmo');
  const btnCamera = $('btn-camera');
  const btnVehicle = $('btn-vehicle');
  const btnReset = $('btn-reset');
  const slowmoState = $('slowmo-state');
  const cameraLabel = $('camera-label');
  const vehicleLabel = $('vehicle-label');
  const vehicleNext = $('vehicle-next');
  const cameraReadout = $('camera-readout-text');
  const vehicleReadout = $('vehicle-readout-text');
  const toastEl = $('event-toast');
  const toastTitle = $('toast-title');
  const toastDetail = $('toast-detail');
  const hintEl = $('touch-hint');
  const fpsEl = $('fps-value');
  const surfaceEl = $('surface-readout');
  const driveModeEl = $('drive-mode');
  const btnLeft = $('btn-left');
  const btnRight = $('btn-right');
  const btnGas = $('btn-gas');
  const btnBrake = $('btn-brake');

  /* ---------------------------- toast + hint ----------------------------- */
  let toastTimer = 0;
  function notify(title, detail = '', kind = 'default') {
    toastTitle.textContent = title;
    toastDetail.textContent = detail;
    toastEl.dataset.kind = kind;
    toastEl.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('is-visible'), 2600);
  }
  let hintHidden = false;
  function hideHint() {
    if (hintHidden) return;
    hintHidden = true;
    hintEl.classList.add('is-hidden');
  }
  const hintTimer = setTimeout(hideHint, 9000);
  void hintTimer;

  /* ------------------------------- renderer ------------------------------ */
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
    stencil: false,
  });
  const maxDpr = coarse ? 1.5 : 1.75;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.04;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = coarse ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(52, window.innerWidth / Math.max(1, window.innerHeight), 0.06, 1600);
  camera.position.set(0, 3.2, 31);

  const world = new World(scene, renderer);
  const effects = new Effects(scene);
  const audio = new GameAudio();

  function resize() {
    const w = window.innerWidth, h = window.innerHeight;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
    renderer.setSize(w, h, false);
    camera.aspect = w / Math.max(1, h);
    camera.updateProjectionMatrix();
    renderer.getDrawingBufferSize(_bufSize);
    effects.smoke.setViewportHeight(Math.max(240, _bufSize.y));
  }
  resize();
  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', () => setTimeout(resize, 150));

  const groundFn = (x, z) => world.groundHeight(x, z);

  /* ------------------------------ session -------------------------------- */
  let vehicleIndex = 0;
  let session = null;

  function updateVehicleHud() {
    const spec = CAR_SPECS[vehicleIndex];
    const year = document.createElement('span');
    year.className = 'veh-year';
    year.textContent = spec.short.split(' ')[0];
    vehicleLabel.textContent = '';
    vehicleLabel.append(year, ` ${spec.make}`);
    vehicleReadout.textContent = spec.full;
    const next = CAR_SPECS[(vehicleIndex + 1) % CAR_SPECS.length];
    vehicleNext.textContent = `Swap to ${next.short}`;
    const parts = spec.sub.split('·');
    driveModeEl.textContent = (parts[parts.length - 1] || 'RWD').trim();
  }

  function createSession(index) {
    if (session) session.dispose();
    vehicleIndex = ((index % CAR_SPECS.length) + CAR_SPECS.length) % CAR_SPECS.length;
    const spec = CAR_SPECS[vehicleIndex];
    session = new CarSession(spec, scene, world, effects, audio, { notify });
    camYaw = session.yaw;
    orbit.yaw = 0; orbit.pitch = 0; zoom = 1;
    camSnap = true;
    updateVehicleHud();
    return session;
  }

  /* ------------------------------ camera rig ----------------------------- */
  let camIndex = 0;
  let camYaw = 0;
  let camSnap = true;
  let fovCurrent = CAM_MODES[0].fov;
  let timeNow = 0;
  const orbit = { yaw: 0, pitch: 0 };
  let zoom = 1;

  createSession(0);

  function cycleCamera() {
    camIndex = (camIndex + 1) % CAM_MODES.length;
    camSnap = true;
    const mode = CAM_MODES[camIndex];
    cameraLabel.textContent = mode.label;
    cameraReadout.textContent = mode.readout;
    orbit.yaw = 0; orbit.pitch = 0;
    // fresh viewpoint for each mode, but keep zoom for the chase/drone pair
    if (mode.id === 'cockpit') zoom = 1;
  }

  function updateCamera(dt) {
    for (const _ of [0]) { /* keep block structure stable */ }
    const s = session;
    const mode = CAM_MODES[camIndex];
    const pos = s.pos;
    camYaw += angleDelta(camYaw, s.yaw) * (1 - Math.exp(-4.4 * dt));
    const speed01 = clamp(s.speedKmh / (s.spec.perf.vmax * 3.6), 0, 1);
    let desiredFov = mode.fov;

    if (mode.id === 'chase' || mode.id === 'drone') {
      const isDrone = mode.id === 'drone';
      const pitch = clamp((isDrone ? 0.5 : 0.255) + orbit.pitch, 0.035, 1.25);
      const dist = (isDrone ? 10.6 : 6.4) * zoom;
      const yawT = camYaw + orbit.yaw;
      const bx = Math.sin(yawT), bz = Math.cos(yawT);
      _desiredPos.set(
        pos.x + bx * Math.cos(pitch) * dist,
        pos.y + 0.7 + Math.sin(pitch) * dist,
        pos.z + bz * Math.cos(pitch) * dist
      );
      const gh = world.groundHeight(_desiredPos.x, _desiredPos.z) + 0.42;
      if (_desiredPos.y < gh) _desiredPos.y = gh;

      _lookTarget.set(
        pos.x - Math.sin(camYaw) * (isDrone ? 0.3 : 0.9),
        pos.y + 0.42,
        pos.z - Math.cos(camYaw) * (isDrone ? 0.3 : 0.9)
      );
      const kp = camSnap ? 1 : 1 - Math.exp(-(isDrone ? 5.5 : 10) * dt);
      const kl = camSnap ? 1 : 1 - Math.exp(-15 * dt);
      _camPos.lerp(_desiredPos, kp);
      _camLook.lerp(_lookTarget, kl);
      desiredFov += isDrone ? -speed01 * 3.5 : speed01 * 7.5;
    } else {
      const H0 = s.model ? s.model.H0 : 0.52;
      const rig = s.rig;
      const isCockpit = mode.id === 'cockpit';
      if (isCockpit) {
        const eyeY = s.d.beltY + 0.23 - H0;
        _desiredPos.set(-0.39, eyeY, 0.14);
        rig.localToWorld(_desiredPos);
        const p = clamp(orbit.pitch * 0.9 - 0.035, -0.8, 0.7);
        _camDir.set(-Math.sin(orbit.yaw) * Math.cos(p), -Math.sin(p), -Math.cos(orbit.yaw) * Math.cos(p)).normalize();
        _camDir.transformDirection(rig.matrixWorld);
        _lookTarget.copy(_desiredPos).addScaledVector(_camDir, 12);
        _camPos.copy(_desiredPos);
        _camLook.lerp(_lookTarget, camSnap ? 1 : 1 - Math.exp(-24 * dt));
        desiredFov += speed01 * 3;
      } else {
        const zF = s.model ? s.model.zF : 2.3;
        _desiredPos.set(0, 0.6 - H0 + 0.1, -zF - 0.46);
        rig.localToWorld(_desiredPos);
        const gh = world.groundHeight(_desiredPos.x, _desiredPos.z) + 0.28;
        if (_desiredPos.y < gh) _desiredPos.y = gh;
        const p = clamp(orbit.pitch * 0.9 + 0.02, -0.7, 0.7);
        _camDir.set(-Math.sin(orbit.yaw) * Math.cos(p), -Math.sin(p), -Math.cos(orbit.yaw) * Math.cos(p)).normalize();
        _camDir.transformDirection(rig.matrixWorld);
        _lookTarget.copy(_desiredPos).addScaledVector(_camDir, 12);
        _camPos.copy(_desiredPos);
        _camLook.lerp(_lookTarget, camSnap ? 1 : 1 - Math.exp(-22 * dt));
        desiredFov += speed01 * 6.5;
      }
    }

    // keep the camera inside the fenced pad and above the terrain
    _camPos.x = clamp(_camPos.x, -64, 48);
    _camPos.z = clamp(_camPos.z, -140, 74);
    const minY = world.groundHeight(_camPos.x, _camPos.z) + 0.28;
    if (_camPos.y < minY) _camPos.y = minY;

    fovCurrent = camSnap ? desiredFov : damp(fovCurrent, desiredFov, 4.5, dt);
    if (Math.abs(camera.fov - fovCurrent) > 0.005) {
      camera.fov = fovCurrent;
      camera.updateProjectionMatrix();
    }
    camera.position.copy(_camPos);
    camera.lookAt(_camLook);

    // crash shake
    const sh = s.shake;
    if (sh > 0.002) {
      const amp = Math.min(1.3, sh) * (mode.id === 'chase' || mode.id === 'drone' ? 0.12 : 0.045);
      const t = timeNow * 46;
      camera.position.x += Math.sin(t * 1.7) * amp;
      camera.position.y += Math.sin(t * 2.3 + 1.1) * amp * 0.8;
      camera.position.z += Math.cos(t * 1.9 + 0.4) * amp;
      camera.rotation.z += Math.sin(t * 2.6) * Math.min(0.02, sh * 0.01);
    }
    camSnap = false;
  }

  /* ------------------------------- inputs -------------------------------- */
  const keyState = { up: false, down: false, left: false, right: false, handbrake: false };
  const touch = { gas: false, brake: false, left: false, right: false };
  const KEYMAP = {
    KeyW: 'up', ArrowUp: 'up',
    KeyS: 'down', ArrowDown: 'down',
    KeyA: 'left', ArrowLeft: 'left',
    KeyD: 'right', ArrowRight: 'right',
    Space: 'handbrake',
  };

  function bindPedal(el, prop) {
    const down = (e) => {
      e.preventDefault();
      audio.init();
      hideHint();
      touch[prop] = true;
      el.classList.add('is-down');
      try { el.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    };
    const up = () => {
      touch[prop] = false;
      el.classList.remove('is-down');
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('lostpointercapture', up);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  bindPedal(btnLeft, 'left');
  bindPedal(btnRight, 'right');
  bindPedal(btnGas, 'gas');
  bindPedal(btnBrake, 'brake');

  function gatherInput() {
    return {
      throttle: (keyState.up || touch.gas) ? 1 : 0,
      brake: (keyState.down || touch.brake) ? 1 : 0,
      steer: ((keyState.left || touch.left) ? 1 : 0) - ((keyState.right || touch.right) ? 1 : 0),
      handbrake: keyState.handbrake,
    };
  }

  function updatePedalVisuals() {
    btnLeft.classList.toggle('is-down', keyState.left || touch.left);
    btnRight.classList.toggle('is-down', keyState.right || touch.right);
    btnGas.classList.toggle('is-down', keyState.up || touch.gas);
    btnBrake.classList.toggle('is-down', keyState.down || touch.brake);
  }

  window.addEventListener('keydown', (e) => {
    if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    audio.init();
    const mapped = KEYMAP[e.code];
    if (mapped) {
      keyState[mapped] = true;
      hideHint();
      e.preventDefault();
      return;
    }
    if (e.repeat) return;
    if (e.code === 'KeyC') { e.preventDefault(); audio.ui(); cycleCamera(); }
    else if (e.code === 'KeyV') { e.preventDefault(); audio.ui(); createSession(vehicleIndex + 1); notify('VEHICLE SWAPPED', `${session.spec.full} · ${session.spec.sub}`, 'default'); effects.clearMarks(); }
    else if (e.code === 'KeyR') { e.preventDefault(); audio.ui(); session.resetToGrid(); camYaw = session.yaw; camSnap = true; zoom = 1; orbit.yaw = 0; orbit.pitch = 0; }
    else if (e.code === 'KeyF') { e.preventDefault(); audio.ui(); session.repair(); camSnap = true; }
    else if (e.code === 'KeyT') { e.preventDefault(); audio.ui(); toggleSlowmo(); }
    else if (e.code === 'KeyM') { e.preventDefault(); audio.init(); audio.setMuted(!audio.muted); hideHint(); }
  });

  window.addEventListener('keyup', (e) => {
    const mapped = KEYMAP[e.code];
    if (mapped) {
      keyState[mapped] = false;
      if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
    }
  });

  window.addEventListener('blur', () => {
    for (const k in keyState) keyState[k] = false;
    for (const k in touch) touch[k] = false;
    pointers.clear();
    canvas.classList.remove('is-dragging');
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      for (const k in keyState) keyState[k] = false;
      for (const k in touch) touch[k] = false;
    }
    last = performance.now();
  });

  // Canvas orbit / zoom
  const pointers = new Map();
  let pinchDist = 0;
  canvas.addEventListener('pointerdown', (e) => {
    audio.init();
    hideHint();
    try { canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) canvas.classList.add('is-dragging');
    if (pointers.size === 2) {
      const pts = [...pointers.values()];
      pinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    }
  });
  canvas.addEventListener('pointermove', (e) => {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;
    if (pointers.size === 1) {
      orbit.yaw -= dx * 0.0062;
      orbit.pitch = clamp(orbit.pitch + dy * 0.0042, -0.18, 0.95);
    } else if (pointers.size === 2) {
      const pts = [...pointers.values()];
      const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      if (pinchDist > 1 && d > 1) zoom = clamp(zoom * (pinchDist / d), 0.55, 1.9);
      pinchDist = d;
    }
  });
  const endPointer = (e) => {
    pointers.delete(e.pointerId);
    pinchDist = 0;
    if (pointers.size === 0) canvas.classList.remove('is-dragging');
  };
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);
  canvas.addEventListener('lostpointercapture', endPointer);
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    zoom = clamp(zoom * (1 + e.deltaY * 0.0009), 0.55, 1.9);
    hideHint();
  }, { passive: false });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  // iOS Safari gesture events (pinch) — pointer events cover most, this catches the rest
  canvas.addEventListener('gesturestart', (e) => e.preventDefault());
  canvas.addEventListener('gesturechange', (e) => e.preventDefault());

  /* --------------------------- slow motion / buttons ---------------------- */
  let slowmo = false;
  let slowBlend = 1;

  function toggleSlowmo() {
    slowmo = !slowmo;
    btnSlowmo.classList.toggle('is-active', slowmo);
    slowmoState.textContent = slowmo ? 'On · 0.3×' : 'Off';
  }

  function doRepair() {
    audio.init(); audio.ui();
    session.repair();
    camSnap = true;
  }
  function doReset() {
    audio.init(); audio.ui();
    session.resetToGrid();
    effects.clearMarks();
    camYaw = session.yaw; camSnap = true;
    orbit.yaw = 0; orbit.pitch = 0; zoom = 1;
  }
  function doNextVehicle() {
    audio.init(); audio.ui();
    createSession(vehicleIndex + 1);
    effects.clearMarks();
    notify('VEHICLE SWAPPED', `${session.spec.full} · ${session.spec.sub}`, 'default');
  }

  const clickBlur = (fn) => (e) => { audio.init(); audio.ui(); fn(); if (e && e.currentTarget && e.currentTarget.blur) e.currentTarget.blur(); };
  btnRepair.addEventListener('click', clickBlur(doRepair));
  btnReset.addEventListener('click', clickBlur(doReset));
  btnVehicle.addEventListener('click', clickBlur(doNextVehicle));
  btnSlowmo.addEventListener('click', clickBlur(toggleSlowmo));
  btnCamera.addEventListener('click', clickBlur(cycleCamera));
  // flash the repair button while it acts
  btnRepair.addEventListener('pointerdown', () => btnRepair.classList.add('is-active'));
  btnRepair.addEventListener('pointerup', () => btnRepair.classList.remove('is-active'));
  btnRepair.addEventListener('pointercancel', () => btnRepair.classList.remove('is-active'));

  // first-gesture audio unlock
  window.addEventListener('pointerdown', () => audio.init(), { passive: true });

  /* -------------------------------- HUD ---------------------------------- */
  let lastSpeed = -1, lastGear = '', lastInteg = -1;
  let fpsFrames = 0, fpsTime = 0, surfaceTime = 0;

  function updateHud(dt) {
    const speed = Math.round(session.speedKmh);
    if (speed !== lastSpeed) {
      lastSpeed = speed;
      speedEl.textContent = String(Math.min(999, speed)).padStart(3, '0');
    }
    const gear = session.gear;
    if (gear !== lastGear) {
      lastGear = gear;
      gearEl.textContent = gear;
      gearEl.classList.toggle('is-reverse', gear === 'R');
      gearEl.classList.toggle('is-neutral', gear === 'N');
    }
    const integ = clamp(Math.round(session.integrity * 100), 0, 100);
    if (integ !== lastInteg) {
      lastInteg = integ;
      damageLabel.textContent = `INTEGRITY ${integ}%`;
      damageFill.style.transform = `scaleX(${(integ / 100).toFixed(3)})`;
      damageFill.style.background = integ > 66
        ? 'linear-gradient(90deg, #65e699, #c9ee6c)'
        : integ > 33
          ? 'linear-gradient(90deg, #ffd05c, #ff9a2e)'
          : 'linear-gradient(90deg, #ff8a66, #ff4636)';
    }
    // FPS (half-second window)
    fpsFrames++;
    fpsTime += dt;
    if (fpsTime >= 0.5) {
      fpsEl.textContent = String(Math.round(fpsFrames / fpsTime));
      fpsFrames = 0;
      fpsTime = 0;
    }
    surfaceTime += dt;
    if (surfaceTime >= 0.25) {
      surfaceTime = 0;
      surfaceEl.textContent = world.surfaceLabel(session.pos.x, session.pos.z);
    }
    updatePedalVisuals();
  }

  /* ------------------------------ main loop ------------------------------ */
  let last = performance.now();
  let started = false;

  function frame(now) {
    requestAnimationFrame(frame);
    const real = Math.max(0.0005, (now - last) / 1000);
    const raw = Math.min(0.05, real);
    last = now;
    timeNow += raw;
    slowBlend = damp(slowBlend, slowmo ? 0.3 : 1, 9, raw);
    const dt = raw * slowBlend;

    session.update(dt, gatherInput());
    effects.update(dt, groundFn);
    world.update(dt, camera);
    world.followSun(session.pos);
    updateCamera(raw);
    updateHud(real);
    audio.update({
      speed01: clamp(session.speedKmh / (session.spec.perf.vmax * 3.6), 0, 1),
      throttle: session.throttle,
      skid: session.skidLevel,
      scrape: session.scrapeLevel || 0,
      airborne: !session.grounded,
      active: true,
    });
    renderer.render(scene, camera);
    started = true;
  }

  // Expose a tiny debug handle for automated smoke checks (not used by gameplay).
  window.__CRASH_LAB__ = {
    get session() { return session; },
    get vehicleIndex() { return vehicleIndex; },
    get camMode() { return CAM_MODES[camIndex].id; },
    notify,
    get started() { return started; },
  };

  cameraLabel.textContent = CAM_MODES[camIndex].label;
  cameraReadout.textContent = CAM_MODES[camIndex].readout;
  updateCamera(0.016);
  requestAnimationFrame((t) => {
    last = t;
    frame(t);
  });
}

function showFatal(err) {
  const el = document.getElementById('fatal-error');
  if (!el) return;
  el.hidden = false;
  el.textContent = 'CRASH LAB failed to start.\n' + ((err && (err.stack || err.message)) || String(err));
  console.error(err);
}

try {
  boot();
} catch (err) {
  showFatal(err);
}
