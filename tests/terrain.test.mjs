import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createTerrain, lowest, rectPoints } from '../src/scene/terrain.js';

const data = JSON.parse(readFileSync(new URL('../public/data/terrain.json', import.meta.url)));
const layout = JSON.parse(readFileSync(new URL('../public/data/layout.json', import.meta.url)));
const H = layout.landHeight;

test('terrain grid covers the map frame', () => {
  const { x0, z0, x1, z1 } = layout.ground;
  assert.equal(data.heights.length, data.nx * data.nz);
  assert.ok(Math.abs(data.x0 - x0) < 0.01 && Math.abs(data.z0 - z0) < 0.01);
  assert.ok(data.x0 + (data.nx - 1) * data.cell >= x1 - 0.01);
  assert.ok(data.z0 + (data.nz - 1) * data.cell >= z1 - 0.01);
});

test('sampling: exact at grid points, bilinear between, clamped outside', () => {
  const t = createTerrain(data, H, 1);
  const i = 200;
  const j = 150;
  const at = (ii, jj) => data.heights[jj * data.nx + ii] / 100;
  const x = data.x0 + i * data.cell;
  const z = data.z0 + j * data.cell;
  assert.ok(Math.abs(t.nap(x, z) - at(i, j)) < 1e-9);
  const mid = (at(i, j) + at(i + 1, j) + at(i, j + 1) + at(i + 1, j + 1)) / 4;
  assert.ok(Math.abs(t.nap(x + data.cell / 2, z + data.cell / 2) - mid) < 1e-9);
  assert.ok(Number.isFinite(t.nap(-1e5, 1e5)));
});

test('land never drops below the quay height, so quays stay above the water', () => {
  for (const relief of [0, 1, 3]) {
    const t = createTerrain(data, H, relief);
    let min = Infinity;
    let max = -Infinity;
    for (let j = 0; j < data.nz; j += 3) {
      for (let i = 0; i < data.nx; i += 3) {
        const y = t.y(data.x0 + i * data.cell + 1.3, data.z0 + j * data.cell + 2.1);
        min = Math.min(min, y);
        max = Math.max(max, y);
      }
    }
    assert.ok(min >= H - 1e-6, `relief ${relief}: min ${min}`);
    if (relief === 0) assert.equal(max, H);
    else assert.ok(max > H + 2 * relief, `relief ${relief}: max ${max}`);
  }
});

test('the Haven ridge is higher than the low north-west', () => {
  const t = createTerrain(data, H, 1);
  // world [x, z] of the Haven near the IJssel, and of the gardens north-west of the Markt
  const haven = t.nap((4600 - 4000) * 0.35, (4000 - 2800) * 0.35);
  const northWest = t.nap((3300 - 4000) * 0.35, (2200 - 2800) * 0.35);
  assert.ok(haven > 0.8, `haven ${haven}`);
  assert.ok(northWest < 0, `north-west ${northWest}`);
});

test('without terrain data the ground is flat', () => {
  const t = createTerrain(null, H, 2);
  assert.equal(t.y(10, 10), H);
  assert.equal(t.nap(10, 10), null);
  assert.equal(lowest(t, rectPoints(0, 0, 0.3, 5, 3)), H);
});
