import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { PAD, CLIFF, RAMP, BUMPS, WALLS, POLES, SIGNS } from './layout.js';
import { rand, mulberry32, makeCanvas, canvasTexture, groundDecal, clamp } from './util.js';
import { batchTree } from './batch.js';

const SUN_DIR = new THREE.Vector3(38, 58, 32).normalize();

function box(w, h, d, mat, x, y, z, opts = {}) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  if (opts.rx) m.rotation.x = opts.rx;
  if (opts.ry) m.rotation.y = opts.ry;
  if (opts.rz) m.rotation.z = opts.rz;
  m.castShadow = opts.cast ?? true;
  m.receiveShadow = opts.receive ?? true;
  if (opts.parent) opts.parent.add(m);
  return m;
}

function makeCloudTexture() {
  const c = makeCanvas(256, 128);
  const ctx = c.getContext('2d');
  const rng = mulberry32(777);
  for (let i = 0; i < 28; i++) {
    const x = 40 + rng() * 176, y = 60 + (rng() - 0.5) * 38, r = 20 + rng() * 34;
    const g = ctx.createRadialGradient(x, y - 6, 0, x, y, r);
    g.addColorStop(0, 'rgba(255,255,255,0.3)');
    g.addColorStop(0.55, 'rgba(245,248,252,0.16)');
    g.addColorStop(1, 'rgba(240,245,250,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  return canvasTexture(c, { aniso: 2 });
}

function makeContainerTexture(base, shade, seed) {
  const c = makeCanvas(256, 128);
  const ctx = c.getContext('2d');
  const rng = mulberry32(seed);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 256, 128);
  for (let x = 0; x < 256; x += 10) {
    ctx.fillStyle = 'rgba(0,0,0,0.23)';
    ctx.fillRect(x, 0, 3, 128);
    ctx.fillStyle = shade;
    ctx.fillRect(x + 4, 0, 3, 128);
  }
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.fillRect(0, 0, 256, 8);
  ctx.fillRect(0, 120, 256, 8);
  ctx.fillRect(0, 0, 7, 128);
  ctx.fillRect(249, 0, 7, 128);
  for (let i = 0; i < 40; i++) {
    ctx.fillStyle = `rgba(30,22,14,${0.05 + rng() * 0.14})`;
    ctx.fillRect(rng() * 256, rng() * 128, 2 + rng() * 10, 2 + rng() * 26);
  }
  return canvasTexture(c, { aniso: 8 });
}

function buildSky(scene, textures) {
  const geo = new THREE.SphereGeometry(760, 40, 20);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      topColor: { value: new THREE.Color('#2f6fb8') },
      midColor: { value: new THREE.Color('#78afe3') },
      horizonColor: { value: new THREE.Color('#dfeaf3') },
      bottomColor: { value: new THREE.Color('#c7d2d8') },
      sunDir: { value: SUN_DIR.clone() },
      sunColor: { value: new THREE.Color('#fff3db') },
    },
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 topColor; uniform vec3 midColor; uniform vec3 horizonColor; uniform vec3 bottomColor;
      uniform vec3 sunDir; uniform vec3 sunColor;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float h = clamp(d.y, -1.0, 1.0);
        float t = pow(clamp(h, 0.0, 1.0), 0.52);
        vec3 col = mix(horizonColor, midColor, smoothstep(0.0, 0.42, t));
        col = mix(col, topColor, smoothstep(0.36, 1.0, t));
        col = mix(col, bottomColor, smoothstep(0.0, -0.16, h));
        float s = max(dot(d, normalize(sunDir)), 0.0);
        col += sunColor * (pow(s, 1500.0) * 9.0 + pow(s, 280.0) * 0.9 + pow(s, 22.0) * 0.2 + pow(s, 4.0) * 0.055);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const sky = new THREE.Mesh(geo, mat);
  sky.renderOrder = -20;
  sky.frustumCulled = false;
  scene.add(sky);

  // A few soft clouds
  const cloudTex = makeCloudTexture();
  const cloudMat = new THREE.SpriteMaterial({ map: cloudTex, transparent: true, opacity: 0.82, depthWrite: false, fog: false, toneMapped: true });
  const clouds = new THREE.Group();
  const rng = mulberry32(1987);
  const spots = [
    [-330, 135, -420, 250, 100], [40, 150, -480, 320, 110], [370, 120, -360, 240, 90],
    [-470, 105, -80, 190, 80], [460, 110, -40, 210, 85], [-160, 160, -490, 220, 86],
    [250, 95, 410, 220, 84], [-410, 110, 360, 210, 78], [480, 150, 260, 290, 100],
  ];
  for (const [x, y, z, sx, sy] of spots) {
    const sp = new THREE.Sprite(cloudMat);
    sp.position.set(x, y, z);
    sp.scale.set(sx, sy, 1);
    sp.material = cloudMat;
    sp.userData.drift = 0.25 + rng() * 0.3;
    clouds.add(sp);
  }
  scene.add(clouds);
  return { sky, clouds };
}

