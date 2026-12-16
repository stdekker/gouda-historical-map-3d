import * as THREE from 'three';
import { HOUSES, rng } from './geometry.js';

// Centre across the gable, sill, clear width and height in the authored GLBs.
export const brickWindows = {
  house_b: [[1.3, 1.35, 1.3, 1.85], [1.365, 4.2, 1.15, 1.7],
    [-1.365, 4.2, 1.15, 1.7], [0, 8.5, 0.7, 0.9]],
  house_c: [[1.125, 1, 1.7, 1.35]],
};

function stripWindowTrim(geometry, front, windows) {
  // Remove only the flat painted crosses and surrounds. Keep doors and copings.
  const p = geometry.attributes.position, indices = geometry.index.array, keep = [];
  for (let i = 0; i < indices.length; i += 3) {
    const tri = indices.subarray(i, i + 3);
    if (windows.some(([z, y, w, h]) => tri.every(k =>
      p.getX(k) > front && Math.abs(p.getZ(k) - z) < w / 2 + 0.125 &&
      p.getY(k) > y - 0.125 && p.getY(k) < y + h + 0.105))) continue;
    keep.push(...tri);
  }
  geometry.setIndex(keep);
}

// BOEi kruiskozijn reference. Bake the lead, reflections and hardware once.
const textures = new Map();
function texture(kind) {
  if (textures.has(kind)) return textures.get(kind);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d');
  function rect(color, x, y, w, h) {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  }
  if (kind === 'shutter') {
    rect('#fff', 0, 0, 256, 256);
    for (const x of [0, 84, 169, 253]) rect('#989898', x, 0, 3, 256);
    for (const y of [42, 206]) {
      rect('#cacaca', 0, y - 14, 256, 38);
      rect('#484848', 0, y, 212, 9);
      rect('#484848', 193, y - 4, 12, 17);
      for (const x of [18, 88, 154]) rect('#bbb', x, y + 2, 5, 5);
    }
  } else {
    const random = rng(1650);
    rect('#181d20', 0, 0, 256, 256);
    for (let col = 0; col < 8; col++) for (let row = 0; row < 10; row++) {
      const x = col * 32, y = row * 25.6;
      const v = Math.round(44 + 36 * (1 - row / 10) + random() * 26);
      rect(`rgb(${v - 13},${v + 1},${v + 9})`, x + 1.5, y + 1.5, 29, 22.6);
      rect('rgba(224,241,245,0.27)', x + 2, y + 2, 28, 1.5);
    }
    if (kind === 'cross') {
      for (const x of [0, 121, 242]) {
        rect('#79674d', x, 0, 14, 256);
        rect('#ddcda9', x, 0, 11, 256);
      }
      for (const y of [0, 96, 242]) {
        rect('#695844', 0, y, 256, 14);
        rect('#e6d6b3', 0, y, 256, 10);
      }
    }
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  if (kind === 'glass') map.wrapS = map.wrapT = THREE.RepeatWrapping;
  textures.set(kind, map);
  return map;
}

export function crossWindowMaterial() {
  return new THREE.MeshStandardMaterial({ map: texture('cross'), roughness: 0.32 });
}

// The house GLBs store each front opening as four unshared corners, bottom first.
export function dressWindow(geometry, material, name) {
  const windows = brickWindows[name], front = HOUSES[name][0] / 2;
  if (windows && material.name === 'trim') stripWindowTrim(geometry, front, windows);
  const shutter = material.name.startsWith('shutter_');
  if (!shutter && material.name !== 'window') return;
  const p = geometry.attributes.position;
  const uv = new THREE.BufferAttribute(new Float32Array(p.count * 2), 2);
  const opening = new THREE.BufferAttribute(new Float32Array(p.count * 3), 3);
  const size = new THREE.BufferAttribute(new Float32Array(p.count * 2), 2);
  for (let i = 0; i < p.count; i += 4) {
    const bottom = p.getY(i), height = p.getY(i + 2) - bottom;
    const width = Math.abs(p.getZ(i) - p.getZ(i + 1));
    if (shutter) {
      p.setY(i + 2, bottom + height * 0.62);
      p.setY(i + 3, bottom + height * 0.62);
      // The outside edge stands slightly proud of the wall.
      const edge = i % 8 === 0 ? i : i + 1;
      p.setX(edge, p.getX(edge) + 0.17);
      p.setX(i + 3 - (edge - i), p.getX(edge));
    }
    const inset = !shutter && windows?.some(([z, y]) =>
      Math.abs(bottom - y) < 0.01 && Math.abs(p.getZ(i) - width / 2 - z) < 0.01);
    if (inset) for (let k = 0; k < 4; k++) {
      p.setXYZ(i + k, front + 0.009, p.getY(i + k) + (k < 2 ? -0.12 : 0.1),
        p.getZ(i + k) + (k === 0 || k === 3 ? 0.12 : -0.12));
      size.setXY(i + k, width + 0.24, height + 0.22);
    }
    // The shallow fanlight above the door uses just the upper pair of lights.
    const fanlight = windows && !shutter && !inset;
    const u = shutter || windows ? 1 : Math.round(width * 6) / 8;
    const v = shutter || windows ? 1 : Math.round(height * 6) / 10;
    const reverse = shutter && i % 8 === 0;
    uv.setXY(i, reverse ? u : 0, fanlight ? 0.61 : 0);
    uv.setXY(i + 1, reverse ? 0 : u, fanlight ? 0.61 : 0);
    uv.setXY(i + 2, reverse ? 0 : u, v);
    uv.setXY(i + 3, reverse ? u : 0, v);
    // Keep room coordinates independent of the repeating leaded-glass pattern.
    for (let k = 0; k < 4; k++)
      opening.setXYZ(i + k, k === 1 || k === 2 ? 1 : 0, k >= 2 ? 1 : 0, i / 4);
  }
  geometry.setAttribute('uv', uv);
  if (shutter) geometry.computeVertexNormals();
  if (!shutter) geometry.setAttribute('opening', opening).setAttribute('openingSize', size);
  material.color.setScalar(1);
  material.map = texture(shutter ? 'shutter' : windows ? 'cross' : 'glass');
}
