// Cells only select instances. The renderer still draws one batch per model part.
const CELL = 64;

export function instanceCells(matrices, boundsAt, size = CELL) {
  const cells = new Map();
  matrices.forEach((matrix, i) => {
    const e = matrix.elements;
    const key = Math.floor(e[12] / size) + ',' + Math.floor(e[14] / size);
    const { min, max } = boundsAt(matrix);
    let cell = cells.get(key);
    if (!cell) {
      cell = { min: { x: min.x, y: min.y, z: min.z }, max: { x: max.x, y: max.y, z: max.z }, indices: [] };
      cells.set(key, cell);
    }
    for (const axis of ['x', 'y', 'z']) {
      cell.min[axis] = Math.min(cell.min[axis], min[axis]);
      cell.max[axis] = Math.max(cell.max[axis], max[axis]);
    }
    cell.indices.push(i);
  });
  return [...cells.values()];
}

// Test the box swept along the light rays down to the lowest shadow receiver.
// Pad by two shadow texels for filtered edges. Near the horizon keep all casters.
export function inView({ min, max }, planes, light, floor, pad, reflect = false) {
  if (light.y <= 0.02) return true;
  // A rooftop above the screen can still appear in the canal below it.
  const bottom = reflect ? Math.min(min.y, -max.y) : min.y;
  const reach = Math.max(0, max.y - floor) / light.y;
  for (const { normal: n, constant } of planes) {
    const d = n.x * (n.x > 0 ? max.x : min.x) + n.y * (n.y > 0 ? max.y : bottom)
      + n.z * (n.z > 0 ? max.z : min.z) + constant;
    const slope = n.x * light.x + n.y * light.y + n.z * light.z;
    if (d + pad < Math.min(0, slope * reach)) return false;
  }
  return true;
}

// Keep fine facade shadows if the cell or its projected shadow can reach
// the camera neighbourhood. Hysteresis avoids repeated repacking on small pans.
function detailed(cell, camera, light, floor) {
  if (!camera || light.y <= 0.02) return true;
  const { min, max } = cell;
  const reach = Math.max(0, max.y - floor) / light.y;
  const dx = -light.x * reach, dz = -light.z * reach;
  const x = Math.max(0, min.x + Math.min(0, dx) - camera.x, camera.x - max.x - Math.max(0, dx));
  const y = Math.max(0, floor - camera.y, camera.y - max.y);
  const z = Math.max(0, min.z + Math.min(0, dz) - camera.z, camera.z - max.z - Math.max(0, dz));
  const radius = cell.detail ? 280 : 240;
  return x*x + y*y + z*z <= radius*radius;
}

// Measure to the nearest point of each detail cell, including camera altitude.
export const STREET = { enter: 45, exit: 55, size: 12 };
export const NEIGHBOURHOOD = { enter: 150, exit: 175, size: 24 };

function inRange(cell, camera, range) {
  const { min, max } = cell;
  const x = Math.max(0, min.x - camera.x, camera.x - max.x);
  const y = Math.max(0, min.y - camera.y, camera.y - max.y);
  const z = Math.max(0, min.z - camera.z, camera.z - max.z);
  const radius = cell.inRange ? range.exit : range.enter;
  return x*x + y*y + z*z <= radius*radius;
}

export function selectInstances(cells, indices, planes, light, floor, pad, reflect, camera, distant, range) {
  let changed = false;
  for (const cell of cells) {
    if (range) cell.inRange = inRange(cell, camera, range);
    const visible = (!range || cell.inRange) && inView(cell, planes, light, floor, pad, reflect);
    const detail = visible && (!distant || detailed(cell, camera, light, floor));
    if (cell.visible !== visible || cell.detail !== detail) changed = true;
    cell.visible = visible;
    cell.detail = detail;
  }
  if (changed) {
    indices.length = 0;
    if (distant) distant.length = 0;
    for (const cell of cells) {
      if (cell.visible) (cell.detail || !distant ? indices : distant).push(...cell.indices);
    }
    indices.sort((a, b) => a - b);
    if (distant) indices.push(...distant.sort((a, b) => a - b));
  }
  return changed;
}

// Three draws the first count instances. Restore the full batch for picking,
// reflections and colour passes without swapping or re-uploading GPU buffers.
export function facadeShadows(mesh) {
  let full = mesh.count, near = mesh.count;
  mesh.onBeforeShadow = () => { mesh.count = near; };
  mesh.onAfterShadow = () => { mesh.count = full; };
  return (count, distant) => {
    full = count;
    near = count - distant;
    mesh.castShadow = near > 0;
  };
}

// Use the closest point of the full cell bounds, including the tree crowns.
// Separate entry and exit distances prevent flicker when panning near a threshold.
export function splitTrees(cells, camera, near, far, changed, street) {
  for (const cell of cells) {
    if (!cell.visible) continue;
    const { min, max } = cell;
    const x = Math.max(0, min.x - camera.x, camera.x - max.x);
    const y = Math.max(0, min.y - camera.y, camera.y - max.y);
    const z = Math.max(0, min.z - camera.z, camera.z - max.z);
    const distance = cell.card ? 400 : 480;
    const card = !!far && x * x + y * y + z * z > distance * distance;
    if (card !== cell.card) changed = true;
    cell.card = card;
    // Keep the existing large cells for distant views. Inside the closest
    // cells, switch each tree separately so a whole orchard never pops in.
    if (street && (cell.close || inRange(cell, camera, STREET))) {
      cell.close = false;
      for (const i of cell.indices) {
        const e = street.matrices[i].elements;
        const dx = camera.x - e[12], dy = camera.y - e[13] - 4 * e[5], dz = camera.z - e[14];
        const radius = street.active[i] ? STREET.exit : STREET.enter;
        const close = dx*dx + dy*dy + dz*dz <= radius*radius;
        if (close !== !!street.active[i]) changed = true;
        street.active[i] = close;
        if (close) cell.close = true;
      }
    }
  }
  if (!changed) return false;
  near.length = 0;
  if (far) far.length = 0;
  if (street) street.indices.length = 0;
  for (const cell of cells) {
    if (!cell.visible) continue;
    if (cell.close) {
      for (const i of cell.indices) (street.active[i] ? street.indices : near).push(i);
    } else (cell.card ? far : near).push(...cell.indices);
  }
  return true;
}