function buildLandscape(scene, textures) {
  const g = new THREE.Group();
  const topMat = new THREE.MeshStandardMaterial({ map: textures.gravel, color: 0xe6d7c2, roughness: 0.98, metalness: 0 });
  const top = new THREE.Mesh(new THREE.PlaneGeometry(740, 720, 1, 1), topMat);
  top.rotation.x = -Math.PI / 2;
  top.position.set(CLIFF.x - 370, -0.035, 0);
  top.receiveShadow = true;
  g.add(top);

  const basinMat = new THREE.MeshStandardMaterial({ map: textures.basin, color: 0xe1cdb6, roughness: 1, metalness: 0 });
  const basin = new THREE.Mesh(new THREE.PlaneGeometry(640, 720, 1, 1), basinMat);
  basin.rotation.x = -Math.PI / 2;
  basin.position.set(CLIFF.x + 320, CLIFF.drop - 0.03, 0);
  basin.receiveShadow = true;
  g.add(basin);

  // Cliff face: vertical wall of stratified rock along the full right edge of the plateau
  const faceMat = new THREE.MeshStandardMaterial({ map: textures.cliff, roughness: 0.97, metalness: 0, color: 0xd8c1a6 });
  const face = new THREE.Mesh(new THREE.PlaneGeometry(720, Math.abs(CLIFF.drop) + 0.3, 1, 1), faceMat);
  face.rotation.y = Math.PI / 2;
  face.position.set(CLIFF.x + 0.015, CLIFF.drop / 2 - 0.06, 0);
  face.receiveShadow = true;
  g.add(face);
  // Overhanging lip / broken rim so the drop reads clearly
  const rimMat = new THREE.MeshStandardMaterial({ color: 0x8f7154, roughness: 1 });
  const rim = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.55, 720), rimMat);
  rim.position.set(CLIFF.x - 0.38, -0.26, 0);
  rim.castShadow = false; rim.receiveShadow = true;
  g.add(rim);

  // Boulders in the lower basin
  const rng = mulberry32(5150);
  const rockGeo = new THREE.IcosahedronGeometry(1, 1);
  const rockMat = new THREE.MeshStandardMaterial({ color: 0xb0916f, roughness: 1, flatShading: true });
  const rocks = new THREE.InstancedMesh(rockGeo, rockMat, 58);
  const d = new THREE.Object3D();
  const cTmp = new THREE.Color();
  for (let i = 0; i < 58; i++) {
    const near = i < 16;
    const x = near ? CLIFF.x + 4 + rng() * 20 : CLIFF.x + 14 + rng() * 115;
    const z = (rng() - 0.5) * 260;
    const s = near ? 0.6 + rng() * 1.7 : 1.2 + rng() * 4.2;
    d.position.set(x, CLIFF.drop + s * 0.28, z);
    d.rotation.set(rng() * 3, rng() * 6, rng() * 3);
    d.scale.set(s * (0.8 + rng() * 0.6), s * (0.55 + rng() * 0.45), s * (0.8 + rng() * 0.5));
    d.updateMatrix();
    rocks.setMatrixAt(i, d.matrix);
    cTmp.setHSL(0.075 + rng() * 0.025, 0.2 + rng() * 0.12, 0.46 + rng() * 0.16);
    rocks.setColorAt(i, cTmp);
  }
  rocks.instanceMatrix.needsUpdate = true;
  if (rocks.instanceColor) rocks.instanceColor.needsUpdate = true;
  rocks.receiveShadow = true;
  g.add(rocks);

  // A few boulders on the plateau apron (outside the pad)
  const rocksTop = new THREE.InstancedMesh(rockGeo, rockMat.clone(), 34);
  rocksTop.material.color.set(0xbfa282);
  for (let i = 0; i < 34; i++) {
    let x, z;
    do { x = -175 + rng() * 200; z = -140 + rng() * 270; } while (x > PAD.xMin - 4 && x < PAD.xMax + 3 && z > PAD.zMin - 4 && z < PAD.zMax + 4);
    const s = 0.5 + rng() * 2.6;
    d.position.set(x, s * 0.24 - 0.03, z);
    d.rotation.set(rng() * 3, rng() * 6, rng() * 3);
    d.scale.set(s * (0.8 + rng() * 0.5), s * (0.5 + rng() * 0.4), s * (0.8 + rng() * 0.5));
    d.updateMatrix();
    rocksTop.setMatrixAt(i, d.matrix);
    rocksTop.setColorAt(i, cTmp.setHSL(0.08 + rng() * 0.02, 0.24, 0.5 + rng() * 0.12));
  }
  rocksTop.instanceMatrix.needsUpdate = true;
  if (rocksTop.instanceColor) rocksTop.instanceColor.needsUpdate = true;
  g.add(rocksTop);

  // Distant mountain ridges
  const mRng = mulberry32(411);
  const mCols = [0xa89080, 0xb6a08c, 0x9e8879, 0xc0ad9d, 0x948276];
  const mountains = [
    [-340, -390, 170, 82, 0], [-185, -440, 220, 120, 1], [-420, -210, 160, 72, 2], [-40, -480, 230, 105, 3],
    [140, -450, 210, 128, 1], [310, -420, 190, 98, 4], [-520, 20, 190, 96, 2], [-490, 290, 210, 108, 0],
    [470, 200, 180, 85, 3], [480, -180, 200, 100, 2], [180, 450, 220, 115, 4], [-90, 480, 190, 92, 0],
  ];
  for (const [x, z, r, h, ci] of mountains) {
    const geo = new THREE.ConeGeometry(r, h, 7, 3);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const yy = pos.getY(i);
      if (Math.abs(yy) < h * 0.45) {
        const k = 1 + (mRng() - 0.5) * 0.3;
        pos.setX(i, pos.getX(i) * k);
        pos.setZ(i, pos.getZ(i) * k);
      }
    }
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: mCols[ci], roughness: 1, flatShading: true }));
    mesh.position.set(x, h / 2 - 24, z);
    mesh.rotation.y = mRng() * 3;
    g.add(mesh);
  }
  scene.add(g);
  return g;
}

function buildPad(scene, textures) {
  const g = new THREE.Group();
  const padMat = new THREE.MeshStandardMaterial({
    map: textures.pad, roughness: 0.84, metalness: 0.05, envMapIntensity: 0.35,
  });
  const pad = new THREE.Mesh(new THREE.PlaneGeometry(PAD.width, PAD.depth, 1, 1), padMat);
  pad.rotation.x = -Math.PI / 2;
  pad.position.set(PAD.cx, 0.005, PAD.cz);
  pad.receiveShadow = true;
  g.add(pad);

  // painted ground direction strips with crisp 3D hazard material along bump lane edges
  // (most markings are baked into the 2048px pad texture)
  scene.add(g);
  return g;
}

