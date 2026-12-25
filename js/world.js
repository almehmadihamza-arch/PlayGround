import * as THREE from 'three';
import { clamp, lerp, smoothstep, rand, canvasTexture, makeTextTexture, gridGeometry, TAU } from './utils.js';

export const CLIFF = { xMin: -60, xMax: -33, zMin: -14, zMax: 24, h: 12 };
export const CLIFF_RAMP = { xMin: -52, xMax: -41, zBase: 58, zTop: 24, h: 12 };
export const JUMP_RAMP = { xMin: 16.5, xMax: 24.5, zBase: 38, zTop: 28, h: 1.9 };
export const BUMPS = { xMin: -26.5, xMax: -13.5, z: [45, 41, 37, 33, 29], r: 0.22, lift: 0.02 };
export const PAD = { xMin: -66, xMax: 66, zMin: -98, zMax: 110 };
export const SUN_DIR = new THREE.Vector3(0.42, 0.76, 0.5).normalize();

export function heightAt(x, z) {
  let y = 0;
  // Elevated cliff deck
  if (x >= CLIFF.xMin && x <= CLIFF.xMax && z >= CLIFF.zMin && z <= CLIFF.zMax) y = CLIFF.h;
  // Access ramp up to the deck
  if (x >= CLIFF_RAMP.xMin && x <= CLIFF_RAMP.xMax && z >= CLIFF_RAMP.zTop && z <= CLIFF_RAMP.zBase) {
    y = CLIFF.h * (CLIFF_RAMP.zBase - z) / (CLIFF_RAMP.zBase - CLIFF_RAMP.zTop);
  }
  // Launch ramp near the centre lane
  if (x >= JUMP_RAMP.xMin && x <= JUMP_RAMP.xMax && z >= JUMP_RAMP.zTop && z <= JUMP_RAMP.zBase) {
    y = Math.max(y, JUMP_RAMP.h * (JUMP_RAMP.zBase - z) / (JUMP_RAMP.zBase - JUMP_RAMP.zTop));
  }
  // Suspension test bumps
  if (x >= BUMPS.xMin && x <= BUMPS.xMax) {
    for (const zc of BUMPS.z) {
      const dz = Math.abs(z - zc);
      if (dz < BUMPS.r) y = Math.max(y, Math.sqrt(Math.max(0, BUMPS.r * BUMPS.r - dz * dz)) - BUMPS.lift);
    }
  }
  return y;
}

