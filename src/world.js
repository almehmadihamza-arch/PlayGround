import * as THREE from 'three';

/* ============================================================================
   CRASH LAB — proving ground world
   The facility is completely free of AI traffic. Everything is static, merged
   or instanced so the simulation stays light on mobile GPUs.
   ========================================================================== */

export const PAD = { minX: -60, maxX: 44, minZ: -134, maxZ: 68 };
export const SUN_DIR = new THREE.Vector3(-0.46, 0.7, 0.43).normalize();

export const CLIFF = { minX: -52, maxX: -40, rampStart: 50, topStart: -36, edge: -72, height: 16 };
export const JUMPS = [
  { id: 'A', minX: 20.8, maxX: 27.2, zStart: 28, len: 9, height: 2.2 },
  { id: 'B', minX: -27.6, maxX: -20.6, zStart: 10, len: 9, height: 3.2 },
];
export const BUMPS = {
  minX: 31.5,
  maxX: 38.5,
  zs: [43, 46.2, 49.4, 52.6, 55.8, 59, 62.2],
  halfSpan: 0.52,
  height: 0.15,
};

const P = PAD;
const PALETTE = {
  concrete: 0xa7a39a,
  concreteDark: 0x777871,
  steel: 0x4a5158,
  steelDark: 0x2c3238,
  hazard: 0xf5b329,
  white: 0xf2f4f2,
  red: 0xd84335,
};

/* -------------------------------------------------------------------------- */
/* Canvas helpers                                                             */
/* -------------------------------------------------------------------------- */

function canvasTexture(w, h, draw, { srgb = true, repeat = null, aniso = 8 } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  draw(ctx, w, h);
  const tex = new THREE.CanvasTexture(canvas);
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = aniso;
  if (repeat) {
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeat[0], repeat[1]);
  }
  tex.needsUpdate = true;
  return tex;
}

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function makeConcreteTexture() {
  return canvasTexture(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#a8a49b';
    ctx.fillRect(0, 0, w, h);
    const img = ctx.getImageData(0, 0, w, h);
    const d = img.data;
    let seed = 1337;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < d.length; i += 4) {
      const n = (rnd() - 0.5) * 26;
      d[i] = Math.max(0, Math.min(255, d[i] + n));
      d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n));
      d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n - 2));
    }
    ctx.putImageData(img, 0, 0);
    // Formwork seams and weathering
    ctx.strokeStyle = 'rgba(50,48,44,0.22)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, 128);
    ctx.lineTo(w, 128);
    ctx.moveTo(128, 0);
    ctx.lineTo(128, h);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, 130);
    ctx.lineTo(w, 130);
    ctx.stroke();
    for (let i = 0; i < 10; i++) {
      const x = rnd() * w;
      const y = rnd() * h;
      const len = 15 + rnd() * 55;
      const g = ctx.createLinearGradient(0, y, 0, y + len);
      g.addColorStop(0, 'rgba(44,42,38,0.18)');
      g.addColorStop(1, 'rgba(44,42,38,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x, y, 2 + rnd() * 4, len);
    }
    // Tie holes
    ctx.fillStyle = 'rgba(40,38,35,0.3)';
    for (let y = 32; y < h; y += 64) {
      for (let x = 32; x < w; x += 64) {
        ctx.beginPath();
        ctx.arc(x, y, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }, { repeat: [1, 1], aniso: 8 });
}

function makeHazardTexture(stripeA = '#f4b62a', stripeB = '#171a1d', diagonal = true) {
  return canvasTexture(256, 64, (ctx, w, h) => {
    ctx.fillStyle = stripeA;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = stripeB;
    if (diagonal) {
      for (let x = -h; x < w + h; x += 48) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x + 24, 0);
        ctx.lineTo(x + 24 - h, h);
        ctx.lineTo(x - h, h);
        ctx.closePath();
        ctx.fill();
      }
    } else {
      for (let x = 0; x < w; x += 40) ctx.fillRect(x, 0, 20, h);
    }
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, 'rgba(255,255,255,0.16)');
    grad.addColorStop(0.5, 'rgba(0,0,0,0)');
    grad.addColorStop(1, 'rgba(0,0,0,0.34)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  }, { repeat: [1, 1], aniso: 8 });
}

function makeGridTexture(aniso = 8) {
  const W = PAD.maxX - PAD.minX;
  const D = PAD.maxZ - PAD.minZ;
  const S = 2048;
  const px = (x) => ((x - PAD.minX) / W) * S;
  const py = (z) => ((z - PAD.minZ) / D) * S;
  const mx = S / W;
  const mz = S / D;

  return canvasTexture(S, S, (ctx) => {
    ctx.fillStyle = '#262c33';
    ctx.fillRect(0, 0, S, S);

    // Subtle 8 m checker of asphalt tones for a crisp, legible grid
    for (let gx = -60; gx < 44; gx += 8) {
      for (let gz = -136; gz < 72; gz += 8) {
        if (((gx + 60) / 8 + (gz + 136) / 8) % 2 === 0) {
          ctx.fillStyle = 'rgba(255,255,255,0.024)';
          ctx.fillRect(px(gx), py(gz), 8 * mx, 8 * mz);
        }
      }
    }

    // Asphalt grain
    let seed = 4242;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 15000; i++) {
      const v = rnd();
      ctx.fillStyle = v > 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.11)';
      const s = 1 + rnd() * 2.5;
      ctx.fillRect(rnd() * S, rnd() * S, s, s * (0.5 + rnd()));
    }

    // Broad oil / rubber stains that break up the flatness
    for (let i = 0; i < 18; i++) {
      const x = rnd() * S;
      const y = rnd() * S;
      const r = 40 + rnd() * 130;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'rgba(10,12,15,0.14)');
      g.addColorStop(1, 'rgba(10,12,15,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }

    // High-contrast metric grid — 4 m minor, 8 m major
    for (let x = -60; x <= 44; x += 4) {
      const major = x % 8 === 0;
      ctx.strokeStyle = major ? 'rgba(205,225,240,0.32)' : 'rgba(190,212,230,0.13)';
      ctx.lineWidth = major ? 2.6 : 1.2;
      ctx.beginPath();
      ctx.moveTo(px(x), 0);
      ctx.lineTo(px(x), S);
      ctx.stroke();
    }
    for (let z = -132; z <= 68; z += 4) {
      const major = z % 8 === 0;
      ctx.strokeStyle = major ? 'rgba(205,225,240,0.32)' : 'rgba(190,212,230,0.13)';
      ctx.lineWidth = major ? 2.6 : 1.2;
      ctx.beginPath();
      ctx.moveTo(0, py(z));
      ctx.lineTo(S, py(z));
      ctx.stroke();
    }

    // Main lane edge lines
    ctx.strokeStyle = 'rgba(242,247,250,0.86)';
    ctx.lineWidth = 0.14 * mx;
    for (const x of [-7.2, 7.2]) {
      ctx.beginPath();
      ctx.moveTo(px(x), py(-112));
      ctx.lineTo(px(x), py(20));
      ctx.stroke();
    }
    // Center dashed line
    ctx.strokeStyle = 'rgba(250,250,245,0.82)';
    ctx.lineWidth = 0.15 * mx;
    for (let z = 18; z > -112; z -= 6) {
      ctx.beginPath();
      ctx.moveTo(px(0), py(z));
      ctx.lineTo(px(0), py(z - 3));
      ctx.stroke();
    }

    // Start line checkers at z=16
    const sq = 0.55;
    for (let r = 0; r < 2; r++) {
      for (let c = 0; c < 26; c++) {
        const x = -7.15 + c * sq;
        const z = 16.6 - r * sq;
        ctx.fillStyle = (r + c) % 2 === 0 ? 'rgba(247,249,250,0.94)' : 'rgba(16,20,24,0.9)';
        ctx.fillRect(px(x), py(z - sq), sq * mx, sq * mz);
      }
    }

    // Accelerate arrows launch lane
    ctx.fillStyle = 'rgba(255,178,62,0.7)';
    for (let i = 0; i < 2; i++) {
      const z = 12 - i * 5;
      const ax = 0;
      ctx.beginPath();
      ctx.moveTo(px(ax), py(z - 2.4));
      ctx.lineTo(px(ax + 1.2), py(z));
      ctx.lineTo(px(ax + 0.45), py(z));
      ctx.lineTo(px(ax + 0.45), py(z + 0.7));
      ctx.lineTo(px(ax - 0.45), py(z + 0.7));
      ctx.lineTo(px(ax - 0.45), py(z));
      ctx.lineTo(px(ax - 1.2), py(z));
      ctx.closePath();
      ctx.fill();
    }

    // Impact lane braking bars
    for (let i = 0; i < 5; i++) {
      const z = -100 - i * 2.3;
      ctx.fillStyle = i % 2 ? 'rgba(245,179,41,0.86)' : 'rgba(255,255,255,0.86)';
      ctx.fillRect(px(-7), py(z), 14 * mx, 0.7 * mz);
    }

    // Paddock / service bay markings right side
    ctx.strokeStyle = 'rgba(255,255,255,0.44)';
    ctx.lineWidth = 2.2;
    ctx.strokeRect(px(14.5), py(20), 10 * mx, 12 * mz);
    ctx.strokeRect(px(14.5), py(36), 10 * mx, 12 * mz);
    ctx.fillStyle = 'rgba(245,179,41,0.76)';
    for (let i = 0; i < 6; i++) ctx.fillRect(px(14.5) + i * (10 * mx / 6), py(68), (10 * mx / 6) * 0.5, 0.38 * mz);

    // Pad border
    ctx.strokeStyle = 'rgba(246,196,83,0.9)';
    ctx.lineWidth = 0.22 * mx;
    ctx.strokeRect(px(-59.7), py(-133.6), (W - 0.6) * mx, (D - 0.8) * mz);

    // Outer safety line around crash wall arena
    ctx.strokeStyle = 'rgba(245,179,41,0.56)';
    ctx.lineWidth = 0.14 * mx;
    ctx.setLineDash([2.4 * mx, 1.2 * mx]);
    ctx.strokeRect(px(-25), py(-117), 50 * mx, 32 * mz);
    ctx.setLineDash([]);
  }, { aniso });
}