function addSignPlane(parent, textures, { x, y, z, rotY = 0, w, h, title, sub, accent = '#ff5a1f', bg = '#10151b', arrow, stripe = true, wpx = 1024, hpx = 256 }) {
  const mat = textures.sign({ title, sub, accent, bg, arrow, stripe, w: wpx, h: hpx });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  mesh.position.set(x, y, z);
  mesh.rotation.y = rotY;
  parent.add(mesh);
  return mesh;
}

function buildWall(scene, textures, wall, concreteMat, capMat, hazardMat, rebarMat) {
  const w = wall.xMax - wall.xMin, d = wall.zMax - wall.zMin, h = wall.height;
  const cx = (wall.xMin + wall.xMax) / 2, cz = (wall.zMin + wall.zMax) / 2;
  const grp = new THREE.Group();

  const body = box(w, h, d, concreteMat, cx, h / 2, cz, { parent: grp });
  // chamfered cap
  box(w + 0.12, 0.14, d + 0.12, capMat, cx, h + 0.04, cz, { parent: grp });
  // hazard stripe skirt on the impact face
  const zFacing = wall.id === 'wall02';
  if (zFacing) {
    box(0.05, 0.58, d - 0.16, hazardMat, wall.xMax + 0.025, 0.31, cz, { parent: grp, cast: false });
    // buttresses along the back (-X) face
    const n = Math.floor((d - 2) / 3.6) + 1;
    for (let i = 0; i < n; i++) {
      const bz = wall.zMin + 1.35 + (i * (d - 2.7)) / Math.max(1, n - 1);
      box(0.95, h * 0.84, 0.62, concreteMat, wall.xMin - 0.45, h * 0.42, bz, { parent: grp });
    }
  } else {
    box(w - 0.16, 0.58, 0.05, hazardMat, cx, 0.31, wall.zMax + 0.025, { parent: grp, cast: false });
    // buttresses along the back face
    const n = Math.floor((w - 2) / 4.0) + 1;
    for (let i = 0; i < n; i++) {
      const bx = wall.xMin + 1.4 + (i * (w - 2.8)) / Math.max(1, n - 1);
      box(0.62, h * 0.84, 0.95, concreteMat, bx, h * 0.42, wall.zMin - 0.45, { parent: grp });
    }
    // exposed rebar loops on the top
    const loops = Math.max(4, Math.round(w / 3.2));
    for (let i = 0; i < loops; i++) {
      const bx = wall.xMin + 1.8 + (i * (w - 3.6)) / (loops - 1);
      const torus = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.032, 5, 12, Math.PI), rebarMat);
      torus.position.set(bx, h + 0.06, cz + (i % 2 ? 0.16 : -0.2));
      torus.castShadow = true;
      grp.add(torus);
    }
  }
  // steel corner guards
  const edgeMat = new THREE.MeshStandardMaterial({ color: 0x3a4046, roughness: 0.5, metalness: 0.8 });
  if (!zFacing) {
    box(0.16, h + 0.05, 0.16, edgeMat, wall.xMin - 0.04, h / 2, wall.zMax + 0.05, { parent: grp });
    box(0.16, h + 0.05, 0.16, edgeMat, wall.xMax + 0.04, h / 2, wall.zMax + 0.05, { parent: grp });
  } else {
    box(0.16, h + 0.05, 0.16, edgeMat, wall.xMax + 0.05, h / 2, wall.zMin - 0.04, { parent: grp });
    box(0.16, h + 0.05, 0.16, edgeMat, wall.xMax + 0.05, h / 2, wall.zMax + 0.04, { parent: grp });
  }
  // painted test legend
  const s = SIGNS[wall.id];
  if (s) {
    addSignPlane(grp, textures, {
      x: s.x, y: s.y, z: s.z + (zFacing ? 0 : 0.035), rotY: s.rotY || 0, w: s.w, h: s.h,
      title: wall.id === 'wall01' ? 'TEST WALL 01' : wall.id === 'wall02' ? 'TEST WALL 02' : 'TEST WALL 03',
      sub: wall.id === 'wall01' ? 'REINFORCED CONCRETE  ·  24 T CAPACITY  ·  BAY 04' : wall.id === 'wall02' ? 'SIDE-LOAD BARRIER  ·  REINFORCED CONCRETE' : 'OFFSET IMPACT  ·  35° GLANCING TEST',
      accent: wall.id === 'wall03' ? '#f2c12e' : '#ff5a1f', bg: '#11161c', wpx: 1024, hpx: 256,
    });
  }
  // stencil "24T" tag near the hazard strip on wall 01
  if (wall.id === 'wall01') {
    const tag = textures.makeSignTexture({ title: '24T', sub: '', accent: '#f2c12e', bg: '#171c21', w: 256, h: 160, stripe: true });
    const tagMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 0.62), new THREE.MeshStandardMaterial({ map: tag, roughness: 0.6 }));
    tagMesh.position.set(-10.7, 1.18, wall.zMax + 0.032);
    grp.add(tagMesh);
    const tag2 = tagMesh.clone(); tag2.position.x = 10.7; grp.add(tag2);
  }
  grp.traverse((o) => { if (o.isMesh) { o.castShadow = o.castShadow ?? true; } });
  scene.add(grp);
  return grp;
}

