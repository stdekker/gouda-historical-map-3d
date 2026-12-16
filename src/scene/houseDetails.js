import * as THREE from 'three';
import { box, HOUSES, VARIANTS, rng } from './geometry.js';
import { crossWindowMaterial } from './windows.js';
import { STREET, NEIGHBOURHOOD } from './visibility.js';
import { boards, tradeSigns, climbingPlant } from './street.js';

// One coloured box batch for the masonry, joinery and ironwork of the street.
const brick = '#894e3a', lime = '#d9c9a7', iron = '#332b26';
export const paint = ['#364b40', '#73382c', '#574438', '#38444a'];
const cube = new THREE.BoxGeometry();
const pane = new THREE.PlaneGeometry();
const glazing = crossWindowMaterial();
const timber = new THREE.MeshStandardMaterial({ map: boards, roughness: 0.9 });
const barrel = new THREE.LatheGeometry([
  [0.01, -0.05], [0.25, -0.05], [0.31, 0.38], [0.25, 0.82], [0.01, 0.82],
].map(([r, y]) => new THREE.Vector2(r, y)), 12);
const hoop = new THREE.CylinderGeometry(0.28, 0.28, 0.045, 12, 1, true);

// Vermeer's Little Street: limewashed jambs under a shared brick wall.
// Cut the arch out of a textured panel so the passage remains visible.
function gateFacing(arched) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d'), random = rng(1658);
  ctx.fillStyle = '#bda68b';
  ctx.fillRect(0, 0, 256, 512);
  for (let row = 0; row < 42; row++) {
    for (let x = -(row % 2) * 18; x < 256; x += 36) {
      ctx.fillStyle = ['#904c35', '#99563e', '#80452f', '#a4674e'][Math.floor(random() * 4)];
      ctx.fillRect(x, row * 12.5, 35, 11.5);
    }
  }
  for (let x = 0; x < 256; x += 4) {
    ctx.fillStyle = 'rgba(255,244,215,0.89)';
    ctx.fillRect(x, 151 + random() * 12, 4, 370);
  }
  ctx.beginPath();
  ctx.moveTo(36, 512);
  if (arched) {
    ctx.lineTo(36, 228);
    ctx.ellipse(128, 228, 92, 82, 0, Math.PI, 2 * Math.PI);
  } else {
    ctx.lineTo(36, 172);
    ctx.lineTo(220, 172);
  }
  ctx.lineTo(220, 512);
  ctx.lineWidth = 19;
  ctx.strokeStyle = arched ? '#d5c6a9' : '#705443';
  ctx.stroke();
  ctx.globalCompositeOperation = 'destination-out';
  ctx.fill();
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return new THREE.MeshStandardMaterial({ map, alphaTest: 0.5, side: THREE.DoubleSide });
}
const facings = [gateFacing(false), gateFacing(true)];
const finish = new THREE.MeshStandardMaterial({ roughness: 0.9 });

