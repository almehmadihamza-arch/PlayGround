import * as THREE from 'three';
import { clamp, lerp, rand, TAU, damp } from './utils.js';
import { buildWorld, heightAt } from './world.js';
import { Car } from './car.js';
import { Effects } from './effects.js';
import { GameAudio } from './audio.js';
import { PostFX } from './postfx.js';

// ============================================================
//  DOM handles
// ============================================================
const $ = (id) => document.getElementById(id);
const el = {
  canvas: $('scene'), loading: $('loading'), loadFill: $('load-fill'),
  speed: $('speed'), gear: $('gear'), rigYear: $('rig-year'), rigName: $('rig-name'),
  integrityFill: $('integrity-fill'), integrityVal: $('integrity-val'), fps: $('fps'),
  camLabel: $('cam-label'), vehLabel: $('veh-label'), testStrip: $('test-strip'),
  testLabel: $('test-label'), testReadout: $('test-readout'), toast: $('toast'), hint: $('hint'),
  fatal: $('fatal'), btnAudio: $('btn-audio'),
  tools: Array.from(document.querySelectorAll('.tool')),
};
const toolEl = {};
for (const b of el.tools) toolEl[b.dataset.action] = b;

let started = false;
function showFatal(err) {
  const msg = (err && (err.stack || err.message)) || String(err);
  if (el.fatal && !el.fatal.textContent) {
    el.fatal.hidden = false;
    el.fatal.textContent = 'APEX CRASH LAB failed to run.\n\n' + msg;
  }
  console.error('[APEX]', err);
}
window.addEventListener('error', (ev) => { showFatal(ev.error || ev.message); });
window.addEventListener('unhandledrejection', (ev) => { showFatal(ev.reason); });

// ============================================================
//  Module state
// ============================================================
let renderer, scene, camera, postfx, world, effects, audio;
let car = null, currentType = '90s';
const cars = {};
let quality, baseDpr = 1, renderScale = 1;
let slowmo = false, camMode = 0, testNo = 1;
let fpsEma = 16.7, fpsAvg = 60, lastT = 0, acc = 0;
let lastAdapt = 0, goodStreak = 0, lastHudT = 0;
let hintTimer = 0;

const CAM_MODES = ['CHASE', 'HOOD', 'COCKPIT', 'ORBIT'];
const SPAWN = { x: 0, z: 58.5, yaw: Math.PI };
const STEP = 1 / 120;

// Per-chassis dynamics. [1996 Senator GL] vs [2004 Meridian SE]
const DYN = {
  '90s': {
    accel: 5.55, top: 48.5, brake: 12.4, reverse: 3.5, maxReverse: 11.0,
    engineBrake: 0.85, drag: 0.00070, grip: 8.4, gripHB: 1.35, latMax: 8.9,
    steerMax: 0.60, steerRate: 3.7, steerReturn: 5.4,
    gearEdges: [0, 0.155, 0.30, 0.47, 0.66, 0.86, 1.02],
    idle: 820, redline: 6100, pitchGain: 0.0078, rollGain: 0.0104,
    heaveK: 105, heaveD: 11.5, shakeAmt: 1.0,
  },
  '00s': {
    accel: 5.95, top: 54.5, brake: 13.4, reverse: 3.8, maxReverse: 11.5,
    engineBrake: 0.80, drag: 0.00062, grip: 8.9, gripHB: 1.40, latMax: 9.3,
    steerMax: 0.58, steerRate: 3.9, steerReturn: 5.7,
    gearEdges: [0, 0.13, 0.25, 0.39, 0.55, 0.73, 0.90, 1.02],
    idle: 780, redline: 6400, pitchGain: 0.0072, rollGain: 0.0098,
    heaveK: 115, heaveD: 12.0, shakeAmt: 0.95,
  },
};

const PART_NAMES = {
  hood: 'HOOD', trunk: 'TRUNK LID', frontBumper: 'FRONT BUMPER', rearBumper: 'REAR BUMPER',
  doorFL: 'DOOR', doorFR: 'DOOR', doorRL: 'DOOR', doorRR: 'DOOR',
};

// Shared math scratch
const UPV = new THREE.Vector3(0, 1, 0);
const _p1 = new THREE.Vector3(), _p2 = new THREE.Vector3(), _p3 = new THREE.Vector3();
const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion();

// ============================================================
//  Run state
// ============================================================
const S = {
  spec: null, dyn: null, car: null,
  x: SPAWN.x, z: SPAWN.z, y: 0, vx: 0, vz: 0, vy: 0, yaw: SPAWN.yaw, yawRate: 0,
  steer: 0, throttle: 0, brake: 0, hb: 0,
  pitch: 0, roll: 0, heave: 0, heaveV: 0, climb: 0, prevClimb: 0,
  wheelLift: [0, 0, 0, 0],
  airborne: false, airTime: 0, groundY: 0,
  tumble: false, tumbleP: new THREE.Vector3(), tumbleV: new THREE.Vector3(), tumbleW: new THREE.Vector3(),
  tumbleQ: new THREE.Quaternion(), tumbleRest: 0,
  longAccel: 0, latAccel: 0, impactG: 0, lastImpactSpeed: 0, impactDecay: 0,
  status: 'READY', statusTimer: 0, hitCd: 0, scrapeCd: 0, roofCd: 0,
  skid: 0, skidLast: [null, null, null, null], smokeAcc: 0, dmgSmoke: 0,
  speed: 0, vLong: 0, speedKmh: 0, rpm: 850, gearIdx: 0, gearLabel: 'N',
  detachedSeen: new Set(), prevHealth: 100, prevPop: 0, prevShattered: 0, prevDetached: 0,
};

const input = { gas: false, brake: false, left: false, right: false, handbrake: false };
const keys = new Set();
const touchIn = { gas: false, brake: false, left: false, right: false };
const HELD_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space']);

function readInputs() {
  input.gas = keys.has('KeyW') || keys.has('ArrowUp') || touchIn.gas;
  input.brake = keys.has('KeyS') || keys.has('ArrowDown') || touchIn.brake;
  input.left = keys.has('KeyA') || keys.has('ArrowLeft') || touchIn.left;
  input.right = keys.has('KeyD') || keys.has('ArrowRight') || touchIn.right;
  input.handbrake = keys.has('Space');
}

// ============================================================
//  Toast queue
// ============================================================
const toastQ = [];
let toastBusy = false, toastTimer = 0;
function toast(msg, kind = '', dur = 1400) {
  if (toastQ.length >= 3) toastQ.shift();
  toastQ.push({ msg, kind, dur });
  if (!toastBusy) nextToast();
}
function nextToast() {
  const t = toastQ.shift();
  if (!t) { toastBusy = false; return; }
  toastBusy = true;
  el.toast.textContent = t.msg;
  el.toast.className = ('show ' + (t.kind || '')).trim();
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.toast.className = '';
    toastTimer = setTimeout(nextToast, 170);
  }, t.dur);
}

// ============================================================
//  Camera state
// ============================================================
const cam = {
  yawOff: 0, pitch: 0.27, dist: 7.6, orbitAng: 0, orbitSpeed: 0.2,
  pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: 56,
  shake: 0, init: false, dragIdle: 99,
};
let orbitPointers = 0, pinchDist = 0;

// ============================================================
//  Boot
// ============================================================
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));

async function loadFonts() {
  if (!document.fonts || !document.fonts.load) return;
  try {
    await Promise.all([
      document.fonts.load('800 40px "Barlow Condensed"'),
      document.fonts.load('700 40px "Barlow Condensed"'),
      document.fonts.load('600 40px "Barlow Condensed"'),
      document.fonts.load('400 16px "Inter"'),
      document.fonts.load('600 16px "Inter"'),
    ]);
    await document.fonts.ready;
  } catch (e) { /* fonts fall back to system faces */ }
}

function detectQuality() {
  const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  const uaMobile = /Android|iPhone|iPad|iPod|Mobile|Silk/i.test(navigator.userAgent || '');
  const touchCap = (navigator.maxTouchPoints || 0) > 1;
  const shortSide = Math.min(window.innerWidth, window.innerHeight);
  const mobile = !!(coarse || uaMobile || (touchCap && shortSide < 860));
  document.body.classList.toggle('touch-ui', mobile || shortSide < 700);
  const lowMem = (navigator.deviceMemory || 8) <= 4 || (navigator.hardwareConcurrency || 8) <= 4;
  return {
    mobile, high: !mobile && !lowMem,
    shadowSize: mobile || lowMem ? 1024 : 2048,
    samples: mobile ? 0 : 4,
    bloom: mobile ? 0.48 : 0.56,
    threshold: 0.86,
    exposure: 1.04,
    vignette: 0.42,
  };
}