function buildPole(scene, textures, pole, steelMat) {
  const grp = new THREE.Group();
  grp.position.set(pole.x, 0, pole.z);
  // concrete footing
  const footMat = new THREE.MeshStandardMaterial({ color: 0x9d9a90, roughness: 0.95, map: textures.concrete });
  box(1.2, 0.16, 1.2, footMat, 0, 0.08, 0, { parent: grp });
  // anchor plate + bolts
  const plate = box(0.86, 0.055, 0.86, steelMat, 0, 0.19, 0, { parent: grp });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.09, 6), steelMat);
    bolt.position.set(sx * 0.34, 0.25, sz * 0.34);
    bolt.castShadow = true;
    grp.add(bolt);
  }
  const r = pole.r;
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.92, r * 1.05, pole.height, 20), steelMat);
  shaft.position.y = 0.2 + pole.height / 2;
  shaft.castShadow = true; shaft.receiveShadow = true;
  grp.add(shaft);
  // hazard band sleeve
  const sleeveMat = new THREE.MeshStandardMaterial({ map: textures.hazardTex, roughness: 0.55, metalness: 0.25 });
  const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.035, r * 1.06, 1.25, 20, 1, true), sleeveMat);
  sleeve.position.y = 0.92;
  sleeve.castShadow = true;
  grp.add(sleeve);
  // reflective collar
  const collarMat = new THREE.MeshStandardMaterial({ color: 0xff5a1f, roughness: 0.45, metalness: 0.4, emissive: 0x2a0a00, emissiveIntensity: 0.4 });
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.12, r * 1.12, 0.12, 20), collarMat);
  collar.position.y = pole.height + 0.19;
  collar.castShadow = true;
  grp.add(collar);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.35, r * 1.05, 0.1, 20), collarMat);
  cap.position.y = pole.height + 0.38;
  grp.add(cap);
  // identification plate
  const placard = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.5, 0.05), steelMat);
  placard.position.set(0, 2.28, r + 0.09);
  placard.castShadow = true;
  grp.add(placard);
  addSignPlane(grp, textures, {
    x: 0, y: 2.28, z: r + 0.118, w: 1.38, h: 0.43, title: `IMPACT POLE ${pole.id}`, sub: 'SOLID STEEL  ·  FIXED BASE',
    accent: '#f2c12e', bg: '#12171c', wpx: 768, hpx: 224, stripe: true,
  });
  scene.add(grp);
  return grp;
}

function buildRamp(scene, textures, steelMat, concreteMat) {
  const grp = new THREE.Group();
  const { x: cx, halfW, zStart: zS, zEnd: zE, height: H } = RAMP;
  const run = zS - zE;
  const len = Math.hypot(run, H);
  const alpha = Math.atan2(H, run);
  const zc = (zS + zE) / 2;

  const deckTex = textures.concrete.clone();
  deckTex.wrapS = deckTex.wrapT = THREE.RepeatWrapping;
  deckTex.repeat.set(2.4, 2.4);
  deckTex.needsUpdate = true;
  const deckMat = new THREE.MeshStandardMaterial({ map: deckTex, color: 0xd2cdc2, roughness: 0.9, metalness: 0.04 });

  const deckGeo = new THREE.PlaneGeometry(halfW * 2, len, 1, 1);
  deckGeo.rotateX(-Math.PI / 2 + alpha);
  const deck = new THREE.Mesh(deckGeo, deckMat);
  deck.position.set(cx, H / 2 + 0.02, zc);
  deck.castShadow = true; deck.receiveShadow = true;
  grp.add(deck);

  // side wedges
  const sideMat = new THREE.MeshStandardMaterial({ map: textures.concrete, color: 0x9f9b90, roughness: 0.95, side: THREE.DoubleSide });
  for (const sx of [-1, 1]) {
    const x = cx + sx * (halfW + 0.01);
    const geo = new THREE.BufferGeometry();
    const verts = new Float32Array([
      x, 0.015, zS - 0.02, x, 0.015, zE, x, H, zE,
      x, 0.015, zS - 0.02, x, H, zE, x, 0.015, zE,
    ]);
    geo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 1, 0], 2));
    geo.computeVertexNormals();
    const side = new THREE.Mesh(geo, sideMat);
    side.castShadow = true; side.receiveShadow = true;
    grp.add(side);
    // orange steel edge beam following the slope
    const beam = box(0.18, 0.2, len + 0.18, new THREE.MeshStandardMaterial({ color: 0xf05a22, roughness: 0.52, metalness: 0.25 }), x, H / 2 + 0.08, zc, { parent: grp, rx: alpha });
    // side hazard strip
    const strip = box(0.04, 0.26, len * 0.96, new THREE.MeshStandardMaterial({ map: textures.hazardTex, roughness: 0.6 }), x + sx * 0.025, 0.32 + H * 0.22, zc - 0.03, { parent: grp, rx: alpha });
    strip.castShadow = false;
  }
  // hazard lip along the launch edge
  const lipMat = new THREE.MeshStandardMaterial({ map: textures.hazardTex, roughness: 0.6, metalness: 0.1 });
  const lipY = H * (run - 0.36) / run;
  box(halfW * 2, 0.055, 0.7, lipMat, cx, lipY + 0.04, zE + 0.38, { parent: grp, rx: alpha, cast: false });

  // under-deck support trestles (visible from the side)
  const supportMat = new THREE.MeshStandardMaterial({ color: 0x39424b, roughness: 0.55, metalness: 0.7 });
  for (const z of [zS - 4.0, zS - 8.2, zS - 12.2]) {
    const hh = H * (zS - z) / run;
    for (const sx of [-1, 1]) {
      box(0.2, hh, 0.2, supportMat, cx + sx * (halfW - 0.35), hh / 2, z, { parent: grp });
    }
    box(halfW * 2 - 0.7, 0.16, 0.16, supportMat, cx, hh - 0.28, z, { parent: grp });
    // X brace
    const diag = Math.hypot(halfW * 2 - 0.7, hh * 0.78);
    const ang = Math.atan2(hh * 0.78, halfW * 2 - 0.7);
    box(diag, 0.09, 0.09, supportMat, cx, hh / 2, z + 0.02, { parent: grp, rz: ang });
    box(diag, 0.09, 0.09, supportMat, cx, hh / 2, z + 0.02, { parent: grp, rz: -ang });
  }
  // painted chevrons on deck
  const chevMat = new THREE.MeshBasicMaterial({ color: 0xff6a2b, transparent: true, opacity: 0.92, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  for (const z of [zS - 3.2, zS - 7.4, zS - 11.6]) {
    const yy = H * (zS - z) / run;
    for (const dx of [-1.2, 0, 1.2]) {
      const cg = new THREE.BufferGeometry();
      const w2 = 0.65, th = 0.26, l = 1.25;
      const cy = yy + 0.03;
      const v = new Float32Array([
        cx + dx - w2, cy, z + l, cx + dx, cy - H / run * 0.01, z, cx + dx - w2 + th, cy, z + l,
        cx + dx + w2 - th, cy, z + l, cx + dx, cy - H / run * 0.01, z, cx + dx + w2, cy, z + l,
      ]);
      cg.setAttribute('position', new THREE.BufferAttribute(v, 3));
      cg.computeVertexNormals();
      const m = new THREE.Mesh(cg, chevMat);
      grp.add(m);
    }
  }
  scene.add(grp);
  return grp;
}

function buildBumps(scene, textures) {
  const grp = new THREE.Group();
  const bumpMat = new THREE.MeshStandardMaterial({ map: textures.hazardTex.clone(), roughness: 0.72, metalness: 0.04 });
  bumpMat.map.wrapS = bumpMat.map.wrapT = THREE.RepeatWrapping;
  bumpMat.map.needsUpdate = true;
  for (const bz of BUMPS.zs) {
    const nx = 20, nz = 10;
    const pos = [], uv = [], idx = [];
    for (let j = 0; j <= nz; j++) {
      const tz = j / nz, dz = (tz * 2 - 1) * BUMPS.halfLen;
      const y = BUMPS.height * 0.5 * (1 + Math.cos((Math.abs(dz) / BUMPS.halfLen) * Math.PI)) + 0.008;
      for (let i = 0; i <= nx; i++) {
        const tx = i / nx, x = BUMPS.x + (tx * 2 - 1) * BUMPS.halfW;
        pos.push(x, y, bz + dz);
        uv.push(tx * 9.5, tz);
      }
    }
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, bumpMat);
    m.castShadow = true; m.receiveShadow = true;
    grp.add(m);
  }
  scene.add(grp);
  return grp;
}