export function houseDetails({ houses, corners, gates, fp }, bases, ground, matrix, flues) {
  const windows = [], owners = [], doors = [], doorColors = [];
  const signs = tradeSigns.map(() => []), ivy = [], barrels = [], hoops = [];
  const solid = { parts: [], colors: [] };
  const middle = { parts: [], colors: [], range: NEIGHBOURHOOD };
  const close = { parts: [], colors: [], range: STREET };
  let base;
  function block(x, y, z, depth, height, width, color, tier = middle) {
    tier.parts.push(matrix(x, y, z, 0, depth, height, width).premultiply(base));
    tier.colors.push(color);
  }
  houses.forEach((house, i) => {
    const [x, z, rot, variant, hs, sx] = house;
    const [depth, width, eaves, rise] = HOUSES[VARIANTS[variant]];
    const random = rng(Math.round(x * 103 + z * 71));
    const wood = paint[Math.floor(random() * paint.length)];
    base = bases[i];
    for (const f of flues[variant]) {
      // Soot-black lining just below the lip, centred on the smoke origin.
      block(f.x, f.y - 0.035, f.z, 0.46, 0.06, 0.58, '#080706');
      if (VARIANTS[variant] === 'house_c') {
        for (const side of [-1, 1]) {
          block(f.x + side * 0.35, f.y + 0.01, f.z, 0.25, 0.1, 1.1, lime);
          block(f.x, f.y + 0.01, f.z + side * 0.415, 0.45, 0.1, 0.27, lime);
        }
      }
    }
    const front = depth / 2;
    const accent = rng(Math.round(x * 181 - z * 239));
    if (variant === 0 && accent() < 0.36) {
      block(front + 0.54, 3.46, -1.52, 1.14, 0.07, 0.075, iron, close);
      for (const offset of [0.47, 0.91])
        block(front + offset, 3.32, -1.52, 0.035, 0.26, 0.035, iron, close);
      const sign = signs[Math.floor(accent() * signs.length)];
      sign.push(matrix(front + 0.69, 2.85, -1.52, 0, 0.66, 0.72, 1).premultiply(base));
    }
    if (accent() < 0.13)
      ivy.push(matrix(-front - 0.055, 1.27, width / 2 - 0.58, -Math.PI / 2, 1.1, 2.72, 1).premultiply(base));
    if (variant === 2 && random() < 0.4) {
      // Build just the stepped verge over the existing pitched gable.
      const steps = 4 + Math.floor(random() * 3);
      const run = width / (2 * steps + 1), pitch = rise * 2 / width;
      for (let k = -steps; k <= steps; k++) {
        const low = eaves + rise - (Math.abs(k) + 0.5) * run * pitch;
        const h = run * pitch + 0.37;
        block(front + 0.13, low + h / 2, k * run, 0.36, h, run, brick, solid);
        block(front + 0.13, low + h + 0.05, k * run, 0.42, 0.1, run + 0.05, brick);
      }
    }
    // Vary the attic trim without covering the existing loading hatches.
    if (random() < 0.55) {
      block(front + 0.06, eaves + 0.1, 0, 0.15, 0.14, width - 0.26, variant ? lime : wood);
      for (const s of [-1, 1]) {
        block(front + 0.07, eaves + 1, s * 1.12, 0.09, 0.55, 0.08, iron, close);
        block(front + 0.08, eaves + 1, s * 1.12, 0.09, 0.09, 0.32, iron, close);
      }
    }
    for (const side of corners.get(house) || []) {
      const edge = width / 2;
      const bays = Math.max(2, Math.floor(depth * house[5] / 3.2));
      for (let b = 0; b < bays; b++) {
        const u = depth * ((b + 0.5) / bays - 0.5);
        for (const y of variant === 1 ? [2, 5] : [1.85]) {
          windows.push(matrix(u, y, side * (edge + 0.009), side > 0 ? 0 : Math.PI, 1.23, 1.62, 1).premultiply(base));
          owners.push(i);
          block(u, y - 0.84, side * (edge + 0.025), 1.39, 0.085, 0.14, lime, close);
          if (y <= 2) for (const s of [-1, 1])
            block(u + s * 0.89, y - 0.29, side * (edge + 0.05), 0.5, 0.96, 0.07, wood);
        }
      }
    }

    // Alternate the yard door and cross-window, independent of the street layout.
    const door = (random() < 0.5 ? -1 : 1) * width * 0.22;
    function rearWindow(y, offset, w, h) {
      windows.push(matrix(-front - 0.009, y, offset, -Math.PI / 2, w, h, 1).premultiply(base));
      owners.push(i);
      block(-front - 0.025, y - h / 2 - 0.03, offset, 0.14, 0.085, w + 0.17, '#ac987e', close);
    }
    block(-front - 0.03, 1.21, door, 0.08, 2.42, 1.24, lime);
    doors.push(matrix(-front - 0.08, 1.16, door, -Math.PI / 2, 1.04, 2.32, 1).premultiply(base));
    doorColors.push(wood);
    block(-front - 0.12, 1.08, door + 0.36, 0.08, 0.12, 0.1, iron, close);
    rearWindow(1.86, -door, 1.48, 1.58);
    if (variant === 1) for (const s of [-1, 1]) rearWindow(5, s * door, 1.24, 1.56);
    rearWindow(eaves + 1.24, 0, 0.94, 1.18);

    // Keep furniture at human scale and set it on the ground at each entrance.
    function furnishing(side, offset, reach, span) {
      const p = new THREE.Vector3(side * front, 0, offset).applyMatrix4(bases[i]);
      const start = 0.175 * sx + 0.06; // beyond this house's roof and clearance
      const d = side * (start + reach) / 2;
      const site = box(p.x + d * Math.cos(rot), p.z - d * Math.sin(rot), -rot,
        (reach - start) / 2, span / 2, 'furniture');
      if (fp.hit(site)) return false;
      base = matrix(p.x, ground(site.x, site.z), p.z, rot);
      return true;
    }
    const streetDoor = -width * (variant === 0 ? 0.25 : 0.225);
    if (accent() < 0.13 && furnishing(-1, -width / 2 + 0.49, 0.82, 0.68)) {
      barrels.push(matrix(-0.45, 0, 0, 0).premultiply(base));
      for (const y of [0.13, 0.64]) hoops.push(matrix(-0.45, y, 0, 0).premultiply(base));
    }
    const stepSide = random() < 0.5 ? -1 : 1;
    if (random() < 0.7 && furnishing(stepSide, stepSide > 0 ? streetDoor : door, 0.66, 1.38)) {
      block(stepSide * 0.33, 0.03, 0, 0.66, 0.22, 1.38, '#958779', close);
      if (hs > 1 && random() < 0.55)
        block(stepSide * 0.17, 0.21, 0, 0.34, 0.14, 1.28, '#b6a897', close);
    }
    // The shop counter already projects beneath its front window.
    const benchSide = variant === 0 || random() < 0.5 ? -1 : 1;
    if (random() < 0.34 && furnishing(benchSide, benchSide > 0 ? -streetDoor : -door, 0.56, 1.74)) {
      block(benchSide * 0.33, 0.46, 0, 0.46, 0.09, 1.74, '#92603c');
      for (const s of [-1, 1])
        block(benchSide * 0.33, 0.17, s * 0.66, 0.36, 0.5, 0.12, wood);
    }
  });
  const panels = [[], []];
  for (const { x, z, rot, width } of gates) {
    base = matrix(x, ground(x, z), z, rot);
    const random = rng(Math.round(x * 53 + z * 37));
    const arched = random() < 0.75;
    const height = 3.24 + random() * 0.23, opening = width * 0.72;
    const h = height * (arched ? 0.72 : 0.67);
    panels[Number(arched)].push(matrix(0.19, height / 2 - 0.08, 0, Math.PI / 2, width, height, 1).premultiply(base));
    for (const s of [-1, 1])
      block(0, h / 2 - 0.08, s * width * 0.43, 0.36, h, width * 0.14, lime);
    block(0, (height + h) / 2 - 0.08, 0, 0.36, height - h, width, brick);
    block(0, height - 0.05, 0, 0.46, 0.1, width, '#743e2d');
    block(0.02, -0.02, 0, 0.4, 0.12, opening, '#998770');

    // Swing some doors into the passage around the left jamb.
    const angle = random() < (arched ? 0.16 : 0.72) ? 1.42 : 0;
    base.multiply(matrix(0.06, 0, opening / 2, angle))
      .multiply(matrix(0, 0, -opening / 2, 0));
    const wood = ['#49382e', '#443d31', '#393e32', '#594335'];
    block(0, h / 2 - 0.06, 0, 0.06, h, opening, iron, solid);
    for (let k = 0; k < 6; k++)
      block(0.04, h / 2 - 0.06, (k - 2.5) * opening / 6, 0.03, h, opening / 6 - 0.008, wood[Math.floor(random() * 4)], close);
    for (const y of [0.36, 1.58])
      block(0.07, y, opening * 0.22, 0.04, 0.055, opening * 0.55, iron, close);
    block(0.09, 1, -opening * 0.35, 0.08, 0.12, 0.08, '#ad8950', close);
  }
  function batch(geometry, material, matrices, tints) {
    const mesh = new THREE.InstancedMesh(geometry, material, matrices.length);
    mesh.userData.own = true;
    mesh.receiveShadow = true;
    matrices.forEach((m, i) => {
      mesh.setMatrixAt(i, m);
      if (tints) mesh.setColorAt(i, new THREE.Color(tints[i]));
    });
    // Capture the entire town before trackInstances selects the first visible subset.
    mesh.computeBoundingSphere();
    return { mesh, parts: matrices };
  }
  const batches = [];
  for (const { parts, colors, range } of [solid, middle, close])
    if (parts.length) batches.push({ ...batch(cube, finish, parts, colors), range });
  if (doors.length) batches.push(batch(pane, timber, doors, doorColors));
  signs.forEach((parts, i) => {
    if (parts.length) batches.push({ ...batch(pane, tradeSigns[i], parts), range: STREET });
  });
  if (ivy.length) batches.push({ ...batch(pane, climbingPlant, ivy), range: STREET });
  if (barrels.length) {
    batches.push({ ...batch(barrel, timber, barrels, barrels.map(() => '#92613d')), range: STREET });
    batches.push({ ...batch(hoop, finish, hoops, hoops.map(() => iron)), range: STREET });
  }
  if (windows.length) batches.push({ ...batch(pane, glazing, windows), owners });
  panels.forEach((parts, i) => {
    if (parts.length) batches.push(batch(pane, facings[i], parts));
  });
  return batches;
}