async function boot() {
  const setP = (v, label) => {
    if (el.loadFill) el.loadFill.style.width = Math.round(v * 100) + '%';
    if (label) { const sub = document.querySelector('.load-sub'); if (sub) sub.textContent = label; }
  };
  try {
    setP(0.06, 'LOADING TYRES & TYPE');
    await loadFonts();
    await nextFrame();

    quality = detectQuality();
    baseDpr = Math.min(window.devicePixelRatio || 1, quality.mobile ? 1.6 : 2);

    renderer = new THREE.WebGLRenderer({
      canvas: el.canvas, antialias: false, alpha: false, stencil: false, depth: true,
      powerPreference: 'high-performance',
    });
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.autoClear = true;
    renderer.setClearColor(0x8da7c4, 1);

    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(56, window.innerWidth / Math.max(1, window.innerHeight), 0.12, 1400);
    camera.position.set(0, 3.4, 67);

    postfx = new PostFX(renderer, {
      samples: quality.samples, threshold: quality.threshold, bloom: quality.bloom,
      exposure: quality.exposure, vignette: quality.vignette, saturation: 1.07,
    });
    setP(0.2, 'SPOOLING BLOOM & SHADERS');
    await nextFrame();

    effects = new Effects(scene);
    audio = new GameAudio();

    setP(0.34, 'POURING CONCRETE');
    await nextFrame();
    world = buildWorld(renderer, scene, quality);

    setP(0.6, 'STAMPING 1996 SENATOR');
    await nextFrame();
    cars['90s'] = new Car('90s', scene, effects, audio, heightAt);

    setP(0.8, 'STAMPING 2004 MERIDIAN');
    await nextFrame();
    cars['00s'] = new Car('00s', scene, effects, audio, heightAt);

    setP(0.92, 'CALIBRATING SOFT-BODY SOLVER');
    await nextFrame();

    applySize();
    bindUI();
    selectVehicle('90s', true);

    // Compile shaders / warm up one frame before revealing the scene
    try { renderer.compile(scene, camera); } catch (err) { /* non-fatal */ }
    syncCarVisual(0.016);
    updateCamera(0.016, true);
    world.update(0.016, camera, car.root.position);
    postfx.render(scene, camera, 0.016);
    await nextFrame();
    setP(1, 'READY');
    await nextFrame();

    el.loading.classList.add('done');
    started = true;
    lastT = performance.now();
    requestAnimationFrame(frame);

    hintTimer = setTimeout(() => el.hint.classList.add('fade'), 14000);

    window.__APEX = {
      get state() { return S; }, get car() { return car; }, get cars() { return cars; },
      get world() { return world; }, get camera() { return camera; }, get scene() { return scene; },
      get renderer() { return renderer; }, get quality() { return quality; }, get input() { return input; },
      get tools() { return { toast, selectVehicle, repairAction, resetAction, switchVehicle, cycleCamera, toggleSlow }; },
      get cam() { return cam; },
    };
  } catch (err) {
    showFatal(err);
    const sub = document.querySelector('.load-sub');
    if (sub) sub.textContent = 'STARTUP FAILED';
  }
}

// ============================================================
//  Sizing
// ============================================================
function applySize() {
  if (!renderer || !postfx) return;
  const w = Math.max(320, window.innerWidth), h = Math.max(240, window.innerHeight);
  let dpr = baseDpr * renderScale;
  const maxPixels = quality.mobile ? 1.35e6 : 2.9e6;
  const total = w * h * dpr * dpr;
  if (total > maxPixels) dpr *= Math.sqrt(maxPixels / total);
  dpr = Math.max(0.55, dpr);
  renderer.setPixelRatio(dpr);
  renderer.setSize(w, h, false);
  if (camera) { camera.aspect = w / h; camera.updateProjectionMatrix(); }
  postfx.setSize(Math.max(2, Math.round(w * dpr)), Math.max(2, Math.round(h * dpr)));
}

// ============================================================
//  Vehicle selection / reset / repair
// ============================================================
function resetMotionToSpawn() {
  const y0 = heightAt(SPAWN.x, SPAWN.z);
  S.x = SPAWN.x; S.z = SPAWN.z; S.y = y0; S.groundY = y0;
  S.vx = 0; S.vz = 0; S.vy = 0; S.yaw = SPAWN.yaw; S.yawRate = 0;
  S.steer = 0; S.throttle = 0; S.brake = 0; S.hb = 0;
  S.pitch = 0; S.roll = 0; S.heave = 0; S.heaveV = 0; S.climb = 0; S.prevClimb = 0;
  S.wheelLift = [0, 0, 0, 0];
  S.airborne = false; S.airTime = 0;
  S.tumble = false; S.tumbleRest = 0; S.tumbleQ.identity(); S.tumbleW.set(0, 0, 0);
  S.longAccel = 0; S.latAccel = 0; S.impactG = 0; S.lastImpactSpeed = 0; S.impactDecay = 0;
  S.status = 'READY'; S.statusTimer = 0; S.hitCd = 0; S.scrapeCd = 0; S.roofCd = 0;
  S.skid = 0; S.skidLast = [null, null, null, null]; S.smokeAcc = 0; S.dmgSmoke = 0;
  S.speed = 0; S.vLong = 0; S.speedKmh = 0; S.rpm = S.dyn ? S.dyn.idle : 850; S.gearIdx = 0; S.gearLabel = 'N';
  S.detachedSeen = new Set(); S.prevHealth = 100; S.prevPop = 0; S.prevShattered = 0; S.prevDetached = 0;
  acc = 0;
}

function snapCamera(resetOrbit = true) {
  cam.yawOff = 0; cam.shake = 0; cam.init = false; cam.dragIdle = 99;
  if (resetOrbit) cam.orbitAng = 0;
  if (camMode === 0) { cam.pitch = 0.27; cam.dist = 7.6; }
  else if (camMode === 3) { cam.pitch = 0.34; cam.dist = 8.8; }
  cam.pos.set(NaN, NaN, NaN);
}

function selectVehicle(type, initial = false) {
  const outgoing = car;
  if (outgoing) { outgoing.repair(); outgoing.root.visible = false; }
  const next = cars[type];
  next.repair();
  next.root.visible = true;
  car = next; currentType = type;
  S.car = next; S.spec = next.spec; S.dyn = DYN[type];
  resetMotionToSpawn();
  next.placeAt(S.x, S.z, S.yaw, S.y);
  if (car.root.parent === scene) { /* already in scene */ }
  effects.clearSkids();
  car.updateVisuals(0.016, { pitch: 0, roll: 0, heave: 0, speed: 0, steer: 0, wheelLift: S.wheelLift });
  car.root.updateMatrixWorld(true);

  testNo = initial ? 1 : testNo + 1;
  camMode = 0;
  snapCamera(true);
  updateRigLabels();
  syncToolStates();
  hudCache.reset();
  if (!initial) toast(`SWITCHED · ${next.spec.year} ${next.spec.name} ${next.spec.trim}`, '', 1800);
}

function updateRigLabels() {
  if (!car) return;
  el.rigYear.textContent = car.spec.year;
  el.rigName.textContent = car.spec.name;
  el.vehLabel.textContent = `'${String(car.spec.year).slice(2)} SEDAN`;
  el.camLabel.textContent = CAM_MODES[camMode];
}

function syncToolStates() {
  if (toolEl.slow) toolEl.slow.classList.toggle('active', slowmo);
  if (toolEl.camera) toolEl.camera.classList.toggle('active', camMode !== 0);
  el.btnAudio.classList.toggle('muted', !!(audio && audio.muted));
}

function repairAction() {
  if (!car) return;
  const wasTumble = S.tumble;
  car.repair();
  if (wasTumble) {
    S.tumble = false; S.tumbleRest = 0; S.airborne = false; S.vy = 0;
    S.x = clamp(S.tumbleP.x, -63, 63); S.z = clamp(S.tumbleP.z, -95, 107);
    S.y = heightAt(S.x, S.z); S.groundY = S.y;
    S.vx = 0; S.vz = 0; S.yawRate = 0; S.steer = 0;
    car.tumble = false; car.tumbleQuat.identity();
    car.placeAt(S.x, S.z, S.yaw, S.y);
  } else if (S.airborne) {
    S.airborne = false; S.vy = 0; S.y = heightAt(S.x, S.z); S.groundY = S.y;
    S.vx *= 0.3; S.vz *= 0.3;
  }
  S.pitch = 0; S.roll = 0; S.heave = 0; S.heaveV = 0; S.climb = 0; S.prevClimb = 0;
  S.wheelLift = [0, 0, 0, 0];
  S.skidLast = [null, null, null, null]; S.skid = 0;
  S.detachedSeen = new Set(); S.prevHealth = 100; S.prevPop = 0; S.prevShattered = 0; S.prevDetached = 0;
  S.lastImpactSpeed = 0; S.impactDecay = 0; S.status = 'READY'; S.statusTimer = 0;
  effects.clearSkids();
  toast('VEHICLE REPAIRED · 100% INTEGRITY', '', 1400);
}

function resetAction() {
  if (!car) return;
  car.repair();
  car.tumble = false; car.tumbleQuat.identity();
  resetMotionToSpawn();
  car.placeAt(S.x, S.z, S.yaw, S.y);
  effects.clearSkids();
  testNo++;
  camMode = camMode === 3 ? 0 : camMode; // keep current view, re-centre it
  snapCamera(true);
  syncToolStates();
  hudCache.reset();
  toast(`RUN RESET · CRASH TEST ${String(testNo).padStart(2, '0')}`, '', 1400);
}

function switchVehicle() {
  if (!car) return;
  const next = currentType === '90s' ? '00s' : '90s';
  selectVehicle(next, false);
  toast(`SWITCHED · ${car.spec.year} ${car.spec.name}`, '', 1200);
}

function toggleSlow() {
  slowmo = !slowmo;
  syncToolStates();
  toast(slowmo ? 'SLOW MOTION · 0.32×' : 'REAL TIME', '', 1000);
}