function buildGantry(scene, textures, steelMat) {
  const grp = new THREE.Group();
  const z = 31.4;
  const xH = 6.35, yTop = 5.6;
  const darkMat = steelMat;
  const orangeMat = new THREE.MeshStandardMaterial({ color: 0xf25a22, roughness: 0.48, metalness: 0.3 });
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xe9e7df, roughness: 0.55, metalness: 0.15 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x14222e, roughness: 0.2, metalness: 0.4 });
  for (const sx of [-1, 1]) {
    const x = sx * xH;
    box(1.0, 0.28, 1.0, new THREE.MeshStandardMaterial({ color: 0x8e8c84, roughness: 0.95 }), x, 0.14, z, { parent: grp });
    box(0.23, yTop, 0.23, darkMat, x, yTop / 2 + 0.2, z, { parent: grp });
    box(0.28, 0.85, 0.28, orangeMat, x, 1.05, z, { parent: grp });
    box(0.26, 0.32, 0.26, whiteMat, x, 2.15, z, { parent: grp });
    // foot gussets
    box(0.5, 0.08, 0.5, darkMat, x, 0.31, z, { parent: grp });
  }
  // double top beam + lattice
  for (const yy of [yTop + 0.05, yTop + 0.5]) box(xH * 2 + 0.3, 0.2, 0.22, darkMat, 0, yy, z, { parent: grp });
  for (let i = 0; i < 7; i++) {
    const xa = -xH + 0.7 + i * ((xH * 2 - 1.4) / 7), xb = xa + (xH * 2 - 1.4) / 7;
    const up = i % 2 === 0;
    const dx = xb - xa, dy = 0.45;
    const dg = Math.hypot(dx, dy);
    box(dg, 0.075, 0.085, darkMat, (xa + xb) / 2, yTop + 0.28, z + 0.01, { parent: grp, rz: up ? Math.atan2(dy, dx) : -Math.atan2(dy, dx) });
  }
  // hanging sign board
  const signW = 6.6, signH = 1.45;
  box(signW + 0.16, signH + 0.16, 0.14, darkMat, 0, 4.86, z + 0.06, { parent: grp });
  addSignPlane(grp, textures, {
    x: 0, y: 4.86, z: z + 0.145, w: signW, h: signH,
    title: 'CRASH TEST BAY 04', sub: 'SOFT-BODY PROVING GROUND  ·  START LINE  ·  0 M', accent: '#ff5a1f', bg: '#0e1318', wpx: 1280, hpx: 280, stripe: true,
  });
  // camera pods and warning beacons
  for (const sx of [-1, 1]) {
    const pod = box(0.34, 0.24, 0.62, glassMat, sx * 4.3, 4.12, z - 0.15, { parent: grp, rx: 0.35 });
    box(0.09, 0.36, 0.09, darkMat, sx * 4.3, 4.34, z, { parent: grp });
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 10), new THREE.MeshStandardMaterial({ color: 0xff7a30, emissive: 0xff5a1f, emissiveIntensity: 1.8, roughness: 0.35 }));
    lamp.position.set(sx * 5.55, yTop + 0.7, z);
    grp.add(lamp);
    box(0.26, 0.16, 0.26, darkMat, sx * 5.55, yTop + 0.56, z, { parent: grp });
  }
  scene.add(grp);
  return grp;
}