function makeTextPanel({ width = 512, height = 128, bg = '#141a21', fg = '#f4f7fa', accent = '#ffb23e', title = '', sub = '', hazard = false, border = true } = {}) {
  return canvasTexture(width, height, (ctx, w, h) => {
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, bg);
    grad.addColorStop(1, '#080c11');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    if (border) {
      ctx.strokeStyle = 'rgba(255,255,255,0.24)';
      ctx.lineWidth = Math.max(2, h * 0.022);
      ctx.strokeRect(4, 4, w - 8, h - 8);
    }
    if (hazard) {
      const hh = h * 0.2;
      for (let x = -hh; x < w + hh; x += hh * 1.7) {
        ctx.fillStyle = accent;
        ctx.beginPath();
        ctx.moveTo(x, h - hh);
        ctx.lineTo(x + hh * 0.85, h - hh);
        ctx.lineTo(x + hh * 0.85 + hh, h);
        ctx.lineTo(x + hh, h);
        ctx.closePath();
        ctx.fill();
      }
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = fg;
    const titleSize = sub ? h * 0.4 : h * 0.48;
    ctx.font = `900 ${titleSize}px "Arial Narrow", "Arial", sans-serif`;
    ctx.fillText(title, w / 2, sub ? h * 0.4 : h * 0.5);
    if (sub) {
      ctx.fillStyle = accent;
      ctx.font = `700 ${h * 0.16}px "Arial", sans-serif`;
      ctx.fillText(sub, w / 2, h * 0.7);
    }
    // small corner accent
    ctx.fillStyle = accent;
    ctx.fillRect(h * 0.12, h * 0.2, Math.max(3, h * 0.03), h * 0.6);
  }, { aniso: 8 });
}

function makeWallFaceTexture() {
  return canvasTexture(2048, 256, (ctx, w, h) => {
    // concrete base
    ctx.fillStyle = '#aca79d';
    ctx.fillRect(0, 0, w, h);
    let seed = 8123;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 16000; i++) {
      const g = 130 + Math.floor(rnd() * 85);
      ctx.fillStyle = `rgba(${g},${g - 3},${g - 9},${0.05 + rnd() * 0.12})`;
      ctx.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 4, 1 + rnd() * 3);
    }
    for (let i = 0; i < 14; i++) {
      const x = rnd() * w;
      const g = ctx.createLinearGradient(0, 0, 0, h * 0.8);
      g.addColorStop(0, 'rgba(50,50,46,0.24)');
      g.addColorStop(1, 'rgba(50,50,46,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x, 0, 4 + rnd() * 12, h * (0.3 + rnd() * 0.5));
    }
    // formwork joints
    ctx.strokeStyle = 'rgba(48,46,42,0.32)';
    ctx.lineWidth = 3;
    for (let x = 0; x <= w; x += w / 6) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    // hazard strip along base
    const stripH = 34;
    for (let x = -stripH; x < w + stripH; x += 86) {
      ctx.fillStyle = '#f2b526';
      ctx.beginPath();
      ctx.moveTo(x, h - stripH);
      ctx.lineTo(x + 40, h - stripH);
      ctx.lineTo(x + 40 + stripH, h);
      ctx.lineTo(x + stripH, h);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#171a1c';
      ctx.beginPath();
      ctx.moveTo(x + 40, h - stripH);
      ctx.lineTo(x + 80, h - stripH);
      ctx.lineTo(x + 80 + stripH, h);
      ctx.lineTo(x + 40 + stripH, h);
      ctx.closePath();
      ctx.fill();
    }
    // Stenciled header panel
    ctx.fillStyle = 'rgba(16,22,29,0.92)';
    roundRect(ctx, 510, 44, 1028, 142, 8);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.3)';
    ctx.lineWidth = 3;
    roundRect(ctx, 510, 44, 1028, 142, 8);
    ctx.stroke();
    ctx.fillStyle = '#ffb23e';
    ctx.fillRect(528, 62, 8, 106);
    ctx.fillStyle = '#f6f8fa';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 94px "Arial Narrow", "Arial", sans-serif';
    ctx.fillText('IMPACT ZONE', 1032, 106);
    ctx.fillStyle = '#ffb23e';
    ctx.font = '700 22px "Arial", sans-serif';
    ctx.fillText('REINFORCED CONCRETE · BARRIER TEST BAY 01', 1032, 164);
    // edge warning chevrons
    ctx.fillStyle = '#f2b526';
    for (const sx of [70, w - 170]) {
      ctx.save();
      ctx.translate(sx, 122);
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.moveTo(i * 38, -56);
        ctx.lineTo(i * 38 + 22, -56);
        ctx.lineTo(i * 38 + 44, 0);
        ctx.lineTo(i * 38 + 22, 56);
        ctx.lineTo(i * 38, 56);
        ctx.lineTo(i * 38 + 22, 0);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }
  }, { aniso: 8 });
}

function makeBumpTexture() {
  return canvasTexture(256, 64, (ctx, w, h) => {
    ctx.fillStyle = '#f2b01f';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#171a1d';
    for (let x = -h; x < w + h; x += 64) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + 32, 0);
      ctx.lineTo(x + 32 - h, h);
      ctx.lineTo(x - h, h);
      ctx.closePath();
      ctx.fill();
    }
  }, { repeat: [3, 1] });
}

function makeRampTopTexture(accent = '#f2b01f') {
  return canvasTexture(512, 1024, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, w, 0);
    g.addColorStop(0, '#2e353d');
    g.addColorStop(0.5, '#3d464f');
    g.addColorStop(1, '#2e353d');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    // plate seams
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = 4;
    for (let y = 0; y <= h; y += 128) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
    // bright edge rails
    ctx.fillStyle = accent;
    ctx.fillRect(0, 0, 26, h);
    ctx.fillRect(w - 26, 0, 26, h);
    ctx.fillStyle = '#f4f6f2';
    ctx.fillRect(38, 0, 8, h);
    ctx.fillRect(w - 46, 0, 8, h);
    // Chevrons pointing up (driving direction)
    ctx.strokeStyle = 'rgba(255,186,60,0.82)';
    ctx.lineWidth = 30;
    ctx.lineCap = 'butt';
    for (let i = 0; i < 4; i++) {
      const y = 180 + i * 200;
      ctx.beginPath();
      ctx.moveTo(110, y + 84);
      ctx.lineTo(w / 2, y);
      ctx.lineTo(w - 110, y + 84);
      ctx.stroke();
    }
    // hazard start strip
    for (let x = -40; x < w + 40; x += 72) {
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.moveTo(x, h - 74);
      ctx.lineTo(x + 36, h - 74);
      ctx.lineTo(x + 36 + 74, h);
      ctx.lineTo(x + 74, h);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#171a1c';
      ctx.beginPath();
      ctx.moveTo(x + 36, h - 74);
      ctx.lineTo(x + 72, h - 74);
      ctx.lineTo(x + 72 + 74, h);
      ctx.lineTo(x + 36 + 74, h);
      ctx.closePath();
      ctx.fill();
    }
  }, { aniso: 8 });
}

/* -------------------------------------------------------------------------- */
/* Sky                                                                        */
/* -------------------------------------------------------------------------- */

