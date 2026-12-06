import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gardenPlots, clipConvex, ringArea } from '../src/scene/gardens.js';
import { pointInPolygon } from '../src/scene/geometry.js';
import { seedFromLayout, create, migrate } from '../src/scene/model.js';
import { placeAll } from '../src/scene/placement.js';

const layout = JSON.parse(readFileSync(new URL('../public/data/layout.json', import.meta.url)));

test('clipConvex: square cut by a square', () => {
  const a = [[0, 0], [10, 0], [10, 10], [0, 10]];
  const b = [[5, 5], [15, 5], [15, 15], [5, 15]];
  assert.equal(Math.abs(ringArea(clipConvex(a, b))), 25);
  assert.equal(clipConvex(a, [[20, 20], [30, 20], [30, 30]]).length, 0);
});

test('plots stay inside an L-shaped garden, repeatably', () => {
  const g = { polygon: [[0, 0], [60, 0], [60, 25], [25, 25], [25, 60], [0, 60]], plot: [12, 8], path: 1.2, angle: null, trees: 0.5, seed: 42 };
  const { plots, trees } = gardenPlots(g);
  assert.ok(plots.length > 10, `${plots.length} plots`);
  const near = (x, z) => pointInPolygon(x, z, g.polygon) || g.polygon.some((p, i) => {
    const q = g.polygon[(i + 1) % g.polygon.length];
    const L2 = (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2;
    const t = Math.max(0, Math.min(1, ((x - p[0]) * (q[0] - p[0]) + (z - p[1]) * (q[1] - p[1])) / L2));
    return Math.hypot(x - p[0] - t * (q[0] - p[0]), z - p[1] - t * (q[1] - p[1])) < 1e-6;
  });
  for (const { ring } of plots) for (const [x, z] of ring) assert.ok(near(x, z), `plot vertex ${x},${z} outside`);
  const area = plots.reduce((s, p) => s + Math.abs(ringArea(p.ring)), 0);
  assert.ok(area < Math.abs(ringArea(g.polygon)) && area > 0.6 * Math.abs(ringArea(g.polygon)), `plots cover ${area}`);
  for (const [x, z] of trees) assert.ok(pointInPolygon(x, z, g.polygon));
  assert.deepEqual(gardenPlots(g), gardenPlots({ ...g }));
  assert.notDeepEqual(gardenPlots(g).plots.map((p) => p.color), gardenPlots({ ...g, seed: 43 }).plots.map((p) => p.color));
});

test('a garden clears the infill houses and map trees inside it, but not row houses', () => {
  const scene = seedFromLayout(layout);
  const base = placeAll(scene, layout);
  const infill = base.houses.filter((h) => h[7] === -1);
  const rowHouse = base.houses.find((h) => h[7] !== -1);
  // a garden round a cluster of infill houses and one row house
  const [cx, cz] = infill[Math.floor(infill.length / 2)];
  const square = (x, z, r) => [[x - r, z - r], [x + r, z - r], [x + r, z + r], [x - r, z + r]];
  create(scene, 'gardens', { polygon: square(cx, cz, 30), seed: 5 });
  create(scene, 'gardens', { polygon: square(rowHouse[0], rowHouse[1], 6), seed: 6, trees: 0 });
  const after = placeAll(migrate(JSON.parse(JSON.stringify(scene))), layout);
  const inside = (h) => pointInPolygon(h[0], h[1], square(cx, cz, 30));
  assert.ok(base.houses.filter((h) => h[7] === -1 && inside(h)).length > 0);
  assert.equal(after.houses.filter((h) => h[7] === -1 && inside(h)).length, 0);
  assert.ok(after.rejects['infill garden'] > 0);
  assert.ok(after.houses.some((h) => h[0] === rowHouse[0] && h[1] === rowHouse[1]), 'row house kept');
  const mapTreesInside = after.trees.filter(([x, z, s]) => inside([x, z]) && s > 0.75);
  assert.equal(mapTreesInside.length, 0);
});

test('older scene files get an empty garden list', () => {
  const s = migrate({ version: 1, walls: [], canals: [], rivers: [], roads: [], rows: [], bridges: [], landmarks: [] });
  assert.deepEqual(s.gardens, []);
});