function buildLightTower(scene, x, z, height, rotY, steelMat) {
  const grp = new THREE.Group();
  grp.position.set(x, 0, z);
  grp.rotation.y = rotY;
  const base = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.45, 1.4), new THREE.MeshStandardMaterial({ color: 0x8a887f, roughness: 0.95 }));
  base.position.y = 0.225; base.castShadow = true; base.receiveShadow = true; grp.add(base);
  const mastMat = new THREE.MeshStandardMaterial({ color: 0x4f5963, roughness: 0.5, metalness: 0.72 });
  // four-legged lattice mast
  const spread = 0.42;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    box(0.075, height, 0.075, mastMat, sx * spread * (1 - 0.35 * 0), height / 2, sz * spread, { parent: grp });
  }
  const bays = 6;
  for (let i = 0; i < bays; i++) {
    const y0 = (i / bays) * height + 0.5, y1 = ((i + 1) / bays) * height;
    for (const [ax, az, bx, bz] of [[-1, -1, -1, 1], [1, -1, 1, 1], [-1, -1, 1, -1], [1, 1, -1, 1]]) {
      const mx = ((ax + bx) / 2) * spread, mz = ((az + bz) / 2) * spread;
      box(0.04, Math.hypot(y1 - y0, spread * 2), 0.04, mastMat, mx, (y0 + y1) / 2, mz, { parent: grp, rz: 0, rx: az === bz ? 0 : 0 });
    }
  }
  for (let i = 1; i <= 3; i++) {
    const yy = (i / 3) * height * 0.94;
    box(spread * 2 + 0.1, 0.055, 0.055, mastMat, 0, yy, spread, { parent: grp });
    box(spread * 2 + 0.1, 0.055, 0.055, mastMat, 0, yy, -spread, { parent: grp });
    box(0.055, 0.055, spread * 2 + 0.1, mastMat, spread, yy, 0, { parent: grp });
    box(0.055, 0.055, spread * 2 + 0.1, mastMat, -spread, yy, 0, { parent: grp });
  }
  // head bar + flood lamps aimed toward origin
  const yH = height;
  box(3.8, 0.16, 0.18, mastMat, 0, yH, 0.1, { parent: grp });
  const lampMat = new THREE.MeshStandardMaterial({ color: 0xfff6e2, emissive: 0xffedc4, emissiveIntensity: 1.35, roughness: 0.3 });
  const housingMat = new THREE.MeshStandardMaterial({ color: 0x242b32, roughness: 0.5, metalness: 0.6 });
  for (let i = 0; i < 4; i++) {
    const lx = -1.35 + i * 0.9;
    box(0.66, 0.44, 0.16, housingMat, lx, yH + 0.28, -0.1, { parent: grp, rx: -0.45 });
    box(0.54, 0.32, 0.03, lampMat, lx, yH + 0.255, -0.005, { parent: grp, rx: -0.45, cast: false });
  }
  scene.add(grp);
  return grp;
}

function buildSignBoard(scene, textures, s, darkMat) {
  const grp = new THREE.Group();
  grp.position.set(s.x, 0, s.z);
  if (s.rotY) grp.rotation.y = s.rotY;
  const postMat = new THREE.MeshStandardMaterial({ color: 0x343c44, roughness: 0.55, metalness: 0.65 });
  const bw = s.w + 0.12, bh = s.h + 0.12;
  box(bw, bh, 0.09, darkMat, 0, s.y, -0.02, { parent: grp });
  addSignPlane(grp, textures, { x: 0, y: s.y, z: 0.035, w: s.w, h: s.h, title: s.title, sub: s.sub, accent: s.accent || '#ff5a1f', bg: '#10151b', wpx: 900, hpx: 240, stripe: true });
  box(0.09, s.y - s.h / 2 + 0.08, 0.09, postMat, -s.w * 0.34, (s.y - s.h / 2) / 2, -0.04, { parent: grp });
  box(0.09, s.y - s.h / 2 + 0.08, 0.09, postMat, s.w * 0.34, (s.y - s.h / 2) / 2, -0.04, { parent: grp });
  box(s.w * 0.68, 0.08, 0.08, postMat, 0, 0.55, -0.04, { parent: grp });
  scene.add(grp);
  return grp;
}

