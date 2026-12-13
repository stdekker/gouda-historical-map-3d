import * as THREE from 'three';
import { facadeShadows, instanceCells, selectInstances, splitTrees } from './visibility.js';

const TINTED = new Set(['wall', 'roof']);
// Sunlit olive, shaded leaves and warm bark sampled from colors_trees_water_sky.jpg.
const TREE_COLORS = new Map([
  ['foliage', '#72684e'], ['foliage_dark', '#4d462f'], ['leaf', '#635c41'],
  ['bark', '#64492e'], ['wood', '#3e2c18'],
]);

// Cache by source model so future detail levels can share the same placement.
export function createInstancer(assets) {
  const partsCache = new Map();
  /** Asset -> [{geometry, material}] with transforms baked in (cached). */
  function meshParts(name, colored) {
    const root = assets[name];
    const tree = name === 'tree' || name.startsWith('linde_');
    const key = root.uuid + ':' + colored;
    if (!partsCache.has(key)) {
      root.updateMatrixWorld(true);
      const parts = [];
      root.traverse((o) => {
        if (!o.isMesh) return;
        const material = o.material.clone();
        if (tree && TREE_COLORS.has(material.name)) material.color.set(TREE_COLORS.get(material.name));
        if (colored && TINTED.has(material.name)) material.color.set('#ffffff');
        parts.push({ geometry: o.geometry.clone().applyMatrix4(o.matrixWorld), material });
      });
      partsCache.set(key, parts);
    }
    return partsCache.get(key);
  }

  /** One InstancedMesh per part of an asset; colorFor(materialName, i) may return a THREE.Color. */
  function instanced(name, matrices, colorFor) {
    const group = new THREE.Group();
    if (!matrices.length) return group;
    for (const { geometry, material } of meshParts(name, !!colorFor)) {
      const mesh = new THREE.InstancedMesh(geometry, material, matrices.length);
      mesh.userData.own = true;          // instance buffers only; geometry is shared
      matrices.forEach((m, i) => {
        mesh.setMatrixAt(i, m);
        const c = colorFor?.(material.name, i);
        if (c) mesh.setColorAt(i, c);
      });
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.computeBoundingSphere();
      group.add(mesh);
    }
    return group;
  }
  return instanced;
}

// Only omit known facade details. New materials cast full shadows by default.
const FACADE = new Set(['trim', 'iron', 'window', 'shutter_green', 'shutter_red', 'door_green', 'batten', 'oak']);

// Keep full-model bounds for Three's camera, shadow and picking tests.
// Compact the same source indices into every part, including colours and debug IDs.
export function trackInstances(group, matrices, records, cards) {
  const box = new THREE.Box3();
  for (const mesh of group.children) {
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    box.union(mesh.geometry.boundingBox);
  }
  const tmp = new THREE.Box3();
  const cells = instanceCells(matrices, (m) => tmp.copy(box).applyMatrix4(m));
  const indices = [];
  const distant = records ? [] : null;
  const far = [];
  const active = records?.slice();
  const parts = group.children.map((mesh) => {
    if (records) mesh.userData.houses = active;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.instanceColor?.setUsage(THREE.DynamicDrawUsage);
    const shadows = records && FACADE.has(mesh.material.name) ? facadeShadows(mesh) : null;
    return { mesh, shadows, colors: mesh.instanceColor?.clone() };
  });
  if (cards) group.add(cards.mesh);
  return (planes, light, floor, pad, reflect, cameraPosition) => {
    const changed = selectInstances(cells, indices, planes, light, floor, pad, reflect, records ? cameraPosition : null, distant);
    if (cards) {
      if (!splitTrees(cells, cameraPosition, indices, far, changed)) return false;
      const { mesh, greens } = cards;
      mesh.count = far.length;
      far.forEach((source, i) => {
        mesh.setMatrixAt(i, matrices[source]);
        mesh.setColorAt(i, greens[source]);
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    } else if (!changed) return false;
    if (records) {
      active.length = indices.length;
      indices.forEach((source, i) => { active[i] = records[source]; });
    }
    for (const { mesh, colors, shadows } of parts) {
      mesh.count = indices.length;
      shadows?.(mesh.count, distant.length);
      indices.forEach((source, i) => {
        mesh.setMatrixAt(i, matrices[source]);
        if (colors) mesh.instanceColor.copyAt(i, colors, source);
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (colors) mesh.instanceColor.needsUpdate = true;
    }
    return true;
  };
}
