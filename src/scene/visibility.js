// Cells only select instances. The renderer still draws one batch per model part.
const CELL = 64;

export function instanceCells(matrices, boundsAt) {
  const cells = new Map();
  matrices.forEach((matrix, i) => {
    const e = matrix.elements;
    const key = Math.floor(e[12] / CELL) + ',' + Math.floor(e[14] / CELL);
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

// Preserve placement order and reuse the list when the camera moves within a cell set.
export function selectInstances(cells, indices, planes, light, floor, pad, reflect) {
  let changed = false;
  for (const cell of cells) {
    const visible = inView(cell, planes, light, floor, pad, reflect);
    if (cell.visible !== visible) changed = true;
    cell.visible = visible;
  }
  if (changed) {
    indices.length = 0;
    for (const cell of cells) if (cell.visible) indices.push(...cell.indices);
    indices.sort((a, b) => a - b);
  }
  return changed;
}

// Use the closest point of the full cell bounds, including the tree crowns.
// Separate entry and exit distances prevent flicker when panning near a threshold.
export function splitTrees(cells, camera, near, far, changed) {
  for (const cell of cells) {
    if (!cell.visible) continue;
    const { min, max } = cell;
    const x = Math.max(0, min.x - camera.x, camera.x - max.x);
    const y = Math.max(0, min.y - camera.y, camera.y - max.y);
    const z = Math.max(0, min.z - camera.z, camera.z - max.z);
    const distance = cell.card ? 400 : 480;
    const card = x * x + y * y + z * z > distance * distance;
    if (card !== cell.card) changed = true;
    cell.card = card;
  }
  if (!changed) return false;
  near.length = far.length = 0;
  for (const cell of cells) {
    if (cell.visible) (cell.card ? far : near).push(...cell.indices);
  }
  return true;
}