function cycleCamera() {
  camMode = (camMode + 1) % CAM_MODES.length;
  cam.yawOff = 0; cam.init = false; cam.dragIdle = 99; cam.shake = 0;
  if (camMode === 0) { cam.pitch = 0.27; cam.dist = 7.6; }
  else if (camMode === 3) { cam.pitch = 0.34; cam.dist = 8.8; cam.orbitAng = 0; cam.orbitSpeed = 0.2; }
  el.camLabel.textContent = CAM_MODES[camMode];
  syncToolStates();
  toast('CAMERA · ' + CAM_MODES[camMode], '', 1000);
}

function toggleAudio() {
  if (!audio) return;
  audio.unlock();
  const muted = audio.toggleMute();
  syncToolStates();
  toast(muted ? 'SOUND OFF' : 'SOUND ON', '', 1000);
}

// ============================================================
//  Collision helpers
// ============================================================
function recordImpact(speed) {
  S.lastImpactSpeed = Math.max(S.lastImpactSpeed, speed);
  S.impactDecay = 0.9;
}

/** Resolve collisions for a grounded/airborne (non-tumbling) car. */
function resolveCollisions(dt) {
  if (!world) return;
  const fx = Math.sin(S.yaw), fz = Math.cos(S.yaw), rx = Math.cos(S.yaw), rz = -Math.sin(S.yaw);
  const spec = S.spec;
  const circles = [
    { off: 1.5, r: 0.94 }, { off: 0, r: 0.94 }, { off: -1.5, r: 0.94 },
  ];
  const obstacles = world.obstacles;

  for (let pass = 0; pass < 2; pass++) {
    for (let oi = 0; oi < obstacles.length; oi++) {
      const o = obstacles[oi];
      for (let ci = 0; ci < circles.length; ci++) {
        const c = circles[ci];
        const cx = S.x + fx * c.off, cz = S.z + fz * c.off;
        let nx = 0, nz = 0, pen = 0, dist = 0;
        if (o.type === 'box') {
          if (Math.abs(cx - o.x) > o.hx + c.r + 0.2 || Math.abs(cz - o.z) > o.hz + c.r + 0.2) continue;
          const qx = clamp(cx, o.x - o.hx, o.x + o.hx), qz = clamp(cz, o.z - o.hz, o.z + o.hz);
          const dx = cx - qx, dz = cz - qz, d2 = dx * dx + dz * dz;
          if (d2 > 1e-9) {
            if (d2 >= c.r * c.r) continue;
            dist = Math.sqrt(d2); nx = dx / dist; nz = dz / dist; pen = c.r - dist;
          } else {
            // circle centre inside the box: exit through nearest expanded face
            const sx = (o.hx + c.r) - Math.abs(cx - o.x), sz = (o.hz + c.r) - Math.abs(cz - o.z);
            if (sx < sz) { nx = cx >= o.x ? 1 : -1; nz = 0; pen = sx; } else { nx = 0; nz = cz >= o.z ? 1 : -1; pen = sz; }
          }
        } else if (o.type === 'pole') {
          const dx = cx - o.x, dz = cz - o.z, rr = c.r + o.r;
          if (Math.abs(dx) > rr || Math.abs(dz) > rr) continue;
          const d2 = dx * dx + dz * dz;
          if (d2 >= rr * rr) continue;
          dist = Math.sqrt(d2) || 1e-4; nx = dx / dist; nz = dz / dist; pen = rr - dist;
        } else continue;
        if (pen <= 0) continue;

        // positional correction
        const push = pass === 0 ? 0.72 : 1.0;
        S.x += nx * pen * push; S.z += nz * pen * push;

        // velocity response
        const vn = S.vx * nx + S.vz * nz;
        let fresh = false, impactSpeed = 0;
        if (vn < -0.02) {
          impactSpeed = -vn;
          const e = o.silent ? 0.04 : 0.16;
          S.vx -= (1 + e) * vn * nx; S.vz -= (1 + e) * vn * nz;
          // scrub tangential speed a little on contact
          const tx = -nz, tz = nx;
          const vt = S.vx * tx + S.vz * tz;
          const fric = Math.min(0.45, 0.1 + impactSpeed * 0.018);
          S.vx -= vt * fric * tx; S.vz -= vt * fric * tz;
          if (!o.silent && impactSpeed > 1.6) {
            const contactX = cx - nx * c.r * 0.92, contactZ = cz - nz * c.r * 0.92;
            if (S.hitCd <= 0) {
              S.hitCd = 0.11; fresh = true;
              recordImpact(impactSpeed);
              const relX = contactX - S.x, relZ = contactZ - S.z;
              const lx = clamp(relX * rx + relZ * rz, -spec.W, spec.W);
              const lz = clamp(relX * fx + relZ * fz, -2.32, 2.32);
              const dlx = -(nx * rx + nz * rz), dlz = -(nx * fx + nz * fz);
              car.velocityWorld.set(S.vx, 0, S.vz);
              car.applyImpact({
                localPoint: new THREE.Vector3(lx, 0.58, lz), localDir: new THREE.Vector3(dlx, 0, dlz),
                penetration: Math.min(0.55, pen + 0.06), normalSpeed: impactSpeed,
                kind: o.type === 'pole' ? 'pole' : 'box', poleRadius: o.r || 0.2,
              });
              cam.shake = Math.max(cam.shake, clamp(impactSpeed * 0.036, 0.06, 0.85) * S.dyn.shakeAmt);
              effects.emitSparks(new THREE.Vector3(contactX, S.y + 0.56, contactZ), new THREE.Vector3(nx, 0.25, nz),
                Math.min(16, Math.floor(4 + impactSpeed * 0.9)), Math.min(11, 3.5 + impactSpeed * 0.4), 0.8, 0.45);
              S.status = 'IMPACT'; S.statusTimer = 1.25; S.impactG = clamp(impactSpeed / 9.81 * 1.5, 1.2, 6);
            }
          }
        }

        // continuous grinding scrape along walls / poles
        if (!fresh && !o.silent && S.scrapeCd <= 0 && pass === 1) {
          const vt = Math.hypot(S.vx, S.vz);
          if (vt > 2.4) {
            S.scrapeCd = 0.07;
            const contactX = cx - nx * c.r * 0.94, contactZ = cz - nz * c.r * 0.94;
            const relX = contactX - S.x, relZ = contactZ - S.z;
            const lx = clamp(relX * rx + relZ * rz, -spec.W, spec.W);
            const lz = clamp(relX * fx + relZ * fz, -2.32, 2.32);
            const dlx = -(nx * rx + nz * rz), dlz = -(nx * fx + nz * fz);
            car.applyScrape(new THREE.Vector3(lx, 0.62, lz), new THREE.Vector3(dlx, 0, dlz), 0.12 + vt * 0.01, 'concrete');
            // tangent direction along the car's travel
            _v1.set(S.vx, 0, S.vz).normalize();
            effects.emitSparks(new THREE.Vector3(contactX, S.y + 0.6, contactZ), _v1.clone().multiplyScalar(0.6).addScaledVector(_v1.set(nx, 0.35, nz), 0.4),
              3 + Math.floor(vt * 0.25), 3.2 + vt * 0.16, 0.65, 0.32);
            S.vx *= 0.992; S.vz *= 0.992;
            S.status = 'SCRAPING'; S.statusTimer = Math.max(S.statusTimer, 0.35); S.impactG = Math.max(S.impactG, 0.55);
            cam.shake = Math.max(cam.shake, 0.05);
          }
        }
      }
    }
  }
}

/** Obstacle collisions while tumbling. */
function resolveTumbleCollisions() {
  if (!world) return;
  const p = S.tumbleP, v = S.tumbleV, w = S.tumbleW;
  const R = 1.02;
  for (const o of world.obstacles) {
    let nx = 0, nz = 0, pen = 0;
    if (o.type === 'box') {
      if (Math.abs(p.x - o.x) > o.hx + R || Math.abs(p.z - o.z) > o.hz + R) continue;
      const qx = clamp(p.x, o.x - o.hx, o.x + o.hx), qz = clamp(p.z, o.z - o.hz, o.z + o.hz);
      const dx = p.x - qx, dz = p.z - qz, d2 = dx * dx + dz * dz;
      if (d2 > 1e-9) {
        if (d2 >= R * R) continue;
        const dist = Math.sqrt(d2); nx = dx / dist; nz = dz / dist; pen = R - dist;
      } else {
        const sx = (o.hx + R) - Math.abs(p.x - o.x), sz = (o.hz + R) - Math.abs(p.z - o.z);
        if (sx < sz) { nx = p.x >= o.x ? 1 : -1; nz = 0; pen = sx; } else { nx = 0; nz = p.z >= o.z ? 1 : -1; pen = sz; }
      }
    } else if (o.type === 'pole') {
      const dx = p.x - o.x, dz = p.z - o.z, rr = R + o.r;
      const d2 = dx * dx + dz * dz;
      if (d2 >= rr * rr) continue;
      const dist = Math.sqrt(d2) || 1e-4; nx = dx / dist; nz = dz / dist; pen = rr - dist;
    } else continue;
    if (pen <= 0) continue;
    p.x += nx * pen; p.z += nz * pen;
    const vn = v.x * nx + v.z * nz;
    if (vn < 0) {
      const impact = -vn;
      v.x -= 1.32 * vn * nx; v.z -= 1.32 * vn * nz;
      v.x *= 0.8; v.z *= 0.8; w.multiplyScalar(0.7);
      if (impact > 2.4 && S.hitCd <= 0 && !o.silent) {
        S.hitCd = 0.14; recordImpact(impact * 0.8);
        const fx = Math.sin(S.yaw), fz = Math.cos(S.yaw), rx = Math.cos(S.yaw), rz = -Math.sin(S.yaw);
        const dlx = -(nx * rx + nz * rz), dlz = -(nx * fx + nz * fz);
        car.velocityWorld.set(v.x, 0, v.z);
        car.applyImpact({
          localPoint: new THREE.Vector3(rand(-0.5, 0.5), 0.72, rand(-1.4, 1.4)),
          localDir: new THREE.Vector3(dlx, 0, dlz), penetration: 0.25, normalSpeed: impact,
          kind: o.type === 'pole' ? 'pole' : 'box', poleRadius: o.r || 0.2,
        });
        effects.emitSparks(new THREE.Vector3(p.x - nx * R, S.groundY + 0.6, p.z - nz * R), new THREE.Vector3(nx, 0.3, nz), 10, 5, 0.8, 0.45);
        cam.shake = Math.max(cam.shake, 0.3);
      }
    }
  }
}