function padTexture() {
  const W = 2048, H = 2048;
  return canvasTexture(W, H, (ctx) => {
    const sx = W / 132, sz = H / 208;
    // --- pure pixel noise pass ---
    ctx.fillStyle = '#1c2026';
    ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < 18000; i++) {
      const v = Math.floor(rand(24, 66));
      ctx.fillStyle = `rgba(${v},${v + 3},${v + 7},${rand(0.04, 0.2)})`;
      const r = rand(0.7, 3.2);
      ctx.fillRect(rand(0, W), rand(0, H), r, r);
    }
    // --- metric space from here on ---
    ctx.save();
    ctx.scale(sx, sz);
    ctx.translate(66, 98);
    const T = (text, x, z, size, opt = {}) => {
      ctx.save();
      ctx.translate(x, z); ctx.rotate(opt.rot || 0);
      ctx.font = `${opt.weight || 800} ${size}px "Barlow Condensed", "Arial Narrow", sans-serif`;
      ctx.textAlign = opt.align || 'center'; ctx.textBaseline = 'middle';
      if (opt.stroke) { ctx.lineJoin = 'round'; ctx.strokeStyle = opt.stroke; ctx.lineWidth = opt.lw || 0.14; ctx.strokeText(text, 0, 0); }
      ctx.fillStyle = opt.color || '#e9e7e0'; ctx.fillText(text, 0, 0);
      ctx.restore();
    };
    const rect = (x, z, w, h, fill, stroke, lw = 0.12) => {
      if (fill) { ctx.fillStyle = fill; ctx.fillRect(x, z, w, h); }
      if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.strokeRect(x, z, w, h); }
    };
    const line = (x1, z1, x2, z2, color, lw, dash) => {
      ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = lw; ctx.setLineDash(dash || []); ctx.beginPath(); ctx.moveTo(x1, z1); ctx.lineTo(x2, z2); ctx.stroke(); ctx.restore();
    };
    // large tonal patches
    ctx.fillStyle = 'rgba(8,10,14,0.25)';
    for (let i = 0; i < 16; i++) { ctx.beginPath(); ctx.ellipse(rand(-60, 60), rand(-90, 100), rand(3, 9), rand(2, 6), rand(TAU), 0, TAU); ctx.fill(); }
    ctx.fillStyle = 'rgba(150,160,174,0.035)';
    for (let i = 0; i < 12; i++) { ctx.beginPath(); ctx.ellipse(rand(-60, 60), rand(-90, 100), rand(4, 12), rand(3, 7), rand(TAU), 0, TAU); ctx.fill(); }

    // Outer boundary hazard band
    const hz = (x0, z0, x1, z1, w) => {
      ctx.save(); ctx.beginPath(); ctx.rect(x0, z0, x1 - x0, z1 - z0); ctx.clip();
      ctx.fillStyle = '#e7b722'; ctx.fillRect(x0, z0, x1 - x0, z1 - z0);
      ctx.strokeStyle = '#111317'; ctx.lineWidth = w * 0.55;
      for (let k = x0 - (z1 - z0); k < x1 + (z1 - z0); k += w * 1.5) { ctx.beginPath(); ctx.moveTo(k, z1); ctx.lineTo(k + (z1 - z0), z0); ctx.stroke(); }
      ctx.restore();
    };
    hz(-66, -98, 66, -96.4, 1.1); hz(-66, 108.4, 66, 110, 1.1);
    hz(-66, -98, -64.4, 110, 1.1); hz(64.4, -98, 66, 110, 1.1);

    // high contrast measurement grid
    for (let x = -60; x <= 60; x += 5) line(x, -94, x, 106, 'rgba(225,232,240,0.055)', x % 10 === 0 ? 0.08 : 0.045);
    for (let z = -90; z <= 100; z += 5) line(-63, z, 63, z, 'rgba(225,232,240,0.05)', z % 10 === 0 ? 0.08 : 0.045);

    // ===== MAIN LANE =====
    // subtle lane bed
    ctx.fillStyle = 'rgba(6,8,11,0.24)'; ctx.fillRect(-5, -52, 10, 160);
    line(-5, -52, -5, 108, '#ecebe4', 0.2); line(5, -52, 5, 108, '#ecebe4', 0.2);
    line(-4.55, -52, -4.55, 108, 'rgba(236,235,228,0.28)', 0.05); line(4.55, -52, 4.55, 108, 'rgba(236,235,228,0.28)', 0.05);
    for (let z = 100; z > -50; z -= 8) line(0, z, 0, z - 3.6, 'rgba(236,235,228,0.55)', 0.09);
    // distance ticks from start line at z=52
    for (let d = 0; d <= 90; d += 2) {
      const z = 52 - d;
      const major = d % 10 === 0;
      line(-5, z, -4.0 - (major ? 0.75 : 0.15), z, major ? '#f4f2ec' : 'rgba(244,242,236,0.6)', major ? 0.16 : 0.07);
      line(5, z, 4.0 + (major ? 0.75 : 0.15), z, major ? '#f4f2ec' : 'rgba(244,242,236,0.6)', major ? 0.16 : 0.07);
      if (major && d > 0) {
        line(-5, z, 5, z, 'rgba(244,242,236,0.42)', 0.07);
        T(`${d}m`, -5.95, z, 0.82, { color: '#e8ff3d', align: 'center' });
        T(`${d}`, 5.95, z, 0.82, { color: '#e8ff3d', align: 'center' });
      }
    }
    // start/finish checker
    for (let row = 0; row < 2; row++) for (let col = 0; col < 8; col++) {
      ctx.fillStyle = (row + col) % 2 ? '#f3f1e8' : '#0c0e12';
      ctx.fillRect(-5 + col * 1.25, 52.9 + row * 0.8, 1.25, 0.8);
    }
    line(-5.4, 52.7, 5.4, 52.7, '#e8ff3d', 0.16); line(-5.4, 54.5, 5.4, 54.5, '#e8ff3d', 0.16);
    T('START LINE', 0, 58.3, 1.25, { color: '#f4f2ec', stroke: 'rgba(0,0,0,0.4)', lw: 0.2 });
    // Lane arrows
    const arrow = (x, z) => {
      ctx.save(); ctx.translate(x, z); ctx.fillStyle = 'rgba(240,238,230,0.72)';
      ctx.beginPath(); ctx.moveTo(0, -2.8); ctx.lineTo(1.58, -0.4); ctx.lineTo(0.55, -0.4); ctx.lineTo(0.55, 2.8); ctx.lineTo(-0.55, 2.8); ctx.lineTo(-0.55, -0.4); ctx.lineTo(-1.58, -0.4); ctx.closePath(); ctx.fill(); ctx.restore();
    };
    arrow(0, 24); arrow(0, -8); arrow(0, -32);
    // Impact zone
    ctx.save(); ctx.strokeStyle = '#ffb22e'; ctx.lineWidth = 0.18; ctx.setLineDash([1.1, 0.7]); ctx.strokeRect(-10.5, -47.5, 21, 17); ctx.setLineDash([]); ctx.restore();
    T('IMPACT ZONE', 0, -34.6, 1.5, { color: '#ffb22e' });
    T('90m', 0, -38, 0.8, { color: 'rgba(232,255,61,0.75)' });
    // speed callouts
    T('40', -3.25, 41, 1.4, { color: 'rgba(232,255,61,0.55)' });
    T('80', -3.25, 15, 1.4, { color: 'rgba(232,255,61,0.55)' });
    T('120', -3.25, -15, 1.4, { color: 'rgba(255,178,46,0.55)' });

    // ===== GATE / SIDE-SWIPE ZONE =====
    rect(-8.4, 22.2, 16.8, 15.6, null, 'rgba(255,178,46,0.7)', 0.14);
    ctx.save(); ctx.beginPath(); ctx.rect(-8.4, 22.2, 16.8, 15.6); ctx.clip();
    ctx.strokeStyle = 'rgba(255,178,46,0.2)'; ctx.lineWidth = 0.28;
    for (let k = -10; k < 20; k += 2.4) { ctx.beginPath(); ctx.moveTo(-20, k); ctx.lineTo(20, k + 14); ctx.stroke(); }
    ctx.restore();
    T('SIDE IMPACT GATE', 0, 40.4, 1.05, { color: '#ffb22e' });

    // ===== SUSPENSION TEST =====
    rect(-27.2, 20, 14.2, 33, 'rgba(14,17,21,0.2)', '#ffb22e', 0.16);
    line(-27.2, 47, -13, 47, 'rgba(255,178,46,0.65)', 0.12);
    T('SUSPENSION TEST', -20.1, 24.2, 1.45, { color: '#ffb22e' });
    T('15 KM/H →', -20.1, 50.6, 1.0, { color: '#f0eee6' });
    for (const z of BUMPS.z) { line(-26.9, z - 1, -13.3, z - 1, 'rgba(240,238,230,0.52)', 0.08); line(-26.9, z + 1, -13.3, z + 1, 'rgba(240,238,230,0.52)', 0.08); }

    // ===== JUMP ZONE =====
    rect(16, -16, 9.2, 61, 'rgba(11,14,19,0.32)', '#ffb22e', 0.18);
    T('LAUNCH RAMP', 20.6, 41.8, 1.25, { color: '#ffb22e' });
    for (let r = 3; r <= 9; r += 3) { ctx.save(); ctx.strokeStyle = r === 6 ? '#e8ff3d' : 'rgba(232,255,61,0.5)'; ctx.lineWidth = 0.14; ctx.beginPath(); ctx.ellipse(20.6, 8, r, r * 1.45, 0, 0, TAU); ctx.stroke(); ctx.restore(); }
    T('LANDING ZONE', 20.6, -7.4, 1.2, { color: '#e8ff3d' });
    for (const z of [4, 24]) { arrow(18.2, z); arrow(23, z); }

    // ===== CLIFF LANDING =====
    ctx.save(); ctx.strokeStyle = '#ff5b49'; ctx.lineWidth = 0.22; ctx.beginPath(); ctx.ellipse(-46.5, -34, 10.5, 8.2, 0, 0, TAU); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 0.13; ctx.beginPath(); ctx.ellipse(-46.5, -34, 7, 5.4, 0, 0, TAU); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,178,46,0.9)'; ctx.beginPath(); ctx.ellipse(-46.5, -34, 3.5, 2.7, 0, 0, TAU); ctx.stroke(); ctx.restore();
    T('CLIFF DROP LANDING', -46.5, -45.2, 1.3, { color: '#ff7f6e' });
    line(-46.5, -20, -46.5, 8, 'rgba(255,255,255,0.56)', 0.16, [1.4, 1.1]);
    T('▲ 12m DROP', -46.5, 12, 1.25, { color: '#ff7f6e' });

    // ===== SKID PAD =====
    const cx = 44, cz = 76;
    for (const r of [13, 8.2, 3.2]) { ctx.save(); ctx.strokeStyle = r === 13 ? '#f0eee7' : 'rgba(240,238,231,0.55)'; ctx.lineWidth = 0.17; ctx.beginPath(); ctx.arc(cx, cz, r, 0, TAU); ctx.stroke(); ctx.restore(); }
    line(cx - 15, cz, cx + 15, cz, 'rgba(240,238,231,0.4)', 0.1); line(cx, cz - 15, cx, cz + 15, 'rgba(240,238,231,0.4)', 0.1);
    T('SKID PAD', cx, cz + 10.6, 1.4, { color: '#f0eee7' });

    // Paddock markings behind start
    T('APEX PROVING GROUND', 0, 72, 1.9, { color: 'rgba(240,238,231,0.26)' });
    T('FACILITY 07 · CRASH LAB', 0, 76, 1.05, { color: 'rgba(232,255,61,0.24)' });
    rect(-30, 84, 60, 1.5, 'rgba(240,238,231,0.18)');
    // zebra crossing near gate
    for (let i = -9; i <= 9; i += 2) rect(i, 18, 1.0, 2.2, 'rgba(240,238,231,0.24)');
    // painted fine stencil marks
    for (const [x, z] of [[-11, 40], [12, 40], [-11, 12], [12, 12], [-30, 66], [32, 52]]) {
      T('07', x, z, 1.3, { color: 'rgba(240,238,231,0.16)', weight: 700 });
    }
    ctx.restore();
    // subtle fine grain over everything
    for (let i = 0; i < 9000; i++) {
      ctx.fillStyle = `rgba(255,255,255,${rand(0.015, 0.05)})`;
      ctx.fillRect(rand(0, W), rand(0, H), 1.2, 1.2);
    }
  }, { anisotropy: 16 });
}

