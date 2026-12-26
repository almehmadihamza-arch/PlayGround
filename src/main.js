import * as THREE from 'three';
import { CAR_SPECS } from './carspecs.js';
import { Car } from './car.js';
import { disposeCarModel } from './carmodel.js';
import { Effects } from './effects.js';
import { ChaseCamera } from './chasecam.js';
import { collideCarCollider, collideObbObb, wrapPi } from './collision.js';
import { clamp, lerp, damp, formatScore, projectToScreen } from './utils.js';
import { buildGridMap } from './maps/grid.js';
import { buildCanyonMap } from './maps/canyon.js';
import { buildCityMap } from './maps/city.js';

const STEP = 1 / 60;
const SLOW_SCALE = 0.3;
const MAX_STEPS = 5;
const BEST_KEY = 'crash-lab-best';

const MAP_BUILDERS = { grid: buildGridMap, canyon: buildCanyonMap, city: buildCityMap };
const DUST_COLOR = {
  grid: [0.78, 0.78, 0.76],
  canyon: [0.82, 0.55, 0.36],
  city: [0.72, 0.72, 0.7],
};

const SKY_VERT = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SKY_FRAG = /* glsl */ `
  uniform vec3 uTop;
  uniform vec3 uMid;
  uniform vec3 uHorizon;
  uniform vec3 uBelow;
  uniform vec3 uSunColor;
  uniform vec3 uSunDir;
  uniform float uTime;
  varying vec3 vDir;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }
  float fbm(vec2 p) {
    float sum = 0.0;
    float amp = 0.52;
    for (int i = 0; i < 4; i++) {
      sum += amp * vnoise(p);
      p = p * 2.03 + vec2(17.3, 9.1);
      amp *= 0.5;
    }
    return sum;
  }

  void main() {
    vec3 d = normalize(vDir);
    float h = d.y;
    vec3 col = mix(uHorizon, uMid, smoothstep(-0.015, 0.24, h));
    col = mix(col, uTop, smoothstep(0.16, 0.82, h));
    col = mix(col, uBelow, 1.0 - smoothstep(-0.24, 0.0, h));

    vec3 sunDir = normalize(uSunDir);
    float sd = max(dot(d, sunDir), 0.0);
    col += uSunColor * (pow(sd, 900.0) * 2.2 + pow(sd, 42.0) * 0.24 + pow(sd, 8.0) * 0.07);

    if (h > 0.012) {
      vec2 cuv = d.xz / (h + 0.26);
      float n = fbm(cuv * 1.25 + vec2(uTime * 0.0045, uTime * 0.0022));
      float n2 = fbm(cuv * 2.6 - vec2(uTime * 0.003, 0.0));
      float c = smoothstep(0.55, 0.83, n * 0.74 + n2 * 0.26);
      c *= smoothstep(0.012, 0.15, h) * (1.0 - smoothstep(0.6, 0.96, h) * 0.35);
      col = mix(col, vec3(1.0, 0.985, 0.955), c * 0.7);
    }

    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function boot() {
  const $ = (id) => document.getElementById(id);
  const ui = {
    speed: $('speedVal'), gear: $('gearVal'), carName: $('carName'), physTag: $('physTag'),
    damageVal: $('damageVal'), damageBar: $('damageBar'), score: $('scoreVal'), best: $('bestVal'),
    driftTag: $('driftTag'), toast: $('toast'), floatLayer: $('floatLayer'), centerTag: $('centerTag'),
    speedvignette: $('speedvignette'),
    btnSlow: $('btnSlow'), btnRepair: $('btnRepair'), btnCam: $('btnCam'),
    btnLeft: $('btnLeft'), btnRight: $('btnRight'), btnGas: $('btnGas'), btnBrake: $('btnBrake'), btnHand: $('btnHand'),
    mapTabs: $('mapTabs'), carTabs: $('carTabs'),
  };
  const canvas = $('world');

  const coarse = (() => {
    try { return window.matchMedia('(pointer: coarse)').matches; } catch { return false; }
  })();
  const smallScreen = Math.min(window.innerWidth, window.innerHeight) < 720;
  const initialDpr = Math.max(1, Math.min(window.devicePixelRatio || 1, (coarse || smallScreen) ? 1.5 : 1.75));
  const quality = { dpr: initialDpr, low: coarse || smallScreen, shadows: 1024 };

  /* ───────────── renderer ───────────── */
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas, antialias: true, alpha: false, stencil: false, depth: true,
      powerPreference: 'high-performance', preserveDrawingBuffer: false,
    });
  } catch (err) {
    console.error(err);
    ui.toast.innerHTML = 'WEBGL UNAVAILABLE IN THIS BROWSER';
    ui.toast.classList.add('show');
    return;
  }
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setClearColor(0x8ecbff, 1);

  /* ───────────── scene / camera / sky ───────────── */
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x8ecbff);
  scene.fog = new THREE.Fog(0xcfe9f8, 78, 270);

  const camera = new THREE.PerspectiveCamera(58, window.innerWidth / Math.max(1, window.innerHeight), 0.12, 1400);
  camera.position.set(0, 4.2, -10);

  const skyUniforms = {
    uTop: { value: new THREE.Color(0x2379ea) },
    uMid: { value: new THREE.Color(0x8ecbff) },
    uHorizon: { value: new THREE.Color(0xe8f6ff) },
    uBelow: { value: new THREE.Color(0xa4b1b4) },
    uSunColor: { value: new THREE.Color(0xfff3dc) },
    uSunDir: { value: new THREE.Vector3(0.42, 0.8, 0.42).normalize() },
    uTime: { value: 0 },
  };
  const skyMat = new THREE.ShaderMaterial({
    uniforms: skyUniforms, vertexShader: SKY_VERT, fragmentShader: SKY_FRAG,
    side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
  });
  const skyDome = new THREE.Mesh(new THREE.SphereGeometry(600, 32, 18), skyMat);
  skyDome.frustumCulled = false;
  skyDome.renderOrder = -1000;
  skyDome.matrixAutoUpdate = true;
  scene.add(skyDome);

  /* ───────────── lights ───────────── */
  const hemi = new THREE.HemisphereLight(0xc4e6ff, 0x8f9799, 0.72);
  scene.add(hemi);
  const ambient = new THREE.AmbientLight(0xffffff, 0.22);
  scene.add(ambient);
  const sun = new THREE.DirectionalLight(0xfff3dc, 2.7);
  sun.castShadow = true;
  sun.shadow.mapSize.set(quality.low ? 1024 : 2048, quality.low ? 1024 : 2048);
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 230;
  sun.shadow.camera.left = -38;
  sun.shadow.camera.right = 38;
  sun.shadow.camera.top = 38;
  sun.shadow.camera.bottom = -38;
  sun.shadow.bias = -0.00045;
  sun.shadow.normalBias = 0.045;
  scene.add(sun);
  scene.add(sun.target);
  const sunDir = new THREE.Vector3(0.42, 0.8, 0.42).normalize();
  let targetExposure = 1.02;

  /* ───────────── environment map (bright sky reflections) ───────────── */
  function buildEnvironment() {
    try {
      const pmrem = new THREE.PMREMGenerator(renderer);
      const envScene = new THREE.Scene();
      const geo = new THREE.SphereGeometry(50, 28, 16);
      const pos = geo.attributes.position;
      const colors = new Float32Array(pos.count * 3);
      const top = new THREE.Color(0x2e7fe0);
      const mid = new THREE.Color(0x8cc9ff);
      const hor = new THREE.Color(0xf4fbff);
      const grd = new THREE.Color(0x5e6a65);
      const tmp = new THREE.Color();
      for (let i = 0; i < pos.count; i++) {
        const y = pos.getY(i) / 50;
        if (y >= 0) {
          tmp.copy(hor).lerp(mid, clamp(y / 0.25, 0, 1)).lerp(top, clamp((y - 0.2) / 0.8, 0, 1));
        } else {
          tmp.copy(hor).lerp(grd, clamp(-y / 0.32, 0, 1));
        }
        colors[i * 3] = tmp.r; colors[i * 3 + 1] = tmp.g; colors[i * 3 + 2] = tmp.b;
      }
      geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      envScene.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, toneMapped: false })));
      const sunBall = new THREE.Mesh(
        new THREE.SphereGeometry(3.2, 12, 8),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(11, 10, 8), toneMapped: false }),
      );
      sunBall.position.set(21, 35, 20);
      envScene.add(sunBall);
      const floor = new THREE.Mesh(
        new THREE.CircleGeometry(42, 24),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(0.2, 0.22, 0.21), toneMapped: false }),
      );
      floor.rotation.x = -Math.PI / 2;
      floor.position.y = -1.5;
      envScene.add(floor);
      const rt = pmrem.fromScene(envScene, 0.03, 0.1, 100);
      scene.environment = rt.texture;
      if ('environmentIntensity' in scene) scene.environmentIntensity = 0.85;
      envScene.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) o.material.dispose();
      });
      pmrem.dispose();
    } catch (err) {
      console.warn('Environment map skipped:', err);
    }
  }
  buildEnvironment();

  /* ───────────── state ───────────── */
  const state = {
    mapId: 'grid', carId: 'classic',
    slowMo: false, timeScale: 1,
    simTime: 0, realTime: 0, acc: 0, frameCount: 0, ready: false,
    score: 0, best: 0, scoreDirty: true, scoreBump: false, bestDirty: true, bestBump: false,
    recoverTimer: 0, crushScoreAcc: 0,
  };
  try {
    const stored = parseFloat(localStorage.getItem(BEST_KEY));
    if (Number.isFinite(stored) && stored > 0) state.best = stored;
  } catch { /* storage can be unavailable in private contexts */ }

  /* ───────────── world objects ───────────── */
  const debrisRoot = new THREE.Group();
  debrisRoot.name = 'Debris';
  scene.add(debrisRoot);
  const effects = new Effects(scene, debrisRoot);
  const cam = new ChaseCamera(camera);

  let currentMap = null;
  let broadphase = null;
  let curveSamples = null;
  let player = null;
  const ais = [];
  const allCars = [];
  let skidAcc = 0;
  let crushToastT = -10;

  const hudCache = { speed: -1, gear: '', damage: -1, vig: -1, mode: '\u0000', carLabel: '' };
  const input = { keys: new Set(), held: { left: 0, right: 0, gas: 0, brake: 0, hand: 0 } };
  const touchPointers = new Map();

  /* ───────────── small UI helpers ───────────── */
  let toastTimer = 0;
  let centerTimer = 0;
  function showToast(html, ms = 1500) {
    ui.toast.innerHTML = html;
    ui.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => ui.toast.classList.remove('show'), ms);
  }
  function showCenter(html, ms = 750) {
    ui.centerTag.innerHTML = html;
    ui.centerTag.classList.add('show');
    clearTimeout(centerTimer);
    centerTimer = setTimeout(() => ui.centerTag.classList.remove('show'), ms);
  }
  function addFloater(text, pos, cls = 'yellow', big = false) {
    if (!pos) return;
    const s = projectToScreen(new THREE.Vector3(pos.x, pos.y, pos.z), camera, window.innerWidth, window.innerHeight);
    if (!s.visible) return;
    const x = clamp(s.x, 44, window.innerWidth - 44);
    const y = clamp(s.y, 60, window.innerHeight - 60);
    const d = document.createElement('div');
    d.className = `float-txt ${cls}${big ? '' : ' small'}`;
    d.textContent = text;
    d.style.left = `${x.toFixed(0)}px`;
    d.style.top = `${y.toFixed(0)}px`;
    ui.floatLayer.appendChild(d);
    if (d.animate) {
      const anim = d.animate([
        { transform: 'translate(-50%, -50%) scale(0.72)', opacity: 0 },
        { transform: 'translate(-50%, -78%) scale(1.1)', opacity: 1, offset: 0.18 },
        { transform: 'translate(-50%, -168%) scale(1.0)', opacity: 0 },
      ], { duration: 900, easing: 'cubic-bezier(0.2, 0.75, 0.3, 1)' });
      anim.onfinish = () => d.remove();
    } else {
      setTimeout(() => d.remove(), 900);
    }
    while (ui.floatLayer.childElementCount > 14) ui.floatLayer.firstElementChild.remove();
  }
  function dustColor() { return DUST_COLOR[state.mapId] || DUST_COLOR.grid; }

  function saveBest() {
    try { localStorage.setItem(BEST_KEY, String(Math.round(state.best))); } catch { /* ignore */ }
  }
  function awardScore(pts) {
    if (!(pts > 0)) return;
    state.score += pts;
    state.scoreDirty = true;
    state.scoreBump = true;
    if (state.score > state.best) {
      state.best = state.score;
      state.bestDirty = true;
      state.bestBump = true;
      saveBest();
    }
  }
  function resetScore() {
    state.score = 0; state.scoreDirty = true; state.scoreBump = false;
    state.bestDirty = true; state.bestBump = false;
    state.crushScoreAcc = 0;
    hudCache.speed = -1; hudCache.gear = ''; hudCache.damage = -1; hudCache.vig = -1; hudCache.mode = '\u0000';
  }

  function updateTabs() {
    ui.mapTabs.querySelectorAll('button[data-map]').forEach((b) => {
      const on = b.dataset.map === state.mapId;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    ui.carTabs.querySelectorAll('button[data-car]').forEach((b) => {
      const on = b.dataset.car === state.carId;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }
  function updateCarLabel() {
    const spec = CAR_SPECS[state.carId];
    ui.carName.textContent = spec.name;
    ui.carName.title = spec.blurb;
    ui.physTag.textContent = '60 HZ';
    document.title = `CRASH LAB — ${spec.short}${currentMap ? ` · ${currentMap.name}` : ''}`;
  }

  /* ───────────── theme ───────────── */
  function applyTheme(theme) {
    if (!theme) return;
    skyUniforms.uTop.value.set(theme.skyTop);
    skyUniforms.uMid.value.set(theme.skyMid);
    skyUniforms.uHorizon.value.set(theme.horizon);
    skyUniforms.uBelow.value.set(theme.below);
    skyUniforms.uSunColor.value.set(theme.sunColor);
    sunDir.set(theme.sunDir[0], theme.sunDir[1], theme.sunDir[2]).normalize();
    skyUniforms.uSunDir.value.copy(sunDir);
    scene.background.set(theme.skyMid);
    scene.fog.color.set(theme.fog);
    scene.fog.near = theme.fogNear;
    scene.fog.far = theme.fogFar;
    sun.color.set(theme.sunColor);
    sun.intensity = theme.sunIntensity;
    hemi.color.set(theme.hemiSky);
    hemi.groundColor.set(theme.hemiGround);
    hemi.intensity = theme.hemiIntensity;
    ambient.intensity = theme.ambient;
    targetExposure = theme.exposure;
  }

  /* ───────────── broadphase ───────────── */
  function buildBroadphase(map) {
    const CELL = 9;
    const cols = map.colliders;
    const cells = new Map();
    const margin = 3.6;
    for (let i = 0; i < cols.length; i++) {
      const c = cols[i];
      let rx, rz;
      if (c.type === 'circle') { rx = rz = c.r; } else {
        const ca = Math.abs(Math.cos(c.yaw)), sa = Math.abs(Math.sin(c.yaw));
        rx = c.hx * ca + c.hz * sa;
        rz = c.hx * sa + c.hz * ca;
      }
      const x0 = Math.floor((c.x - rx - margin) / CELL), x1 = Math.floor((c.x + rx + margin) / CELL);
      const z0 = Math.floor((c.z - rz - margin) / CELL), z1 = Math.floor((c.z + rz + margin) / CELL);
      for (let gx = x0; gx <= x1; gx++) {
        for (let gz = z0; gz <= z1; gz++) {
          const key = (gx + 4096) * 8192 + (gz + 4096);
          let arr = cells.get(key);
          if (!arr) { arr = []; cells.set(key, arr); }
          arr.push(i);
        }
      }
    }
    return { CELL, cols, cells, marks: new Int32Array(cols.length), stamp: 0, out: [] };
  }
  function queryColliders(bp, x, z, r) {
    const out = bp.out;
    out.length = 0;
    bp.stamp++;
    if (bp.stamp > 2000000000) { bp.marks.fill(0); bp.stamp = 1; }
    const CELL = bp.CELL, st = bp.stamp, marks = bp.marks, cols = bp.cols, cells = bp.cells;
    const x0 = Math.floor((x - r) / CELL), x1 = Math.floor((x + r) / CELL);
    const z0 = Math.floor((z - r) / CELL), z1 = Math.floor((z + r) / CELL);
    for (let gx = x0; gx <= x1; gx++) {
      for (let gz = z0; gz <= z1; gz++) {
        const arr = cells.get((gx + 4096) * 8192 + (gz + 4096));
        if (!arr) continue;
        for (let k = 0; k < arr.length; k++) {
          const idx = arr[k];
          if (marks[idx] !== st) { marks[idx] = st; out.push(cols[idx]); }
        }
      }
    }
    return out;
  }

  /* ───────────── map / car lifecycle ───────────── */
  function handleDebris(rec) {
    if (rec && rec.object) effects.addDebris(rec);
  }
  function noteWreck(car, credit) {
    if (car._wreckScored) return;
    car._wreckScored = true;
    if (car === player) {
      awardScore(200);
      addFloater('WRECKED +200', { x: car.x, y: car.y + 1.45, z: car.z }, 'red');
      showCenter('WRECKED <span>!</span>', 1000);
      showToast('WRECKED&nbsp; <b>PRESS REPAIR (R)</b>', 2000);
    } else if (credit) {
      awardScore(350);
      addFloater('WRECKED +350', { x: car.x, y: car.y + 1.25, z: car.z }, 'cyan');
      showToast('TRAFFIC WRECKED&nbsp; <b>+350</b>', 1500);
    }
  }

  function spawnImpactFx(car, info) {
    const p = info.contactWorld;
    if (!p) return;
    const ns = info.normalSpeed || 0;
    const gy = currentMap.groundHeight(p.x, p.z);
    const cy = Math.max(p.y ?? (gy + 0.5), gy + 0.22);
    const push = info.pushWorld || { x: 0, y: 0, z: 0 };
    if (ns > 2 && info.source !== 'landing') {
      effects.spawnSparks(
        { x: p.x, y: cy, z: p.z },
        { x: push.x * 0.55, y: 0.35, z: push.z * 0.55 },
        Math.round(clamp(4 + ns * 0.85, 4, 24)),
        clamp(0.65 + ns * 0.035, 0.65, 1.35),
      );
      if (ns > 4.5) {
        effects.spawnDust(
          { x: p.x, y: gy + 0.14, z: p.z },
          Math.round(clamp(2 + ns * 0.18, 2, 7)),
          { size: 0.5, spread: 1.3, alpha: 0.28, color: dustColor() },
        );
      }
    }
    if (info.cracked > 0) {
      effects.spawnGlass(
        { x: p.x, y: Math.max(gy + 1.0, cy + 0.3), z: p.z },
        Math.min(30, 8 + info.cracked * 9),
        clamp(0.8 + ns * 0.04, 0.8, 1.55),
      );
    }
  }

  function calcImpactScore(info, asPlayer) {
    const ns = info.normalSpeed || 0;
    let pts = Math.round(ns * (asPlayer ? 11 : 8) + (info.amount || 0) * (asPlayer ? 220 : 150));
    if (info.bumperDetached) pts += 150;
    pts += (info.popped || 0) * 20 + (info.cracked || 0) * 25;
    return Math.max(1, pts);
  }

  function handleCarImpact(car, info) {
    const ns = info.normalSpeed || 0;
    const isPlayerCar = car === player;
    const byPlayer = info.other === player && !isPlayerCar;
    const involved = isPlayerCar || byPlayer;

    if (currentMap) spawnImpactFx(car, info);

    if (involved && info.source !== 'landing') {
      const pts = calcImpactScore(info, isPlayerCar);
      awardScore(pts);
      const p = info.contactWorld
        ? { x: info.contactWorld.x, y: Math.max(info.contactWorld.y, car.y + 0.75), z: info.contactWorld.z }
        : { x: car.x, y: car.y + 1.1, z: car.z };
      if (pts >= 8) addFloater(`+${formatScore(pts)}`, p, byPlayer ? 'cyan' : 'yellow', ns > 10);
      if (car.wrecked) noteWreck(car, true);
      else if (info.bumperDetached) showToast('BUMPER TORN OFF&nbsp; <b>+150</b>', 1400);
      else if (info.cracked > 0) showToast('GLASS CRACKED&nbsp; <b>+25</b>', 1200);
      else if (info.popped > 0) showToast('HUBCAP POPPED&nbsp; <b>+20</b>', 1200);
      else if (ns >= 9.5) showToast(`HEAVY IMPACT&nbsp; <b>+${formatScore(pts)}</b>`, 1300);
    }

    if (isPlayerCar) cam.addShake(clamp(ns * 0.045 + (info.bumperDetached ? 0.35 : 0), 0.08, 1.15));
    else if (byPlayer) cam.addShake(clamp(ns * 0.02, 0.05, 0.4));
    if (car.wrecked) noteWreck(car, involved);
  }

  function handleCarLand(car, impact) {
    if (!currentMap) return;
    const gy = car.groundY || 0;
    effects.spawnDust(
      { x: car.x, y: gy + 0.12, z: car.z },
      clamp(Math.round(impact * 0.8), 3, 10),
      { size: 0.55, spread: 1.5 + impact * 0.08, alpha: 0.3, color: dustColor() },
    );
    if (car !== player) return;
    cam.addShake(clamp(impact * 0.035, 0.08, 0.9));
    if (impact > 3.6) {
      const pts = Math.round(impact * 4.2);
      awardScore(pts);
      addFloater(`+${formatScore(pts)}`, { x: car.x, y: car.y + 1.0, z: car.z }, 'yellow', impact > 7);
      if (impact > 7.2) {
        showToast(`BIG LANDING&nbsp; <b>+${formatScore(pts)}</b>`, 1400);
        showCenter('BIG AIR <span>!</span>', 720);
      }
    }
  }

  function destroyPlayer() {
    if (!player) return;
    const idx = allCars.indexOf(player);
    if (idx >= 0) allCars.splice(idx, 1);
    if (player.root.parent) player.root.parent.remove(player.root);
    disposeCarModel(player.model);
    player = null;
  }
  function destroyCars() {
    for (const car of allCars) {
      if (car.root.parent) car.root.parent.remove(car.root);
      disposeCarModel(car.model);
    }
    allCars.length = 0;
    ais.length = 0;
    player = null;
  }

  function spawnPlayerAtSpawn() {
    const sp = currentMap.spawn;
    const gy = currentMap.groundHeight(sp.x, sp.z) || 0;
    const car = new Car(state.carId, {
      index: 0, x: sp.x, z: sp.z, yaw: sp.yaw, groundY: gy,
      debrisRoot, onDebris: handleDebris, onImpact: handleCarImpact, onLand: handleCarLand,
    });
    scene.add(car.root);
    car.reset(sp.x, sp.z, sp.yaw);
    car.y = gy; car.groundY = gy; car.vy = 0;
    car.updateVisual(state.simTime, 0);
    player = car;
    allCars.push(car);
    skidAcc = 0;
    crushToastT = -10;
    cam.reset(car);
  }

  function spawnAICars() {
    const routes = currentMap.aiRoutes || [];
    let index = 0;
    for (const route of routes) {
      const pts = route.points;
      if (!pts || pts.length < 4) continue;
      const n = pts.length;
      for (const cfg of route.cars || []) {
        if (!CAR_SPECS[cfg.spec]) continue;
        const startIdx = ((Math.floor(clamp(cfg.start ?? 0, 0, 0.999) * n) % n) + n) % n;
        const p = pts[startIdx], p2 = pts[(startIdx + 1) % n];
        const yaw = Math.atan2(p2.x - p.x, p2.z - p.z);
        const ai = new Car(cfg.spec, {
          isAI: true, paint: cfg.paint, index: ++index, name: CAR_SPECS[cfg.spec].name,
          x: p.x, z: p.z, yaw, groundY: 0,
          debrisRoot, onDebris: handleDebris, onImpact: handleCarImpact, onLand: handleCarLand,
        });
        ai.reset(p.x, p.z, yaw);
        ai.aiRoute = { points: pts, count: n, index: startIdx, speed: route.speed || 10 };
        ai.aiStuck = 0;
        ai.aiStun = 0;
        ai._wreckScored = false;
        // Keep AI cars light on the shadow pass; they still carry a contact blob.
        ai.root.traverse((o) => { if (o.isMesh) o.castShadow = false; });
        scene.add(ai.root);
        ais.push(ai);
        allCars.push(ai);
      }
    }
  }

  function loadMap(id, opts = {}) {
    if (!MAP_BUILDERS[id]) id = 'grid';
    destroyCars();
    effects.clearDebris();
    if (currentMap) {
      scene.remove(currentMap.group);
      if (currentMap.dispose) currentMap.dispose();
      currentMap = null;
    }
    state.mapId = id;
    currentMap = MAP_BUILDERS[id]({ lowDetail: quality.low });
    scene.add(currentMap.group);
    broadphase = buildBroadphase(currentMap);
    applyTheme(currentMap.theme);
    curveSamples = (id === 'canyon' && currentMap.curve) ? sampleCurve(currentMap.curve, 420) : null;
    state.simTime = 0; state.acc = 0; state.recoverTimer = 0;
    state.timeScale = state.slowMo ? SLOW_SCALE : 1;
    resetScore();
    spawnPlayerAtSpawn();
    spawnAICars();
    updateTabs();
    updateCarLabel();
    if (opts.announce !== false) {
      showCenter(currentMap.name.toUpperCase(), 800);
      showToast(`MAP&nbsp; <b>${currentMap.name.toUpperCase()}</b>`, 1400);
    }
  }

  function repairPlayer(opts = {}) {
    if (!currentMap) return;
    destroyPlayer();
    effects.clearDebris();
    resetScore();
    spawnPlayerAtSpawn();
    state.acc = 0;
    if (opts.toast) showToast(opts.toast, 1500);
    if (!opts.silent) {
      showCenter('REPAIRED <span>✓</span>', 650);
      if (!opts.toast) showToast('VEHICLE REPAIRED&nbsp; <b>READY</b>', 1300);
      ui.btnRepair.classList.remove('flash');
      void ui.btnRepair.offsetWidth;
      ui.btnRepair.classList.add('flash');
      setTimeout(() => ui.btnRepair.classList.remove('flash'), 520);
    }
  }

  function switchCar(id) {
    if (!CAR_SPECS[id]) return;
    const changed = id !== state.carId;
    if (!changed && player && !player.wrecked) return;
    state.carId = id;
    destroyPlayer();
    effects.clearDebris();
    resetScore();
    spawnPlayerAtSpawn();
    state.acc = 0;
    updateTabs();
    updateCarLabel();
    const spec = CAR_SPECS[id];
    showCenter(spec.short.toUpperCase(), 750);
    showToast(`CAR&nbsp; <b>${spec.name.toUpperCase()}</b>`, 1500);
  }

  function setSlowMo(on) {
    state.slowMo = !!on;
    ui.btnSlow.classList.toggle('on', state.slowMo);
    ui.btnSlow.setAttribute('aria-pressed', state.slowMo ? 'true' : 'false');
    showToast(state.slowMo ? 'SLOW MOTION&nbsp; <b>0.3×</b>' : 'FULL SPEED&nbsp; <b>1.0×</b>', 1100);
  }

  function sampleCurve(curve, count) {
    const arr = [];
    for (let i = 0; i < count; i++) {
      const t = i / (count - 1);
      const p = curve.getPointAt(clamp(t, 0, 1));
      const tan = curve.getTangentAt(clamp(t, 0, 1));
      arr.push({ x: p.x, z: p.z, yaw: Math.atan2(tan.x, tan.z) });
    }
    return arr;
  }

  /* ───────────── input ───────────── */
  function recomputeHeld() {
    const h = { left: 0, right: 0, gas: 0, brake: 0, hand: 0 };
    for (const key of touchPointers.values()) h[key] = 1;
    input.held = h;
    for (const [btn, key] of holdButtons) btn.classList.toggle('active', !!h[key]);
  }
  const holdButtons = [];
  function bindHold(btn, key) {
    if (!btn) return;
    holdButtons.push([btn, key]);
    btn.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      touchPointers.set(e.pointerId, key);
      try { btn.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      recomputeHeld();
    });
    const release = (e) => {
      if (!touchPointers.has(e.pointerId)) return;
      touchPointers.delete(e.pointerId);
      recomputeHeld();
    };
    btn.addEventListener('pointerup', release);
    btn.addEventListener('pointercancel', release);
    btn.addEventListener('lostpointercapture', release);
    btn.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  function clearInputs() {
    input.keys.clear();
    touchPointers.clear();
    recomputeHeld();
  }
  function readInput() {
    const k = input.keys, h = input.held;
    let steer = 0;
    if (k.has('a') || k.has('arrowleft') || h.left) steer -= 1;
    if (k.has('d') || k.has('arrowright') || h.right) steer += 1;
    return {
      steer: clamp(steer, -1, 1),
      throttle: (k.has('w') || k.has('arrowup') || h.gas) ? 1 : 0,
      brake: (k.has('s') || k.has('arrowdown') || h.brake) ? 1 : 0,
      handbrake: !!(k.has(' ') || h.hand),
    };
  }
  function applyPlayerInput() {
    if (!player) return;
    const inp = readInput();
    player.controls.steer = inp.steer;
    player.controls.throttle = inp.throttle;
    player.controls.brake = inp.brake;
    player.controls.handbrake = inp.handbrake;
    player.steer = inp.steer;
    player.throttle = inp.throttle;
    player.brake = inp.brake;
    player.handbrake = inp.handbrake;
  }

  /* ───────────── AI drivers ───────────── */
  function segYaw(pts, n, i) {
    const a = pts[((i % n) + n) % n], b = pts[(((i + 1) % n) + n) % n];
    return Math.atan2(b.x - a.x, b.z - a.z);
  }
  function repositionAI(ai, idx) {
    const r = ai.aiRoute;
    if (!r) return;
    const pts = r.points, n = pts.length;
    const i = (((idx ?? r.index) + 1) % n + n) % n;
    const p = pts[i], p2 = pts[(i + 1) % n];
    ai.x = p.x; ai.z = p.z; ai.yaw = Math.atan2(p2.x - p.x, p2.z - p.z);
    ai.vx = 0; ai.vy = 0; ai.vz = 0; ai.yawRate = 0; ai.steerAngle = 0;
    ai.aiStun = 0; ai.aiStuck = 0; ai.grounded = true; ai.pitch = 0; ai.roll = 0;
    ai.y = 0; ai.groundY = 0;
    ai.syncRoot(state.simTime);
    ai.updateVisual(state.simTime, 0);
  }
  function driveAI(ai, dt) {
    const r = ai.aiRoute;
    if (!r) return;
    const pts = r.points, n = pts.length;
    let nearest = 0, best = Infinity;
    for (let i = 0; i < n; i++) {
      const dx = ai.x - pts[i].x, dz = ai.z - pts[i].z;
      const d = dx * dx + dz * dz;
      if (d < best) { best = d; nearest = i; }
    }
    r.index = nearest;
    const target = pts[(nearest + 3) % n];
    const desiredYaw = Math.atan2(target.x - ai.x, target.z - ai.z);
    const diff = wrapPi(desiredYaw - ai.yaw);
    let steer = clamp(diff * 2.15, -1, 1);
    let throttle = 0, brake = 0;

    // Anticipate bends by looking at the heading change across upcoming segments.
    let bend = 0;
    let prevYaw = segYaw(pts, n, nearest);
    for (let k = 1; k <= 4; k++) {
      const yawK = segYaw(pts, n, nearest + k);
      const d = Math.abs(wrapPi(yawK - prevYaw));
      if (d > bend) bend = d;
      prevYaw = yawK;
    }
    const baseSpeed = r.speed * (0.92 - clamp(ai.damage / 100, 0, 1) * 0.4) * (ai.wrecked ? 0.8 : 1);
    let wantSpeed = baseSpeed * clamp(1 - bend * 0.52, 0.4, 1);
    if (Math.abs(diff) > 0.55) wantSpeed = Math.min(wantSpeed, 5.6);
    if (Math.abs(diff) > 1.2) wantSpeed = Math.min(wantSpeed, 3.4);

    if (ai.aiStun > 0.05) {
      throttle = 0;
      brake = Math.max(0.35, clamp(ai.forwardSpeed * 0.1, 0, 0.8));
      steer = 0;
    } else {
      const sp = ai.forwardSpeed;
      if (sp < wantSpeed - 0.35) throttle = clamp(0.4 + (wantSpeed - sp) * 0.4, 0.25, 1);
      else if (sp > wantSpeed + 0.9) brake = clamp((sp - wantSpeed) * 0.28, 0.12, 0.9);
    }
    ai.controls.steer = steer; ai.controls.throttle = throttle;
    ai.controls.brake = brake; ai.controls.handbrake = false;
    ai.steer = steer; ai.throttle = throttle; ai.brake = brake; ai.handbrake = false;

    if (ai.aiStun <= 0 && Math.hypot(ai.vx, ai.vz) < 0.55) ai.aiStuck = (ai.aiStuck || 0) + dt;
    else ai.aiStuck = 0;
    if ((ai.aiStuck || 0) > 2.6 || best > 48 * 48) repositionAI(ai, nearest);
  }

  /* ───────────── collisions ───────────── */
  function resolveStatic(car) {
    if (!broadphase) return;
    const list = queryColliders(broadphase, car.x, car.z, Math.hypot(car.halfW, car.halfL) + 0.35);
    for (let i = 0; i < list.length; i++) {
      const col = list[i];
      if (col.h !== undefined && car.y > col.h - 0.04) continue; // sailing clean over the top
      const hit = collideCarCollider(car, col);
      if (!hit) continue;
      const impact = Math.max(0, -(car.vx * hit.nx + car.vz * hit.nz));
      car.applyCollisionImpulse(
        hit.nx, hit.nz, hit.pen,
        { x: hit.cx, y: car.y + 0.5, z: hit.cz }, 0.16, 0, 0,
      );
      if (impact > 1.45 && car.crashCooldown <= 0) {
        car.crashCooldown = 0.1;
        car.takeHit({
          normalSpeed: impact,
          contactWorld: { x: hit.cx, y: car.y + 0.52, z: hit.cz },
          pushWorld: { x: hit.nx, y: 0, z: hit.nz },
          source: col.kind || 'wall',
          hardness: col.hardness ?? 0.94,
          seed: Math.random() * 97,
        });
      }
    }
  }

  const _obbA = { x: 0, z: 0, hx: 0, hz: 0, yaw: 0 };
  const _obbB = { x: 0, z: 0, hx: 0, hz: 0, yaw: 0 };
  function applyPairImpulse(car, nx, nz, j, cx, cz) {
    car.vx += nx * j; car.vz += nz * j;
    const rx = cx - car.x, rz = cz - car.z;
    const torque = (rz * nx - rx * nz) * j;
    const inertia = (car.spec.L * car.spec.L + car.spec.W * car.spec.W) / 12;
    car.yawRate = clamp(car.yawRate + (torque / inertia) * 0.58, -4.5, 4.5);
  }
  function resolveCarCollisions() {
    for (let i = 0; i < allCars.length; i++) {
      const a = allCars[i];
      for (let j = i + 1; j < allCars.length; j++) {
        const b = allCars[j];
        if (Math.abs(a.y - b.y) > 1.3) continue;
        if (Math.abs(a.x - b.x) > a.halfL + b.halfL || Math.abs(a.z - b.z) > a.halfL + b.halfL) continue;
        _obbA.x = a.x; _obbA.z = a.z; _obbA.hx = a.halfW; _obbA.hz = a.halfL; _obbA.yaw = a.yaw;
        _obbB.x = b.x; _obbB.z = b.z; _obbB.hx = b.halfW; _obbB.hz = b.halfL; _obbB.yaw = b.yaw;
        const hit = collideObbObb(_obbA, _obbB);
        if (!hit) continue;
        const nx = hit.nx, nz = hit.nz;
        const rel = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
        const contact = { x: hit.cx, y: (a.y + b.y) * 0.5 + 0.55, z: hit.cz };

        // Split the overlap evenly.
        a.x += nx * hit.pen * 0.51; a.z += nz * hit.pen * 0.51;
        b.x -= nx * hit.pen * 0.51; b.z -= nz * hit.pen * 0.51;

        if (rel < 0) {
          const jimp = -(1 + 0.22) * rel * 0.5;
          applyPairImpulse(a, nx, nz, jimp, hit.cx, hit.cz);
          applyPairImpulse(b, -nx, -nz, jimp, hit.cx, hit.cz);
          const impact = -rel;
          if (impact > 1.25) {
            if (a.crashCooldown <= 0) {
              a.crashCooldown = 0.1;
              a.takeHit({
                normalSpeed: impact, contactWorld: contact, pushWorld: { x: nx, y: 0, z: nz },
                source: 'car', hardness: 0.98, seed: Math.random() * 97, other: b,
              });
            }
            if (b.crashCooldown <= 0) {
              b.crashCooldown = 0.1;
              b.takeHit({
                normalSpeed: impact, contactWorld: contact, pushWorld: { x: -nx, y: 0, z: -nz },
                source: 'car', hardness: 0.98, seed: Math.random() * 97, other: a,
              });
            }
          }
        }
      }
    }
  }

  function enforceBounds(car) {
    const b = currentMap.bounds;
    if (!b) return;
    const ca = Math.abs(Math.cos(car.yaw)), sa = Math.abs(Math.sin(car.yaw));
    const ex = car.halfW * ca + car.halfL * sa;
    const ez = car.halfW * sa + car.halfL * ca;
    let nx = 0, nz = 0, pen = 0, cx = car.x, cz = car.z;
    if (car.x - ex < b.minX) { nx = 1; pen = b.minX - (car.x - ex); cx = b.minX; }
    else if (car.x + ex > b.maxX) { nx = -1; pen = (car.x + ex) - b.maxX; cx = b.maxX; }
    if (car.z - ez < b.minZ) { nz = 1; pen = Math.max(pen, b.minZ - (car.z - ez)); cz = b.minZ; }
    else if (car.z + ez > b.maxZ) { nz = -1; pen = Math.max(pen, (car.z + ez) - b.maxZ); cz = b.maxZ; }
    if (!nx && !nz) return;
    if (nx) car.x += nx * pen;
    if (nz) car.z += nz * pen;
    const len = Math.hypot(nx, nz) || 1;
    const nnx = nx / len, nnz = nz / len;
    const impact = Math.max(0, -(car.vx * nnx + car.vz * nnz));
    if (impact > 0) {
      car.vx += nnx * 1.16 * impact;
      car.vz += nnz * 1.16 * impact;
    }
    if (impact > 1.45 && car.crashCooldown <= 0) {
      car.crashCooldown = 0.1;
      car.takeHit({
        normalSpeed: impact,
        contactWorld: { x: cx, y: car.y + 0.52, z: cz },
        pushWorld: { x: nnx, y: 0, z: nnz },
        source: 'wall', hardness: 0.94, seed: Math.random() * 97,
      });
    }
  }

  function stepCrushers(dt) {
    const list = currentMap.crushers;
    if (!list || !list.length) return;
    for (let ci = 0; ci < list.length; ci++) {
      const c = list[ci];
      for (let k = 0; k < allCars.length; k++) {
        const car = allCars[k];
        const inside = Math.abs(car.x - c.x) < c.hx + 0.4 && Math.abs(car.z - c.z) < c.hz + 0.4;
        if (!inside) { car._crushAcc = 0; continue; }
        const top = car.y + car.spec.H * 0.98;
        const bottom = c.plateY;
        if (c.pressure > 0.12 && bottom < top && bottom > car.y + 0.2) {
          car._crushAcc = (car._crushAcc || 0) + dt;
          if (car._crushAcc >= 0.095) {
            car._crushAcc = 0;
            const before = car.damage;
            car.applyCrush(
              {
                x: car.x + (Math.random() - 0.5) * car.spec.W * 0.35,
                y: Math.max(bottom, car.y + 0.35),
                z: car.z + (Math.random() - 0.5) * car.spec.L * 0.35,
              },
              clamp(0.75 + c.pressure * 0.65, 0.7, 1.35),
              Math.random() * 97,
            );
            const gy = currentMap.groundHeight(car.x, car.z);
            const midY = clamp(bottom + 0.1, gy + 0.35, gy + 2.6);
            effects.spawnSparks(
              { x: car.x + (Math.random() - 0.5) * car.spec.W, y: midY, z: car.z + (Math.random() - 0.5) * car.spec.L * 0.7 },
              { x: 0, y: 0.25, z: 0 }, 3, 0.8,
            );
            if (Math.random() < 0.5) {
              effects.spawnDust({ x: car.x, y: gy + 0.15, z: car.z }, 2, { size: 0.45, spread: 1.1, alpha: 0.25, color: dustColor() });
            }
            if (car === player) {
              state.crushScoreAcc += (car.damage - before) * 2.2 + 2;
              if (state.crushScoreAcc >= 15) {
                const pts = Math.round(state.crushScoreAcc);
                state.crushScoreAcc = 0;
                awardScore(pts);
                addFloater(`+${pts}`, { x: car.x, y: midY + 0.6, z: car.z }, 'yellow');
              }
              cam.addShake(0.22 + c.pressure * 0.12);
              if (state.realTime - crushToastT > 2.4) {
                crushToastT = state.realTime;
                showToast('HYDRAULIC PRESS&nbsp; <b>CRUSHING!</b>', 1300);
              }
            }
            if (car.wrecked) noteWreck(car, car === player);
          }
        } else {
          car._crushAcc = 0;
        }
      }
    }
  }

  /* ───────────── skid marks / recoveries ───────────── */
  function emitPlayerSkids(dt) {
    if (!player || !player.grounded) { skidAcc = 0; return; }
    const sp = Math.abs(player.forwardSpeed), lat = Math.abs(player.lateralSpeed);
    const braking = player.brake > 0.6 && player.forwardSpeed > 11.5;
    const drifting = (player.handbrake && sp > 2.4) || lat > 2.15 || braking;
    if (!drifting) { skidAcc = 0; return; }
    skidAcc += dt;
    const interval = 0.028;
    const spec = player.spec;
    const rearZ = spec.axleFrontZ - spec.wb;
    const sx = spec.track * 0.5 * 0.9;
    let guard = 0;
    while (skidAcc >= interval && guard++ < 6) {
      skidAcc -= interval;
      const dark = clamp(0.55 + lat * 0.07 + (player.handbrake ? 0.25 : 0) + (braking ? 0.15 : 0), 0.45, 1.0);
      for (const side of [-1, 1]) {
        const wp = player.localToWorldPoint(side * sx, 0, rearZ);
        const gy = currentMap.groundHeight(wp.x, wp.z);
        effects.emitSkid(wp.x, gy + 0.035, wp.z, player.yaw, dark);
        if (Math.random() < 0.18) {
          effects.spawnDust({ x: wp.x, y: gy + 0.08, z: wp.z }, 1, { size: 0.32, spread: 0.7, alpha: 0.22, color: dustColor() });
        }
      }
    }
  }

  function recoverToCurveSample(s) {
    if (!player) return;
    player.x = s.x; player.z = s.z; player.yaw = s.yaw;
    player.vx = 0; player.vy = 0; player.vz = 0; player.yawRate = 0;
    player.steerAngle = 0; player.pitch = 0; player.roll = 0;
    player.y = currentMap.groundHeight(s.x, s.z) || 0;
    player.groundY = player.y; player.grounded = true; player.airTime = 0;
    player.syncRoot(state.simTime);
    player.updateVisual(state.simTime, 0);
    cam.reset(player);
    showToast('RECOVERED TO HIGHWAY', 1500);
  }
  function checkRecoveries() {
    if (!player) return;
    const p = player;
    if (!Number.isFinite(p.x) || !Number.isFinite(p.z) || !Number.isFinite(p.y) || p.y < -35) {
      repairPlayer({ silent: true, toast: 'RECOVERED TO START' });
      return;
    }
    if (curveSamples) {
      let best = Infinity, bi = 0;
      for (let i = 0; i < curveSamples.length; i++) {
        const s = curveSamples[i];
        const dx = p.x - s.x, dz = p.z - s.z;
        const d = dx * dx + dz * dz;
        if (d < best) { best = d; bi = i; }
      }
      const limit = currentMap.bounds ? 60 : 27;
      if (Math.sqrt(best) > limit) recoverToCurveSample(curveSamples[bi]);
    } else if (!currentMap.bounds) {
      if (Math.abs(p.x) > 700 || Math.abs(p.z) > 700) repairPlayer({ silent: true, toast: 'RECOVERED TO START' });
    }
  }

  /* ───────────── simulation step ───────────── */
  function simulate(dt) {
    state.simTime += dt;
    applyPlayerInput();
    for (let i = 0; i < ais.length; i++) driveAI(ais[i], dt);
    if (currentMap.update) currentMap.update(dt, state.simTime);
    for (let i = 0; i < allCars.length; i++) allCars[i].step(dt, currentMap);
    for (let i = 0; i < allCars.length; i++) resolveStatic(allCars[i]);
    resolveCarCollisions();
    for (let i = 0; i < allCars.length; i++) enforceBounds(allCars[i]);
    stepCrushers(dt);
    state.recoverTimer += dt;
    if (state.recoverTimer >= 0.25) {
      state.recoverTimer = 0;
      checkRecoveries();
    }
    emitPlayerSkids(dt);
    effects.update(dt, currentMap);
  }

  /* ───────────── HUD ───────────── */
  function tickHud(dt, force = false) {
    if (force) {
      hudCache.speed = -1; hudCache.gear = ''; hudCache.damage = -1; hudCache.vig = -1; hudCache.mode = '\u0000';
    }
    const p = player;
    if (p) {
      const kmh = Math.round(p.speedKmh);
      if (kmh !== hudCache.speed) { ui.speed.textContent = String(kmh); hudCache.speed = kmh; }
      const gear = p.forwardSpeed > 0.5 ? 'D' : (p.forwardSpeed < -0.5 ? 'R' : 'P');
      if (gear !== hudCache.gear) {
        ui.gear.textContent = gear;
        ui.gear.classList.toggle('rev', gear === 'R');
        hudCache.gear = gear;
      }
      const dmg = clamp(Math.round(p.damage), 0, 100);
      if (dmg !== hudCache.damage) {
        ui.damageVal.textContent = `${dmg}%`;
        ui.damageBar.style.width = `${dmg}%`;
        hudCache.damage = dmg;
      }
      const vig = Math.pow(clamp(Math.abs(p.forwardSpeed) / p.spec.perf.topSpeed, 0, 1), 1.5) * 0.7;
      if (Math.abs(vig - hudCache.vig) > 0.02 || force) {
        ui.speedvignette.style.opacity = vig.toFixed(2);
        hudCache.vig = vig;
      }
    }
    if (state.scoreDirty || force) {
      ui.score.textContent = formatScore(state.score);
      state.scoreDirty = false;
    }
    if (state.scoreBump && !force) {
      ui.score.classList.remove('bump');
      void ui.score.offsetWidth;
      ui.score.classList.add('bump');
    }
    state.scoreBump = false;
    if (state.bestDirty || force) {
      ui.best.textContent = formatScore(state.best);
      state.bestDirty = false;
    }
    if (state.bestBump && !force) {
      ui.best.classList.remove('bump');
      void ui.best.offsetWidth;
      ui.best.classList.add('bump');
    }
    state.bestBump = false;

    let mode = '';
    if (state.slowMo || state.timeScale < 0.9) mode = 'slow';
    else if (p && p.grounded && Math.abs(p.forwardSpeed) > 3.5
      && ((hudCache.mode === 'drift' && Math.abs(p.lateralSpeed) > 1.6) || Math.abs(p.lateralSpeed) > 2.6)) mode = 'drift';
    if (mode !== hudCache.mode || force) {
      hudCache.mode = mode;
      if (mode === 'slow') {
        ui.driftTag.innerHTML = 'SLOW MOTION <b>0.3×</b>';
        ui.driftTag.classList.add('show');
      } else if (mode === 'drift') {
        ui.driftTag.innerHTML = 'HANDBRAKE DRIFT <b>!</b>';
        ui.driftTag.classList.add('show');
      } else {
        ui.driftTag.classList.remove('show');
      }
    }
  }

  /* ───────────── view / quality ───────────── */
  function applyResolution() {
    renderer.setPixelRatio(quality.dpr);
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    camera.aspect = window.innerWidth / Math.max(1, window.innerHeight);
    camera.updateProjectionMatrix();
    effects.setViewport(renderer.domElement.height);
  }
  const perf = { acc: 0, frames: 0, fpsLast: 60, warmup: 0 };
  function updatePerf(dt) {
    perf.acc += dt; perf.frames++; perf.warmup += dt;
    if (perf.acc < 1.6) return;
    perf.fpsLast = perf.frames / perf.acc;
    perf.acc = 0; perf.frames = 0;
    if (perf.warmup < 1.8) return;
    if (perf.fpsLast < 49 && quality.dpr > 1.01) {
      quality.dpr = Math.max(1, quality.dpr - (perf.fpsLast < 34 ? 0.3 : 0.18));
      applyResolution();
    }
  }

  function followSun() {
    if (!player) return;
    const sx = Math.round(player.x / 2) * 2;
    const sz = Math.round(player.z / 2) * 2;
    const sy = Math.max(0, player.y);
    sun.position.set(sx + sunDir.x * 85, sy + sunDir.y * 85, sz + sunDir.z * 85);
    sun.target.position.set(sx, sy, sz);
  }

  /* ───────────── events ───────────── */
  function bindEvents() {
    bindHold(ui.btnLeft, 'left');
    bindHold(ui.btnRight, 'right');
    bindHold(ui.btnGas, 'gas');
    bindHold(ui.btnBrake, 'brake');
    bindHold(ui.btnHand, 'hand');

    window.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === 'arrowup' || k === 'arrowdown' || k === 'arrowleft' || k === 'arrowright' || k === ' ') e.preventDefault();
      if (e.repeat) return;
      if (k === 't') { setSlowMo(!state.slowMo); return; }
      if (k === 'r') { repairPlayer(); return; }
      if (k === 'c') { if (player) { cam.reset(player); showToast('CAMERA RECENTERED', 1000); } return; }
      input.keys.add(k);
    });
    window.addEventListener('keyup', (e) => { input.keys.delete(e.key.toLowerCase()); });
    window.addEventListener('blur', () => { clearInputs(); drag.active = false; canvas.classList.remove('dragging'); });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) clearInputs();
      lastTime = performance.now();
      state.acc = 0;
    });

    // 360° camera drag on the canvas
    const drag = { active: false, id: -1, x: 0, y: 0 };
    canvas.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      drag.active = true; drag.id = e.pointerId; drag.x = e.clientX; drag.y = e.clientY;
      canvas.classList.add('dragging');
      try { canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!drag.active || e.pointerId !== drag.id) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      drag.x = e.clientX; drag.y = e.clientY;
      cam.onDrag(dx, dy);
    });
    const endDrag = (e) => {
      if (e.pointerId !== drag.id) return;
      drag.active = false; drag.id = -1;
      canvas.classList.remove('dragging');
    };
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);
    canvas.addEventListener('lostpointercapture', endDrag);
    canvas.addEventListener('wheel', (e) => { e.preventDefault(); cam.onZoom(e.deltaY * 0.006); }, { passive: false });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('dblclick', () => { if (player) { cam.reset(player); showToast('CAMERA RECENTERED', 1000); } });

    ui.btnSlow.addEventListener('click', () => setSlowMo(!state.slowMo));
    ui.btnRepair.addEventListener('click', () => repairPlayer());
    ui.btnCam.addEventListener('click', () => {
      if (!player) return;
      cam.reset(player);
      showToast('CAMERA RECENTERED', 1000);
    });
    ui.mapTabs.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-map]');
      if (!b) return;
      if (b.dataset.map === state.mapId) return;
      loadMap(b.dataset.map);
    });
    ui.carTabs.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-car]');
      if (!b) return;
      switchCar(b.dataset.car);
    });
    window.addEventListener('resize', applyResolution);
    window.addEventListener('orientationchange', () => setTimeout(applyResolution, 150));
  }

  /* ───────────── main loop ───────────── */
  let lastTime = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
    let dt = (now - lastTime) / 1000;
    lastTime = now;
    if (!Number.isFinite(dt) || dt < 0) dt = 0;
    dt = Math.min(dt, 0.05);
    state.realTime += dt;

    if (currentMap && player) {
      state.timeScale = damp(state.timeScale, state.slowMo ? SLOW_SCALE : 1, 7, dt);
      state.acc += dt * state.timeScale;
      let steps = 0;
      while (state.acc >= STEP && steps < MAX_STEPS) {
        simulate(STEP);
        state.acc -= STEP;
        steps++;
      }
      if (steps === MAX_STEPS) state.acc = Math.min(state.acc, STEP);

      for (let i = 0; i < allCars.length; i++) allCars[i].updateVisual(state.simTime, dt);
      cam.update(dt, player, currentMap);
      skyDome.position.copy(camera.position);
      skyUniforms.uTime.value = state.realTime;
      followSun();
      renderer.toneMappingExposure = damp(renderer.toneMappingExposure, targetExposure, 4, dt);
      tickHud(dt);
      updatePerf(dt);
      renderer.render(scene, camera);
    }
    state.frameCount++;
    state.ready = true;
  }

  /* ───────────── debug / automation hooks ───────────── */
  window.__crashLab = {
    get snapshot() {
      return {
        ready: state.ready, map: state.mapId, car: state.carId, score: state.score, best: state.best,
        slowMo: state.slowMo, timeScale: state.timeScale, simTime: state.simTime, frame: state.frameCount,
        fps: perf.fpsLast, dpr: quality.dpr, drawCalls: renderer.info.render.calls, triangles: renderer.info.render.triangles,
        player: player ? {
          x: player.x, y: player.y, z: player.z, yaw: player.yaw, speed: player.forwardSpeed,
          lateral: player.lateralSpeed, kmh: player.speedKmh, damage: player.damage, wrecked: player.wrecked,
          grounded: player.grounded, airTime: player.airTime, damageState: player.model.panelList
            ? player.model.panelList.reduce((s, p) => {
              if (!p.perm) return s;
              let sum = 0;
              for (let i = 0; i < p.perm.length; i++) sum += Math.abs(p.perm[i]);
              return s + sum;
            }, 0) : 0,
          glass: player.model.glass.filter((g) => g.level > 0).length,
          glassLevels: player.model.glass.map((g) => g.level),
          lastHitSpeed: player.lastHitSpeed,
          debris: effects.debris.length,
          bumpersGone: Object.values(player.model.bumpers || {}).filter((b) => b.detached).length,
        } : null,
        ai: ais.map((a) => ({
          x: a.x, y: a.y, z: a.z, yaw: a.yaw, speed: a.forwardSpeed, damage: a.damage,
          stun: a.aiStun, wrecked: a.wrecked, detour: a.aiRoute ? Math.hypot(a.x - a.aiRoute.points[a.aiRoute.index].x, a.z - a.aiRoute.points[a.aiRoute.index].z) : 0,
        })),
      };
    },
    setSlowMo, repair: repairPlayer, loadMap, switchCar,
    teleport(x, z, yaw = 0) {
      if (!player || !currentMap) return;
      player.x = x; player.z = z; player.yaw = yaw;
      player.vx = 0; player.vz = 0; player.vy = 0; player.yawRate = 0;
      player.y = currentMap.groundHeight(x, z) || 0; player.groundY = player.y; player.grounded = true;
      player.pitch = 0; player.roll = 0;
      player.syncRoot(state.simTime); player.updateVisual(state.simTime, 0);
      cam.reset(player);
    },
    setInput(steer = 0, throttle = 0, brake = 0, handbrake = false) {
      if (!player) return;
      player.controls.steer = steer; player.controls.throttle = throttle;
      player.controls.brake = brake; player.controls.handbrake = handbrake;
      player.steer = steer; player.throttle = throttle; player.brake = brake; player.handbrake = handbrake;
    },
  };

  /* ───────────── go ───────────── */
  bindEvents();
  applyResolution();
  loadMap('grid', { announce: false });
  applyResolution();
  cam.update(1 / 60, player, currentMap);
  tickHud(0.016, true);
  lastTime = performance.now();
  requestAnimationFrame(frame);
}

try {
  boot();
} catch (err) {
  console.error('CRASH LAB failed to start:', err);
  const toast = document.getElementById('toast');
  if (toast) {
    toast.textContent = 'FAILED TO START — SEE CONSOLE';
    toast.classList.add('show');
  }
}