// ============================================================
//  Tumble / rollover simulation
// ============================================================
function startTumble(impact, latW) {
  if (S.tumble) return;
  const fx = Math.sin(S.yaw), fz = Math.cos(S.yaw), rx = Math.cos(S.yaw), rz = -Math.sin(S.yaw);
  S.tumble = true;
  car.tumble = true;
  S.tumbleP.set(S.x, S.y + car.COM, S.z);
  S.tumbleV.set(S.vx, 0.8, S.vz);
  S.tumbleQ.setFromAxisAngle(UPV, S.yaw);
  const vLongW = S.vx * fx + S.vz * fz;
  if (Math.abs(latW) > 1.5) {
    // roll over sideways, in the direction of the lateral slide
    const rollW = -Math.sign(latW) * clamp(1.6 + Math.abs(latW) * 0.5 + impact * 0.07, 1.8, 6.8);
    S.tumbleW.set(fx * rollW + rx * 0.35, rand(-0.4, 0.4), fz * rollW + rz * 0.35);
  } else {
    // pitch over nose / tail in the direction of travel
    const sgn = vLongW >= 0 ? 1 : -1;
    const pitchW = sgn * clamp(1.4 + Math.abs(vLongW) * 0.2 + impact * 0.1, 1.6, 6.4);
    S.tumbleW.set(rx * pitchW, rand(-0.35, 0.35), rz * pitchW);
  }
  S.tumbleRest = 0; S.roofCd = 0;
  S.vx = 0; S.vz = 0; S.vy = 0; S.airborne = false; S.yawRate = 0;
  S.status = 'ROLLOVER'; S.statusTimer = 2.2; S.impactG = clamp(impact / 9.81 * 1.2, 1.4, 5);
  S.steer = 0; S.throttle = 0; S.brake = 0; S.skid = 0;
  cam.shake = Math.max(cam.shake, clamp(impact * 0.055, 0.25, 0.9));
  if (audio) audio.crash(clamp(impact / 11, 0.4, 1), 'roll');
  toast('ROLLOVER!', 'bad', 1500);
}

function stepTumble(dt) {
  const p = S.tumbleP, v = S.tumbleV, w = S.tumbleW, q = S.tumbleQ;
  const dyn = S.dyn;

  // gravity + integration
  v.y -= 9.81 * dt;
  p.addScaledVector(v, dt);
  const wl = w.length();
  if (wl > 1e-4) {
    _q1.setFromAxisAngle(_v1.copy(w).multiplyScalar(1 / wl), wl * dt);
    q.premultiply(_q1); q.normalize();
  }
  p.x = clamp(p.x, -63.0, 63.0); p.z = clamp(p.z, -95.0, 107.0);

  resolveTumbleCollisions();

  // find the lowest of the 8 bounding corners for ground contact
  let minY = Infinity, lowX = 0, lowZ = 0;
  for (let sx = -1; sx <= 1; sx += 2) for (let sy = -1; sy <= 1; sy += 2) for (let sz = -1; sz <= 1; sz += 2) {
    _p1.set(sx * 0.86, sy * 0.68, sz * 2.12).applyQuaternion(q);
    if (_p1.y < minY) { minY = _p1.y; lowX = _p1.x; lowZ = _p1.z; }
  }
  const g = heightAt(p.x, p.z);
  const bottom = p.y + minY;
  const upY = _p2.set(0, 1, 0).applyQuaternion(q).y;

  if (bottom <= g) {
    p.y += g - bottom;
    // velocity of the contact corner
    _p3.set(lowX, minY, lowZ);
    _v2.copy(w).cross(_p3).add(v);
    const vc = _v2.y;
    if (vc < -3.2) {
      // Hard slam: absorb most of the corner's kinetic energy (plastic crumple)
      // instead of turning the corner's rotational speed into a huge linear bounce.
      const impact = -vc;
      recordImpact(impact * 0.55);
      const e = 0.07 + 0.07 * (1 - Math.abs(upY));
      const linDown = Math.max(0, -v.y);
      v.y = Math.min(3.2, linDown * e + Math.min(impact * 0.04, 0.9));
      v.x *= 0.80; v.z *= 0.80; w.multiplyScalar(0.68);
      // tipping / rolling in the direction of travel (omega = v x up-ish)
      const hsp = Math.hypot(v.x, v.z);
      if (hsp > 1.0) {
        w.x += v.z * 0.14; w.z -= v.x * 0.14;
      }
      if (impact > 3.2) {
        const cp = new THREE.Vector3(p.x + lowX, g + 0.1, p.z + lowZ);
        effects.emitDust(cp, Math.min(22, Math.floor(3 + impact)), [0.66, 0.63, 0.58], 0.85 + impact * 0.07, 1.5, 0.36);
        effects.emitSparks(cp.clone().setY(g + 0.05), new THREE.Vector3(rand(-1, 1), 0.6, rand(-1, 1)).normalize(),
          Math.min(26, Math.floor(5 + impact * 1.5)), 4 + impact * 0.35, 0.9, 0.55);
        cam.shake = Math.max(cam.shake, clamp(impact * 0.05, 0.1, 0.9));
        if (audio) audio.crash(clamp(impact / 12, 0.2, 1), 'ground');
        car.velocityWorld.set(v.x, 0, v.z);
        car.applyImpact({
          localPoint: new THREE.Vector3(clamp(rand(-0.6, 0.6), -0.8, 0.8), 0.45, clamp(rand(-1.5, 1.5), -2, 2)),
          localDir: new THREE.Vector3(-v.x * 0.04, 0, -v.z * 0.04), penetration: 0.2,
          normalSpeed: impact * 0.65 + 2.2, kind: 'ground',
        });
        if (upY < 0.34 && S.roofCd <= 0) {
          S.roofCd = 0.55;
          _p1.set(lowX, minY, lowZ).applyQuaternion(_q1.copy(q).invert());
          car.applyRoofImpact(impact * 1.35, clamp(_p1.x, -0.7, 0.7), clamp(_p1.z, -1.3, 1.3));
          toast('ROOF COLLAPSED', 'bad', 1500);
        }
      }
    } else {
      // Resting / sliding contact: never add bounce from the corner's spin.
      if (v.y < 0) v.y = 0;
      if (vc < 0) w.multiplyScalar(Math.exp(-7 * dt));
    }
    // continuous ground friction + rolling torque
    const fr = Math.exp(-3.1 * dt);
    v.x *= fr; v.z *= fr;
    w.multiplyScalar(Math.exp(-1.85 * dt));
    const hsp = Math.hypot(v.x, v.z);
    if (hsp > 1.5) {
      // Roll in the direction of travel: for velocity +z the body pitches +x,
      // so omega = (v.z, 0, -v.x) * k. This trades slide speed for tumble.
      _v1.set(v.x, 0, v.z).multiplyScalar(1 / hsp);
      w.x += _v1.z * hsp * 0.62 * dt; w.z -= _v1.x * hsp * 0.62 * dt;
    }
    // once at rest, recover
    if (v.lengthSq() < 1.2 && w.lengthSq() < 1.3) S.tumbleRest += dt; else S.tumbleRest = 0;
  } else {
    w.multiplyScalar(Math.exp(-0.12 * dt));
    S.tumbleRest = 0;
  }

  // update logical position for ground fx / readouts
  S.x = p.x; S.z = p.z;
  S.groundY = g; S.y = g + Math.max(0, bottom - g);
  S.speed = 0; S.vLong = 0; S.speedKmh = 0; S.skid = 0; S.airborne = false; S.yawRate = 0;
  S.rpm = damp(S.rpm, dyn.idle, 3, dt);
  S.gearLabel = 'N'; S.gearIdx = 0;
  S.pitch = 0; S.roll = 0; S.heave = 0; S.heaveV = 0;
  S.longAccel = damp(S.longAccel, 0, 6, dt); S.latAccel = damp(S.latAccel, 0, 6, dt);

  if (S.tumbleRest > 1.25) recoverUpright(true);
  if (p.y < -30) recoverUpright(true);
}

function recoverUpright(auto) {
  const g = heightAt(S.x, S.z);
  S.tumble = false; S.tumbleRest = 0; S.airborne = false; S.vy = 0;
  S.vx = 0; S.vz = 0; S.yawRate = 0; S.steer = 0; S.throttle = 0; S.brake = 0;
  S.y = g; S.groundY = g; S.climb = 0; S.prevClimb = 0;
  S.pitch = 0; S.roll = 0; S.heave = 0; S.heaveV = 0;
  S.wheelLift = [0, 0, 0, 0]; S.skidLast = [null, null, null, null]; S.skid = 0;
  S.status = 'READY'; S.statusTimer = 0;
  car.tumble = false; car.tumbleQuat.identity();
  car.placeAt(S.x, S.z, S.yaw, g);
  cam.shake = Math.max(cam.shake, 0.08);
  if (auto) toast('RECOVERY CREW · VEHICLE RIGHTED', 'warn', 1400);
}