function concreteTexture(repeat = [2, 1]) {
  return canvasTexture(512, 512, (ctx, W, H) => {
    const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#9a978f'); g.addColorStop(1, '#807d76');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < 7000; i++) { const v = Math.floor(rand(90, 190)); ctx.fillStyle = `rgba(${v},${v - 3},${v - 8},${rand(0.05, 0.24)})`; ctx.fillRect(rand(W), rand(H), rand(1, 5), rand(1, 5)); }
    for (let i = 0; i < 16; i++) { ctx.fillStyle = `rgba(40,36,30,${rand(0.03, 0.1)})`; ctx.beginPath(); ctx.ellipse(rand(W), rand(H), rand(20, 90), rand(30, 130), rand(1), 0, TAU); ctx.fill(); }
    ctx.strokeStyle = 'rgba(30,28,25,0.25)'; ctx.lineWidth = 2;
    for (let x = 0; x <= W; x += 128) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
    for (let y = 0; y <= H; y += 170) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
    // tie holes
    ctx.fillStyle = 'rgba(30,27,24,0.45)';
    for (let x = 64; x < W; x += 128) for (let y = 64; y < H; y += 128) { ctx.beginPath(); ctx.arc(x, y, 3, 0, TAU); ctx.fill(); }
  }, { repeat, anisotropy: 4 });
}

function hazardTexture(rep = [4, 1]) {
  return canvasTexture(256, 64, (ctx, W, H) => {
    ctx.fillStyle = '#e8b520'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#121418';
    for (let k = -H; k < W + H; k += 64) { ctx.beginPath(); ctx.moveTo(k, H); ctx.lineTo(k + 32, H); ctx.lineTo(k + 32 + H, 0); ctx.lineTo(k + H, 0); ctx.closePath(); ctx.fill(); }
    ctx.fillStyle = 'rgba(0,0,0,0.16)'; for (let i = 0; i < 30; i++) ctx.fillRect(rand(W), rand(H), rand(2, 8), rand(1, 3));
  }, { repeat: rep, anisotropy: 4 });
}

function sandTexture() {
  return canvasTexture(512, 512, (ctx, W, H) => {
    ctx.fillStyle = '#9a8666'; ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < 16000; i++) {
      const c = rand() > 0.5 ? '168,148,112' : '110,94,68';
      ctx.fillStyle = `rgba(${c},${rand(0.06, 0.3)})`; ctx.beginPath(); ctx.ellipse(rand(W), rand(H), rand(1, 4), rand(1, 3), rand(TAU), 0, TAU); ctx.fill();
    }
    for (let i = 0; i < 40; i++) { ctx.fillStyle = `rgba(96,112,66,${rand(0.06, 0.17)})`; ctx.beginPath(); ctx.ellipse(rand(W), rand(H), rand(8, 34), rand(5, 18), rand(TAU), 0, 0, TAU); ctx.fill(); }
  }, { repeat: [42, 42], anisotropy: 8 });
}

