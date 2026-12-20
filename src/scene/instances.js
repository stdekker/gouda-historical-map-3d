import * as THREE from 'three';
import { EAVE, HOUSES } from './geometry.js';
import { dressWindow } from './windows.js';
import { facadeShadows, instanceCells, selectInstances, splitTrees, NEIGHBOURHOOD, STREET } from './visibility.js';
import { ageFacade, streetJoinery } from './street.js';
import { textureTree } from './streetTrees.js';
import { occlude } from './occlusion.js';

const TINTED = new Set(['wall', 'roof', 'shutter_green', 'shutter_red', 'door_green', 'timber', 'oak']);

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
        if (colored && !material.map && HOUSES[name] && TINTED.has(material.name)) material.color.set('#ffffff');
        const geometry = o.geometry.clone().applyMatrix4(o.matrixWorld);
        if (tree) textureTree(name, geometry, material);
        if (HOUSES[name]) {
          dressWindow(geometry, material, name);
          ageFacade(geometry, material);
          const [, width, eaves, rise] = HOUSES[name];
          const p = geometry.attributes.position;
          if (name === 'house_b' && material.name === 'trim') {
            // After window trim removal, only the step caps sit above the front eaves.
            const colors = new THREE.BufferAttribute(new Float32Array(p.count * 3), 3);
            const brick = new THREE.Color('#894e3a');
            for (let i = 0; i < p.count; i++) {
              const tint = p.getX(i) > 0 && p.getY(i) > eaves ? brick : material.color;
              colors.setXYZ(i, tint.r, tint.g, tint.b);
            }
            geometry.setAttribute('color', colors);
            material.color.setScalar(1);
            material.vertexColors = true;
          }
          for (let i = 0; i < p.count; i++) {
            const z = p.getZ(i), excess = Math.abs(z) - width / 2 - EAVE;
            if (excess <= 0) continue;
            // Pull in the roof and bargeboards along the pitch.
            p.setZ(i, z - Math.sign(z) * excess);
            if (material.name === 'roof' || material.name === 'oak')
              p.setY(i, p.getY(i) + excess * rise * 2 / width);
          }
          geometry.computeBoundingBox();
          geometry.computeBoundingSphere();
          // Keep the street-facing surfaces of frames, cornices and timberwork
          // at every distance. Only their thickness needs a close-range batch.
          if (geometry.index && ['trim', 'oak'].includes(material.name)) {
            const faces = [], returns = [];
            const index = geometry.index.array;
            for (let i = 0; i < index.length; i += 3) {
              const target = geometry.attributes.normal.getX(index[i]) > 0.99 ? faces : returns;
              target.push(index[i], index[i + 1], index[i + 2]);
            }
            if (faces.length && returns.length) {
              const sides = geometry.clone().setIndex(returns);
              parts.push({ geometry: sides, material, range: NEIGHBOURHOOD });
              geometry.setIndex(faces);
            }
          }
        }
        // After the facade and window hooks, so they chain. Glass keeps its own shader.
        if (HOUSES[name] && material.name !== 'window') occlude(material, HOUSES[name][2]);
        else if (name === 'wall_segment' || name === 'tower') occlude(material);
        parts.push({ geometry, material });
      });
      if (HOUSES[name]) {
        const material = new THREE.MeshStandardMaterial({ vertexColors: true, name: 'joinery' });
        parts.push({ geometry: streetJoinery(name), material, range: STREET });
      }
      partsCache.set(key, parts);
    }
    return partsCache.get(key);
  }

  /** One InstancedMesh per part of an asset; colorFor(materialName, i) may return a THREE.Color. */
  function instanced(name, matrices, colorFor) {
    const group = new THREE.Group();
    if (!matrices.length) return group;
    for (const { geometry, material, range } of meshParts(name, !!colorFor)) {
      const mesh = new THREE.InstancedMesh(geometry, material, matrices.length);
      mesh.userData.own = true;          // instance buffers only; geometry is shared
      mesh.userData.range = range;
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
export function trackInstances(group, matrices, records, cards, range) {
  const box = new THREE.Box3();
  for (const mesh of group.children) {
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    box.union(mesh.geometry.boundingBox);
  }
  const tmp = new THREE.Box3();
  const cells = instanceCells(matrices, (m) => tmp.copy(box).applyMatrix4(m), range?.size);
  const indices = [];
  const distant = records ? [] : null;
  const far = [];
  const street = group.userData?.streetTree && { matrices, active: new Uint8Array(matrices.length), indices: [] };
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
    const changed = selectInstances(cells, indices, planes, light, floor, pad, reflect, cameraPosition, distant, range);
    if (cards || street) {
      if (!splitTrees(cells, cameraPosition, indices, cards ? far : null, changed, street)) return false;
    } else if (!changed) return false;
    if (cards) {
      const { mesh, greens } = cards;
      mesh.count = far.length;
      far.forEach((source, i) => {
        mesh.setMatrixAt(i, matrices[source]);
        mesh.setColorAt(i, greens[source]);
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
    if (records) {
      active.length = indices.length;
      indices.forEach((source, i) => { active[i] = records[source]; });
    }
    for (const { mesh, colors, shadows } of parts) {
      const selected = mesh.userData.streetTree ? street.indices : indices;
      mesh.count = selected.length;
      shadows?.(mesh.count, distant.length);
      selected.forEach((source, i) => {
        mesh.setMatrixAt(i, matrices[source]);
        if (colors) mesh.instanceColor.copyAt(i, colors, source);
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (colors) mesh.instanceColor.needsUpdate = true;
    }
    return true;
  };
}