// ============================================================
//  Landing
// ============================================================
function onLand(impactVy, latW, airTime) {
  const ip = Math.max(0, impactVy);
  const latAbs = Math.abs(latW);
  if (ip > 1.2) {
    S.heaveV -= ip * 0.055;
    cam.shake = Math.max(cam.shake, clamp(ip * 0.034, 0.03, 0.85) * S.dyn.shakeAmt);
    effects.emitDust(new THREE.Vector3(S.x, S.y + 0.06, S.z), Math.floor(2 + ip * 0.75), [0.68, 0.65, 0.6], 0.6 + ip * 0.05, 1.0 + ip * 0.07, 0.3);
    if (ip > 4.0) {
      effects.emitSparks(new THREE.Vector3(S.x, S.y + 0.05, S.z), new THREE.Vector3(rand(-0.7, 0.7), 0.55, rand(-0.7, 0.7)).normalize(),
        Math.min(28, Math.floor(ip * 1.6)), 3.5 + ip * 0.3, 1.0, 0.5);
      if (audio) audio.clank(0.6);
    }
  }
  S.status = 'IMPACT'; S.statusTimer = Math.max(S.statusTimer, 0.85); S.impactG = Math.max(S.impactG, clamp(ip / 9.81 * 1.5, 0.6, 5));
  car.velocityWorld.set(S.vx, 0, S.vz);
  if (ip > 5.6) {
    recordImpact(ip * 0.65);
    car.applyImpact({
      localPoint: new THREE.Vector3(0, 0.18, 0), localDir: new THREE.Vector3(0, 0, 0),
      penetration: 0.14, normalSpeed: ip, kind: 'ground',
    });
  }
  // decide whether the car tumbles
  const spd = Math.hypot(S.vx, S.vz);
  const trigger = (ip > 8.0 && airTime > 0.22 && (latAbs > 1.8 || spd > 8.2)) || latAbs > 6.0 || (spd > 17.5 && latAbs > 3.4);
  if (trigger) startTumble(ip, latW);
}

// ============================================================
//  Grounded vehicle physics
// ============================================================
function updateDrivetrain(vLong, dt) {
  const dyn = S.dyn, edges = dyn.gearEdges, absV = Math.abs(vLong);
  if (vLong < -0.35 && !S.airborne) {
    S.gearLabel = 'R';
    const frac = clamp(absV / dyn.maxReverse, 0, 1);
    const rt = dyn.idle + frac * (dyn.redline - dyn.idle) * 0.42 + S.throttle * 650;
    S.rpm = damp(S.rpm, rt, 7, dt);
    return;
  }
  let gi = clamp(S.gearIdx, 0, edges.length - 2);
  while (gi < edges.length - 2 && absV > dyn.top * edges[gi + 1]) gi++;
  while (gi > 0 && absV < dyn.top * edges[gi] * 0.80) gi--;
  S.gearIdx = gi;
  const frac = clamp((absV - dyn.top * edges[gi]) / (dyn.top * (edges[gi + 1] - edges[gi])), 0, 1);
  let rt = dyn.idle + frac * (dyn.redline - dyn.idle);
  if (S.throttle < 0.05 && absV < 1.2) rt = dyn.idle;
  if (S.airborne) rt = dyn.idle + S.throttle * 2100 + frac * 950;
  S.rpm = damp(S.rpm, Math.max(dyn.idle, rt), 6, dt);
  if (absV < 0.35 && S.throttle < 0.05) S.gearLabel = 'N';
  else S.gearLabel = 'D' + (gi + 1);
}

function updateGroundFx(dt) {
  const fx = Math.sin(S.yaw), fz = Math.cos(S.yaw), rx = Math.cos(S.yaw), rz = -Math.sin(S.yaw);
  const ground = !S.airborne;
  const vLatW = S.vx * rx + S.vz * rz;
  const vLongW = S.vx * fx + S.vz * fz;
  const latSlip = Math.abs(vLatW);
  const hbSlide = ground && S.hb > 0.45 && Math.abs(vLongW) > 2.2;
  const lockSlide = ground && S.brake > 0.85 && vLongW > 6.5;
  const launchSpin = ground && S.throttle > 0.8 && Math.abs(vLongW) > 0.15 && Math.abs(vLongW) < 8.5;

  let target = 0;
  if (ground) {
    target = clamp((latSlip - 1.9) / 4.2, 0, 1);
    if (hbSlide) target += 0.55;
    if (lockSlide) target += 0.35;
    if (launchSpin) target += 0.5 * (1 - clamp(Math.abs(vLongW) / 8.5, 0, 1));
    target = clamp(target, 0, 1);
  }
  // don't smear rubber when basically parked
  const move = clamp(Math.hypot(S.vx, S.vz) / 0.9, 0, 1);
  S.skid = damp(S.skid, target * move, 11, dt);
  const skid = S.skid;

  for (let i = 0; i < 4; i++) {
    const w = car.wheels[i];
    const front = i < 2;
    const wantMark = ground &&(
      front ? ((latSlip > 3.4 && skid > 0.45) || lockSlide) : (skid > 0.2 || latSlip > 2.6 || hbSlide || (lockSlide && Math.abs(vLongW) > 1.2) || (launchSpin && Math.abs(vLongW) > 1.0))
    );
    if (!wantMark) { S.skidLast[i] = null; continue; }
    const wx = S.x + rx * w.x + fx * w.z, wz = S.z + rz * w.x + fz * w.z;
    const wy = heightAt(wx, wz);
    const last = S.skidLast[i];
    if (!last) { S.skidLast[i] = { x: wx, z: wz, y: wy }; continue; }
    const dx = wx - last.x, dz = wz - last.z, d = Math.hypot(dx, dz);
    if (d < 0.085) continue;
    if (d < 1.5) {
      const strength = clamp(skid * 1.2 + latSlip * 0.07 + (lockSlide ? 0.35 : 0), 0.3, 1);
      const width = (front ? 0.2 : 0.215) * (0.62 + 0.38 * strength);
      effects.addSkid((wx + last.x) / 2, Math.max(wy, 0.015), (wz + last.z) / 2, Math.atan2(dx, dz), width, d + 0.075);
    }
    last.x = wx; last.z = wz; last.y = wy;
  }

  // tyre smoke
  if (ground && skid > 0.32) {
    S.smokeAcc += dt * (7 + skid * 26);
    while (S.smokeAcc >= 1) {
      S.smokeAcc -= 1;
      const w = car.wheels[Math.random() < 0.5 ? 2 : 3];
      const wx = S.x + rx * w.x + fx * w.z, wz = S.z + rz * w.x + fz * w.z;
      const tone = 0.66 + Math.random() * 0.08;
      effects.emitDust(new THREE.Vector3(wx, heightAt(wx, wz) + 0.1, wz), 1, [tone, tone, tone + 0.025], 0.5 + skid * 0.55, 0.65, 0.2 + skid * 0.15);
    }
  }

  // damaged engine / radiator steam
  if (car.integrity < 34) {
    S.dmgSmoke += dt;
    if (S.dmgSmoke > 0.085) {
      S.dmgSmoke = 0;
      const hx = S.x + fx * 1.72, hz = S.z + fz * 1.72;
      const sev = (34 - car.integrity) / 34;
      effects.emitDust(new THREE.Vector3(hx, S.y + 0.98, hz), 1, [0.66, 0.68, 0.72], 0.65 + sev * 0.4, 0.55, 0.26 + sev * 0.3);
    }
  }
}

