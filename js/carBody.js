import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/RoundedBoxGeometry.js';
import { clamp, lerp, smoothstep, rand, gridGeometry, tubeGeometry, roundedRectShape, extrudeCentered, makeTextTexture, TAU } from './utils.js';
import { makeMaterials, getCrackMaterials } from './carModel.js';

export function buildCarModel(spec, mats = makeMaterials(spec)) {
  const root = new THREE.Group(); root.name = 'body-' + spec.id;
  const deformables = [], glassWindows = [], hinges = {};
  const cracks = getCrackMaterials();
  const v3 = (x, y, z) => new THREE.Vector3(x, y, z);

  const reg = (mesh, part, opts = {}) => {
    if (opts.shadow !== false) mesh.castShadow = true;
    mesh.receiveShadow = opts.receive !== false;
    deformables.push({ mesh, part, base: Float32Array.from(mesh.geometry.attributes.position.array) });
    return mesh;
  };
  const mesh = (geo, mat, parent = root) => { const m = new THREE.Mesh(geo, mat); parent.add(m); return m; };
  const rbox = (w, h, d, r, seg = 3) => new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2 - 0.001, h / 2 - 0.001, d / 2 - 0.001));

  // ---------- key body curves ----------
  const L2 = spec.L / 2;
  const halfWAt = (z) => spec.W * (1 - spec.endTaper * Math.pow(Math.abs(z) / L2, 2.4));
  const xSide = (y, z) => {
    const t = clamp((y - 0.23) / 0.72, 0, 1);
    const bulge = 0.955 + 0.047 * Math.sin(t * Math.PI * 0.94);
    const charLine = (spec.id === '90s' ? 0.012 : 0.006) * Math.exp(-Math.pow((y - 0.655) / 0.028, 2));
    return halfWAt(z) * bulge + charLine;
  };
  const archR = spec.wheelR + 0.095;
  const archBottom = (z, wz) => { const d = Math.abs(z - wz); return spec.sillY + (d < archR ? Math.sqrt(archR * archR - d * d) : 0); };
  const noseHalf = spec.noseHalf;
  const noseCenterZ = spec.noseZ + 0.05;
  const noseFace = (x) => noseCenterZ - spec.noseTaper * Math.pow(Math.abs(x) / noseHalf, 2);
  const tailCenterZ = spec.tailZ - 0.04;
  const tailFace = (x) => tailCenterZ + 0.06 * Math.pow(Math.abs(x) / noseHalf, 2);

  // ---------- side panels + doors ----------
  function sidePanelGeometry(z0, z1, cols, rows, bottomFn, topFn, inset = 0) {
    return gridGeometry(cols, rows, (u, v, p) => {
      const z = lerp(z0, z1, u), yb = bottomFn(z), yt = topFn(z), y = lerp(yb, yt, v);
      p.set(inset ? -(xSide(y, z) + inset) : xSide(y, z), y, z);
    });
  }
  for (const s of [-1, 1]) {
    // front fender
    const fg = sidePanelGeometry(spec.fenderZ[0], spec.fenderZ[1], 24, 10, (z) => archBottom(z, spec.frontAxle), (z) => lerp(spec.beltY - 0.025, 0.83, smoothstep(spec.fenderZ[0], spec.fenderZ[1], z)));
    fg.scale(s, 1, 1); // now geometry at design x for side s
    // grid built on +x, mirror for left; winding still okay (DoubleSide)
    const fender = reg(mesh(fg, mats.paint), 'fender' + (s < 0 ? 'L' : 'R')); fender.name = 'fender';
    // wheel arch lip
    const lipPts = [];
    for (let k = 0; k <= 18; k++) { const a = Math.PI * (k / 18); lipPts.push([spec.frontAxle - Math.cos(a) * archR, spec.wheelR + Math.sin(a) * (archR - 0.015), 0]); }
    const lipGeo = tubeGeometry((t, out) => { const a = Math.PI * t; out.set(0, spec.wheelR + Math.sin(a) * (archR - 0.005), spec.frontAxle - Math.cos(a) * archR); }, 0.028, 0.022, { segs: 20, radial: 6 });
    // tube built around x=0; shift x to side surface
    lipGeo.scale(s, 1, 1);
    // place at outer surface using per-vertex x is too complex: approximate with side x at wheel height
    const sideXw = xSide(spec.wheelR + 0.1, spec.frontAxle) - 0.006;
    lipGeo.translate(s * sideXw, 0, 0);
    const lip = mesh(lipGeo, mats.black); reg(lip, 'fender' + (s < 0 ? 'L' : 'R'));
    // rear quarter
    const qg = sidePanelGeometry(spec.quarterZ[0], spec.quarterZ[1], 24, 10, (z) => archBottom(z, spec.rearAxle), (z) => lerp(spec.beltY, 0.875, smoothstep(spec.quarterZ[1], spec.quarterZ[0], z)));
    qg.scale(s, 1, 1);
    const quarter = reg(mesh(qg, mats.paint), 'quarter' + (s < 0 ? 'L' : 'R'));
    // front door (hinge at its front edge)
    const zFD = spec.frontDoorZ[0], zFR = spec.frontDoorZ[1];
    const fdH = v3(s * (xSide(spec.beltY - 0.1, zFD) - 0.028), 0, zFD);
    const fdG = new THREE.Group(); fdG.position.copy(fdH); root.add(fdG);
    const fdGeo = sidePanelGeometry(zFD, zFR, 12, 10, () => spec.sillY + 0.006, () => spec.beltY - 0.006);
    fdGeo.scale(s, 1, 1); fdGeo.translate(-fdH.x, 0, -fdH.z);
    reg(mesh(fdGeo, mats.paint, fdG), s < 0 ? 'doorFL' : 'doorFR');
    const cardGeo = gridGeometry(12, 8, (u, v, p) => { const z = lerp(zFD, zFR, u), y = lerp(0.31, spec.beltY - 0.045, v); p.set(s * (xSide(y, z) - 0.034), y, z); });
    cardGeo.translate(-fdH.x, 0, -fdH.z);
    reg(mesh(cardGeo, mats.interiorMain, fdG), s < 0 ? 'doorFL' : 'doorFR');
    const arm = mesh(rbox(0.06, 0.075, 0.5, 0.028, 2), mats.interiorMain, fdG); arm.position.set(s * (xSide(0.74, 0.45) - 0.06), 0.76, 0.45); arm.position.sub(fdH); reg(arm, s < 0 ? 'doorFL' : 'doorFR', { shadow: false });
    const handleGeo = rbox(0.05, 0.035, 0.16, 0.015, 2); handleGeo.rotateY(s * -0.12);
    const handle = mesh(handleGeo, mats.chrome, fdG); handle.position.set(s * (xSide(0.8, -0.15) + 0.014), 0.8, -0.15); handle.position.sub(fdH); reg(handle, s < 0 ? 'doorFL' : 'doorFR');
    const moldGeo = gridGeometry(12, 1, (u, v, p) => { const z = lerp(zFD - 0.01, zFR + 0.01, u); const y = 0.63 + v * 0.042; p.set(s * (xSide(y, z) + 0.012), y, z); });
    moldGeo.translate(-fdH.x, 0, -fdH.z);
    reg(mesh(moldGeo, mats.rubberTrim, fdG), s < 0 ? 'doorFL' : 'doorFR');
    hinges['doorF' + (s < 0 ? 'L' : 'R')] = { group: fdG, pos: fdH, side: s, kind: 'front' };

    // rear door (hinge at its rear edge, nearest the rear wheel)
    const rzFD = spec.rearDoorZ[0], rzRR = spec.rearDoorZ[1];
    const rdH = v3(s * (xSide(spec.beltY - 0.1, rzRR) - 0.028), 0, rzRR);
    const rdG = new THREE.Group(); rdG.position.copy(rdH); root.add(rdG);
    const rdGeo = sidePanelGeometry(rzFD, rzRR, 12, 10, () => spec.sillY + 0.006, () => spec.beltY - 0.006);
    rdGeo.scale(s, 1, 1); rdGeo.translate(-rdH.x, 0, -rdH.z);
    reg(mesh(rdGeo, mats.paint, rdG), s < 0 ? 'doorRL' : 'doorRR');
    const rcardGeo = gridGeometry(12, 8, (u, v, p) => { const z = lerp(rzFD, rzRR, u), y = lerp(0.31, spec.beltY - 0.045, v); p.set(s * (xSide(y, z) - 0.034), y, z); });
    rcardGeo.translate(-rdH.x, 0, -rdH.z);
    reg(mesh(rcardGeo, mats.interiorMain, rdG), s < 0 ? 'doorRL' : 'doorRR');
    const rarm = mesh(rbox(0.06, 0.075, 0.46, 0.028, 2), mats.interiorMain, rdG); rarm.position.set(s * (xSide(0.74, -0.6) - 0.06), 0.76, -0.6); rarm.position.sub(rdH); reg(rarm, s < 0 ? 'doorRL' : 'doorRR', { shadow: false });
    const rhandle = mesh(handleGeo, mats.chrome, rdG); rhandle.position.set(s * (xSide(0.8, -0.2) + 0.014), 0.8, -0.2); rhandle.position.sub(rdH); reg(rhandle, s < 0 ? 'doorRL' : 'doorRR');
    const rmoldGeo = gridGeometry(12, 1, (u, v, p) => { const z = lerp(rzFD - 0.01, rzRR + 0.01, u); const y = 0.63 + v * 0.042; p.set(s * (xSide(y, z) + 0.012), y, z); });
    rmoldGeo.translate(-rdH.x, 0, -rdH.z);
    reg(mesh(rmoldGeo, mats.rubberTrim, rdG), s < 0 ? 'doorRL' : 'doorRR');
    hinges['doorR' + (s < 0 ? 'L' : 'R')] = { group: rdG, pos: rdH, side: s, kind: 'rear' };

    // fender + quarter moldings (static, deform with their panels)
    const qmGeo = gridGeometry(14, 1, (u, v, p) => { const z = lerp(spec.quarterZ[1] - 0.02, spec.quarterZ[0] + 0.02, u); const y = 0.63 + v * 0.042; p.set(s * (xSide(y, z) + 0.012), y, z); });
    reg(mesh(qmGeo, mats.rubberTrim), 'quarter' + (s < 0 ? 'L' : 'R'));

    // side mirrors
    const mpos = [s * (xSide(spec.beltY, spec.wBaseZ - 0.11) + 0.075), spec.beltY + 0.105, spec.wBaseZ - 0.1];
    const mg = new THREE.Group(); mg.position.set(...mpos); root.add(mg);
    const mh = mesh(rbox(0.17, 0.1, 0.11, 0.045, 3), mats.paint, mg); reg(mh, 'mirror' + (s < 0 ? 'L' : 'R'));
    const mgl = mesh(new THREE.PlaneGeometry(0.13, 0.075), mats.mirror, mg); mgl.position.set(0, 0, -0.057); mgl.rotation.y = Math.PI; reg(mgl, 'mirror' + (s < 0 ? 'L' : 'R'), { shadow: false });
    const marm = mesh(rbox(0.08, 0.03, 0.09, 0.012, 2), mats.black, mg); marm.position.set(-s * 0.07, -0.05, 0.01); mg.add(marm);
  }

  // ---------- wheel wells / underbody ----------
  for (const s of [-1, 1]) for (const z of [spec.frontAxle, spec.rearAxle]) {
    const ww = new THREE.Mesh(new THREE.CylinderGeometry(archR - 0.01, archR - 0.01, 0.34, 20, 1, true), mats.underbody);
    ww.rotation.z = Math.PI / 2; ww.position.set(s * (halfWAt(z) - 0.2), spec.wheelR, z); ww.receiveShadow = true; root.add(ww);
  }
  const floor = mesh(new THREE.BoxGeometry(1.72, 0.1, spec.L - 0.15), mats.underbody); floor.position.set(0, 0.27, 0); floor.castShadow = false; floor.receiveShadow = true;
  const ex = mesh(new THREE.CylinderGeometry(0.035, 0.04, 1.3, 10), mats.darkChrome); ex.rotation.x = Math.PI / 2; ex.position.set(-0.48, 0.2, -1.7);
  const exTip = mesh(new THREE.CylinderGeometry(0.046, 0.035, 0.12, 12), mats.darkChrome); exTip.rotation.x = Math.PI / 2; exTip.position.set(-0.5, 0.205, -2.27);

  // ---------- roof ----------
  const roofGeo = gridGeometry(16, 12, (u, v, p) => {
    const ux = u * 2 - 1, x = ux * spec.roofHalfW, z = lerp(spec.roofRearZ, spec.roofFrontZ, v);
    let y = spec.roofY + spec.roofCrown * (1 - ux * ux) - 0.016 * (1 - ux * ux) * 0.3;
    if (spec.id === '90s') y += 0.007 * (Math.exp(-Math.pow((Math.abs(ux) - 0.42) / 0.09, 2)));
    p.set(x, y, z);
  });
  const roof = reg(mesh(roofGeo, mats.paint), 'roof'); roof.name = 'roof';
  // headliner (deforms with roof)
  const hlGeo = gridGeometry(10, 8, (u, v, p) => { const ux = u * 2 - 1; p.set(ux * (spec.roofHalfW - 0.045), spec.roofY + spec.roofCrown * (1 - ux * ux) - 0.032, lerp(spec.roofRearZ + 0.05, spec.roofFrontZ - 0.06, v)); });
  reg(mesh(hlGeo, mats.headliner), 'roof', { shadow: false });

  // roof rails and window top trim
  for (const s of [-1, 1]) {
    const rail = tubeGeometry((t, out) => out.set(s * (spec.roofHalfW + 0.003), spec.roofY - 0.012 - 0.01 * Math.sin(Math.PI * t), lerp(spec.roofRearZ - 0.02, spec.roofFrontZ + 0.025, t)), 0.03, 0.033, { segs: 10, radial: 8 });
    reg(mesh(rail, mats.paint), 'pillar');
    const trim = tubeGeometry((t, out) => out.set(s * (spec.roofHalfW + 0.018), spec.roofY - 0.062, lerp(spec.roofRearZ + 0.06, spec.roofFrontZ - 0.04, t)), 0.014, 0.015, { segs: 6, radial: 6 });
    reg(mesh(trim, spec.id === '90s' ? mats.chrome : mats.black), 'pillar', { shadow: false });
  }

  // ---------- pillars ----------
  for (const s of [-1, 1]) {
    // A pillar
    const aBase = v3(s * (xSide(spec.beltY, spec.wBaseZ - 0.01) - 0.006), spec.beltY, spec.wBaseZ - 0.01);
    const aTop = v3(s * (spec.roofHalfW + 0.005), spec.roofY - 0.014, spec.roofFrontZ + 0.0);
    const aGeo = tubeGeometry((t, out) => { out.lerpVectors(aBase, aTop, t); out.x += s * 0.022 * Math.sin(Math.PI * t); out.z += 0.025 * Math.sin(Math.PI * t); }, spec.id === '90s' ? 0.055 : 0.05, spec.id === '90s' ? 0.072 : 0.07, { segs: 12, radial: 8 });
    reg(mesh(aGeo, mats.paint), 'pillarA' + (s < 0 ? 'L' : 'R'));
    // B pillar
    const bBase = v3(s * (xSide(spec.beltY, spec.bPillarZ) - 0.002), spec.beltY, spec.bPillarZ);
    const bTop = v3(s * (spec.roofHalfW + 0.006), spec.roofY - 0.012, spec.bPillarZ);
    const bGeo = tubeGeometry((t, out) => { out.lerpVectors(bBase, bTop, t); out.x += s * 0.008 * Math.sin(Math.PI * t); }, spec.id === '90s' ? 0.052 : 0.062, 0.092, { segs: 10, radial: 8 });
    reg(mesh(bGeo, spec.id === '90s' ? mats.paint : mats.black), 'pillarB' + (s < 0 ? 'L' : 'R'));
    // C pillar
    const cBase = v3(s * (xSide(spec.beltY - 0.01, spec.cBaseZ) - 0.004), spec.beltY - 0.012, spec.cBaseZ);
    const cTop = v3(s * (spec.roofHalfW + 0.004), spec.roofY - 0.018, spec.cTopZ);
    const cCtrl = v3(s * (xSide(spec.beltY, (spec.cBaseZ + spec.cTopZ) / 2) + 0.001), spec.beltY + 0.05, (spec.cBaseZ + spec.cTopZ) / 2);
    const cGeo = tubeGeometry((t, out) => { const a = 1 - t; out.set(a * a * cBase.x + 2 * a * t * cCtrl.x + t * t * cTop.x, a * a * cBase.y + 2 * a * t * cCtrl.y + t * t * cTop.y, a * a * cBase.z + 2 * a * t * cCtrl.z + t * t * cTop.z); }, (t) => lerp(spec.id === '90s' ? 0.082 : 0.075, 0.048, t), (t) => lerp(0.13, 0.075, Math.pow(t, 0.65)), { segs: 14, radial: 8 });
    reg(mesh(cGeo, mats.paint), 'pillarC' + (s < 0 ? 'L' : 'R'));
  }

  // ---------- glass ----------
  function makeGlass(name, geo, mat, center, level = 1) {
    const m = mesh(geo, mat); m.renderOrder = 3; m.castShadow = false; m.receiveShadow = false;
    const base = Float32Array.from(geo.attributes.position.array);
    deformables.push({ mesh: m, part: 'glass' + name, base, glass: true });
    const cr = new THREE.Mesh(geo, cracks[level]); cr.visible = false; cr.renderOrder = 5; cr.castShadow = false; cr.receiveShadow = false; cr.frustumCulled = false; m.add(cr);
    glassWindows.push({ name, mesh: m, crack: cr, level, center: new THREE.Vector3(...center), radius: Math.max(0.7, Math.sqrt(geo.boundingSphere?.radius || 1)), state: 'clear', damage: 0 });
    return m;
  }
  const beltGlassY = spec.beltY + 0.035, topGlassY = spec.roofY - 0.05;
  {
    const g = gridGeometry(12, 5, (u, v, p) => {
      const ux = u * 2 - 1;
      const x = ux * lerp(spec.wBaseHalf - 0.025, spec.roofHalfW - 0.038, v);
      const z = lerp(spec.wBaseZ + 0.005, spec.roofFrontZ + 0.07, v) + 0.035 * (1 - ux * ux) * Math.sin(Math.PI * v);
      const y = lerp(beltGlassY, topGlassY, v) + 0.02 * (1 - ux * ux) * Math.sin(Math.PI * v * 0.85);
      p.set(x, y, z);
    });
    makeGlass('windshield', g, mats.glass, [0, (beltGlassY + topGlassY) / 2, (spec.wBaseZ + spec.roofFrontZ) / 2], 2);
  }
  {
    const g = gridGeometry(12, 5, (u, v, p) => {
      const ux = u * 2 - 1;
      const x = ux * lerp(spec.wBaseHalf - 0.03, spec.roofHalfW - 0.04, v);
      const z = lerp(spec.rearGlassBaseZ, spec.roofRearZ - 0.065, v) - 0.03 * (1 - ux * ux) * Math.sin(Math.PI * v);
      const y = lerp(beltGlassY + 0.012, topGlassY, v) + 0.012 * (1 - ux * ux) * Math.sin(Math.PI * v * 0.85);
      p.set(x, y, z);
    });
    makeGlass('rear', g, mats.glassDark, [0, (beltGlassY + topGlassY) / 2, (spec.rearGlassBaseZ + spec.roofRearZ) / 2], 1);
  }
  for (const s of [-1, 1]) {
    const sd = s < 0 ? 'L' : 'R';
    const xb = xSide(beltGlassY + 0.03, spec.frontAxle * 0.35) - 0.03, xt = spec.roofHalfW - 0.022;
    const sideWin = (name, zbF, zbR, ztF, ztR, level) => {
      const zMid = (zbF + zbR) / 2;
      const g = gridGeometry(8, 4, (u, v, p) => {
        const zb = lerp(zbF, zbR, u), zt = lerp(ztF, ztR, u);
        const z = lerp(zb, zt, v);
        const y = lerp(beltGlassY, topGlassY, v);
        p.set(s * (lerp(xSide(y + 0.04, zMid) - 0.038, xt, v) - 0.008 * Math.sin(Math.PI * v)), y, z);
      });
      makeGlass(name, g, level === 2 ? mats.glassDark : mats.glass, [s * ((xb + xt) / 2), (beltGlassY + topGlassY) / 2, zMid], level);
    };
    sideWin('front' + sd, spec.frontDoorZ[0] - 0.055, spec.bPillarZ + 0.045, spec.roofFrontZ + 0.015, spec.bPillarZ + 0.045, 2);
    sideWin('rear' + sd, spec.bPillarZ - 0.045, spec.rearDoorZ[1] + 0.075, spec.bPillarZ - 0.045, spec.cTopZ + 0.07, 1);
    // belt window trim
    const bt = tubeGeometry((t, out) => { const z = lerp(spec.frontDoorZ[0] - 0.03, spec.rearDoorZ[1] + 0.05, t); out.set(s * (xSide(spec.beltY + 0.025, z) + 0.006), spec.beltY + 0.02, z); }, 0.018, 0.016, { segs: 16, radial: 6 });
    reg(mesh(bt, mats.black), 'trim', { shadow: false });
  }

  // cowl, wipers
  const cowl = mesh(new THREE.BoxGeometry(1.52, 0.035, 0.14), mats.black); cowl.position.set(0, spec.beltY + 0.012, spec.wBaseZ - 0.04);
  for (const x of [-0.34, 0.18]) { const w = mesh(new THREE.BoxGeometry(0.52, 0.016, 0.016), mats.black); w.position.set(x, spec.beltY + 0.045, spec.wBaseZ - 0.035); w.rotation.z = 0.06; w.rotation.y = -0.38; }

  // ---------- hood (hinged, deformable) ----------
  const hoodCrown = spec.id === '90s' ? 0.033 : 0.042;
  const hoodHingeY = 0.895 + hoodCrown;
  const hoodH = v3(0, hoodHingeY, spec.hoodCowlZ);
  const hoodG = new THREE.Group(); hoodG.position.copy(hoodH); root.add(hoodG);
  const hoodGeo = gridGeometry(18, 15, (u, v, p) => {
    const ux = u * 2 - 1, z = lerp(spec.hoodCowlZ, spec.hoodNoseZ, v);
    const edgeX = halfWAt(z) * 0.955 - 0.026;
    const x = ux * edgeX;
    let y = lerp(0.895, 0.828, v) + hoodCrown * Math.pow(1 - ux * ux, 0.85) - 0.018 * Math.pow(Math.abs(ux), 3) * smoothstep(0.2, 1, v);
    const cr = spec.id === '90s' ? 0.009 : 0.008;
    y += cr * (Math.exp(-Math.pow((Math.abs(ux) - 0.52) / 0.075, 2))) * Math.sin(Math.PI * clamp(v * 0.9 + 0.05, 0, 1));
    if (spec.id === '00s') y += 0.012 * Math.exp(-Math.pow(ux / 0.4, 2)) * smoothstep(0.55, 1, v);
    p.set(x, y, z);
  });
  hoodGeo.translate(-hoodH.x, -hoodH.y, -hoodH.z);
  const hood = reg(mesh(hoodGeo, mats.paint, hoodG), 'hood'); hood.name = 'hood';
  for (const x of [-0.38, 0.34]) { const noz = mesh(rbox(0.045, 0.012, 0.035, 0.005, 1), mats.black, hoodG); noz.position.set(x - hoodH.x, hoodHingeY + 0.035 - hoodH.y, spec.hoodCowlZ + 0.16); reg(noz, 'hood', { shadow: false }); }
  hinges.hood = { group: hoodG, pos: hoodH, target: 0, axis: 'x' };

  // ---------- trunk lid ----------
  const trunkCrown = 0.03;
  const trunkHingeY = 0.922 + trunkCrown;
  const trunkH = v3(0, trunkHingeY, spec.trunkFrontZ);
  const trunkG = new THREE.Group(); trunkG.position.copy(trunkH); root.add(trunkG);
  const trunkGeo = gridGeometry(14, 12, (u, v, p) => {
    const ux = u * 2 - 1, z = lerp(spec.trunkFrontZ, spec.trunkRearZ, v);
    const edgeX = halfWAt(z) * 0.955 - 0.028, x = ux * edgeX;
    let y = lerp(0.922, 0.872, v) + trunkCrown * Math.pow(1 - ux * ux, 0.85) - 0.01 * Math.pow(Math.abs(ux), 3) * v;
    if (spec.id === '00s') y += 0.035 * smoothstep(0.82, 1, v) * (1 - 0.25 * Math.abs(ux));
    p.set(x, y, z);
  });
  trunkGeo.translate(-trunkH.x, -trunkH.y, -trunkH.z);
  const trunk = reg(mesh(trunkGeo, mats.paint, trunkG), 'trunk'); trunk.name = 'trunk';
  hinges.trunk = { group: trunkG, pos: trunkH, target: 0, axis: 'x' };

  // ---------- front fascia, grille and rectangular / angular headlights ----------
  const noseGeo = gridGeometry(18, 7, (u, v, p) => {
    const x = lerp(-noseHalf, noseHalf, u), ax = Math.abs(x) / noseHalf;
    p.set(x, lerp(0.56, 0.872, v) - 0.02 * Math.pow(ax, 2.2) * (1 - v * 0.4), noseFace(x));
  });
  reg(mesh(noseGeo, mats.paint), 'nose');
  {
    const gz = noseFace(0) + 0.012, gy = spec.grilleY;
    const gb = mesh(rbox(spec.grilleW + 0.05, spec.grilleH + 0.04, 0.05, 0.015, 2), mats.black); gb.position.set(0, gy, gz); reg(gb, 'grille');
    const gp = mesh(new THREE.PlaneGeometry(spec.grilleW, spec.grilleH), mats.grille); gp.position.set(0, gy, gz + 0.032); reg(gp, 'grille', { shadow: false });
    // chrome surround + emblem
    const top = mesh(rbox(spec.grilleW + 0.075, 0.022, 0.038, 0.009, 2), spec.id === '90s' ? mats.chrome : mats.darkChrome); top.position.set(0, gy + spec.grilleH / 2 + 0.018, gz + 0.03); reg(top, 'grille');
    const bot = mesh(rbox(spec.grilleW + 0.075, 0.022, 0.038, 0.009, 2), spec.id === '90s' ? mats.chrome : mats.darkChrome); bot.position.set(0, gy - spec.grilleH / 2 - 0.018, gz + 0.03); reg(bot, 'grille');
    const emb = mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.02, 20), mats.chrome); emb.rotation.x = Math.PI / 2; emb.position.set(0, gy, gz + 0.048); reg(emb, 'grille');
    const emb2 = mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.023, 20), mats.black); emb2.rotation.x = Math.PI / 2; emb2.position.set(0, gy, gz + 0.049); reg(emb2, 'grille');
  }
  function normalizedPlanarUV(geo) {
    geo.computeBoundingBox(); const bb = geo.boundingBox, uv = geo.attributes.uv, pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) uv.setXY(i, (pos.getX(i) - bb.min.x) / (bb.max.x - bb.min.x), (pos.getY(i) - bb.min.y) / (bb.max.y - bb.min.y));
    uv.needsUpdate = true; return geo;
  }
  function lampShape(style, w, h, front) {
    const s = new THREE.Shape();
    if (front) {
      if (style === '90s') { s.moveTo(-w / 2, -h / 2 + 0.01); s.lineTo(w / 2, -h / 2); s.lineTo(w / 2, h / 2 - 0.014); s.lineTo(w / 2 - 0.042, h / 2); s.lineTo(-w / 2, h / 2 - 0.008); s.closePath(); }
      else { s.moveTo(-w / 2, -h / 2 + 0.022); s.lineTo(w * 0.26, -h / 2); s.lineTo(w / 2, -h * 0.23); s.lineTo(w / 2, h * 0.34); s.lineTo(w * 0.34, h / 2); s.lineTo(-w / 2, h * 0.32); s.closePath(); }
    } else {
      if (style === '90s') { s.moveTo(-w / 2, -h / 2); s.lineTo(w / 2, -h / 2); s.lineTo(w / 2, h / 2 - 0.008); s.lineTo(-w / 2 + 0.04, h / 2); s.lineTo(-w / 2, h / 2 - 0.016); s.closePath(); }
      else { s.moveTo(-w / 2, -h * 0.32); s.lineTo(-w * 0.3, -h / 2); s.lineTo(w * 0.34, -h / 2); s.lineTo(w / 2, -h * 0.2); s.lineTo(w / 2, h * 0.28); s.lineTo(w * 0.2, h / 2); s.lineTo(-w / 2, h * 0.36); s.closePath(); }
    }
    return s;
  }
  for (const s of [-1, 1]) {
    const sd = s < 0 ? 'L' : 'R';
    // headlight
    const hx = s * spec.headX, hz = noseFace(hx) + 0.018;
    const hg = new THREE.Group(); hg.position.set(hx, spec.headY, hz); hg.scale.x = s; root.add(hg);
    const hgeo = normalizedPlanarUV(extrudeCentered(lampShape(spec.id, spec.headW, spec.headH, true), 0.05, 0.008));
    const hl = mesh(hgeo, mats.head, hg); reg(hl, 'head' + sd); hl.name = 'headlight';
    const hbk = mesh(new THREE.BoxGeometry(spec.headW + 0.02, spec.headH + 0.02, 0.035), mats.black, hg); hbk.position.z = -0.022; reg(hbk, 'head' + sd, { shadow: false });
    // corner amber marker wrapping the fender
    const am = mesh(rbox(0.055, spec.headH * 0.94, 0.17, 0.02, 2), mats.amber); am.position.set(s * (noseHalf - 0.022), spec.headY, noseFace(noseHalf) - 0.07); am.rotation.y = s * 0.42; reg(am, 'nose');
    // taillight
    const tx = s * spec.tailX, tz = tailFace(tx) - 0.012;
    const tg = new THREE.Group(); tg.position.set(tx, spec.tailY, tz); tg.rotation.y = Math.PI; tg.scale.x = -s; root.add(tg);
    const tgeo = normalizedPlanarUV(extrudeCentered(lampShape(spec.id, spec.tailW, spec.tailH, false), 0.045, 0.008));
    const tl = mesh(tgeo, mats.tail, tg); reg(tl, 'tail' + sd); tl.name = 'taillight';
    const tbk = mesh(new THREE.BoxGeometry(spec.tailW + 0.02, spec.tailH + 0.02, 0.03), mats.black, tg); tbk.position.z = -0.02; reg(tbk, 'tail' + sd, { shadow: false });
    // rear bumper reflector
    const refl = mesh(new THREE.BoxGeometry(0.16, 0.04, 0.02), mats.redLens); refl.position.set(s * 0.56, 0.485, spec.bumperRearZ + 0.03); root.add(refl);
  }
  // rear fascia
  const tailGeo = gridGeometry(18, 7, (u, v, p) => {
    const x = lerp(-noseHalf, noseHalf, u), ax = Math.abs(x) / noseHalf;
    p.set(x, lerp(0.565, 0.878, v) - 0.015 * Math.pow(ax, 2), tailFace(x));
  });
  reg(mesh(tailGeo, mats.paint), 'tail');
  {
    const plate = mesh(new THREE.PlaneGeometry(0.47, 0.225), mats.plateR); plate.position.set(0, 0.69, tailCenterZ - 0.016); plate.rotation.y = Math.PI; reg(plate, 'tail', { shadow: false });
    const badgeTex = makeTextTexture(spec.rearBadge, { width: 512, height: 96, color: '#e9e9e6', stroke: 'rgba(10,12,16,0.65)', lineWidth: 5 });
    const badge = mesh(new THREE.PlaneGeometry(0.42, 0.078), new THREE.MeshBasicMaterial({ map: badgeTex, transparent: true })); badge.position.set(0, 0.822, tailCenterZ - 0.014); badge.rotation.y = Math.PI; reg(badge, 'tail', { shadow: false });
    const plateFrame = mesh(rbox(0.53, 0.28, 0.02, 0.012, 2), mats.darkChrome); plateFrame.position.set(0, 0.69, tailCenterZ - 0.004); reg(plateFrame, 'tail', { shadow: false });
  }

  // ---------- bumpers (wrapped, hinged, deformable) ----------
  function bumperSurface(t, v, front, offset = 0) {
    const zf = front ? spec.bumperFrontZ : spec.bumperRearZ, dir = front ? 1 : -1;
    const x = t * 0.925 + 0.012 * Math.pow(Math.abs(t), 3);
    const wrap = 0.43 * Math.pow(Math.abs(t), 2.8);
    const bulge = 0.038 * Math.sin(Math.PI * clamp(v, 0, 1)) * Math.cos(t * Math.PI * 0.5);
    const z = zf - dir * wrap + dir * bulge + dir * offset;
    const y = lerp(0.355, 0.652, v) - 0.02 * Math.pow(Math.abs(t), 3);
    return [x, y, z];
  }
  function makeBumper(front) {
    const zf = front ? spec.bumperFrontZ : spec.bumperRearZ, dir = front ? 1 : -1;
    const key = front ? 'frontBumper' : 'rearBumper', part = front ? 'bumperF' : 'bumperR';
    const pivot = v3(0, 0.51, zf);
    const group = new THREE.Group(); group.position.copy(pivot); root.add(group);
    const add = (geo, mat, p = part, o = {}) => { geo.translate(-pivot.x, -pivot.y, -pivot.z); return reg(mesh(geo, mat, group), p, o); };
    const main = add(gridGeometry(28, 8, (u, v, p) => { const q = bumperSurface(u * 2 - 1, v, front); p.set(q[0], q[1], q[2]); }), mats.paint);
    main.name = key;
    // dark lower lip
    add(gridGeometry(24, 2, (u, v, p) => { const t = (u * 2 - 1) * 0.93; const q = bumperSurface(t, 0.03 + v * 0.12, front, -0.004); p.set(q[0], q[1] - 0.045, q[2] + (front ? 0.02 : -0.02)); }), mats.black, part);
    // rub strip
    const stripMat = spec.id === '90s' ? mats.rubberTrim : mats.paint;
    add(gridGeometry(26, 1, (u, v, p) => { const q = bumperSurface(u * 2 - 1, 0.47 + v * 0.1, front, 0.012); p.set(q[0], q[1], q[2]); }), stripMat, part);
    if (spec.id === '90s') {
      add(gridGeometry(26, 1, (u, v, p) => { const q = bumperSurface(u * 2 - 1, 0.5 + v * 0.032, front, 0.02); p.set(q[0], q[1], q[2]); }), mats.chrome, part, { shadow: false });
    } else {
      // wide lower intake + fog lights
      add(gridGeometry(12, 3, (u, v, p) => { const q = bumperSurface((u * 2 - 1) * 0.52, 0.13 + v * 0.2, front, 0.008); p.set(q[0], q[1], q[2]); }), mats.black, part, { shadow: false });
      for (const sx of [-1, 1]) {
        const q = bumperSurface(sx * 0.67, 0.38, front, 0.016);
        const fog = mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.03, 18), mats.clearLens, group); fog.rotation.x = Math.PI / 2; fog.position.set(q[0], q[1], q[2]); fog.position.sub(pivot); reg(fog, part, { shadow: false });
        const fring = mesh(new THREE.TorusGeometry(0.056, 0.012, 6, 18), mats.black, group); fring.position.copy(fog.position); fring.rotation.x = 0; fring.position.add(v3(0, 0, dir * 0.012)); reg(fring, part, { shadow: false });
      }
    }
    // front license plate (the rear plate lives on the tail panel between the lamps)
    if (front) {
      const plate = mesh(new THREE.PlaneGeometry(0.42, 0.2), mats.plateF, group);
      plate.position.set(0, 0.52 - pivot.y, dir * 0.046); reg(plate, part, { shadow: false });
    }
    if (front) {
      const tow = mesh(new THREE.TorusGeometry(0.035, 0.012, 6, 16), mats.darkChrome, group); tow.position.set(-0.55, 0.47 - pivot.y, 0.055); tow.rotation.x = 0.2; reg(tow, part, { shadow: false });
    }
    // amber bumper side markers
    for (const sx of [-1, 1]) {
      const q = bumperSurface(sx * 0.88, 0.55, front, 0.02);
      const mk = mesh(rbox(0.035, 0.065, 0.14, 0.012, 2), front ? mats.amber : mats.redLens, group); mk.position.set(q[0] + sx * 0.015, q[1], q[2]); mk.position.sub(pivot); mk.rotation.y = sx * 0.5; reg(mk, part, { shadow: false });
    }
    hinges[key] = { group, pos: pivot, target: 0, axis: 'x' };
    return group;
  }
  makeBumper(true); makeBumper(false);

  // ---------- interior ----------
  {
    const ib = mesh(new THREE.BoxGeometry(1.62, 0.06, 2.0), mats.carpet); ib.position.set(0, 0.385, -0.16); root.add(ib);
    const shelf = mesh(new THREE.BoxGeometry(1.5, 0.045, 0.24), mats.interiorMain); shelf.position.set(0, spec.beltY - 0.03, spec.rearGlassBaseZ + 0.1); root.add(shelf);
    const firewall = mesh(new THREE.BoxGeometry(1.56, 0.52, 0.05), mats.interiorMain); firewall.position.set(0, 0.67, spec.wBaseZ - 0.08); root.add(firewall);
    // dashboard
    const dash = mesh(rbox(1.58, 0.21, 0.3, 0.075, 4), mats.dash); dash.position.set(0, 0.865, spec.wBaseZ - 0.22); root.add(dash);
    const knee = mesh(rbox(1.5, 0.18, 0.12, 0.05, 3), mats.dash); knee.position.set(0, 0.69, spec.wBaseZ - 0.38); root.add(knee);
    const bin = mesh(rbox(0.46, 0.13, 0.25, 0.05, 3), mats.dash); bin.position.set(-0.36, 0.95, spec.wBaseZ - 0.2); root.add(bin);
    const gauge = mesh(new THREE.PlaneGeometry(0.37, 0.12), mats.gauge); gauge.position.set(-0.36, 0.935, spec.wBaseZ - 0.326); gauge.rotation.y = Math.PI; root.add(gauge);
    // center stack + vents + radio
    const stack = mesh(rbox(0.3, 0.34, 0.08, 0.035, 2), mats.black); stack.position.set(0, 0.79, spec.wBaseZ - 0.385); stack.rotation.x = -0.12; root.add(stack);
    const radio = mesh(new THREE.PlaneGeometry(0.24, 0.12), mats.radio, root); radio.position.set(0, 0.865, spec.wBaseZ - 0.428); radio.rotation.y = Math.PI; root.add(radio);
    for (const x of [-0.56, 0.52]) { const vent = mesh(rbox(0.13, 0.075, 0.025, 0.02, 2), mats.black); vent.position.set(x, 0.88, spec.wBaseZ - 0.378); root.add(vent); }
    // center console, shifter, handbrake
    const cons = mesh(rbox(0.25, 0.3, 0.88, 0.055, 3), mats.dash); cons.position.set(0, 0.54, -0.14); root.add(cons);
    const armrest = mesh(rbox(0.23, 0.085, 0.34, 0.04, 3), mats.seatDark); armrest.position.set(0, 0.73, -0.34); root.add(armrest);
    const stalk = mesh(new THREE.CylinderGeometry(0.015, 0.022, 0.16, 10), mats.darkChrome); stalk.position.set(0, 0.77, 0.11); stalk.rotation.x = -0.2; root.add(stalk);
    const knob = mesh(new THREE.SphereGeometry(0.042, 14, 10), mats.seatDark); knob.position.set(0, 0.86, 0.085); knob.scale.y = 0.85; root.add(knob);
    // seats
    function seat(x, z, colorMat, darkMat, scaleW = 1) {
      const base = mesh(rbox(0.5 * scaleW, 0.17, 0.55, 0.07, 4), colorMat); base.position.set(x, 0.59, z); base.rotation.x = -0.06; root.add(base);
      const back = mesh(rbox(0.5 * scaleW, 0.68, 0.15, 0.065, 4), colorMat); back.position.set(x, 0.95, z - 0.3); back.rotation.x = -0.15; root.add(back);
      const hr = mesh(rbox(0.27 * scaleW, 0.19, 0.12, 0.055, 3), darkMat); hr.position.set(x, 1.31, z - 0.39); root.add(hr);
      for (const sx of [-1, 1]) { const bol = mesh(rbox(0.065, 0.58, 0.17, 0.03, 2), darkMat); bol.position.set(x + sx * 0.23 * scaleW, 0.95, z - 0.265); bol.rotation.x = -0.15; root.add(bol); }
      for (const sx of [-1, 1]) { const post = mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.1, 6), mats.darkChrome); post.position.set(x + sx * 0.085, 1.22, z - 0.37); root.add(post); }
    }
    seat(-0.38, -0.02, mats.seat, mats.seatDark);
    seat(0.38, -0.02, mats.seat, mats.seatDark);
    // rear bench
    const rb = mesh(rbox(1.38, 0.17, 0.55, 0.07, 4), mats.seat); rb.position.set(0, 0.59, -0.82); root.add(rb);
    const rback = mesh(rbox(1.4, 0.62, 0.15, 0.065, 4), mats.seat); rback.position.set(0, 0.94, -1.1); rback.rotation.x = -0.19; root.add(rback);
    for (const x of [-0.46, 0.46]) { const hr = mesh(rbox(0.27, 0.18, 0.12, 0.05, 3), mats.seatDark); hr.position.set(x, 1.28, -1.19); root.add(hr); }
    for (const x of [-0.7, 0.7]) { const bol = mesh(rbox(0.07, 0.54, 0.18, 0.03, 2), mats.seatDark); bol.position.set(x, 0.94, -1.06); bol.rotation.x = -0.19; root.add(bol); }
    // steering wheel
    const swTilt = new THREE.Group(); swTilt.position.set(-0.36, 0.985, spec.wBaseZ - 0.56); swTilt.rotation.x = -0.42; root.add(swTilt);
    const swSpin = new THREE.Group(); swTilt.add(swSpin);
    const rimMat = new THREE.MeshStandardMaterial({ color: 0x17191c, roughness: 0.62, metalness: 0.05 });
    const swRim = mesh(new THREE.TorusGeometry(0.175, 0.022, 10, 34), rimMat, swSpin); swRim.castShadow = true;
    for (const a of [Math.PI, -0.55, 0.55]) {
      const sp = mesh(rbox(0.17, 0.036, 0.022, 0.012, 2), mats.darkChrome, swSpin);
      sp.position.set(Math.cos(a) * 0.085, -Math.sin(a) * 0.085 + (a === Math.PI ? 0 : 0.02), 0); sp.rotation.z = a;
    }
    const hub = mesh(rbox(0.11, 0.1, 0.055, 0.035, 3), mats.black, swSpin); hub.position.z = 0.01; swSpin.add(hub);
    const horn = mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.012, 16), mats.chrome, swSpin); horn.rotation.x = Math.PI / 2; horn.position.z = 0.04;
    const col = mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.33, 12), mats.dash, swTilt); col.rotation.x = Math.PI / 2; col.position.z = 0.14;
    // rear view mirror + sun visors + dome light
    const rvm = mesh(rbox(0.22, 0.065, 0.03, 0.02, 2), mats.black); rvm.position.set(0, spec.roofY - 0.13, spec.roofFrontZ + 0.1); root.add(rvm);
    const rvglass = mesh(new THREE.PlaneGeometry(0.18, 0.045), mats.mirror, root); rvglass.position.set(0, spec.roofY - 0.13, spec.roofFrontZ + 0.084); rvglass.rotation.y = Math.PI; root.add(rvglass);
    for (const x of [-0.36, 0.36]) { const visor = mesh(rbox(0.44, 0.025, 0.17, 0.02, 2), mats.headliner); visor.position.set(x, spec.roofY - 0.055, spec.roofFrontZ + 0.02); visor.rotation.x = 0.16; root.add(visor); }
    hinges.steeringSpin = swSpin;
  }
  // seatbelt B-pillar trims
  for (const s of [-1, 1]) { const seatbelt = mesh(rbox(0.035, 0.62, 0.055, 0.014, 1), mats.black, root); seatbelt.position.set(s * (halfWAt(spec.bPillarZ) - 0.1), 0.97, spec.bPillarZ + 0.065); root.add(seatbelt); }

  // ---------- wheels + silver hubcaps over steel wheels ----------
  function buildWheel(style) {
    const R = spec.wheelR, W = spec.wheelW;
    const g = new THREE.Group();
    const tg = new THREE.CylinderGeometry(R, R, W, 28, 3); tg.rotateZ(Math.PI / 2);
    const tire = mesh(tg, [mats.tireTread, mats.rim, mats.rim], g); tire.castShadow = true;
    // rounded shoulders + sidewall rings
    for (const sx of [-1, 1]) {
      const sh = mesh(new THREE.TorusGeometry(R * 0.915, 0.035, 8, 26), mats.rubber, g); sh.rotation.y = Math.PI / 2; sh.position.x = sx * (W / 2 - 0.028); sh.castShadow = true;
      const sw = mesh(new THREE.TorusGeometry(R * 0.79, 0.012, 6, 26), mats.rubber, g); sw.rotation.y = Math.PI / 2; sw.position.x = sx * (W / 2 + 0.004);
      const rl = mesh(new THREE.TorusGeometry(R * 0.665, 0.016, 6, 26), mats.rimSide, g); rl.rotation.y = Math.PI / 2; rl.position.x = sx * (W / 2 + 0.008);
    }
    const hubcap = new THREE.Group();
    if (style === 'dish') {
      const pts = [[0, .03], [.05, .032], [.115, .025], [.18, .016], [.226, .006], [.24, -.006], [.232, -.022], [.205, -.028]].map(([r, a]) => new THREE.Vector2(r, a));
      const lg = new THREE.LatheGeometry(pts, 36); lg.rotateZ(-Math.PI / 2);
      const dish = mesh(lg, mats.hubcap, hubcap); dish.castShadow = true;
      const ring = mesh(new THREE.TorusGeometry(.206, .012, 8, 36), mats.hubcap, hubcap); ring.rotation.y = Math.PI / 2; ring.position.x = .024;
      const ring2 = mesh(new THREE.TorusGeometry(.105, .008, 6, 30), mats.chrome, hubcap); ring2.rotation.y = Math.PI / 2; ring2.position.x = .032;
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * TAU;
        const slot = mesh(rbox(0.012, 0.066, 0.03, 0.006, 1), mats.hubDark, hubcap);
        slot.position.set(.027, Math.cos(a) * .155, Math.sin(a) * .155); slot.rotation.x = a;
      }
      const cap = mesh(new THREE.CylinderGeometry(.058, .064, .026, 20), mats.chrome, hubcap); cap.rotation.z = Math.PI / 2; cap.position.x = .04;
      const badge = mesh(new THREE.CylinderGeometry(.03, .03, .03, 16), mats.hubDark, hubcap); badge.rotation.z = Math.PI / 2; badge.position.x = .045;
    } else {
      const back = mesh(new THREE.CylinderGeometry(.21, .21, .022, 28), mats.hubDark, hubcap); back.rotation.z = Math.PI / 2; back.position.x = -.004;
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * TAU + 0.22;
        const spoke = mesh(rbox(0.034, 0.16, 0.044, 0.014, 2), mats.hubcap, hubcap);
        spoke.position.set(.013, Math.cos(a) * .12, Math.sin(a) * .12); spoke.rotation.x = a; spoke.castShadow = true;
      }
      const ring = mesh(new THREE.TorusGeometry(.207, .023, 10, 36), mats.hubcap, hubcap); ring.rotation.y = Math.PI / 2; ring.position.x = .012;
      const cap = mesh(new THREE.CylinderGeometry(.056, .066, .04, 20), mats.hubcap, hubcap); cap.rotation.z = Math.PI / 2; cap.position.x = .026;
      const badge = mesh(new THREE.CylinderGeometry(.032, .032, .044, 16), mats.chrome, hubcap); badge.rotation.z = Math.PI / 2; badge.position.x = .03;
      for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU; const lug = mesh(new THREE.CylinderGeometry(.01, .01, .048, 8), mats.hubDark, hubcap); lug.rotation.z = Math.PI / 2; lug.position.set(.024, Math.cos(a) * .074, Math.sin(a) * .074); }
    }
    g.add(hubcap);
    return { group: g, hubcap };
  }

  return {
    spec, root, hinges, deformables, glassWindows, mats,
    wheelModel: { make: () => buildWheel(spec.hubStyle), style: spec.hubStyle },
    cameraMounts: {
      hood: { pos: v3(0, spec.hoodCowlY + 0.24, spec.hoodCowlZ - 0.03), look: v3(0, 0.88, spec.hoodNoseZ + 3.2) },
      interior: { pos: v3(-0.36, 1.14, -0.1), look: v3(-0.32, 1.03, 4.0) },
    },
  };
}