function buildControlBooth(scene, textures, steelMat, concreteMat) {
  const grp = new THREE.Group();
  grp.position.set(-22, 0, 59.8);
  const white = new THREE.MeshStandardMaterial({ color: 0xe4e1d8, roughness: 0.6, metalness: 0.08 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x1d242b, roughness: 0.5, metalness: 0.3 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x1b3c52, roughness: 0.12, metalness: 0.65, envMapIntensity: 1.2 });
  const orange = new THREE.MeshStandardMaterial({ color: 0xf05a22, roughness: 0.5, metalness: 0.2 });
  box(10.4, 0.28, 6.2, concreteMat, 0, 0.14, 0, { parent: grp });
  // ground floor block
  box(9.4, 3.1, 5.2, white, 0, 1.83, 0, { parent: grp });
  box(9.46, 0.48, 5.26, orange, 0, 3.22, 0, { parent: grp });
  // entrance + dark glass doors facing pad
  box(1.8, 2.2, 0.12, dark, -1.9, 1.45, 2.62, { parent: grp });
  box(1.56, 1.94, 0.05, glass, -1.9, 1.43, 2.69, { parent: grp });
  box(0.06, 2.0, 0.07, white, -1.9, 1.45, 2.72, { parent: grp });
  // side windows
  for (const sx of [-1, 1]) {
    box(0.08, 1.25, 2.8, dark, sx * 4.72, 1.85, 0.1, { parent: grp });
    box(0.06, 1.04, 2.56, glass, sx * 4.75, 1.85, 0.1, { parent: grp });
  }
  // observation deck
  box(8.6, 0.26, 5.5, dark, 0, 3.55, 0.1, { parent: grp });
  // glass cabin
  box(7.8, 2.0, 4.4, glass, 0, 4.68, 0.05, { parent: grp });
  // mullions front/back/sides
  for (let i = -3; i <= 3; i++) {
    box(0.1, 2.06, 0.13, white, i * 1.3, 4.68, 2.3, { parent: grp });
    box(0.1, 2.06, 0.13, white, i * 1.3, 4.68, -2.2, { parent: grp });
  }
  for (const sx of [-1, 1]) {
    box(0.13, 2.06, 0.12, white, sx * 3.94, 4.68, 0.05, { parent: grp });
    box(0.13, 2.06, 0.12, white, sx * 3.94, 4.68, 1.18, { parent: grp });
    box(0.13, 2.06, 0.12, white, sx * 3.94, 4.68, -1.1, { parent: grp });
    // corner pillars
    box(0.18, 2.12, 0.18, white, sx * 3.92, 4.68, 2.24, { parent: grp });
    box(0.18, 2.12, 0.18, white, sx * 3.92, 4.68, -2.2, { parent: grp });
  }
  box(7.8, 0.1, 0.1, white, 0, 4.1, 2.3, { parent: grp });
  // roof
  box(9.4, 0.32, 5.7, white, 0, 5.86, 0.05, { parent: grp });
  box(9.5, 0.12, 5.8, orange, 0, 6.06, 0.05, { parent: grp });
  // rooftop antenna + dish
  box(0.08, 2.3, 0.08, steelMat, 2.9, 7.18, -1.2, { parent: grp });
  const dish = new THREE.Mesh(new THREE.SphereGeometry(0.48, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), white);
  dish.rotation.x = 1.05; dish.rotation.z = -0.4; dish.position.set(-2.4, 6.55, -1.0); dish.castShadow = true; grp.add(dish);
  // external stairs to deck along left face
  const stairMat = dark;
  for (let i = 0; i < 9; i++) {
    box(1.1, 0.1, 0.36, stairMat, -5.3 + i * 0.06, 0.38 + i * 0.36, 1.0 - i * 0.0, { parent: grp, rz: 0 });
  }
  box(0.12, 4.4, 0.12, stairMat, -5.9, 2.1, 1.6, { parent: grp, rz: -0.56 });
  // sign on roof edge
  addSignPlane(grp, textures, {
    x: 0, y: 6.42, z: 2.93, w: 4.8, h: 0.82, title: 'CONTROL 04', sub: 'CRASH DATA ACQUISITION  ·  BAY 04', accent: '#ff5a1f', bg: '#10151b', wpx: 900, hpx: 200, stripe: true,
  });
  box(4.95, 0.98, 0.1, dark, 0, 6.42, 2.85, { parent: grp });
  scene.add(grp);
  return grp;
}

function buildContainers(scene, textures, steelMat) {
  const grp = new THREE.Group();
  const mats = {
    orange: new THREE.MeshStandardMaterial({ map: makeContainerTexture('#c9491c', '#e56a32', 10), roughness: 0.72, metalness: 0.25 }),
    navy: new THREE.MeshStandardMaterial({ map: makeContainerTexture('#1d3d55', '#2f5a79', 20), roughness: 0.72, metalness: 0.25 }),
    cream: new THREE.MeshStandardMaterial({ map: makeContainerTexture('#b9b4a3', '#d7d2c2', 30), roughness: 0.75, metalness: 0.2 }),
  };
  const add = (mat, x, y, z, ry = 0) => {
    const m = box(6.1, 2.6, 2.44, mat, x, y, z, { parent: grp, ry });
    return m;
  };
  add(mats.navy, -62.0, 1.3, 61.3);
  add(mats.orange, -55.6, 1.3, 61.3);
  add(mats.cream, -58.8, 3.92, 61.25, 0.03);
  addSignPlane(grp, textures, { x: -55.6, y: 1.42, z: 62.54, w: 4.0, h: 0.9, title: 'TEST EQUIPMENT', sub: 'BAY 04  ·  LOAD CELLS / DAQ', accent: '#ff5a1f', bg: '#13171c', wpx: 900, hpx: 200, stripe: true });
  addSignPlane(grp, textures, { x: -62.0, y: 1.42, z: 62.54, w: 3.2, h: 0.8, title: 'CRUMPLE LAB', sub: 'IMPACT DYNAMICS', accent: '#f2c12e', bg: '#132332', wpx: 900, hpx: 220, stripe: true });
  // A couple of pallets / drums for scale
  const drumMat = new THREE.MeshStandardMaterial({ color: 0xd85822, roughness: 0.55, metalness: 0.45 });
  for (let i = 0; i < 3; i++) {
    const d = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.88, 14), drumMat);
    d.position.set(-65.2 + i * 0.72, 0.44, 59.2 + (i % 2) * 0.18);
    d.castShadow = true; d.receiveShadow = true; grp.add(d);
  }
  scene.add(grp);
  return grp;
}

function buildBarriers(scene, textures, concreteMat) {
  const grp = new THREE.Group();
  const hazardMat = new THREE.MeshStandardMaterial({ map: textures.hazardTex, roughness: 0.65 });
  const positions = [
    [-15.2, 59.7, 0.0], [-13.2, 59.7, 0.0], [-11.2, 59.7, 0.0],
    [-67.5, 52.0, 0.0], [-67.5, 49.8, 0.0], [-67.5, 47.6, 0.0],
    [-36.6, 28.0, 0.0], [-36.6, 30.2, 0.0],
  ];
  for (const [x, z, ry] of positions) {
    const g = new THREE.Group();
    g.position.set(x, 0, z); g.rotation.y = ry;
    // jersey profile extruded along z, length 2.0
    const shape = new THREE.Shape();
    shape.moveTo(-0.32, 0); shape.lineTo(0.32, 0); shape.lineTo(0.3, 0.18); shape.lineTo(0.13, 0.48); shape.lineTo(0.11, 0.86); shape.lineTo(-0.11, 0.86); shape.lineTo(-0.13, 0.48); shape.lineTo(-0.3, 0.18); shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 2.0, bevelEnabled: false });
    geo.translate(0, 0, -1.0);
    const m = new THREE.Mesh(geo, concreteMat);
    m.castShadow = true; m.receiveShadow = true; g.add(m);
    box(0.29, 0.18, 0.06, hazardMat, 0, 0.68, 1.003, { parent: g, cast: false });
    box(0.29, 0.18, 0.06, hazardMat, 0, 0.68, -1.003, { parent: g, cast: false });
    grp.add(g);
  }
  scene.add(grp);
  return grp;
}