function stepVehicle(dt) {
  const dyn = S.dyn, spec = S.spec, carC = S.car;
  S.hitCd = Math.max(0, S.hitCd - dt);
  S.scrapeCd = Math.max(0, S.scrapeCd - dt);
  S.roofCd = Math.max(0, S.roofCd - dt);
  S.statusTimer = Math.max(0, S.statusTimer - dt);
  if (S.impactDecay > 0) { S.impactDecay -= dt; if (S.impactDecay <= 0) S.lastImpactSpeed = 0; }

  if (S.tumble) { stepTumble(dt); return; }

  // ----- driver inputs -----
  const steerIn = clamp((input.left ? 1 : 0) - (input.right ? 1 : 0), -1, 1);
  if (steerIn !== 0) S.steer = clamp(S.steer + steerIn * dyn.steerRate * dt, -1, 1);
  else { const dec = dyn.steerReturn * 0.9 * dt; S.steer = Math.abs(S.steer) <= dec ? 0 : S.steer - Math.sign(S.steer) * dec; }
  S.throttle = damp(S.throttle, input.gas ? 1 : 0, 12, dt);
  S.brake = damp(S.brake, input.brake ? 1 : 0, 14, dt);
  S.hb = damp(S.hb, input.handbrake ? 1 : 0, 16, dt);

  // ----- body frame -----
  const fx = Math.sin(S.yaw), fz = Math.cos(S.yaw), rx = Math.cos(S.yaw), rz = -Math.sin(S.yaw);
  let vLong = S.vx * fx + S.vz * fz;
  let vLat = S.vx * rx + S.vz * rz;
  const prevVLong = vLong;
  const powerHealth = 1 - clamp((carC.integrity < 30 ? (30 - carC.integrity) / 30 * 0.35 : 0) + (carC.damage > 0.85 ? 0.2 : 0), 0, 0.55);

  if (!S.airborne) {
    let drive = 0;
    if (S.throttle > 0.004) {
      if (vLong >= -0.4) {
        const topF = clamp(1 - Math.max(0, vLong) / dyn.top, 0, 1.08);
        drive += S.throttle * dyn.accel * Math.pow(topF, 0.72) * powerHealth * (1 - 0.82 * S.hb);
      } else drive += S.throttle * dyn.brake * 0.8; // braking out of reverse
    }
    if (S.brake > 0.004) {
      if (vLong > 0.4) drive -= S.brake * dyn.brake;
      else {
        const revF = clamp(1 - Math.abs(Math.min(0, vLong)) / dyn.maxReverse, 0, 1);
        drive -= S.brake * dyn.reverse * Math.max(0.22, revF) * powerHealth * (1 - 0.82 * S.hb);
      }
    }
    vLong += drive * dt;
    // aerodynamic drag
    vLong -= vLong * Math.abs(vLong) * dyn.drag * 2.0 * dt;
    // rolling / engine braking / handbrake
    let resist = 0;
    if (S.throttle < 0.05) resist += dyn.engineBrake;
    if (S.brake < 0.05 && S.throttle >= 0.05) resist += 0.12;
    if (S.hb > 0.01) resist += S.hb * 5.0;
    if (resist > 0) {
      const dv = resist * dt;
      vLong = Math.abs(vLong) <= dv ? 0 : vLong - Math.sign(vLong) * dv;
    }
    if (vLong > dyn.top) vLong = damp(vLong, dyn.top, 3, dt);
    if (vLong < -dyn.maxReverse) vLong = damp(vLong, -dyn.maxReverse, 4, dt);

    // lateral grip (drops with handbrake -> drift)
    const grip = dyn.grip * (1 - (1 - dyn.gripHB / dyn.grip) * S.hb);
    vLat *= Math.exp(-grip * dt);
    if (Math.abs(vLat) < 0.02) vLat = 0;

    // world velocity from the OLD basis so yaw changes produce real slip
    S.vx = fx * vLong + rx * vLat;
    S.vz = fz * vLong + rz * vLat;

    // steering -> yaw rate, capped by available lateral grip
    const spdAbs = Math.abs(vLong);
    const steerAng = S.steer * dyn.steerMax / (1 + spdAbs * 0.052);
    let yawT = (vLong / spec.wheelbase) * Math.tan(steerAng);
    const latCap = dyn.latMax * (1 + 0.42 * S.hb);
    const yawCap = latCap / Math.max(2.0, spdAbs);
    yawT = clamp(yawT, -yawCap, yawCap);
    if (spdAbs < 0.8) yawT *= spdAbs / 0.8;
    S.yawRate = damp(S.yawRate, yawT, 9.5, dt);
    S.yaw += S.yawRate * dt;

    // gravity along the ground slope
    const hx = (heightAt(S.x + 0.65, S.z) - heightAt(S.x - 0.65, S.z)) / 1.3;
    const hz = (heightAt(S.x, S.z + 0.65) - heightAt(S.x, S.z - 0.65)) / 1.3;
    if (Math.hypot(hx, hz) < 0.8) { S.vx -= 9.81 * hx * dt * 0.92; S.vz -= 9.81 * hz * dt * 0.92; }
  } else {
    // airborne: ballistic, no traction
    S.airTime += dt;
    S.yawRate *= Math.exp(-0.9 * dt);
    S.yaw += S.yawRate * dt * 0.3;
    S.vx *= Math.exp(-0.03 * dt); S.vz *= Math.exp(-0.03 * dt);
  }

  // integrate position
  const px = S.x, pz = S.z;
  S.x += S.vx * dt; S.z += S.vz * dt;
  S.x = clamp(S.x, -63.2, 63.2); S.z = clamp(S.z, -95.2, 107.2);
  carC.velocityWorld.set(S.vx, 0, S.vz);

  // walls, barriers and poles
  resolveCollisions(dt);

  // ----- ground interaction -----
  const g = heightAt(S.x, S.z);
  if (!S.airborne) {
    if (g - S.y > 0.62) {
      // drove into a vertical face (side of cliff deck / ramp): treat as a wall
      const spd = Math.hypot(S.vx, S.vz);
      S.x = px; S.z = pz;
      if (spd > 1.0) {
        const inv = 1 / spd, nx = -S.vx * inv, nz = -S.vz * inv;
        const nfx = Math.sin(S.yaw), nfz = Math.cos(S.yaw), nrx = Math.cos(S.yaw), nrz = -Math.sin(S.yaw);
        if (spd > 1.8 && S.hitCd <= 0) {
          S.hitCd = 0.15; recordImpact(spd);
          const travelFwd = (-nx) * nfx + (-nz) * nfz;
          const lx = clamp(((-nx) * nrx + (-nz) * nrz) * 1.1, -0.85, 0.85);
          const lz = travelFwd >= 0 ? 2.16 : -2.16;
          const dlx = -(nx * nrx + nz * nrz), dlz = -(nx * nfx + nz * nfz);
          carC.applyImpact({
            localPoint: new THREE.Vector3(lx, 0.6, lz), localDir: new THREE.Vector3(dlx, 0, dlz),
            penetration: 0.24, normalSpeed: spd, kind: 'box',
          });
          cam.shake = Math.max(cam.shake, clamp(spd * 0.035, 0.05, 0.75));
          effects.emitSparks(new THREE.Vector3(S.x - nx * 1.6, S.y + 0.6, S.z - nz * 1.6), new THREE.Vector3(nx, 0.3, nz), 10, 5, 0.8, 0.4);
          S.status = 'IMPACT'; S.statusTimer = 1.1; S.impactG = clamp(spd / 9.81 * 1.4, 1, 4);
        }
        S.vx *= -0.12; S.vz *= -0.12;
      } else { S.vx = 0; S.vz = 0; }
      S.y = heightAt(S.x, S.z); S.groundY = S.y; S.climb = 0; S.prevClimb = 0;
    } else if (g >= S.y) {
      // rolling over rising ground (ramp or bump)
      S.climb = (g - S.y) / dt; S.y = g; S.groundY = g;
    } else {
      const drop = S.y - g;
      if (drop > 0.14) {
        // ground fell away: launch / drive off an edge
        S.airborne = true; S.airTime = 0;
        S.vy = clamp(S.climb, 0, 11.5);
        if (drop > 0.5) S.vy = clamp(S.climb, -0.1, 11.5);
        S.prevClimb = S.climb; S.climb = 0;
      } else { S.climb = (g - S.y) / dt; S.y = g; S.groundY = g; }
    }
  } else {
    S.vy -= 9.81 * dt;
    S.y += S.vy * dt;
    if (S.y <= g) {
      const impactVy = -S.vy;
      const nfx = Math.sin(S.yaw), nfz = Math.cos(S.yaw), nrx = Math.cos(S.yaw), nrz = -Math.sin(S.yaw);
      const latW = S.vx * nrx + S.vz * nrz;
      const airT = S.airTime;
      S.y = g; S.groundY = g; S.vy = 0; S.airborne = false; S.climb = 0; S.prevClimb = 0;
      onLand(impactVy, latW, airT);
    }
  }
  if (S.tumble) { S.speed = 0; S.vLong = 0; return; }

  // post-step body values
  const nfx = Math.sin(S.yaw), nfz = Math.cos(S.yaw), nrx = Math.cos(S.yaw), nrz = -Math.sin(S.yaw);
  const longNow = S.vx * nfx + S.vz * nfz;
  const latNow = S.vx * nrx + S.vz * nrz;
  S.vLong = longNow; S.speed = Math.abs(longNow);
  S.speedKmh = S.speed * 3.6;

  const aLong = clamp((longNow - prevVLong) / dt, -26, 18);
  S.longAccel = damp(S.longAccel, S.airborne ? 0 : aLong, 9, dt);
  S.latAccel = damp(S.latAccel, S.airborne ? 0 : (longNow * S.yawRate), 9, dt);

  // chassis pitch / roll
  if (!S.airborne) {
    S.pitch = damp(S.pitch, clamp(-S.longAccel * dyn.pitchGain, -0.075, 0.09), 8, dt);
    S.roll = damp(S.roll, clamp(S.latAccel * dyn.rollGain, -0.09, 0.09), 9, dt);
  } else {
    S.pitch = damp(S.pitch, clamp(-S.vy * 0.016 + 0.02, -0.11, 0.1), 2.2, dt);
    S.roll = damp(S.roll, 0, 2.5, dt);
  }

  // suspension heave spring
  const climbAcc = clamp((S.climb - S.prevClimb) / dt, -20, 20);
  S.prevClimb = S.climb;
  const heaveA = -dyn.heaveK * S.heave - dyn.heaveD * S.heaveV - (S.airborne ? 0 : clamp(climbAcc, -9, 9) * 0.022);
  S.heaveV += heaveA * dt; S.heave = clamp(S.heave + S.heaveV * dt, -0.22, 0.16);

  // independent wheel travel (suspension)
  for (let i = 0; i < 4; i++) {
    const w = carC.wheels[i];
    let target = -0.12; // droop when airborne
    if (!S.airborne) {
      const wx = S.x + nrx * w.x + nfx * w.z, wz = S.z + nrz * w.x + nfz * w.z;
      target = clamp(heightAt(wx, wz) - S.groundY, -0.2, 0.34);
    }
    S.wheelLift[i] = damp(S.wheelLift[i], target, 20, dt);
  }

  updateDrivetrain(longNow, dt);
  updateGroundFx(dt);
}