function skyMaterial() {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { uSun: { value: SUN_DIR.clone() }, uTime: { value: 0 } },
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `
      precision highp float;
      varying vec3 vDir; uniform vec3 uSun; uniform float uTime;
      float hash(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
      float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
        return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
      float fbm(vec2 p){ float v=0.0, a=0.5; for(int i=0;i<5;i++){ v+=a*noise(p); p=p*2.03+vec2(17.3,9.1); a*=0.5; } return v; }
      void main(){
        vec3 d = normalize(vDir);
        float h = max(d.y, 0.0);
        vec3 zen = vec3(0.105, 0.31, 0.63);
        vec3 mid = vec3(0.32, 0.56, 0.84);
        vec3 hor = vec3(0.90, 0.78, 0.64);
        vec3 col = mix(hor, mid, smoothstep(0.0, 0.22, h));
        col = mix(col, zen, smoothstep(0.18, 0.82, h));
        if (d.y < 0.0) col = mix(hor * 0.78, vec3(0.42, 0.38, 0.33), smoothstep(0.0, -0.18, d.y));
        vec3 sd = normalize(uSun);
        float c = max(dot(d, sd), 0.0);
        col += vec3(1.0, 0.84, 0.62) * pow(c, 900.0) * 4.0;
        col += vec3(1.0, 0.74, 0.48) * pow(c, 22.0) * 0.26;
        col += vec3(0.9, 0.62, 0.35) * pow(c, 4.0) * 0.08;
        // high wispy clouds
        vec2 uv = d.xz / (d.y + 0.17) * 0.62 + vec2(uTime * 0.0022, uTime * 0.0007);
        float n = fbm(uv * 1.55 + vec2(3.1, 7.7));
        float n2 = fbm(uv * 3.4 + vec2(-4.0, 1.2));
        float cloud = smoothstep(0.52, 0.78, n * 0.78 + n2 * 0.22);
        cloud *= smoothstep(0.015, 0.22, d.y) * (1.0 - smoothstep(0.72, 0.96, d.y) * 0.55);
        vec3 cc = mix(vec3(0.82, 0.86, 0.93), vec3(1.0, 0.98, 0.94), smoothstep(0.5, 0.82, n2 + n * 0.4));
        cc += vec3(1.0, 0.74, 0.5) * pow(c, 3.0) * 0.22;
        col = mix(col, cc, cloud * 0.92);
        // subtle warm horizon haze
        col = mix(col, vec3(0.95, 0.83, 0.69), (1.0 - smoothstep(0.0, 0.11, abs(d.y))) * 0.26);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
}

function makeEnvTexture(renderer) {
  const tex = canvasTexture(1024, 512, (ctx, W, H) => {
    const sky = ctx.createLinearGradient(0, 0, 0, H * 0.52);
    sky.addColorStop(0, '#245aa9'); sky.addColorStop(0.55, '#73a8df'); sky.addColorStop(1, '#f2d8b9');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H * 0.52);
    const gr = ctx.createLinearGradient(0, H * 0.52, 0, H);
    gr.addColorStop(0, '#7c7468'); gr.addColorStop(0.35, '#34363a'); gr.addColorStop(1, '#15181d');
    ctx.fillStyle = gr; ctx.fillRect(0, H * 0.52, W, H * 0.48);
    // sun + softboxes for metallic paint reflections
    const sg = ctx.createRadialGradient(W * 0.32, H * 0.24, 2, W * 0.32, H * 0.24, 110);
    sg.addColorStop(0, 'rgba(255,252,240,1)'); sg.addColorStop(0.12, 'rgba(255,235,200,0.95)'); sg.addColorStop(0.4, 'rgba(255,210,150,0.28)'); sg.addColorStop(1, 'rgba(255,210,150,0)');
    ctx.fillStyle = sg; ctx.fillRect(0, 0, W, H * 0.6);
    ctx.fillStyle = 'rgba(255,255,255,0.9)'; for (let i = 0; i < 5; i++) { const x = W * (0.08 + i * 0.2), y = H * 0.16; ctx.fillRect(x, y, 70, 12); ctx.fillStyle = 'rgba(255,255,255,0.4)'; ctx.fillRect(x - 10, y - 9, 90, 4); ctx.fillStyle = 'rgba(255,255,255,0.9)'; }
    // horizon city / structures silhouette, skyline
    ctx.fillStyle = '#5d5a58';
    for (let i = 0; i < 42; i++) { const w = rand(10, 48), h = rand(8, 58); ctx.fillRect(i * 25 + rand(-8, 8), H * 0.52 - h, w, h); }
    ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fillRect(0, H * 0.5, W, 6);
    // clouds strokes
    for (let i = 0; i < 22; i++) { ctx.fillStyle = `rgba(255,245,235,${rand(0.05, 0.16)})`; ctx.beginPath(); ctx.ellipse(rand(W), rand(H * 0.1, H * 0.42), rand(40, 130), rand(8, 24), 0, 0, TAU); ctx.fill(); }
  });
  tex.mapping = THREE.EquirectangularReflectionMapping;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromEquirectangular(tex).texture;
  pmrem.dispose(); tex.dispose();
  return env;
}

export function buildWorld(renderer, scene, quality) {
  const world = new THREE.Group(); world.name = 'proving-ground'; scene.add(world);
  const obstacles = [];
  const env = makeEnvTexture(renderer);
  scene.environment = env; scene.environmentIntensity = 0.95;
  scene.fog = new THREE.Fog(0xd7c3ab, 130, 520);
  scene.background = new THREE.Color(0x8da7c4);

  // ---- Sky dome ----
  const skyMat = skyMaterial();
  const sky = new THREE.Mesh(new THREE.SphereGeometry(700, 40, 20), skyMat);
  sky.frustumCulled = false; sky.renderOrder = -10; scene.add(sky);

  // ---- Lights ----
  const hemi = new THREE.HemisphereLight(0xbcd8ff, 0x64584a, 0.95); scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff0d8, 3.35);
  sun.castShadow = true;
  const sm = quality.shadowSize || 2048;
  sun.shadow.mapSize.set(sm, sm);
  sun.shadow.camera.near = 1; sun.shadow.camera.far = 130;
  const ext = quality.high ? 23 : 20;
  sun.shadow.camera.left = -ext; sun.shadow.camera.right = ext; sun.shadow.camera.top = ext; sun.shadow.camera.bottom = -ext;
  sun.shadow.bias = -0.00035; sun.shadow.normalBias = 0.035;
  sun.shadow.radius = quality.high ? 2.2 : 1.3;
  scene.add(sun); scene.add(sun.target);
  sun.target.position.set(0, 0, 50); sun.position.copy(sun.target.position).addScaledVector(SUN_DIR, 70);

  // ---- Ground / pad ----
  const sand = new THREE.Mesh(new THREE.PlaneGeometry(1400, 1400), new THREE.MeshStandardMaterial({ map: sandTexture(), roughness: 1, metalness: 0, color: 0xcdb895 }));
  sand.rotation.x = -Math.PI / 2; sand.position.y = -0.07; sand.receiveShadow = true; world.add(sand);

  const padW = PAD.xMax - PAD.xMin, padD = PAD.zMax - PAD.zMin;
  const padTex = padTexture();
  const pad = new THREE.Mesh(new THREE.PlaneGeometry(padW, padD), new THREE.MeshStandardMaterial({ map: padTex, roughness: 0.83, metalness: 0.08, envMapIntensity: 0.55 }));
  pad.rotation.x = -Math.PI / 2; pad.position.set((PAD.xMin + PAD.xMax) / 2, 0, (PAD.zMin + PAD.zMax) / 2); pad.receiveShadow = true; world.add(pad);

  // shared materials
  const concreteTex = concreteTexture([2, 1]);
  const concrete = new THREE.MeshStandardMaterial({ map: concreteTex, roughness: 0.92, metalness: 0.02, color: 0xb9b4aa });
  const concreteDark = new THREE.MeshStandardMaterial({ map: concreteTex, roughness: 0.95, color: 0x706d66 });
  const hazard = new THREE.MeshStandardMaterial({ map: hazardTexture([3, 1]), roughness: 0.7, metalness: 0.1 });
  const steel = new THREE.MeshStandardMaterial({ color: 0x8a919a, roughness: 0.32, metalness: 0.9, envMapIntensity: 1.1 });
  const steelDark = new THREE.MeshStandardMaterial({ color: 0x232a32, roughness: 0.48, metalness: 0.72 });
  const white = new THREE.MeshStandardMaterial({ color: 0xeee9dd, roughness: 0.6, metalness: 0.1 });

  // ---- perimeter barrier (instanced) ----
  const barrierGeo = new THREE.BoxGeometry(4.6, 0.92, 0.5);
  const posList = [];
  for (let x = -64; x <= 64; x += 4.8) { posList.push([x, -96.2, 0]); posList.push([x, 108.2, 0]); }
  for (let z = -92; z <= 104; z += 4.8) { posList.push([-64.2, z, Math.PI / 2]); posList.push([64.2, z, Math.PI / 2]); }
  const barriers = new THREE.InstancedMesh(barrierGeo, concrete, posList.length);
  const dummy = new THREE.Object3D();
  posList.forEach(([x, z, ry], i) => { dummy.position.set(x, 0.46, z); dummy.rotation.set(0, ry, 0); dummy.scale.set(1, 1, 1); dummy.updateMatrix(); barriers.setMatrixAt(i, dummy.matrix); });
  barriers.castShadow = true; barriers.receiveShadow = true; barriers.instanceMatrix.needsUpdate = true; world.add(barriers);
  obstacles.push({ type: 'box', x: 0, z: -96.7, hx: 66, hz: 0.8, kind: 'wall', silent: true });
  obstacles.push({ type: 'box', x: 0, z: 108.7, hx: 66, hz: 0.8, kind: 'wall', silent: true });
  obstacles.push({ type: 'box', x: -64.7, z: 6, hx: 0.8, hz: 103, kind: 'wall', silent: true });
  obstacles.push({ type: 'box', x: 64.7, z: 6, hx: 0.8, hz: 103, kind: 'wall', silent: true });

  // ---- Main crash wall ----
  const wallW = 12, wallH = 2.9, wallD = 1.15, wallZ = -42;
  const wallFrontTex = canvasTexture(1024, 256, (ctx, W, H) => {
    ctx.drawImage(concreteTex.image, 0, 0, W, H);
    ctx.fillStyle = 'rgba(0,0,0,0.2)'; ctx.fillRect(0, 0, W, H);
    // hazard base
    ctx.save(); ctx.beginPath(); ctx.rect(0, H - 46, W, 46); ctx.clip(); ctx.fillStyle = '#e8b520'; ctx.fillRect(0, H - 46, W, 46); ctx.fillStyle = '#121418';
    for (let k = -60; k < W + 60; k += 68) { ctx.beginPath(); ctx.moveTo(k, H); ctx.lineTo(k + 30, H); ctx.lineTo(k + 76, H - 46); ctx.lineTo(k + 46, H - 46); ctx.closePath(); ctx.fill(); } ctx.restore();
    // measurement ticks
    ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 3;
    for (let i = 0; i <= 12; i++) { const x = (i / 12) * W; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, i % 2 === 0 ? 24 : 12); ctx.stroke(); ctx.beginPath(); ctx.moveTo(x, H - 52); ctx.lineTo(x, H - (i % 2 === 0 ? 76 : 64)); ctx.stroke(); }
    // target
    ctx.strokeStyle = '#e8ff3d'; ctx.lineWidth = 5; ctx.globalAlpha = 0.85;
    ctx.beginPath(); ctx.arc(W / 2, H * 0.45, 52, 0, TAU); ctx.stroke(); ctx.beginPath(); ctx.moveTo(W / 2 - 74, H * 0.45); ctx.lineTo(W / 2 + 74, H * 0.45); ctx.moveTo(W / 2, H * 0.45 - 74); ctx.lineTo(W / 2, H * 0.45 + 74); ctx.stroke(); ctx.globalAlpha = 1;
    ctx.font = '800 92px "Barlow Condensed", sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineWidth = 10; ctx.strokeStyle = 'rgba(10,12,16,0.55)'; ctx.strokeText('IMPACT WALL 01', W / 2, 70); ctx.fillStyle = '#f1efe8'; ctx.fillText('IMPACT WALL 01', W / 2, 70);
    ctx.font = '600 24px "Barlow Condensed", sans-serif'; ctx.fillStyle = 'rgba(241,239,232,0.7)'; ctx.fillText('REINFORCED CONCRETE · 4000 PSI · APEX LABS', W / 2, 116);
    // cracks
    ctx.strokeStyle = 'rgba(20,18,16,0.5)'; ctx.lineWidth = 2;
    for (let k = 0; k < 8; k++) { let x = rand(120, W - 120), y = rand(80, H - 70); ctx.beginPath(); ctx.moveTo(x, y); for (let s = 0; s < 5; s++) { x += rand(-28, 28); y += rand(-20, 20); ctx.lineTo(x, y); } ctx.stroke(); }
  }, { anisotropy: 8 });
  const wallMats = [concrete, concrete, concreteDark, concreteDark, new THREE.MeshStandardMaterial({ map: wallFrontTex, roughness: 0.9 }), concrete];
  const wall = new THREE.Mesh(new THREE.BoxGeometry(wallW, wallH, wallD), wallMats);
  wall.position.set(0, wallH / 2, wallZ); wall.castShadow = true; wall.receiveShadow = true; world.add(wall);
  const wallCap = new THREE.Mesh(new THREE.BoxGeometry(wallW + 0.25, 0.16, wallD + 0.25), concreteDark); wallCap.position.set(0, wallH + 0.06, wallZ); wallCap.castShadow = true; world.add(wallCap);
  for (const s of [-1, 1]) {
    const butt = new THREE.Mesh(new THREE.BoxGeometry(1.1, 2.35, 2.2), concreteDark); butt.position.set(s * 3.9, 1.17, wallZ - 1.6); butt.rotation.x = -0.16; butt.castShadow = true; butt.receiveShadow = true; world.add(butt);
  }
  obstacles.push({ type: 'box', x: 0, z: wallZ, hx: wallW / 2, hz: wallD / 2, kind: 'wall', name: 'IMPACT WALL' });

  // ---- Steel impact poles ----
  const poles = [[8.7, -24], [-8.7, -24], [9.5, 4], [-9.5, 4]];
  for (const [x, z] of poles) {
    const g = new THREE.Group(); g.position.set(x, 0, z);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.52, 0.22, 20), concreteDark); base.position.y = 0.11; base.castShadow = base.receiveShadow = true; g.add(base);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.2, 3.3, 20), steel); shaft.position.y = 1.85; shaft.castShadow = true; g.add(shaft);
    const band1 = new THREE.Mesh(new THREE.CylinderGeometry(0.205, 0.205, 0.7, 20, 1, true), hazard); band1.position.y = 0.68; g.add(band1);
    const band2 = new THREE.Mesh(new THREE.CylinderGeometry(0.202, 0.202, 0.16, 20, 1, true), new THREE.MeshStandardMaterial({ color: 0xf3f1e9, roughness: 0.4 })); band2.position.y = 1.5; g.add(band2);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.23, 0.21, 0.1, 20), steelDark); cap.position.y = 3.52; cap.castShadow = true; g.add(cap);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.85, 0.42), new THREE.MeshStandardMaterial({ map: makeTextTexture('POLE', { width: 256, height: 128, bg: '#e8b520', color: '#121418' }), roughness: 0.6, side: THREE.DoubleSide }));
    sign.position.set(0, 2.75, 0.03); sign.rotation.y = Math.PI; g.add(sign);
    world.add(g);
    obstacles.push({ type: 'pole', x, z, r: 0.21, kind: 'pole', name: 'STEEL POLE' });
  }

  // ---- Side-impact gate barriers ----
  for (const s of [-1, 1]) {
    const gateMat = [concrete, concrete, concreteDark, concreteDark, concrete, concrete];
    const g = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.15, 11.2), gateMat); g.position.set(s * 6.25, 0.575, 29.8); g.castShadow = g.receiveShadow = true; world.add(g);
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.28, 11.2), hazard); strip.position.set(s * 6.25, 1.02, 29.8); world.add(strip);
    obstacles.push({ type: 'box', x: s * 6.25, z: 29.8, hx: 0.35, hz: 5.6, kind: 'concrete', name: 'GATE BARRIER' });
  }

  // ---- Start gantry ----
  {
    const g = new THREE.Group(); g.position.set(0, 0, 46);
    for (const s of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.42, 6.9, 0.42), steelDark); post.position.set(s * 6.9, 3.45, 0); post.castShadow = true; g.add(post);
      const foot = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.25, 1.1), concreteDark); foot.position.set(s * 6.9, 0.125, 0); g.add(foot);
      for (let k = 0; k < 4; k++) { const l = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.42, 0.1), white); l.position.set(s * 6.9, 1.6 + k * 1.25, 0.26); g.add(l); }
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(14.3, 0.95, 0.5), steelDark); beam.position.y = 6.5; beam.castShadow = true; g.add(beam);
    const beam2 = new THREE.Mesh(new THREE.BoxGeometry(14.3, 0.34, 0.48), hazard); beam2.position.y = 5.92; g.add(beam2);
    const bannerTex = canvasTexture(1400, 180, (ctx, W, H) => {
      ctx.fillStyle = '#0c1016'; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#e8ff3d'; ctx.fillRect(0, 0, 24, H);
      ctx.fillStyle = '#e8ff3d'; ctx.fillRect(28, 0, 8, H);
      ctx.font = '800 104px "Barlow Condensed", sans-serif'; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
      ctx.fillStyle = '#f5f2ea'; ctx.fillText('APEX PROVING GROUND', 66, H / 2 + 4);
      ctx.font = '700 34px "Barlow Condensed", sans-serif'; ctx.fillStyle = '#e8ff3d'; ctx.textAlign = 'right'; ctx.fillText('SOFT-BODY CRASH LAB  /  07', W - 38, H / 2 + 4);
    }, { anisotropy: 8 });
    const banner = new THREE.Mesh(new THREE.PlaneGeometry(12.3, 1.55), new THREE.MeshStandardMaterial({ map: bannerTex, roughness: 0.55, metalness: 0.1, emissive: 0x2a2d14, emissiveMap: bannerTex, emissiveIntensity: 0.45 }));
    banner.position.set(0, 7.12, 0.28); g.add(banner);
    const back = new THREE.Mesh(new THREE.PlaneGeometry(12.3, 1.55), new THREE.MeshStandardMaterial({ map: bannerTex, roughness: 0.55, metalness: 0.1 })); back.position.set(0, 7.12, -0.28); back.rotation.y = Math.PI; g.add(back);
    // start lights
    for (let i = 0; i < 5; i++) {
      const lightMesh = new THREE.Mesh(new THREE.CircleGeometry(0.22, 16), new THREE.MeshBasicMaterial({ color: i < 2 ? 0xff4433 : 0x2a2a2a }));
      lightMesh.position.set(-2.4 + i * 1.2, 5.42, 0.3); g.add(lightMesh);
    }
    world.add(g);
  }

  // ---- Cliff deck, access ramp and supports ----
  {
    const deckW = CLIFF.xMax - CLIFF.xMin, deckD = CLIFF.zMax - CLIFF.zMin, cx = (CLIFF.xMin + CLIFF.xMax) / 2, cz = (CLIFF.zMin + CLIFF.zMax) / 2;
    const deck = new THREE.Mesh(new THREE.BoxGeometry(deckW, CLIFF.h, deckD), concrete); deck.position.set(cx, CLIFF.h / 2, cz); deck.castShadow = true; deck.receiveShadow = true; world.add(deck);
    const deckTopTex = canvasTexture(1024, 1024, (ctx, W, H) => {
      ctx.fillStyle = '#23272d'; ctx.fillRect(0, 0, W, H);
      for (let i = 0; i < 6000; i++) { const v = Math.floor(rand(30, 75)); ctx.fillStyle = `rgba(${v},${v + 2},${v + 5},${rand(0.06, 0.2)})`; ctx.fillRect(rand(W), rand(H), rand(1, 4), rand(1, 4)); }
      // grid
      ctx.strokeStyle = 'rgba(235,235,225,0.22)'; ctx.lineWidth = 4;
      for (let i = 0; i <= 8; i++) { ctx.beginPath(); ctx.moveTo(i * W / 8, 0); ctx.lineTo(i * W / 8, H); ctx.stroke(); ctx.beginPath(); ctx.moveTo(0, i * H / 8); ctx.lineTo(W, i * H / 8); ctx.stroke(); }
      // hazard edges: left/right and cliff end (canvas top = zMin)
      ctx.save(); ctx.strokeStyle = '#e8b520'; ctx.lineWidth = 28; ctx.setLineDash([46, 30]); ctx.strokeRect(20, 20, W - 40, H - 40); ctx.restore();
      ctx.fillStyle = '#e8b520'; ctx.fillRect(0, 12, W, 46); ctx.fillStyle = '#121418'; for (let k = -60; k < W + 60; k += 74) { ctx.beginPath(); ctx.moveTo(k, 58); ctx.lineTo(k + 34, 58); ctx.lineTo(k + 74, 12); ctx.lineTo(k + 40, 12); ctx.closePath(); ctx.fill(); }
      ctx.save(); ctx.translate(W / 2, H / 2); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = '800 108px "Barlow Condensed", sans-serif'; ctx.fillStyle = 'rgba(232,255,61,0.6)'; ctx.fillText('CLIFF DECK', 0, -240); ctx.font = '800 82px "Barlow Condensed", sans-serif'; ctx.fillStyle = 'rgba(255,255,255,0.58)'; ctx.fillText('12 m DROP', 0, 200); ctx.font = '700 48px "Barlow Condensed", sans-serif'; ctx.fillStyle = 'rgba(255,178,46,0.8)'; ctx.fillText('▲  ▲  ▲  EDGE  ▲  ▲  ▲', 0, 500); ctx.restore();
    }, { anisotropy: 8 });
    const top = new THREE.Mesh(new THREE.PlaneGeometry(deckW - 0.08, deckD - 0.08), new THREE.MeshStandardMaterial({ map: deckTopTex, roughness: 0.8, metalness: 0.1, envMapIntensity: 0.5 }));
    top.rotation.x = -Math.PI / 2; top.position.set(cx, CLIFF.h + 0.012, cz); top.receiveShadow = true; world.add(top);

    // Access ramp wedge
    const R = CLIFF_RAMP, run = R.zBase - R.zTop;
    const rampGeo = new THREE.BufferGeometry();
    const x0 = R.xMin, x1 = R.xMax, zb = R.zBase, zt = R.zTop, h = R.h;
    const verts = new Float32Array([
      x0, 0, zb, x1, 0, zb, x1, h, zt, x0, h, zt,        // top
      x0, 0, zb, x0, 0, zt, x0, h, zt,                   // left side
      x1, 0, zb, x1, h, zt, x1, 0, zt,                   // right side
    ]);
    const uvs = new Float32Array([0, 0, 1, 0, 1, 1, 0, 1, 0, 0, 0, 0.2, 0, 1, 0, 0, 0, 0.2, 0, 1]);
    rampGeo.setAttribute('position', new THREE.BufferAttribute(verts, 3)); rampGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    rampGeo.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 7, 8, 9]); rampGeo.computeVertexNormals();
    const ramp = new THREE.Mesh(rampGeo, new THREE.MeshStandardMaterial({ map: concreteTex, roughness: 0.9, color: 0x8d8b86, side: THREE.DoubleSide })); ramp.castShadow = true; ramp.receiveShadow = true; world.add(ramp);
    // ramp lane surface paint (slightly above ramp)
    const rampPaintTex = canvasTexture(256, 1024, (ctx, W, H) => {
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = 'rgba(20,23,28,0.4)'; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#e8b520';
      for (let y = 0; y < H; y += 90) { ctx.beginPath(); ctx.moveTo(W / 2 - 14, y + 70); ctx.lineTo(W / 2, y + 20); ctx.lineTo(W / 2 + 14, y + 70); ctx.lineTo(W / 2 + 6, y + 70); ctx.lineTo(W / 2, y + 42); ctx.lineTo(W / 2 - 6, y + 70); ctx.closePath(); ctx.fill(); }
      ctx.strokeStyle = '#e8b520'; ctx.lineWidth = 16; ctx.strokeRect(8, 0, W - 16, H);
      ctx.save(); ctx.translate(W / 2, H * 0.2); ctx.rotate(-Math.PI / 2); ctx.font = '800 86px "Barlow Condensed", sans-serif'; ctx.fillStyle = '#f2efe4'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('CLIFF RAMP', 0, 0); ctx.restore();
    });
    const rampTop = new THREE.Mesh(new THREE.PlaneGeometry(R.xMax - R.xMin - 0.3, Math.hypot(run, h) - 0.1), new THREE.MeshStandardMaterial({ map: rampPaintTex, transparent: true, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    const slopeLen = Math.hypot(run, h), angle = Math.atan2(h, run);
    rampTop.position.set((x0 + x1) / 2, h / 2 + 0.012, (zb + zt) / 2); rampTop.rotation.x = -Math.PI / 2 + angle; rampTop.receiveShadow = true; world.add(rampTop);
    // Steel support columns under deck
    for (const sx of [CLIFF.xMin + 2, CLIFF.xMax - 2]) for (const sz of [CLIFF.zMin + 2, cz, CLIFF.zMax - 2]) {
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.55, CLIFF.h, 0.55), steelDark); col.position.set(sx, CLIFF.h / 2, sz); col.castShadow = true; world.add(col);
    }
    for (const sz of [CLIFF.zMin + 2, CLIFF.zMax - 2]) {
      const brace = new THREE.Mesh(new THREE.BoxGeometry(deckW - 3, 0.22, 0.22), steelDark); brace.position.set(cx, CLIFF.h * 0.48, sz); brace.rotation.z = 0.62; world.add(brace);
    }
    // Cliff sign post near the ramp entrance
    const signTex = canvasTexture(512, 256, (ctx, W, H) => {
      ctx.fillStyle = '#14181e'; ctx.fillRect(0, 0, W, H); ctx.strokeStyle = '#ffb22e'; ctx.lineWidth = 10; ctx.strokeRect(8, 8, W - 16, H - 16);
      ctx.textAlign = 'center'; ctx.fillStyle = '#ffb22e'; ctx.font = '800 80px "Barlow Condensed", sans-serif'; ctx.fillText('CLIFF DROP', W / 2, 100);
      ctx.fillStyle = '#f3f0e8'; ctx.font = '700 52px "Barlow Condensed", sans-serif'; ctx.fillText('12 METRES  ▲  KEEP SPEED', W / 2, 172);
      ctx.fillStyle = '#e8ff3d'; ctx.font = '600 26px "Barlow Condensed", sans-serif'; ctx.fillText('ROLLOVER TEST AREA · PROCEED ONTO PLATFORM', W / 2, 222);
    });
    const sg = new THREE.Group(); sg.position.set(-37.6, 0, 62); sg.rotation.y = 0.12;
    for (const s of [-1, 1]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.12, 4.4, 0.12), steelDark); p.position.set(s * 2.6, 2.2, 0); sg.add(p); }
    const board = new THREE.Mesh(new THREE.PlaneGeometry(5.7, 2.85), new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.6, emissive: 0x1a1408, emissiveMap: signTex, emissiveIntensity: 0.5 })); board.position.set(0, 3.9, 0.07); sg.add(board);
    world.add(sg);

    // obstacle for far ramp/deck sides? step-up blocking handles sides; keep landing pad clear.
  }

  // ---- Launch ramp ----
  {
    const R = JUMP_RAMP, run = R.zBase - R.zTop;
    const g = new THREE.BufferGeometry();
    const { xMin: x0, xMax: x1, zBase: zb, zTop: zt, h } = R;
    const v = new Float32Array([x0, 0, zb, x1, 0, zb, x1, h, zt, x0, h, zt, x0, 0, zb, x0, 0, zt, x0, h, zt, x1, 0, zb, x1, h, zt, x1, 0, zt]);
    g.setAttribute('position', new THREE.BufferAttribute(v, 3)); g.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 7, 8, 9]); g.computeVertexNormals();
    const tex = canvasTexture(256, 512, (ctx, W, H) => {
      ctx.fillStyle = '#2a3038'; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#e8b520'; ctx.fillRect(0, 0, 20, H); ctx.fillRect(W - 20, 0, 20, H);
      ctx.fillStyle = '#e8ff3d'; for (let y = 40; y < H; y += 90) { ctx.beginPath(); ctx.moveTo(W / 2, y); ctx.lineTo(W / 2 + 46, y + 58); ctx.lineTo(W / 2 + 16, y + 58); ctx.lineTo(W / 2 + 16, y + 86); ctx.lineTo(W / 2 - 16, y + 86); ctx.lineTo(W / 2 - 16, y + 58); ctx.lineTo(W / 2 - 46, y + 58); ctx.closePath(); ctx.fill(); }
      ctx.save(); ctx.translate(W / 2, H - 36); ctx.font = '800 40px "Barlow Condensed", sans-serif'; ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.fillText('LAUNCH', 0, 0); ctx.restore();
    }, { anisotropy: 8 });
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7, metalness: 0.3 }));
    m.castShadow = true; m.receiveShadow = true; world.add(m);
    // hazard side skirts
    for (const x of [x0 - 0.03, x1 + 0.03]) { const side = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.2, run), hazard); side.position.set(x, h * 0.5, (zb + zt) / 2); side.rotation.x = -Math.atan2(h, run); world.add(side); }
  }

  // ---- Suspension test bumps (visual half cylinders) ----
  {
    const bumpTex = hazardTexture([12, 1]);
    const bumpMat = new THREE.MeshStandardMaterial({ map: bumpTex, roughness: 0.75, metalness: 0.15 });
    for (const z of BUMPS.z) {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(BUMPS.r, BUMPS.r, BUMPS.xMax - BUMPS.xMin, 20, 1, false), bumpMat);
      m.rotation.z = Math.PI / 2; m.position.set((BUMPS.xMin + BUMPS.xMax) / 2, -0.02, z); m.castShadow = true; m.receiveShadow = true; world.add(m);
    }
  }

  // ---- Lab building & control tower ----
  {
    const facadeTex = canvasTexture(1024, 512, (ctx, W, H) => {
      ctx.fillStyle = '#2a313a'; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#3c4550'; ctx.fillRect(0, 0, W, 92);
      ctx.fillStyle = '#e8ff3d'; ctx.fillRect(0, 88, W, 10);
      ctx.font = '800 62px "Barlow Condensed", sans-serif'; ctx.fillStyle = '#f4f1e9'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText('APEX CRASH LAB', 36, 46);
      ctx.font = '700 32px "Barlow Condensed", sans-serif'; ctx.fillStyle = '#e8ff3d'; ctx.textAlign = 'right'; ctx.fillText('SOFT-BODY RESEARCH FACILITY 07', W - 36, 48);
      // windows
      for (let i = 0; i < 6; i++) {
        const x = 26 + i * 112, y = 128, w = 88, h = 108;
        const gl = ctx.createLinearGradient(x, y, x + w, y + h); gl.addColorStop(0, '#7ed0e8'); gl.addColorStop(0.55, '#2e5a72'); gl.addColorStop(1, '#172936');
        ctx.fillStyle = gl; ctx.fillRect(x, y, w, h); ctx.strokeStyle = '#10151c'; ctx.lineWidth = 7; ctx.strokeRect(x, y, w, h);
        ctx.fillStyle = 'rgba(255,255,255,0.22)'; ctx.fillRect(x + 8, y + 8, 10, h - 16);
      }
      // roll-up bays
      for (let i = 0; i < 3; i++) {
        const x = 40 + i * 330, y = 286, w = 268, h = 190;
        ctx.fillStyle = '#171c23'; ctx.fillRect(x, y, w, h);
        ctx.strokeStyle = '#59636f'; ctx.lineWidth = 3; for (let yy = y + 12; yy < y + h; yy += 16) { ctx.beginPath(); ctx.moveTo(x + 5, yy); ctx.lineTo(x + w - 5, yy); ctx.stroke(); }
        ctx.strokeStyle = '#e8b520'; ctx.lineWidth = 7; ctx.strokeRect(x, y, w, h);
        ctx.fillStyle = '#ffb22e'; ctx.font = '800 44px "Barlow Condensed", sans-serif'; ctx.textAlign = 'center'; ctx.fillText(['BAY 01', 'BAY 02', 'BAY 03'][i], x + w / 2, y + 58);
      }
      ctx.fillStyle = 'rgba(0,0,0,0.22)'; for (let i = 0; i < 24; i++) ctx.fillRect(rand(W), rand(H), rand(8, 50), rand(4, 16));
    }, { anisotropy: 8 });
    const b = new THREE.Group(); b.position.set(48, 0, -85.5);
    const bodyBox = new THREE.Mesh(new THREE.BoxGeometry(31, 9.5, 15), new THREE.MeshStandardMaterial({ color: 0x3a424d, roughness: 0.75, metalness: 0.25 })); bodyBox.position.y = 4.75; bodyBox.castShadow = bodyBox.receiveShadow = true; b.add(bodyBox);
    const fac = new THREE.Mesh(new THREE.PlaneGeometry(31, 9.5), new THREE.MeshStandardMaterial({ map: facadeTex, roughness: 0.65, metalness: 0.15, emissive: 0x151a20, emissiveMap: facadeTex, emissiveIntensity: 0.35 })); fac.position.set(0, 4.75, 7.51); b.add(fac);
    const roofLip = new THREE.Mesh(new THREE.BoxGeometry(31.7, 0.35, 15.7), steelDark); roofLip.position.y = 9.6; b.add(roofLip);
    for (const [x, z] of [[-8, -2], [6, -1], [11, 2]]) { const ac = new THREE.Mesh(new THREE.BoxGeometry(3, 1.1, 3.4), steel); ac.position.set(x, 10.3, z); ac.castShadow = true; b.add(ac); }
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.15, 7, 8), steel); mast.position.set(11, 13.7, -4); b.add(mast);
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 8), new THREE.MeshBasicMaterial({ color: 0xff4433 })); beacon.position.set(11, 17.2, -4); b.add(beacon);
    world.add(b);
    obstacles.push({ type: 'box', x: 48, z: -85.5, hx: 15.5, hz: 7.5, kind: 'wall', name: 'CRASH LAB' });

    // Control tower left-back
    const tw = new THREE.Group(); tw.position.set(-37, 0, -82);
    const shaft = new THREE.Mesh(new THREE.BoxGeometry(6.6, 15, 6.6), concrete); shaft.position.y = 7.5; shaft.castShadow = true; shaft.receiveShadow = true; tw.add(shaft);
    const cab = new THREE.Mesh(new THREE.BoxGeometry(10.2, 4.2, 10.2), steelDark); cab.position.y = 17; cab.castShadow = true; tw.add(cab);
    for (let k = 0; k < 4; k++) {
      const glass = new THREE.Mesh(new THREE.PlaneGeometry(8.4, 2.5), new THREE.MeshPhysicalMaterial({ color: 0x7fc6dd, roughness: 0.08, metalness: 0.2, transparent: true, opacity: 0.72, emissive: 0x173d52, emissiveIntensity: 0.6 }));
      const a = k * Math.PI / 2; glass.position.set(Math.sin(a) * 5.11, 17.1, Math.cos(a) * 5.11); glass.rotation.y = a; tw.add(glass);
    }
    const roof = new THREE.Mesh(new THREE.BoxGeometry(11, 0.4, 11), concreteDark); roof.position.y = 19.3; tw.add(roof);
    const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.12, 8, 8), steel); ant.position.y = 23.4; tw.add(ant);
    const signTex2 = makeTextTexture('CONTROL 07', { width: 512, height: 128, bg: '#0e1218', color: '#e8ff3d', stroke: null });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(5.4, 1.35), new THREE.MeshBasicMaterial({ map: signTex2 })); sign.position.set(0, 13.4, 3.34); tw.add(sign);
    world.add(tw);
    obstacles.push({ type: 'box', x: -37, z: -82, hx: 3.4, hz: 3.4, kind: 'wall', name: 'CONTROL TOWER' });
  }

  // ---- Floodlight masts ----
  for (const [x, z] of [[-58, 100], [58, 100], [34, -62], [-22, -62]]) {
    const g = new THREE.Group(); g.position.set(x, 0, z);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.28, 15, 10), steelDark); mast.position.y = 7.5; mast.castShadow = true; g.add(mast);
    const bar = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.26, 0.32), steelDark); bar.position.y = 15; g.add(bar);
    for (let i = 0; i < 3; i++) {
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.58, 0.35), new THREE.MeshStandardMaterial({ color: 0xf5f0dc, emissive: 0xfff4d6, emissiveIntensity: 0.55, roughness: 0.4 })); lamp.position.set(-1.3 + i * 1.3, 15.45, 0.2); lamp.rotation.x = 0.32; g.add(lamp);
    }
    g.rotation.y = Math.atan2(-x, 40 - z);
    world.add(g);
  }

  // ---- Trackside props: tire stacks + cones ----
  {
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x121315, roughness: 0.92 });
    const stackGeo = new THREE.TorusGeometry(0.42, 0.19, 10, 20); stackGeo.rotateX(Math.PI / 2);
    for (const [x, z] of [[-10.8, -29], [10.8, -29], [-11.4, -33], [11.3, -33], [12.2, 6.4], [-12.2, 6.4]]) {
      for (let k = 0; k < 4; k++) { const t = new THREE.Mesh(stackGeo, tireMat); t.position.set(x + Math.sin(k * 2.4) * 0.05, 0.04 + k * 0.38, z + Math.cos(k * 1.8) * 0.05); t.castShadow = true; world.add(t); }
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.47, 0.47, 0.14, 18, 1, true), white); band.position.set(x, 0.8, z); world.add(band);
    }
    // cones along jump lane
    const conePos = []; for (const s of [-1, 1]) for (let z = 43; z >= -12; z -= 5) conePos.push([20.5 + s * 4.8, z]);
    const coneGeo = new THREE.ConeGeometry(0.2, 0.56, 12); const bandGeo = new THREE.CylinderGeometry(0.115, 0.145, 0.1, 12, 1, true); const baseGeo = new THREE.BoxGeometry(0.42, 0.05, 0.42);
    const orangeMat = new THREE.MeshStandardMaterial({ color: 0xff6a1f, roughness: 0.6 });
    const cones = new THREE.InstancedMesh(coneGeo, orangeMat, conePos.length); const bands = new THREE.InstancedMesh(bandGeo, white, conePos.length); const bases = new THREE.InstancedMesh(baseGeo, tireMat, conePos.length);
    conePos.forEach(([x, z], i) => { dummy.position.set(x, 0.33, z); dummy.rotation.set(0, 0, 0); dummy.updateMatrix(); cones.setMatrixAt(i, dummy.matrix); dummy.position.set(x, 0.33, z); dummy.updateMatrix(); bands.setMatrixAt(i, dummy.matrix); dummy.position.set(x, 0.025, z); dummy.updateMatrix(); bases.setMatrixAt(i, dummy.matrix); });
    cones.castShadow = true; world.add(cones, bands, bases);
  }

  // ---- Distant mountains ----
  {
    const mMat = [0x8d7f70, 0x7b736a, 0x9b8b78, 0x6d6f73].map(c => new THREE.MeshStandardMaterial({ color: c, roughness: 1, metalness: 0, flatShading: true }));
    let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * TAU + rnd() * 0.16, r = 360 + rnd() * 150, h = 42 + rnd() * 88, w = 90 + rnd() * 110;
      const m = new THREE.Mesh(new THREE.ConeGeometry(w, h, 6 + Math.floor(rnd() * 3), 2), mMat[i % mMat.length]);
      m.position.set(Math.sin(a) * r, h * 0.42 - 2, Math.cos(a) * r + 10); m.rotation.y = rnd() * TAU; m.scale.z = 0.55 + rnd() * 0.5; world.add(m);
    }
  }

  // ---- small start paddock props (outside main view) ----
  {
    const roof = new THREE.Mesh(new THREE.BoxGeometry(10, 0.25, 6), hazard); roof.position.set(-38, 3.4, 94); roof.rotation.z = 0.06; world.add(roof);
    for (const [dx, dz] of [[-4.5, -2.6], [4.5, -2.6], [-4.5, 2.6], [4.5, 2.6]]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.12, 3.4, 0.12), steelDark); p.position.set(-38 + dx, 1.7, 94 + dz); world.add(p); }
    const bench = new THREE.Mesh(new THREE.BoxGeometry(5, 0.22, 0.55), concrete); bench.position.set(-38, 0.6, 95.5); world.add(bench);
  }

  // sun follows focus
  const update = (dt, camera, focus) => {
    skyMat.uniforms.uTime.value += dt;
    sky.position.copy(camera.position);
    if (focus) {
      sun.target.position.set(focus.x, 0, focus.z);
      sun.position.copy(sun.target.position).addScaledVector(SUN_DIR, 70);
      sun.target.updateMatrixWorld();
    }
  };
  return { world, obstacles, heightAt, update, sun, env, sunDir: SUN_DIR, skyMat, pad, barriers };
}