function makeSkyMaterial(sunDir) {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uSunDir: { value: sunDir.clone() },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vDir = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      varying vec3 vDir;
      uniform vec3 uSunDir;
      uniform float uTime;

      float hash(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
                   mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
      }
      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p = rot * p * 2.07 + 11.3;
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 d = normalize(vDir);
        float h = clamp(d.y, 0.0, 1.0);

        vec3 horizon = vec3(0.74, 0.83, 0.90);
        vec3 mid = vec3(0.23, 0.49, 0.78);
        vec3 zenith = vec3(0.055, 0.22, 0.50);
        vec3 col = mix(horizon, mid, smoothstep(0.0, 0.24, h));
        col = mix(col, zenith, smoothstep(0.2, 0.9, h));

        // warm sun halo + hot disc
        float sd = max(dot(d, normalize(uSunDir)), 0.0);
        col += vec3(1.0, 0.74, 0.44) * pow(sd, 7.0) * 0.24;
        col += vec3(1.0, 0.88, 0.68) * pow(sd, 80.0) * 0.55;
        col += vec3(1.0, 0.96, 0.86) * smoothstep(0.9993, 0.99975, sd) * 5.5;

        // layered cirrus / cumulus projected onto the dome
        if (d.y > 0.015) {
          vec2 cuv = d.xz / (d.y + 0.16) * 0.85;
          float drift = uTime * 0.003;
          float base = fbm(cuv * 1.35 + vec2(drift, 0.34));
          float detail = fbm(cuv * 3.7 + vec2(3.1 - drift * 0.6, 1.7));
          float cloud = smoothstep(0.50, 0.74, base * 0.74 + detail * 0.36);
          cloud *= smoothstep(0.015, 0.18, d.y);
          float body = smoothstep(0.52, 0.86, detail);
          vec3 cShade = vec3(0.61, 0.70, 0.81);
          vec3 cLit = vec3(1.0, 0.975, 0.94);
          vec3 cCol = mix(cShade, cLit, 0.45 + body * 0.55);
          cCol += vec3(1.0, 0.72, 0.42) * pow(sd, 4.0) * 0.2;
          col = mix(col, cCol, cloud * 0.78);
        }

        // horizon haze band
        float haze = smoothstep(0.13, -0.02, d.y);
        col = mix(col, vec3(0.80, 0.855, 0.90), haze * 0.72);
        if (d.y < 0.0) {
          col = mix(vec3(0.68, 0.66, 0.61), vec3(0.33, 0.30, 0.26), smoothstep(0.0, -0.35, d.y));
        }

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

/* -------------------------------------------------------------------------- */
/* World                                                                      */
/* -------------------------------------------------------------------------- */

export class World {
  constructor(scene, renderer) {
    this.scene = scene;
    this.renderer = renderer;
    this.colliders = [];
    this.structures = []; // sloped surfaces that need side blockers
    this.clock = 0;
    this.aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());

    this.concreteTex = makeConcreteTexture();
    this.concreteTex.wrapS = this.concreteTex.wrapT = THREE.RepeatWrapping;
    this.hazardTex = makeHazardTexture();
    this.bumpTex = makeBumpTexture();

    this.makeMaterials();
    this.buildSkyAndEnvironment();
    this.buildLights();
    this.buildGround();
    this.buildCliff();
    this.buildJumps();
    this.buildBumps();
    this.buildCrashWall();
    this.buildSideWallsAndPoles();
    this.buildGantryAndMarkers();
    this.buildPerimeter();
    this.buildSignage();
    this.buildScenery();
  }

  makeMaterials() {
    const ctex = this.concreteTex;
    this.mats = {
      concrete: new THREE.MeshStandardMaterial({ map: ctex, color: 0xd9d5cb, roughness: 0.92, metalness: 0.02 }),
      concreteDark: new THREE.MeshStandardMaterial({ map: ctex, color: 0x949894, roughness: 0.95, metalness: 0.02 }),
      concreteWarm: new THREE.MeshStandardMaterial({ map: ctex, color: 0xc4b49c, roughness: 0.96, metalness: 0.01 }),
      steel: new THREE.MeshStandardMaterial({ color: 0x4c545d, roughness: 0.38, metalness: 0.86 }),
      steelDark: new THREE.MeshStandardMaterial({ color: 0x22272d, roughness: 0.42, metalness: 0.8 }),
      steelLight: new THREE.MeshStandardMaterial({ color: 0x9aa4ad, roughness: 0.32, metalness: 0.9 }),
      hazard: new THREE.MeshStandardMaterial({ map: this.hazardTex, roughness: 0.62, metalness: 0.1 }),
      hazardPaint: new THREE.MeshStandardMaterial({ color: PALETTE.hazard, roughness: 0.68, metalness: 0.08 }),
      rubber: new THREE.MeshStandardMaterial({ color: 0x131619, roughness: 0.88, metalness: 0.02 }),
      paintYellow: new THREE.MeshStandardMaterial({ color: 0xf2b11f, roughness: 0.55, metalness: 0.35 }),
      paintWhite: new THREE.MeshStandardMaterial({ color: 0xeceee9, roughness: 0.7, metalness: 0.05 }),
      paintRed: new THREE.MeshStandardMaterial({ color: 0xc93b2d, roughness: 0.6, metalness: 0.15 }),
      black: new THREE.MeshStandardMaterial({ color: 0x15191d, roughness: 0.7, metalness: 0.15 }),
    };
  }

  buildSkyAndEnvironment() {
    const { scene } = this;
    const skyMat = makeSkyMaterial(SUN_DIR);
    this.skyMat = skyMat;
    const skyGeo = new THREE.SphereGeometry(760, 40, 22);
    const sky = new THREE.Mesh(skyGeo, skyMat);
    sky.renderOrder = -100;
    sky.frustumCulled = false;
    sky.material.depthTest = false;
    scene.add(sky);
    this.sky = sky;
    scene.background = new THREE.Color(0x7ea7cb);
    scene.fog = new THREE.FogExp2(0xc7d7e2, 0.00105);

    // Image based lighting from the same sky dome, for automotive paint reflections.
    const envScene = new THREE.Scene();
    const envSky = new THREE.Mesh(skyGeo, makeSkyMaterial(SUN_DIR));
    envSky.material.depthTest = true;
    envScene.add(envSky);
    const envGround = new THREE.Mesh(
      new THREE.PlaneGeometry(1400, 1400),
      new THREE.MeshBasicMaterial({ color: 0x7f7769 })
    );
    envGround.rotation.x = -Math.PI / 2;
    envGround.position.y = -2;
    envScene.add(envGround);
    // A soft bright strip acts as a second "sky light" reflection on the paint.
    const strip = new THREE.Mesh(
      new THREE.PlaneGeometry(90, 26),
      new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide })
    );
    strip.position.set(-80, 120, -140);
    strip.lookAt(0, 0, 0);
    envScene.add(strip);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    pmrem.compileEquirectangularShader();
    const rt = pmrem.fromScene(envScene, 0.035, 0.1, 900);
    scene.environment = rt.texture;
    scene.environmentIntensity = 0.88;
    pmrem.dispose();
    envSky.geometry = null;
  }

  buildLights() {
    const { scene } = this;
    const hemi = new THREE.HemisphereLight(0xc7e0ff, 0x8d7d68, 1.05);
    scene.add(hemi);
    this.hemi = hemi;

    const sun = new THREE.DirectionalLight(0xfff1dc, 3.25);
    sun.castShadow = true;
    const isSmall = window.matchMedia('(max-width: 900px)').matches;
    sun.shadow.mapSize.set(isSmall ? 1024 : 2048, isSmall ? 1024 : 2048);
    sun.shadow.camera.left = -30;
    sun.shadow.camera.right = 30;
    sun.shadow.camera.top = 30;
    sun.shadow.camera.bottom = -30;
    sun.shadow.camera.near = 30;
    sun.shadow.camera.far = 190;
    sun.shadow.bias = -0.00035;
    sun.shadow.normalBias = 0.035;
    scene.add(sun);
    scene.add(sun.target);
    this.sun = sun;

    // Cool rim/fill from the opposite side keeps shadowed bodywork readable.
    const rim = new THREE.DirectionalLight(0x9cc4ff, 0.5);
    rim.position.set(40, 24, -35);
    scene.add(rim);
    this.rim = rim;

    // Pooled impact flash lights (used for glass glints / hard hits)
    this.flashLights = [];
    for (let i = 0; i < 2; i++) {
      const l = new THREE.PointLight(0xffb45e, 0, 16, 2);
      l.visible = false;
      scene.add(l);
      this.flashLights.push({ light: l, life: 0, max: 0.24, power: 0 });
    }
  }

  flashLight(pos, color = 0xffb45e, power = 80) {
    const f = this.flashLights.find((x) => x.life <= 0) || this.flashLights[0];
    f.light.position.copy(pos);
    f.light.position.y += 0.4;
    f.light.color.set(color);
    f.power = power;
    f.life = f.max = 0.22;
    f.light.visible = true;
  }

  followSun(target) {
    this.sun.position.copy(target).addScaledVector(SUN_DIR, 92);
    this.sun.target.position.copy(target);
    this.sun.target.updateMatrixWorld();
    this.sky.position.set(target.x, 0, target.z);
  }

  update(dt, camera) {
    this.clock += dt;
    this.skyMat.uniforms.uTime.value = this.clock;
    for (const f of this.flashLights) {
      if (f.life > 0) {
        f.life -= dt;
        const k = Math.max(0, f.life / f.max);
        f.light.intensity = f.power * k * k;
        if (f.life <= 0) f.light.visible = false;
      }
    }
  }

  /* ---------------------------------------------------------------------- */
  /* Terrain height                                                         */
  /* ---------------------------------------------------------------------- */

  cliffSurfaceAt(z) {
    if (z >= CLIFF.rampStart) return 0;
    if (z >= CLIFF.topStart) return CLIFF.height * (CLIFF.rampStart - z) / (CLIFF.rampStart - CLIFF.topStart);
    if (z >= CLIFF.edge) return CLIFF.height;
    return 0;
  }

  jumpSurface(j, z) {
    const zTop = j.zStart - j.len;
    if (z > j.zStart || z < zTop) return 0;
    return j.height * (j.zStart - z) / j.len;
  }

  groundHeight(x, z) {
    let h = 0;
    // cliff runway + deck
    if (x >= CLIFF.minX && x <= CLIFF.maxX) {
      const ch = this.cliffSurfaceAt(z);
      if (ch > h) h = ch;
    }
    for (const j of JUMPS) {
      if (x >= j.minX && x <= j.maxX) {
        const jh = this.jumpSurface(j, z);
        if (jh > h) h = jh;
      }
    }
    // suspension test bumps
    if (x >= BUMPS.minX && x <= BUMPS.maxX) {
      for (const bz of BUMPS.zs) {
        const dz = Math.abs(z - bz);
        if (dz < BUMPS.halfSpan) {
          const k = 1 - (dz / BUMPS.halfSpan) ** 2;
          h += BUMPS.height * k;
        }
      }
    }
    return h;
  }

  groundNormal(x, z, out = new THREE.Vector3()) {
    const e = 0.18;
    const hL = this.groundHeight(x - e, z);
    const hR = this.groundHeight(x + e, z);
    const hD = this.groundHeight(x, z - e);
    const hU = this.groundHeight(x, z + e);
    out.set(hL - hR, 2 * e, hD - hU).normalize();
    return out;
  }

  surfaceLabel(x, z) {
    if (x >= CLIFF.minX && x <= CLIFF.maxX && z >= CLIFF.edge && z <= CLIFF.rampStart) {
      return z >= CLIFF.topStart ? 'CLIFF RUNWAY' : 'CLIFF DECK · 16 M';
    }
    for (const j of JUMPS) {
      const zTop = j.zStart - j.len;
      if (x >= j.minX && x <= j.maxX && z >= zTop - 0.5 && z <= j.zStart + 0.5) return `LAUNCH RAMP ${j.id}`;
    }
    if (x >= BUMPS.minX && x <= BUMPS.maxX && z > 41 && z < 64) return 'SUSPENSION BUMPS';
    return 'ASPHALT GRID';
  }

  /* ---------------------------------------------------------------------- */
  /* Ground                                                                 */
  /* ---------------------------------------------------------------------- */

  buildGround() {
    const { scene } = this;
    const desertTex = canvasTexture(256, 256, (ctx, w, h) => {
      ctx.fillStyle = '#a79070';
      ctx.fillRect(0, 0, w, h);
      let seed = 77;
      const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      for (let i = 0; i < 9000; i++) {
        const v = rnd();
        ctx.fillStyle = v > 0.5 ? 'rgba(255,240,210,0.16)' : 'rgba(82,66,46,0.16)';
        const s = 1 + rnd() * 3;
        ctx.fillRect(rnd() * w, rnd() * h, s, s);
      }
      for (let i = 0; i < 25; i++) {
        const x = rnd() * w;
        const r = 10 + rnd() * 35;
        const g = ctx.createRadialGradient(x, rnd() * h, 0, x, rnd() * h, r);
        g.addColorStop(0, 'rgba(100,80,54,0.14)');
        g.addColorStop(1, 'rgba(100,80,54,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      }
    }, { repeat: [90, 90], aniso: 4 });

    const desert = new THREE.Mesh(
      new THREE.PlaneGeometry(1500, 1500),
      new THREE.MeshStandardMaterial({ map: desertTex, color: 0xd8c3a2, roughness: 1, metalness: 0 })
    );
    desert.rotation.x = -Math.PI / 2;
    desert.position.y = -0.045;
    desert.receiveShadow = true;
    scene.add(desert);

    const gridTex = makeGridTexture(this.aniso);
    const padGeo = new THREE.PlaneGeometry(PAD.maxX - PAD.minX, PAD.maxZ - PAD.minZ);
    const padMat = new THREE.MeshStandardMaterial({ map: gridTex, roughness: 0.82, metalness: 0.06 });
    const pad = new THREE.Mesh(padGeo, padMat);
    pad.rotation.x = -Math.PI / 2;
    pad.position.set((PAD.minX + PAD.maxX) / 2, 0, (PAD.minZ + PAD.maxZ) / 2);
    pad.receiveShadow = true;
    scene.add(pad);
    this.pad = pad;

    // A thin concrete lip framing the pad.
    const lipMat = this.mats.concreteDark;
    const lipGeoX = new THREE.BoxGeometry(PAD.maxX - PAD.minX + 1.8, 0.14, 0.6);
    const lipGeoZ = new THREE.BoxGeometry(0.6, 0.14, PAD.maxZ - PAD.minZ + 1.8);
    const cx = (PAD.minX + PAD.maxX) / 2;
    const cz = (PAD.minZ + PAD.maxZ) / 2;
    for (const z of [PAD.minZ - 0.35, PAD.maxZ + 0.35]) {
      const m = new THREE.Mesh(lipGeoX, lipMat);
      m.position.set(cx, 0.01, z);
      m.receiveShadow = true;
      scene.add(m);
    }
    for (const x of [PAD.minX - 0.35, PAD.maxX + 0.35]) {
      const m = new THREE.Mesh(lipGeoZ, lipMat);
      m.position.set(x, 0.01, cz);
      m.receiveShadow = true;
      scene.add(m);
    }
  }

  /* ---------------------------------------------------------------------- */
  /* Cliff runway + deck                                                    */
  /* ---------------------------------------------------------------------- */

  buildCliff() {
    const { scene, mats } = this;
    const g = new THREE.Group();
    g.name = 'cliff-run';
    scene.add(g);
    const halfW = (CLIFF.maxX - CLIFF.minX) / 2;
    const runLen = CLIFF.rampStart - CLIFF.topStart;
    const slope = CLIFF.height / runLen;
    const theta = Math.atan(slope);
    const cos = Math.cos(theta);
    const rampLen = Math.hypot(runLen, CLIFF.height);
    const midZ = (CLIFF.rampStart + CLIFF.topStart) / 2;
    const rampTopAtMid = this.cliffSurfaceAt(midZ);

    // Inclined deck slab
    const rampMat = new THREE.MeshStandardMaterial({ map: makeRampTopTexture('#f2b01f'), roughness: 0.58, metalness: 0.22 });
    const rampBox = new THREE.Mesh(new THREE.BoxGeometry(halfW * 2, 0.46, rampLen), [
      mats.concreteDark, mats.concreteDark, rampMat, mats.concreteDark, mats.concreteDark, mats.concreteDark,
    ]);
    rampBox.position.set((CLIFF.minX + CLIFF.maxX) / 2, rampTopAtMid - 0.23 / cos, midZ);
    rampBox.rotation.x = theta;
    rampBox.castShadow = true;
    rampBox.receiveShadow = true;
    g.add(rampBox);

    // Flat deck slab
    const deckTex = makeRampTopTexture('#ef4a3a');
    deckTex.repeat.set(1, 1);
    const deckMat = new THREE.MeshStandardMaterial({ map: deckTex, roughness: 0.58, metalness: 0.22 });
    const deckLen = CLIFF.topStart - CLIFF.edge;
    const deck = new THREE.Mesh(new THREE.BoxGeometry(halfW * 2, 0.46, deckLen), [
      mats.concreteDark, mats.concreteDark, deckMat, mats.concreteDark, mats.concreteDark, mats.concreteDark,
    ]);
    deck.position.set((CLIFF.minX + CLIFF.maxX) / 2, CLIFF.height - 0.23, (CLIFF.topStart + CLIFF.edge) / 2);
    deck.castShadow = true;
    deck.receiveShadow = true;
    g.add(deck);

    // Painted centerline + white edge strips on slope (overlay ribbons)
    const edgeMat = new THREE.MeshStandardMaterial({ color: 0xf1f4f0, roughness: 0.62, metalness: 0.05, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const amberMat = new THREE.MeshStandardMaterial({ color: 0xf7b62c, roughness: 0.62, metalness: 0.05, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const addRampRibbon = (x, width, zA, zB, mat, yOff = 0.03) => {
      const zc = (zA + zB) / 2;
      const len = Math.hypot(zA - zB, this.cliffSurfaceAt(zA) - this.cliffSurfaceAt(zB));
      const m = new THREE.Mesh(new THREE.PlaneGeometry(width, len), mat);
      m.rotation.x = -Math.PI / 2 + theta;
      m.position.set(x, this.cliffSurfaceAt(zc) + yOff + 0.01, zc);
      m.receiveShadow = false;
      g.add(m);
    };
    // Edge stripes already in texture; add dashed center amber markers on ramp
    for (let zA = 47; zA > -34; zA -= 7) {
      const zB = zA - 3.4;
      addRampRibbon(-46, 0.34, zA, zB, amberMat, 0.035);
    }
    // Add white brake markers across the ramp start
    const addDeckStripe = (z, width, depth, x, mat, yOff = 0.03) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), mat);
      m.rotation.x = -Math.PI / 2;
      m.position.set(x, CLIFF.height + yOff, z);
      g.add(m);
    };
    // Checker band at cliff edge
    for (let i = 0; i < 8; i++) {
      for (let r = 0; r < 2; r++) {
        const mat = (i + r) % 2 === 0 ? edgeMat : new THREE.MeshStandardMaterial({ color: 0x171b20, roughness: 0.7 });
        addDeckStripe(CLIFF.edge + 0.7 + r * 0.7, halfW * 2 / 8, 0.7, CLIFF.minX + (i + 0.5) * (halfW * 2 / 8), mat, 0.035);
      }
    }

    // Concrete support columns (instanced)
    const cols = [];
    for (let z = CLIFF.rampStart - 12; z > CLIFF.edge + 2; z -= 11.5) {
      const top = this.cliffSurfaceAt(z) - 0.38;
      if (top > 0.8) {
        cols.push({ x: CLIFF.minX + 0.95, z, top }, { x: CLIFF.maxX - 0.95, z, top });
        cols.push({ x: (CLIFF.minX + CLIFF.maxX) / 2, z, top });
      }
    }
    const colGeo = new THREE.BoxGeometry(1.05, 1, 1.05);
    colGeo.translate(0, 0.5, 0);
    const colMesh = new THREE.InstancedMesh(colGeo, mats.concrete, cols.length);
    const m4 = new THREE.Matrix4();
    cols.forEach((c, i) => {
      m4.compose(new THREE.Vector3(c.x, 0, c.z), new THREE.Quaternion(), new THREE.Vector3(1, c.top, 1));
      colMesh.setMatrixAt(i, m4);
    });
    colMesh.castShadow = true;
    colMesh.receiveShadow = true;
    g.add(colMesh);

    // Low side guard curbs on the deck (purely visual; you can still fall off sideways)
    for (const side of [CLIFF.minX, CLIFF.maxX]) {
      const curb = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.34, deckLen), mats.hazardPaint);
      curb.position.set(side, CLIFF.height + 0.17, (CLIFF.topStart + CLIFF.edge) / 2);
      curb.castShadow = true;
      g.add(curb);
    }
    // Hazard tape on the two ramp side faces
    for (const side of [CLIFF.minX, CLIFF.maxX]) {
      const sideTape = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.5, rampLen * 0.99), mats.hazard);
      sideTape.position.set(side + (side < -46 ? -0.01 : 0.01), rampTopAtMid - 0.24 / cos, midZ);
      sideTape.rotation.x = theta;
      g.add(sideTape);
    }

    // Ramp entry portal
    const portalMat = this.mats.steelDark;
    for (const x of [CLIFF.minX - 1.1, CLIFF.maxX + 1.1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.34, 6.1, 0.34), portalMat);
      post.position.set(x, 3.05, CLIFF.rampStart + 2.8);
      post.castShadow = true;
      g.add(post);
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.36, 0.9), mats.concrete);
      foot.position.set(x, 0.18, CLIFF.rampStart + 2.8);
      g.add(foot);
    }
    const portalSignMat = new THREE.MeshStandardMaterial({
      map: makeTextPanel({ width: 1024, height: 192, bg: '#10171f', fg: '#f5f8fa', accent: '#ffb23e', title: 'CLIFF RUN', sub: '16 M VERTICAL DROP  ·  HOLD YOUR LINE', hazard: true }),
      roughness: 0.55, metalness: 0.2, side: THREE.DoubleSide,
    });
    const header = new THREE.Mesh(new THREE.BoxGeometry(CLIFF.maxX - CLIFF.minX + 2.6, 1.3, 0.26), portalMat);
    header.position.set(-46, 5.45, CLIFF.rampStart + 2.8);
    header.castShadow = true;
    g.add(header);
    const headerFace = new THREE.Mesh(new THREE.PlaneGeometry(CLIFF.maxX - CLIFF.minX + 2.3, 1.05), portalSignMat);
    headerFace.position.set(-46, 5.45, CLIFF.rampStart + 2.94);
    g.add(headerFace);

    // Warning beacons at the edge
    this.beacons = [];
    for (const x of [CLIFF.minX - 0.25, CLIFF.maxX + 0.25]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.07, 2.7, 8), mats.steelDark);
      pole.position.set(x, CLIFF.height + 0.46, CLIFF.edge + 0.25);
      g.add(pole);
      const lampMat = new THREE.MeshStandardMaterial({ color: 0xff5a2a, emissive: 0xff4a1a, emissiveIntensity: 1.2, roughness: 0.3 });
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 8), lampMat);
      lamp.position.set(x, CLIFF.height + 1.95, CLIFF.edge + 0.25);
      g.add(lamp);
      this.beacons.push(lampMat);
    }

    // Landing target painted in the drop zone
    const targetTex = canvasTexture(1024, 1024, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      ctx.translate(w / 2, h / 2);
      ctx.strokeStyle = 'rgba(245,179,41,0.92)';
      ctx.lineWidth = 26;
      ctx.beginPath();
      ctx.arc(0, 0, 310, 0, Math.PI * 2);
      ctx.stroke();
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.arc(0, 0, 262, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([44, 36]);
      ctx.beginPath();
      ctx.arc(0, 0, 190, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(245,179,41,0.9)';
      ctx.font = '900 132px "Arial Narrow", "Arial", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('DROP ZONE', 0, 20);
      ctx.font = '800 46px "Arial", sans-serif';
      ctx.fillStyle = 'rgba(245,246,242,0.9)';
      ctx.fillText('LANDING TARGET · 16 M', 0, 128);
      ctx.strokeStyle = 'rgba(245,179,41,0.9)';
      ctx.lineWidth = 22;
      for (let i = 0; i < 4; i++) {
        const a = i * Math.PI / 2 + Math.PI / 4;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * 260, Math.sin(a) * 260);
        ctx.lineTo(Math.cos(a) * 360, Math.sin(a) * 360);
        ctx.stroke();
      }
    }, { aniso: 8 });
    const target = new THREE.Mesh(
      new THREE.PlaneGeometry(16, 16),
      new THREE.MeshStandardMaterial({ map: targetTex, transparent: true, roughness: 0.86, metalness: 0.02, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
    );
    target.rotation.x = -Math.PI / 2;
    target.position.set(-46, 0.025, -93);
    target.receiveShadow = true;
    g.add(target);

    // Colliders: side blockers that only apply when the car is below the surface
    const sideActive = (car, sideX) => {
      const z = car.pos.z;
      if (z > CLIFF.rampStart || z < CLIFF.edge) return false;
      return car.pos.y < this.cliffSurfaceAt(z) - 0.55;
    };
    this.colliders.push({
      type: 'box', label: 'CLIFF RAMP EDGE', minX: CLIFF.minX - 0.5, maxX: CLIFF.minX, minZ: CLIFF.edge, maxZ: CLIFF.rampStart, maxY: CLIFF.height + 2,
      active: (car) => sideActive(car),
    });
    this.colliders.push({
      type: 'box', label: 'CLIFF RAMP EDGE', minX: CLIFF.maxX, maxX: CLIFF.maxX + 0.5, minZ: CLIFF.edge, maxZ: CLIFF.rampStart, maxY: CLIFF.height + 2,
      active: (car) => sideActive(car),
    });
    this.colliders.push({
      type: 'box', label: 'CLIFF UNDERSIDE', minX: CLIFF.minX, maxX: CLIFF.maxX, minZ: CLIFF.edge - 0.55, maxZ: CLIFF.edge, maxY: CLIFF.height + 2,
      active: (car) => car.pos.y < CLIFF.height - 5,
    });

    this.cliffGroup = g;
  }

  /* ---------------------------------------------------------------------- */
  /* Launch ramps                                                           */
  /* ---------------------------------------------------------------------- */

  buildJumps() {
    const { scene, mats } = this;
    this.jumpGroup = new THREE.Group();
    scene.add(this.jumpGroup);

    JUMPS.forEach((j, idx) => {
      const w = j.maxX - j.minX;
      const h = j.height;
      const z0 = j.zStart;
      const z1 = z0 - j.len;
      const xL = j.minX;
      const xR = j.maxX;
      // Closed wedge geometry
      const verts = new Float32Array([
        // top slope (two tris) → uv 0..1 so texture chevrons point uphill
        xL, 0, z0, xR, 0, z0, xR, h, z1,
        xL, 0, z0, xR, h, z1, xL, h, z1,
        // bottom
        xL, 0, z0, xR, 0, z0, xR, -0.02, z1,
        xL, 0, z0, xR, -0.02, z1, xL, -0.02, z1,
        // back wall
        xL, -0.02, z1, xR, -0.02, z1, xR, h, z1,
        xL, -0.02, z1, xR, h, z1, xL, h, z1,
        // left side
        xL, 0, z0, xL, h, z1, xL, -0.02, z1,
        // right side
        xR, 0, z0, xR, -0.02, z1, xR, h, z1,
      ]);
      const uvs = new Float32Array([
        0, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0, 0,
        0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1,
        0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1,
        0, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0, 0,
        0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1,
        0, 1, 1, 0, 1, 0, 0, 0, 1, 0, 1, 1,
      ]);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
      geo.computeVertexNormals();
      const topMat = new THREE.MeshStandardMaterial({ map: makeRampTopTexture(idx === 0 ? '#f2b01f' : '#ff7a2e'), roughness: 0.52, metalness: 0.28 });
      const sideMat = new THREE.MeshStandardMaterial({ map: cloneTiledHazard(this.hazardTex, 3, 1), roughness: 0.58, metalness: 0.2 });
      const mesh = new THREE.Mesh(geo, [topMat, sideMat, sideMat, topMat, sideMat, topMat, sideMat, sideMat, topMat, sideMat, sideMat, topMat]);
      // Use groups so top uses texture and remaining faces hazard striped steel.
      geo.clearGroups();
      geo.addGroup(0, 6, 0);
      geo.addGroup(6, 30, 1);
      const steerWheel = mesh;
      steerWheel.material = [topMat, sideMat];
      steerWheel.castShadow = true;
      steerWheel.receiveShadow = true;
      this.jumpGroup.add(steerWheel);

      // Yellow corner posts for depth cues
      for (const [x, z, hh] of [[xL, z0, 0.9], [xR, z0, 0.9], [xL, z1, h + 0.9], [xR, z1, h + 0.9]]) {
        const baseH = z === z0 ? 0 : h;
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.07, hh, 8), mats.steelDark);
        post.position.set(x + (x === xL ? 0.12 : -0.12), baseH + hh / 2, z + (z === z1 ? 0.12 : -0.12));
        post.castShadow = true;
        this.jumpGroup.add(post);
        if (hh > 1.5) {
          const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 0.34), new THREE.MeshStandardMaterial({ color: idx === 0 ? 0xffb23e : 0xff6d3b, roughness: 0.7, side: THREE.DoubleSide }));
          flag.position.set(post.position.x + (x === xL ? 0.36 : -0.36), baseH + hh - 0.2, z + 0.12);
          this.jumpGroup.add(flag);
        }
      }

      // Side blockers and back wedge blocker for ground-level approach
      const localSurf = (z) => this.jumpSurface(j, z);
      this.colliders.push({
        type: 'box', label: `RAMP ${j.id} SIDE`, minX: xL - 0.45, maxX: xL, minZ: z1, maxZ: z0, maxY: h + 1,
        active: (car) => car.pos.z < z0 && car.pos.z > z1 && car.pos.y < localSurf(car.pos.z) - 0.45,
      });
      this.colliders.push({
        type: 'box', label: `RAMP ${j.id} SIDE`, minX: xR, maxX: xR + 0.45, minZ: z1, maxZ: z0, maxY: h + 1,
        active: (car) => car.pos.z < z0 && car.pos.z > z1 && car.pos.y < localSurf(car.pos.z) - 0.45,
      });
      this.colliders.push({
        type: 'box', label: `RAMP ${j.id} BACK`, minX: xL, maxX: xR, minZ: z1 - 0.45, maxZ: z1, maxY: h + 1,
        active: (car) => car.pos.y < h - 0.8,
      });
    });
  }

  /* ---------------------------------------------------------------------- */
  /* Suspension test bumps                                                  */
  /* ---------------------------------------------------------------------- */

  buildBumps() {
    const { scene } = this;
    const geo = new THREE.CylinderGeometry(0.16, 0.16, BUMPS.maxX - BUMPS.minX, 16, 1, false);
    const mat = new THREE.MeshStandardMaterial({ map: makeBumpTexture(), roughness: 0.72, metalness: 0.08 });
    for (const z of BUMPS.zs) {
      const m = new THREE.Mesh(geo, mat);
      m.rotation.z = Math.PI / 2;
      m.scale.z = 3.4;
      m.position.set((BUMPS.minX + BUMPS.maxX) / 2, 0.0, z);
      m.castShadow = true;
      m.receiveShadow = true;
      scene.add(m);
    }
    // Paired steel edge plates
    for (const x of [BUMPS.minX - 0.22, BUMPS.maxX + 0.22]) {
      const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 24), new THREE.MeshStandardMaterial({ color: 0x2c333b, roughness: 0.6, metalness: 0.6 }));
      plate.rotation.x = -Math.PI / 2;
      plate.position.set(x, 0.022, 52.6);
      scene.add(plate);
    }
  }

  /* ---------------------------------------------------------------------- */
  /* Crash wall + concrete barriers                                         */
  /* ---------------------------------------------------------------------- */

  buildCrashWall() {
    const { scene, mats } = this;
    const W = 46, H = 5.4, D = 1.7;
    const wallFace = makeWallFaceTexture();
    const faceMat = new THREE.MeshStandardMaterial({ map: wallFace, roughness: 0.92, metalness: 0.02 });
    const sideMat = new THREE.MeshStandardMaterial({ map: this.concreteTex, color: 0xb9b5ab, roughness: 0.94 });
    const topMat = new THREE.MeshStandardMaterial({ color: 0x4a4d50, roughness: 0.8, metalness: 0.3 });
    const wall = new THREE.Mesh(new THREE.BoxGeometry(W, H, D), [sideMat, sideMat, topMat, sideMat, faceMat, sideMat]);
    wall.position.set(0, H / 2, -119.0);
    wall.castShadow = true;
    wall.receiveShadow = true;
    scene.add(wall);
    this.crashWall = wall;

    // Steel cap rail
    const cap = new THREE.Mesh(new THREE.BoxGeometry(W + 0.3, 0.18, D + 0.3), mats.steelDark);
    cap.position.set(0, H + 0.09, -119.0);
    cap.castShadow = true;
    scene.add(cap);

    // Buttresses behind the wall
    for (let x = -19; x <= 19; x += 6.33) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(1.3, H * 0.78, 2.6), this.mats.concrete);
      b.position.set(x, H * 0.39, -121.2);
      b.castShadow = true;
      b.receiveShadow = true;
      scene.add(b);
    }

    this.colliders.push({ type: 'box', label: 'CRASH WALL', minX: -W / 2, maxX: W / 2, minZ: -119.9, maxZ: -118.15, maxY: H, hard: true });

    // Extra concrete blocks for side impact testing
    const addBlock = (x, z, w, d, h, label, hazardTop = true) => {
      const mat = new THREE.MeshStandardMaterial({ map: this.concreteTex, color: 0xc9c4b9, roughness: 0.93 });
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      b.position.set(x, h / 2, z);
      b.castShadow = true;
      b.receiveShadow = true;
      scene.add(b);
      if (hazardTop) {
        const band = new THREE.Mesh(new THREE.BoxGeometry(w + 0.03, 0.34, d + 0.03), this.mats.hazard);
        band.position.set(x, h - 0.24, z);
        scene.add(band);
      }
      // chamfered feet
      const foot = new THREE.Mesh(new THREE.BoxGeometry(w + 0.4, 0.22, d + 0.4), this.mats.concreteDark);
      foot.position.set(x, 0.11, z);
      foot.receiveShadow = true;
      scene.add(foot);
      this.colliders.push({ type: 'box', label, minX: x - w / 2 - 0.12, maxX: x + w / 2 + 0.12, minZ: z - d / 2 - 0.12, maxZ: z + d / 2 + 0.12, maxY: h, hard: true });
    };

    addBlock(19.2, -56, 1.5, 17, 3.3, 'SIDE BARRIER');
    addBlock(-20.2, -46, 1.5, 15, 3.1, 'SIDE BARRIER');
    addBlock(22.0, -88, 1.4, 13, 3.0, 'SIDE BARRIER');
    addBlock(-20.5, -96, 13, 1.4, 2.8, 'SIDE BARRIER');
    addBlock(20.2, -28, 1.4, 10, 2.4, 'SIDE BARRIER');
    this.blockCount = 5;
  }

  buildSideWallsAndPoles() {
    const { scene, mats } = this;
    // Steel impact poles
    const poles = [
      { x: -2.8, z: -55 },
      { x: 4.9, z: -75 },
      { x: -11.2, z: -69 },
      { x: 12.0, z: -99 },
      { x: -14.4, z: -24 },
    ];
    this.poles = [];
    for (const p of poles) {
      const g = new THREE.Group();
      g.position.set(p.x, 0, p.z);
      // reinforced concrete footing
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.94, 0.42, 0.94), mats.concreteDark);
      foot.position.y = 0.21;
      foot.castShadow = true;
      foot.receiveShadow = true;
      g.add(foot);
      const footTop = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.08, 0.72), mats.steel);
      footTop.position.y = 0.45;
      g.add(footTop);
      // lower hazard wrap
      const wrap = new THREE.Mesh(new THREE.CylinderGeometry(0.345, 0.36, 1.25, 20, 1, true), mats.hazard);
      wrap.position.y = 1.08;
      wrap.castShadow = true;
      g.add(wrap);
      // steel shaft
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.34, 5.2, 20), mats.steel);
      shaft.position.y = 3.0;
      shaft.castShadow = true;
      shaft.receiveShadow = true;
      g.add(shaft);
      const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.16, 20), mats.steelDark);
      collar.position.y = 5.55;
      g.add(collar);
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.315, 0.315, 0.3, 20), new THREE.MeshStandardMaterial({ color: 0xd8452d, roughness: 0.5, metalness: 0.3 }));
      band.position.y = 2.45;
      g.add(band);
      scene.add(g);
      this.colliders.push({ type: 'pole', label: 'IMPACT POLE', x: p.x, z: p.z, r: 0.42, h: 5.6, visualR: 0.34 });
      this.poles.push({ ...p, group: g });
    }

    // Tire stacks at the foot of the crash wall
    const tireGeo = new THREE.TorusGeometry(0.48, 0.2, 8, 16);
    tireGeo.rotateX(Math.PI / 2);
    for (const tx of [-25.4, 25.4, -24.6, 24.2]) {
      for (let i = 0; i < 4; i++) {
        const t = new THREE.Mesh(tireGeo, mats.rubber);
        t.position.set(tx + (i === 3 ? 0.08 : 0), 0.2 + i * 0.36, -115.8 + (i === 3 ? 0.2 : 0));
        t.rotation.y = i * 0.7;
        t.castShadow = true;
        scene.add(t);
      }
    }
  }

  /* ---------------------------------------------------------------------- */
  /* Start gantry + distance boards                                         */
  /* ---------------------------------------------------------------------- */

  buildGantryAndMarkers() {
    const { scene, mats } = this;
    const m4 = new THREE.Matrix4();
    const g = new THREE.Group();
    scene.add(g);
    const gz = 14;
    for (const x of [-7.95, 7.95]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.42, 6.7, 0.42), mats.steelDark);
      post.position.set(x, 3.35, gz);
      post.castShadow = true;
      g.add(post);
      const base = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.45, 1.2), mats.concrete);
      base.position.set(x, 0.225, gz);
      base.castShadow = true;
      base.receiveShadow = true;
      g.add(base);
      // yellow guard on post base
      const guard = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.85, 0.56), mats.hazardPaint);
      guard.position.set(x, 0.95, gz);
      guard.castShadow = true;
      g.add(guard);
      this.colliders.push({ type: 'pole', label: 'Gantry Post', x, z: gz, r: 0.42, h: 6.8 });
      // small truss diagonals
      for (let i = 0; i < 3; i++) {
        const brace = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.1, 0.12), mats.steel);
        brace.position.set(x + (i % 2 ? 0.24 : -0.24), 3.9 + i * 0.8, gz);
        brace.rotation.z = i % 2 ? 0.5 : -0.5;
        g.add(brace);
      }
    }
    // top truss + sign box
    const beam = new THREE.Mesh(new THREE.BoxGeometry(16.8, 0.5, 0.62), mats.steelDark);
    beam.position.set(0, 6.55, gz);
    beam.castShadow = true;
    g.add(beam);
    const beam2 = new THREE.Mesh(new THREE.BoxGeometry(16.8, 0.22, 0.5), mats.steel);
    beam2.position.set(0, 5.45, gz);
    beam2.castShadow = true;
    g.add(beam2);
    for (let x = -7.4; x <= 7.4; x += 1.48) {
      const diag = new THREE.Mesh(new THREE.BoxGeometry(0.09, 1.45, 0.09), mats.steel);
      diag.position.set(x, 6.0, gz);
      diag.rotation.z = 0.55;
      g.add(diag);
    }
    const bannerTex = canvasTexture(2048, 256, (ctx, w, h) => {
      const grad = ctx.createLinearGradient(0, 0, w, 0);
      grad.addColorStop(0, '#0b1118');
      grad.addColorStop(0.5, '#16212c');
      grad.addColorStop(1, '#0b1118');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = 'rgba(255,255,255,0.26)';
      ctx.lineWidth = 5;
      ctx.strokeRect(5, 5, w - 10, h - 10);
      ctx.fillStyle = '#ffb23e';
      ctx.fillRect(28, 28, 14, h - 56);
      ctx.fillStyle = '#f8fafb';
      ctx.font = '900 122px "Arial Narrow", "Arial", sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText('CRASH LAB', 84, 115);
      ctx.fillStyle = '#ffb23e';
      ctx.fillText('PROVING GROUND', 760, 115);
      ctx.fillStyle = 'rgba(238,245,250,0.72)';
      ctx.font = '700 34px "Arial", sans-serif';
      ctx.fillText('VEHICLE DYNAMICS · STRUCTURAL TEST RANGE 07', 88, 204);
      // right status bits
      for (let i = 0; i < 4; i++) {
        ctx.fillStyle = i < 3 ? '#7de79a' : 'rgba(255,255,255,0.25)';
        ctx.beginPath();
        ctx.arc(1850 + i * 38, 82, 11, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = 'rgba(238,245,250,0.62)';
      ctx.font = '700 24px "Arial", sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText('RANGE OPEN · 0 TRAFFIC', w - 40, 200);
      // hazard end caps
      for (let i = 0; i < 3; i++) {
        ctx.fillStyle = '#ffb23e';
        ctx.fillRect(w - 44, 36 + i * 64, 16, 40);
      }
    });
    const bannerMat = new THREE.MeshStandardMaterial({ map: bannerTex, roughness: 0.55, metalness: 0.25 });
    const banner = new THREE.Mesh(new THREE.BoxGeometry(15.1, 1.85, 0.24), [mats.steelDark, mats.steelDark, mats.steelDark, mats.steelDark, bannerMat, bannerMat]);
    banner.position.set(0, 6.0, gz + 0.38);
    banner.castShadow = true;
    g.add(banner);
    const bannerBack = new THREE.Mesh(new THREE.BoxGeometry(15.4, 2.1, 0.16), mats.steelDark);
    bannerBack.position.set(0, 6.0, gz + 0.18);
    g.add(bannerBack);

    // Distance boards along both sides of the main lane: 10 m → 130 m
    const count = 13;
    const atlas = canvasTexture(2048, 128, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      for (let i = 0; i < 16; i++) {
        if (i >= count) break;
        const x0 = i * 128;
        ctx.fillStyle = i === count - 1 ? '#e55536' : '#eef2f2';
        ctx.fillRect(x0 + 4, 8, 120, 112);
        ctx.strokeStyle = 'rgba(15,22,28,0.82)';
        ctx.lineWidth = 5;
        ctx.strokeRect(x0 + 9, 13, 110, 102);
        ctx.fillStyle = i === count - 1 ? '#fff5ef' : '#131b22';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = '900 62px "Arial Narrow", "Arial", sans-serif';
        ctx.fillText(`${(i + 1) * 10}`, x0 + 64, 56);
        ctx.font = '800 24px "Arial", sans-serif';
        ctx.fillText('METRES', x0 + 64, 96);
      }
    });
    const boardMat = new THREE.MeshStandardMaterial({ map: atlas, roughness: 0.62, metalness: 0.1, side: THREE.DoubleSide, emissive: 0xffffff, emissiveMap: atlas, emissiveIntensity: 0.08 });
    const boards = [];
    const postPositions = [];
    for (let i = 0; i < count; i++) {
      const z = 6 - i * 10;
      for (const side of [-1, 1]) {
        const x = side * 9.25;
        const zz = z + (side > 0 ? 0 : 1.2);
        const gb = new THREE.PlaneGeometry(0.96, 0.64);
        const uv = gb.attributes.uv;
        for (let k = 0; k < uv.count; k++) {
          uv.setX(k, (i + uv.getX(k)) / 16);
        }
        gb.rotateY(side > 0 ? -0.12 : 0.12);
        gb.translate(x, 1.52, zz);
        boards.push(gb);
        postPositions.push([x + side * 0.02, 0.74, zz - 0.04]);
      }
    }
    const boardGeo = mergeGeos(boards);
    const boardMesh = new THREE.Mesh(boardGeo, boardMat);
    boardMesh.castShadow = true;
    g.add(boardMesh);
    const postGeo = new THREE.CylinderGeometry(0.045, 0.055, 1.5, 8);
    const postMesh = new THREE.InstancedMesh(postGeo, mats.steel, postPositions.length);
    postPositions.forEach((p, i) => {
      m4.compose(new THREE.Vector3(p[0], p[1], p[2]), new THREE.Quaternion(), new THREE.Vector3(1, 1, 1));
      postMesh.setMatrixAt(i, m4);
    });
    postMesh.castShadow = true;
    g.add(postMesh);
  }

  /* ---------------------------------------------------------------------- */
  /* Perimeter barriers + colliders                                         */
  /* ---------------------------------------------------------------------- */

  buildPerimeter() {
    const { scene, mats } = this;
    // Low concrete jersey barriers around the pad
    const segX = 8;
    const xCount = Math.ceil((PAD.maxX - PAD.minX) / segX);
    const zCount = Math.ceil((PAD.maxZ - PAD.minZ) / segX);
    const items = [];
    for (let i = 0; i < xCount; i++) {
      const x = PAD.minX + segX * (i + 0.5);
      items.push({ x, z: PAD.minZ - 0.35, ry: 0, len: segX - 0.18 });
      items.push({ x, z: PAD.maxZ + 0.35, ry: 0, len: segX - 0.18 });
    }
    for (let i = 0; i < zCount; i++) {
      const z = PAD.minZ + segX * (i + 0.5);
      items.push({ x: PAD.minX - 0.35, z, ry: Math.PI / 2, len: segX - 0.18 });
      items.push({ x: PAD.maxX + 0.35, z, ry: Math.PI / 2, len: segX - 0.18 });
    }
    const bGeo = new THREE.BoxGeometry(1, 0.82, 0.62);
    const inst = new THREE.InstancedMesh(bGeo, mats.concrete, items.length);
    const q = new THREE.Quaternion();
    const mat = new THREE.Matrix4();
    items.forEach((it, i) => {
      q.setFromEuler(new THREE.Euler(0, it.ry, 0));
      mat.compose(new THREE.Vector3(it.x, 0.41, it.z), q, new THREE.Vector3(it.len, 1, 1));
      inst.setMatrixAt(i, mat);
    });
    inst.castShadow = true;
    inst.receiveShadow = true;
    scene.add(inst);

    const thick = 0.7;
    const top = 1.2;
    this.colliders.push({ type: 'box', label: 'PERIMETER', minX: PAD.minX - 1.4, maxX: PAD.minX, minZ: PAD.minZ - 1, maxZ: PAD.maxZ + 1, maxY: top });
    this.colliders.push({ type: 'box', label: 'PERIMETER', minX: PAD.maxX, maxX: PAD.maxX + 1.4, minZ: PAD.minZ - 1, maxZ: PAD.maxZ + 1, maxY: top });
    this.colliders.push({ type: 'box', label: 'PERIMETER', minX: PAD.minX - 1, maxX: PAD.maxX + 1, minZ: PAD.minZ - 1.4, maxZ: PAD.minZ, maxY: top });
    this.colliders.push({ type: 'box', label: 'PERIMETER', minX: PAD.minX - 1, maxX: PAD.maxX + 1, minZ: PAD.maxZ, maxZ: PAD.maxZ + 1.4, maxY: top });
    void thick;
  }

  /* ---------------------------------------------------------------------- */
  /* Instructional signposts                                                */
  /* ---------------------------------------------------------------------- */

  buildSignage() {
    const { scene, mats } = this;
    const signs = [
      { x: 19.4, z: 30.0, w: 3.1, h: 1.05, y: 3.0, title: 'JUMP A', sub: 'LAUNCH RAMP · 2.2 M', accent: '#ffb23e' },
      { x: -29.8, z: 12.2, w: 3.1, h: 1.05, y: 3.0, title: 'JUMP B', sub: 'LAUNCH RAMP · 3.2 M', accent: '#ff7a2e' },
      { x: 39.6, z: 40.0, w: 3.2, h: 1.05, y: 3.0, title: 'BUMP TEST', sub: 'SUSPENSION · 7 PROFILES', accent: '#ffb23e' },
      { x: 10.6, z: -52.5, w: 3.0, h: 1.05, y: 3.15, title: 'IMPACT POLE', sub: 'STEEL · WRAP TEST', accent: '#ff6b54' },
      { x: 20.6, z: -104.0, w: 3.2, h: 1.05, y: 3.2, title: 'IMPACT WALL', sub: 'REINFORCED CONCRETE', accent: '#ff6b54' },
    ];
    for (const s of signs) {
      const tex = makeTextPanel({ width: 768, height: 256, bg: '#111920', title: s.title, sub: s.sub, accent: s.accent, hazard: true });
      const board = new THREE.Mesh(
        new THREE.PlaneGeometry(s.w, s.h),
        new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5, metalness: 0.25, side: THREE.DoubleSide })
      );
      board.position.set(s.x, s.y, s.z);
      board.castShadow = true;
      scene.add(board);
      // slight frame behind board
      const frame = new THREE.Mesh(new THREE.BoxGeometry(s.w + 0.1, s.h + 0.1, 0.08), mats.steelDark);
      frame.position.set(s.x, s.y, s.z - 0.055);
      frame.castShadow = true;
      scene.add(frame);
      for (const dx of [-s.w * 0.36, s.w * 0.36]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.06, s.y - s.h * 0.4, 8), mats.steel);
        post.position.set(s.x + dx, (s.y - s.h * 0.4) / 2, s.z - 0.06);
        post.castShadow = true;
        scene.add(post);
      }
    }
  }

  /* ---------------------------------------------------------------------- */
  /* Distant scenery                                                        */
  /* ---------------------------------------------------------------------- */

  buildScenery() {
    const { scene, mats } = this;
    const scenery = new THREE.Group();
    scene.add(scenery);

    // Crash lab hangar building to the right of the pad
    const facadeTex = canvasTexture(1024, 512, (ctx, w, h) => {
      ctx.fillStyle = '#8e8f8a';
      ctx.fillRect(0, 0, w, h);
      let seed = 9001;
      const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      for (let i = 0; i < 3000; i++) {
        ctx.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.06)';
        ctx.fillRect(rnd() * w, rnd() * h, 2 + rnd() * 5, 2 + rnd() * 4);
      }
      // dark upper band with signage
      ctx.fillStyle = '#131c25';
      ctx.fillRect(0, 42, w, 124);
      ctx.fillStyle = '#ffb23e';
      ctx.fillRect(34, 58, 12, 92);
      ctx.fillStyle = '#f4f7f9';
      ctx.font = '900 78px "Arial Narrow", "Arial", sans-serif';
      ctx.textBaseline = 'middle';
      ctx.fillText('CRASH LAB', 66, 104);
      ctx.font = '700 24px "Arial", sans-serif';
      ctx.fillStyle = 'rgba(244,247,249,0.62)';
      ctx.fillText('VEHICLE DYNAMICS · BAY 02', 520, 106);

      // glass curtain strip
      ctx.fillStyle = '#1e3445';
      ctx.fillRect(0, 180, w, 76);
      for (let x = 0; x < w; x += 64) {
        const g = ctx.createLinearGradient(x, 180, x + 58, 256);
        g.addColorStop(0, '#5b8dad');
        g.addColorStop(0.5, '#254458');
        g.addColorStop(1, '#0c1821');
        ctx.fillStyle = g;
        ctx.fillRect(x + 5, 186, 54, 64);
      }
      // roller doors
      for (let i = 0; i < 3; i++) {
        const x = 78 + i * 290;
        ctx.fillStyle = '#6f7679';
        ctx.fillRect(x, 286, 230, 226);
        ctx.strokeStyle = 'rgba(0,0,0,0.25)';
        ctx.lineWidth = 3;
        for (let y = 298; y < 512; y += 19) {
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x + 230, y);
          ctx.stroke();
        }
        ctx.fillStyle = '#f2b11f';
        ctx.fillRect(x, 280, 230, 12);
        // hazard border
        for (let k = 0; k < 14; k++) {
          ctx.fillStyle = k % 2 ? '#171a1c' : '#f2b11f';
          ctx.fillRect(x + k * (230 / 14), 498, 230 / 14 + 1, 14);
        }
      }
    });
    const facadeMat = new THREE.MeshStandardMaterial({ map: facadeTex, roughness: 0.82, metalness: 0.08 });
    const concreteSide = new THREE.MeshStandardMaterial({ map: this.concreteTex, color: 0xb2b1a9, roughness: 0.93 });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x4c5459, roughness: 0.7, metalness: 0.35 });
    const building = new THREE.Mesh(new THREE.BoxGeometry(18, 10, 34), [facadeMat, concreteSide, roofMat, concreteSide, concreteSide, concreteSide]);
    building.position.set(55.5, 5, -22);
    building.castShadow = true;
    building.receiveShadow = true;
    scenery.add(building);
    const roofCap = new THREE.Mesh(new THREE.BoxGeometry(19, 0.4, 35), mats.steelDark);
    roofCap.position.set(55.5, 10.2, -22);
    scenery.add(roofCap);
    // Observation tower on the lab roof
    const towerBase = new THREE.Mesh(new THREE.BoxGeometry(4.2, 4.2, 4.2), concreteSide);
    towerBase.position.set(57, 12.3, -35);
    towerBase.castShadow = true;
    scenery.add(towerBase);
    const glassMat = new THREE.MeshPhysicalMaterial({ color: 0x27465b, roughness: 0.08, metalness: 0.3, clearcoat: 1 });
    const towerGlass = new THREE.Mesh(new THREE.BoxGeometry(4.3, 1.5, 4.3), glassMat);
    towerGlass.position.set(57, 12.9, -35);
    scenery.add(towerGlass);
    const towerRoof = new THREE.Mesh(new THREE.BoxGeometry(5.3, 0.3, 5.3), roofMat);
    towerRoof.position.set(57, 14.1, -35);
    scenery.add(towerRoof);
    for (const zz of [-28.5, -20, -11.5]) {
      const light = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.4, 0.9), new THREE.MeshStandardMaterial({ color: 0xff2a1a, emissive: 0xff3020, emissiveIntensity: 1.2 }));
      light.position.set(46.35, 7.9, zz);
      scenery.add(light);
    }

    // Floodlight masts
    const mastPositions = [[-62, 58], [47, 58], [-62, -124], [47, -124], [47, -62]];
    const lampMat = new THREE.MeshStandardMaterial({ color: 0xf7f3e6, emissive: 0xfff3d2, emissiveIntensity: 0.55, roughness: 0.35 });
    for (const [mx, mz] of mastPositions) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.28, 15, 10), mats.steel);
      pole.position.set(mx, 7.5, mz);
      pole.castShadow = true;
      scenery.add(pole);
      const bar = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.22, 0.42), mats.steelDark);
      bar.position.set(mx, 14.6, mz);
      bar.lookAt(0, 14.6, mz);
      scenery.add(bar);
      for (const dx of [-0.85, 0, 0.85]) {
        const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.36, 0.16), lampMat);
        lamp.position.set(mx + dx * Math.sign(-mx || 1), 14.35, mz + 0.12 * Math.sign(-mz || 1));
        lamp.lookAt(0, 2, 0);
        scenery.add(lamp);
      }
    }

    // Distant sandstone mesas / mountains
    const mountainCols = [0x9b8973, 0xa58e78, 0x8d806f, 0xb09a80, 0x9a8878];
    const mountainData = [
      [-280, -300, 120, 95], [-120, -420, 170, 130], [90, -430, 150, 100], [270, -330, 130, 118],
      [390, -90, 150, 90], [330, 170, 170, 105], [-340, 180, 150, 85], [-410, -60, 130, 125],
      [-30, -520, 220, 150], [180, -520, 190, 120], [-210, 370, 180, 95], [80, 400, 180, 80],
    ];
    mountainData.forEach(([x, z, r, h], i) => {
      const geo = new THREE.ConeGeometry(r, h, 7, 4, true);
      const pos = geo.attributes.position;
      let seed = 33 + i * 7;
      const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      for (let k = 0; k < pos.count; k++) {
        const y = pos.getY(k);
        if (y < h * 0.45) {
          const n = 0.82 + rnd() * 0.36;
          pos.setX(k, pos.getX(k) * n);
          pos.setZ(k, pos.getZ(k) * n);
        }
      }
      geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: mountainCols[i % mountainCols.length], roughness: 1, metalness: 0, flatShading: true, fog: true }));
      m.position.set(x, h / 2 - 2, z);
      m.scale.x = 1.35 + (i % 3) * 0.25;
      scenery.add(m);
    });

    // A few scrub bushes / rocks near perimeter for scale
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x84786a, roughness: 0.98, flatShading: true });
    const bushMat = new THREE.MeshStandardMaterial({ color: 0x6e7652, roughness: 0.95, flatShading: true });
    const rockGeo = new THREE.DodecahedronGeometry(1, 0);
    const bushGeo = new THREE.IcosahedronGeometry(1, 0);
    for (let i = 0; i < 26; i++) {
      let seed = 500 + i * 31;
      const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      const side = i % 4;
      let x, z;
      if (side === 0) { x = -70 - rnd() * 40; z = -130 + rnd() * 210; }
      else if (side === 1) { x = 54 + rnd() * 44; z = -130 + rnd() * 210; }
      else if (side === 2) { x = -60 + rnd() * 110; z = -142 - rnd() * 26; }
      else { x = -60 + rnd() * 110; z = 76 + rnd() * 30; }
      const isRock = i % 3 === 0;
      const m = new THREE.Mesh(isRock ? rockGeo : bushGeo, isRock ? rockMat : bushMat);
      const s = isRock ? 0.5 + rnd() * 1.4 : 0.45 + rnd() * 0.65;
      m.scale.set(s * (0.8 + rnd()), s * (isRock ? 0.55 : 0.75), s * (0.8 + rnd()));
      m.position.set(x, s * 0.25, z);
      m.rotation.y = rnd() * 6.28;
      m.castShadow = i < 10;
      scenery.add(m);
    }

    this.scenery = scenery;
    void mats;
  }
}

/* -------------------------------------------------------------------------- */
/* Small helpers                                                              */
/* -------------------------------------------------------------------------- */

function cloneTiledHazard(tex, rx, ry) {
  const t = tex.clone();
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  t.needsUpdate = true;
  return t;
}

function mergeGeos(geos) {
  // Merge non-indexed BufferGeometries that share position/normal/uv attributes.
  let total = 0;
  const nonIndexed = geos.map((g) => {
    const ng = g.index ? g.toNonIndexed() : g;
    total += ng.attributes.position.count;
    return ng;
  });
  const pos = new Float32Array(total * 3);
  const nor = new Float32Array(total * 3);
  const uv = new Float32Array(total * 2);
  let o = 0;
  for (const ng of nonIndexed) {
    pos.set(ng.attributes.position.array, o * 3);
    nor.set(ng.attributes.normal.array, o * 3);
    uv.set(ng.attributes.uv.array, o * 2);
    o += ng.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return out;
}