// ============================================================
//  Visual sync
// ============================================================
function syncCarVisual(dt) {
  if (!car) return;
  if (S.tumble) {
    _q1.setFromAxisAngle(UPV, -S.yaw);
    car.tumbleQuat.copy(_q1).multiply(S.tumbleQ);
    car.tumble = true;
    car.root.position.copy(S.tumbleP);
    car.root.rotation.set(0, S.yaw, 0);
  } else {
    car.tumble = false;
    car.root.position.set(S.x, S.y + car.COM, S.z);
    car.root.rotation.set(0, S.yaw, 0);
  }
  car.updateVisuals(dt, {
    pitch: S.pitch, roll: S.roll, heave: S.heave,
    speed: S.tumble ? 0 : S.vLong, steer: S.steer, wheelLift: S.wheelLift,
  });
  car.root.updateMatrixWorld(true);
}

// ============================================================
//  Camera
// ============================================================
function updateCamera(dt, snap = false) {
  if (!car) return;
  const px = S.x, pz = S.z;
  const baseY = S.tumble ? S.tumbleP.y - car.COM : S.y;
  let desiredFov = 56;

  if (camMode === 1 || camMode === 2) {
    // rigid mounts: hood or cockpit
    const mount = car.model.cameraMounts[camMode === 1 ? 'hood' : 'interior'];
    _p1.copy(mount.pos); car.model.root.localToWorld(_p1);
    _p2.copy(mount.look); car.model.root.localToWorld(_p2);
    cam.pos.copy(_p1); cam.look.copy(_p2);
    camera.position.copy(_p1);
    camera.lookAt(_p2);
    desiredFov = camMode === 1 ? 62 : 68;
    const nf = damp(camera.fov, desiredFov, 6, dt);
    if (Math.abs(nf - camera.fov) > 0.01) { camera.fov = nf; camera.updateProjectionMatrix(); }
    cam.init = false;
    return;
  }

  cam.dragIdle += dt;
  const target = _p1.set(px, baseY + 0.45 + 0.62, pz);
  if (camMode === 0) {
    // auto re-centre behind the car after the player stops dragging
    if (orbitPointers === 0 && cam.dragIdle > 2.4) cam.yawOff = damp(cam.yawOff, 0, 1.8, dt);
    target.x += S.vx * 0.045; target.z += S.vz * 0.045;
    const az = S.yaw + cam.yawOff;
    const cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
    const want = _p2.set(target.x - Math.sin(az) * cp * cam.dist, target.y + sp * cam.dist, target.z - Math.cos(az) * cp * cam.dist);
    const gmin = heightAt(want.x, want.z) + 0.42; if (want.y < gmin) want.y = gmin;
    if (!cam.init || snap) { cam.pos.copy(want); cam.look.copy(target); cam.init = true; }
    else {
      const kxz = 1 - Math.exp(-7.2 * dt), ky = 1 - Math.exp(-6.2 * dt), kl = 1 - Math.exp(-13 * dt);
      cam.pos.x = lerp(cam.pos.x, want.x, kxz); cam.pos.z = lerp(cam.pos.z, want.z, kxz); cam.pos.y = lerp(cam.pos.y, want.y, ky);
      cam.look.lerp(target, kl);
    }
    desiredFov = 55 + clamp(Math.abs(S.vLong) / 50, 0, 1) * 9;
  } else {
    // ORBIT: slow showcase rotation around the car, drag to look around
    if (orbitPointers === 0 && cam.dragIdle > 1.0) cam.orbitAng += cam.orbitSpeed * dt;
    const a = cam.orbitAng + cam.yawOff;
    const cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
    const want = _p2.set(target.x + Math.sin(a) * cp * cam.dist, target.y + sp * cam.dist, target.z + Math.cos(a) * cp * cam.dist);
    const gmin = heightAt(want.x, want.z) + 0.42; if (want.y < gmin) want.y = gmin;
    if (!cam.init || snap) { cam.pos.copy(want); cam.look.copy(target); cam.init = true; }
    else {
      cam.pos.lerp(want, 1 - Math.exp(-6.5 * dt));
      cam.look.lerp(target, 1 - Math.exp(-10 * dt));
    }
    desiredFov = 46;
  }

  camera.position.copy(cam.pos);
  // crash shake
  if (cam.shake > 0.0015) {
    const s = cam.shake;
    camera.position.x += (Math.random() - 0.5) * s;
    camera.position.y += (Math.random() - 0.5) * s * 0.7;
    camera.position.z += (Math.random() - 0.5) * s;
    cam.shake *= Math.exp(-6.8 * dt);
    if (cam.shake < 0.0015) cam.shake = 0;
  }
  camera.lookAt(cam.look);
  if (cam.shake > 0.002) camera.rotation.z += (Math.random() - 0.5) * cam.shake * 0.035;
  const nf = damp(camera.fov, desiredFov, 4.5, dt);
  if (Math.abs(nf - camera.fov) > 0.01) { camera.fov = nf; camera.updateProjectionMatrix(); }
}

// ============================================================
//  HUD
// ============================================================
const hudCache = {
  speed: null, gear: null, gearCls: null, integ: null, fps: null, readout: null, test: null, danger: null, rig: null,
  reset() { this.speed = this.gear = this.gearCls = this.integ = this.fps = this.readout = this.test = this.danger = this.rig = null; },
};
const _hud = {};

function updateHud(dt) {
  if (!car) return;
  // FPS
  lastHudT += dt;
  if (lastHudT > 0.22) {
    lastHudT = 0;
    const ft = `${Math.round(fpsAvg)} FPS`;
    if (hudCache.fps !== ft) { hudCache.fps = ft; el.fps.textContent = ft; }
    adaptQuality();
  }

  const kmh = S.tumble ? 0 : Math.round(Math.abs(S.vLong) * 3.6);
  const spdT = String(Math.min(999, kmh)).padStart(3, '0');
  if (hudCache.speed !== spdT) { hudCache.speed = spdT; el.speed.textContent = spdT; }

  const gear = S.tumble ? 'N' : S.gearLabel;
  if (hudCache.gear !== gear) { hudCache.gear = gear; el.gear.textContent = gear; }
  const gearCls = /^D/.test(gear) && Math.abs(S.vLong) > 0.2 ? 'gas' : (gear === 'R' ? 'rev' : '');
  if (hudCache.gearCls !== gearCls) {
    hudCache.gearCls = gearCls;
    el.gear.classList.remove('gas', 'rev');
    if (gearCls) el.gear.classList.add(gearCls);
  }

  const integ = clamp(Math.round(car.integrity), 0, 100);
  if (hudCache.integ !== integ) {
    hudCache.integ = integ;
    el.integrityVal.textContent = String(integ);
    el.integrityFill.style.width = integ + '%';
    el.integrityFill.style.background = integ < 30 ? '#ff4b3a' : integ < 60 ? '#ffb22e' : '#e8ff3d';
  }

  // driving status
  let status = S.status;
  if (S.tumble) status = 'ROLLOVER';
  else if (S.airborne) status = 'AIRBORNE';
  else if (S.statusTimer > 0) status = S.status;
  else if (integ <= 20) status = 'WRECKED';
  else if (integ <= 62) status = 'DAMAGED';
  else status = Math.abs(S.vLong) > 0.7 ? 'DRIVING' : 'READY';

  let gval;
  if (S.tumble) gval = Math.max(1.3, S.impactG);
  else if (S.statusTimer > 0 && (S.status === 'IMPACT' || S.status === 'SCRAPING')) gval = Math.max(0.45, S.impactG);
  else if (!S.airborne) gval = Math.hypot(S.latAccel, S.longAccel) / 9.81;
  else gval = 0;
  if (status === 'WRECKED') gval = Math.max(gval, 1.5);

  const readout = `${gval.toFixed(1)} G · ${status}`;
  if (hudCache.readout !== readout) { hudCache.readout = readout; el.testReadout.textContent = readout; }
  const testT = `CRASH TEST ${String(testNo).padStart(2, '0')}`;
  if (hudCache.test !== testT) { hudCache.test = testT; el.testLabel.textContent = testT; }
  const rigT = `${car.spec.year}|${car.spec.name}|${camMode}`;
  if (hudCache.rig !== rigT) {
    hudCache.rig = rigT;
    el.rigYear.textContent = car.spec.year; el.rigName.textContent = car.spec.name;
    el.vehLabel.textContent = `'${String(car.spec.year).slice(2)} SEDAN`;
    el.camLabel.textContent = CAM_MODES[camMode];
  }
  const danger = status === 'IMPACT' || status === 'ROLLOVER' || status === 'WRECKED' || integ < 28 || (!S.airborne && !S.tumble && gval > 1.15);
  if (hudCache.danger !== danger) { hudCache.danger = danger; el.testStrip.classList.toggle('danger', danger); }

  pollEvents(integ);
}

