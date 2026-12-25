import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Static batching helpers.
 *
 * The scene is authored as hundreds of individual little meshes (bolts, slats,
 * trim strips, seats...). They look great but each one is a draw call, which
 * murders mobile frame budgets. Anything that never moves relative to a common
 * parent can be baked together per material.
 *
 * Geometry is baked into `parent` local space, so the merged mesh is parented
 * to `parent` with an identity transform. Original meshes are removed and
 * their (non-shared) geometry disposed.
 */

const _rel = new THREE.Matrix4();
const _inv = new THREE.Matrix4();
const _whiteUv = new Float32Array(8);

function normaliseGeo(geo) {
  if (!geo.attributes.normal) geo.computeVertexNormals();
  if (!geo.attributes.uv) {
    const n = geo.attributes.position.count;
    const uv = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) { uv[i * 2] = _whiteUv[0]; }
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  }
  for (const name of Object.keys(geo.attributes)) {
    if (name !== 'position' && name !== 'normal' && name !== 'uv') geo.deleteAttribute(name);
  }
}

/** Merge `meshes` (already world matrices up to date) into `parent` by material. */
export function batchByMaterial(parent, meshes, opts = {}) {
  if (!meshes || meshes.length < 2) return { removed: 0, added: 0 };
  parent.updateWorldMatrix(true, false);
  _inv.copy(parent.matrixWorld).invert();

  const groups = new Map();
  for (const m of meshes) {
    if (!m.isMesh || m.isInstancedMesh || m.isSkinnedMesh) continue;
    if (!m.geometry || !m.material || Array.isArray(m.material)) continue;
    if (m.material.isShaderMaterial || m.userData.noBatch) continue;
    const key = m.material.uuid + '|' + (m.castShadow ? 1 : 0) + (m.receiveShadow ? 1 : 0) + '|' + (m.renderOrder || 0);
    let g = groups.get(key);
    if (!g) {
      g = { material: m.material, cast: m.castShadow, receive: m.receiveShadow, order: m.renderOrder || 0, items: [] };
      groups.set(key, g);
    }
    g.items.push(m);
  }

  const minCount = opts.minCount ?? 2;
  let removed = 0, added = 0, trisBefore = 0, trisAfter = 0;

  for (const g of groups.values()) {
    if (g.items.length < minCount) continue;
    let geos = [];
    let ok = true;
    for (const m of g.items) {
      _rel.multiplyMatrices(_inv, m.matrixWorld);
      const geo = m.geometry.clone();
      geo.applyMatrix4(_rel);
      normaliseGeo(geo);
      if (!geo.index) ok = false;
      geos.push(geo);
    }
    // mergeGeometries needs a consistent indexed / non-indexed layout
    if (!ok) geos = geos.map((geo) => (geo.index ? geo.toNonIndexed() : geo));

    let merged = null;
    try {
      merged = mergeGeometries(geos, false);
    } catch (err) {
      merged = null;
    }
    for (const geo of geos) geo.dispose();
    if (!merged) continue;
    merged.computeBoundingSphere();
    merged.computeBoundingBox();

    for (const m of g.items) {
      if (m.parent) m.parent.remove(m);
      if (!m.geometry.userData.shared) m.geometry.dispose();
      removed++;
    }
    const mesh = new THREE.Mesh(merged, g.material);
    mesh.castShadow = g.cast;
    mesh.receiveShadow = g.receive;
    mesh.renderOrder = g.order;
    mesh.name = `${opts.name || parent.name || 'batch'}`;
    mesh.frustumCulled = true;
    parent.add(mesh);
    added++;
    trisAfter += merged.index ? merged.index.count / 3 : merged.attributes.position.count / 3;
  }
  return { removed, added, trisBefore, trisAfter };
}

/**
 * Walk `root`, skipping any nodes in `skipRoots` (and their subtrees), and bake
 * every remaining mesh by material. A skip node is usually an animated pivot,
 * a deformable panel mesh, or a glass pane that lives under a moving hinge.
 */
export function batchTree(root, skipRoots = null, opts = {}) {
  root.updateMatrixWorld(true);
  const meshes = [];
  const walk = (node) => {
    if (skipRoots && node !== root && skipRoots.has(node)) return;
    if (node.isMesh && !node.isInstancedMesh && !node.isSkinnedMesh) meshes.push(node);
    for (const c of node.children) walk(c);
  };
  walk(root);
  return batchByMaterial(root, meshes, opts);
}