function buildExtraSigns(scene, textures, darkMat) {
  // Dedicated feature boards
  buildSignBoard(scene, textures, { x: -34.5, z: 39.6, y: 2.85, w: 4.15, h: 1.08, title: 'LAUNCH RAMP', sub: 'RAMP 01  ·  10° SLOPE  ·  2.9 M LIP', accent: '#ff5a1f' }, darkMat);
  buildSignBoard(scene, textures, { x: 20.9, z: 35.5, y: 2.5, w: 3.1, h: 0.92, title: 'AXLE BREAKERS', sub: '6 × SUSPENSION BUMPS', accent: '#f2c12e' }, darkMat);
  buildSignBoard(scene, textures, { x: 52.5, z: 40.6, y: 2.75, w: 4.0, h: 1.02, title: 'CLIFF EDGE', sub: '22 M DROP  ·  NO BARRIER  ·  DROP TEST', accent: '#ff5a1f' }, darkMat);
  buildSignBoard(scene, textures, { x: 10.5, z: 40.2, y: 2.15, w: 2.8, h: 0.78, title: 'CRASH LANE', sub: 'TEST WALL 01  ·  78 M', accent: '#f2c12e' }, darkMat);
}

function buildFloodlights(scene, steelMat) {
  buildLightTower(scene, -15.5, -50.5, 12.5, 0.25, steelMat);
  buildLightTower(scene, 21.5, -56.5, 12.0, -0.2, steelMat);
  buildLightTower(scene, -57.0, 43.0, 12.5, 2.2, steelMat);
  buildLightTower(scene, 52.0, -28.0, 11.5, -1.2, steelMat);
}

export function buildWorld(scene, renderer, textures) {
  scene.fog = new THREE.Fog(0xc7d5e2, 95, 540);
  // Image based reflections
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new RoomEnvironment();
  const envRT = pmrem.fromScene(envScene, 0.04);
  scene.environment = envRT.texture;
  scene.environmentIntensity = 0.66;
  pmrem.dispose();

  const hemi = new THREE.HemisphereLight(0xdcecff, 0x7e6a55, 0.72);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff2dd, 3.15);
  sun.castShadow = true;
  const mobile = textures.mobile;
  const maxSize = mobile ? 1024 : 2048;
  sun.shadow.mapSize.set(maxSize, maxSize);
  sun.shadow.camera.left = -27; sun.shadow.camera.right = 27;
  sun.shadow.camera.top = 27; sun.shadow.camera.bottom = -27;
  sun.shadow.camera.near = 4; sun.shadow.camera.far = 150;
  sun.shadow.bias = -0.00045;
  sun.shadow.normalBias = 0.035;
  scene.add(sun);
  scene.add(sun.target);
  const fill = new THREE.DirectionalLight(0xaac9f5, 0.38);
  fill.position.set(-30, 24, -42);
  scene.add(fill);

  const { sky, clouds } = buildSky(scene, textures);
  buildLandscape(scene, textures);
  buildPad(scene, textures);

  // Shared materials
  const concreteTex = textures.concrete.clone();
  concreteTex.wrapS = concreteTex.wrapT = THREE.RepeatWrapping;
  concreteTex.repeat.set(1, 1);
  concreteTex.needsUpdate = true;
  const concreteMat = new THREE.MeshStandardMaterial({ map: concreteTex, roughness: 0.93, metalness: 0.02 });
  const capMat = new THREE.MeshStandardMaterial({ color: 0x78756d, roughness: 0.9 });
  const hazardMat = new THREE.MeshStandardMaterial({ map: textures.hazardTex, roughness: 0.62, metalness: 0.05 });
  const rebarMat = new THREE.MeshStandardMaterial({ color: 0x5d3b2c, roughness: 0.82, metalness: 0.5 });
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x7a848d, roughness: 0.34, metalness: 0.9, envMapIntensity: 1.1 });
  const darkSteelMat = new THREE.MeshStandardMaterial({ color: 0x333b44, roughness: 0.48, metalness: 0.72 });

  for (const wall of WALLS) buildWall(scene, textures, wall, concreteMat, capMat, hazardMat, rebarMat);
  for (const pole of POLES) buildPole(scene, textures, pole, steelMat);
  buildRamp(scene, textures, steelMat, concreteMat);
  buildBumps(scene, textures);
  buildGantry(scene, textures, steelMat);
  buildFloodlights(scene, steelMat);
  buildExtraSigns(scene, textures, darkSteelMat);
  buildControlBooth(scene, textures, steelMat, concreteMat);
  buildContainers(scene, textures, steelMat);
  buildBarriers(scene, textures, concreteMat);

  // Bake every static fixture that shares a material into one mesh (the sky and
  // cloud sprites are updated per frame and stay separate).
  batchTree(scene, new Set([sky, clouds]), { name: 'world-static' });

  const sunOffset = new THREE.Vector3(38, 58, 32);
  let cloudDrift = 0;
  function update(dt, focus, camera) {
    sky.position.copy(camera.position);
    // sun shadow volume follows the active car
    sun.target.position.set(focus.x, 0, focus.z);
    sun.position.set(focus.x + sunOffset.x, sunOffset.y, focus.z + sunOffset.z);
    sun.target.updateMatrixWorld();
    cloudDrift += dt * 0.45;
    for (const c of clouds.children) {
      c.position.x += c.userData.drift * dt * 0.6;
      if (c.position.x > 560) c.position.x = -560;
    }
  }
  return { sun, hemi, fill, update };
}