function pollEvents(integ) {
  // integrity drops -> impact toast
  if (integ < S.prevHealth) {
    const drop = S.prevHealth - integ;
    if (drop >= 3.5) {
      const sp = S.lastImpactSpeed > 2 ? ` · ${Math.max(18, Math.round(S.lastImpactSpeed * 3.6))} KM/H` : '';
      if (integ <= 0 && S.prevHealth > 0) toast(`VEHICLE TOTALED${sp}`, 'bad', 2200);
      else toast(`IMPACT${sp} · INTEGRITY ${integ}%`, integ < 45 ? 'bad' : 'warn', 1450);
      S.lastImpactSpeed = 0;
    }
    S.prevHealth = integ;
  } else if (integ > S.prevHealth) S.prevHealth = integ;

  // hubcaps knocked off
  const pops = car.hubcaps.length;
  if (pops > S.prevPop) { S.prevPop = pops; if (pops === 1) toast('HUBCAP KNOCKED OFF', 'warn', 1100); else if (pops >= 4) toast('ALL HUBCAPS LOST', 'warn', 1200); }

  // shattered glass
  let shat = 0;
  for (const w of car.glassWindows) if (w.state === 'shattered') shat++;
  if (shat > S.prevShattered) {
    if (shat >= 6) toast('ALL GLASS SHATTERED', 'warn', 1300);
    else if (S.prevShattered === 0 || shat - S.prevShattered > 1) toast('GLASS SHATTERED', 'warn', 1150);
    S.prevShattered = shat;
  }

  // detached body parts
  let det = 0; const fresh = [];
  for (const key in car.hingeStates) {
    const h = car.hingeStates[key];
    if (h.detached) { det++; if (!S.detachedSeen.has(key)) fresh.push(key); }
  }
  if (fresh.length) {
    for (const key of fresh) {
      S.detachedSeen.add(key);
      toast((PART_NAMES[key] || 'BODY PANEL') + ' TORN OFF', 'bad', 1500);
    }
    S.prevDetached = det;
  } else if (det < S.prevDetached) S.prevDetached = det;
}

function adaptQuality() {
  if (document.hidden || !started) return;
  const now = performance.now();
  if (now - lastAdapt < 2600) return;
  lastAdapt = now;
  if (fpsAvg < 40 && renderScale > 0.62) {
    renderScale = Math.max(0.6, renderScale - 0.12); goodStreak = 0; applySize();
  } else if (fpsAvg > 56) {
    goodStreak++;
    if (goodStreak >= 2 && renderScale < 1) { renderScale = Math.min(1, renderScale + 0.06); goodStreak = 0; applySize(); }
  } else goodStreak = 0;
}

// ============================================================
//  Input / UI bindings
// ============================================================
function userGesture() {
  if (audio) audio.unlock();
  if (hintTimer) { clearTimeout(hintTimer); hintTimer = 0; }
  if (!el.hint.classList.contains('fade')) {
    hintTimer = setTimeout(() => el.hint.classList.add('fade'), 3200);
  }
}

function bindHold(elm, prop) {
  let pid = null;
  const down = (e) => {
    e.preventDefault();
    if (pid !== null) return;
    pid = e.pointerId;
    try { elm.setPointerCapture(pid); } catch (err) { /* noop */ }
    touchIn[prop] = true; elm.classList.add('pressed');
    userGesture();
  };
  const up = (e) => {
    if (pid === null || (e.pointerId !== undefined && e.pointerId !== pid)) return;
    pid = null; touchIn[prop] = false; elm.classList.remove('pressed');
  };
  elm.addEventListener('pointerdown', down);
  elm.addEventListener('pointerup', up);
  elm.addEventListener('pointercancel', up);
  elm.addEventListener('lostpointercapture', up);
  elm.addEventListener('contextmenu', (e) => e.preventDefault());
}

function bindUI() {
  // keyboard
  window.addEventListener('keydown', (e) => {
    const code = e.code;
    if (HELD_KEYS.has(code)) { keys.add(code); e.preventDefault(); userGesture(); return; }
    if (e.repeat) return;
    if (code === 'KeyR') { userGesture(); repairAction(); }
    else if (code === 'KeyT') { userGesture(); toggleSlow(); }
    else if (code === 'KeyC') { userGesture(); cycleCamera(); }
    else if (code === 'KeyV') { userGesture(); switchVehicle(); }
    else if (code === 'KeyX') { userGesture(); resetAction(); }
    else if (code === 'KeyM') { userGesture(); toggleAudio(); }
  });
  window.addEventListener('keyup', (e) => { keys.delete(e.code); });
  const releaseAll = () => {
    keys.clear(); touchIn.gas = touchIn.brake = touchIn.left = touchIn.right = false;
    for (const b of document.querySelectorAll('.touch-btn.pressed')) b.classList.remove('pressed');
    orbitPointers = 0; pointers.clear(); pinchDist = 0;
  };
  window.addEventListener('blur', releaseAll);
  document.addEventListener('visibilitychange', () => { if (document.hidden) releaseAll(); else lastT = performance.now(); });

  // touch pedals / steering
  bindHold($('btn-left'), 'left');
  bindHold($('btn-right'), 'right');
  bindHold($('btn-gas'), 'gas');
  bindHold($('btn-brake'), 'brake');

  // toolbar
  for (const btn of el.tools) {
    btn.addEventListener('click', () => {
      userGesture();
      btn.classList.remove('flash'); void btn.offsetWidth; btn.classList.add('flash');
      const a = btn.dataset.action;
      if (a === 'repair') repairAction();
      else if (a === 'slow') toggleSlow();
      else if (a === 'camera') cycleCamera();
      else if (a === 'vehicle') switchVehicle();
      else if (a === 'reset') resetAction();
    });
  }
  el.btnAudio.addEventListener('click', () => { userGesture(); toggleAudio(); });

  // canvas orbit / pinch / wheel
  const pointers = bindUI._pointers || (bindUI._pointers = new Map());
  const canvas = el.canvas;
  canvas.addEventListener('pointerdown', (e) => {
    userGesture();
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    orbitPointers = pointers.size; cam.dragIdle = 0;
    if (pointers.size === 2) pinchDist = pointerSpan(pointers);
    canvas.style.cursor = 'grabbing';
  });
  canvas.addEventListener('pointermove', (e) => {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY; cam.dragIdle = 0;
    if (pointers.size >= 2) {
      const d = pointerSpan(pointers);
      if (pinchDist > 0 && d > 0) {
        cam.dist = clamp(cam.dist * (pinchDist / d), 3.8, 19);
        if (camMode === 0) cam.dist = clamp(cam.dist, 4.2, 16);
      }
      pinchDist = d;
      return;
    }
    if (camMode === 1 || camMode === 2) return;
    cam.yawOff -= dx * 0.0052;
    cam.pitch = clamp(cam.pitch + dy * 0.0038, 0.03, 1.12);
  });
  const endPtr = (e) => {
    pointers.delete(e.pointerId);
    orbitPointers = pointers.size;
    if (pointers.size < 2) pinchDist = 0;
    if (pointers.size === 0) canvas.style.cursor = '';
  };
  canvas.addEventListener('pointerup', endPtr);
  canvas.addEventListener('pointercancel', endPtr);
  canvas.addEventListener('lostpointercapture', endPtr);
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (camMode === 1 || camMode === 2) return;
    cam.dist = clamp(cam.dist * Math.exp(clamp(e.deltaY, -240, 240) * 0.0012), 3.8, 19);
    if (camMode === 0) cam.dist = clamp(cam.dist, 4.2, 16);
    cam.dragIdle = 0;
  }, { passive: false });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  // resize
  let resizeQueued = false;
  const onResize = () => {
    if (resizeQueued) return;
    resizeQueued = true;
    requestAnimationFrame(() => {
      resizeQueued = false;
      const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
      const wasMobile = quality.mobile;
      document.body.classList.toggle('touch-ui', coarse || Math.min(window.innerWidth, window.innerHeight) < 700);
      if (coarse !== wasMobile) { quality = detectQuality(); }
      applySize();
    });
  };
  window.addEventListener('resize', onResize);
  window.addEventListener('orientationchange', () => setTimeout(onResize, 120));
}

function pointerSpan(map) {
  const arr = [];
  for (const p of map.values()) arr.push(p);
  if (arr.length < 2) return 0;
  return Math.hypot(arr[0].x - arr[1].x, arr[0].y - arr[1].y);
}

// ============================================================
//  Main loop
// ============================================================
function frame(now) {
  requestAnimationFrame(frame);
  if (!started || !car) return;
  const rawMs = clamp(now - lastT, 1, 100);
  lastT = now;
  const rawDt = rawMs / 1000;
  fpsEma = fpsEma * 0.92 + rawMs * 0.08;
  fpsAvg = 1000 / fpsEma;

  const scale = slowmo ? 0.32 : 1;
  const simDt = rawDt * scale;

  readInputs();

  // fixed-step physics, capped so slow devices never spiral
  acc += simDt;
  let steps = 0;
  while (acc >= STEP && steps < 8) {
    stepVehicle(STEP);
    acc -= STEP;
    steps++;
  }
  if (steps === 8) acc = 0; // drop backlog
  if (steps === 0) S.statusTimer = Math.max(0, S.statusTimer); // noop, keep timers in physics

  syncCarVisual(steps > 0 ? steps * STEP : simDt);
  car.updateDebris(simDt);
  if (effects) {
    const pixelH = Math.max(2, Math.round(el.canvas.clientHeight * renderer.getPixelRatio()));
    effects.update(simDt, camera, pixelH);
  }
  updateCamera(rawDt);
  if (world) world.update(rawDt, camera, car.root.position);
  if (audio && audio.ctx) {
    audio.updateEngine(S.rpm, clamp(S.throttle, 0, 1) * (S.hb > 0.5 ? 0.45 : 1), Math.abs(S.vLong), clamp(S.skid, 0, 1));
  }
  postfx.render(scene, camera, rawDt);
  updateHud(rawDt);
}

boot();
