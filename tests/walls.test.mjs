import test from 'node:test';
import assert from 'node:assert/strict';
import { create, emptyScene, migrate } from '../src/scene/model.js';
import { placeAll, towerAngle, towerPoint, towerYaw, wallOverlap } from '../src/scene/placement.js';
import { box } from '../src/scene/geometry.js';

const layout = { ground: { x0: -200, z0: -200, x1: 200, z1: 200 }, houses: [] };
function fixture() {
  const scene = emptyScene();
  const wall = create(scene, 'walls', { points: [[-80, 0], [80, 0]], closed: false });
  return { scene, wall };
}

test('canals cut the wall and its collision boxes, including narrow crossings', () => {
  const { scene, wall } = fixture();
  create(scene, 'canals', { points: [[0, -20], [0, 20]], width: 10 });
  create(scene, 'canals', { points: [[40.1, -3], [40.3, 3]], width: 0.1 });
  const p = placeAll(scene, layout);
  const spans = p.wallSpans.get(wall.id);
  assert.equal(spans.length, 3);
  assert.ok(spans[0][2] + wallOverlap(wall) < -5);
  assert.ok(spans[1][0] - wallOverlap(wall) > 5);
  assert.equal(p.fp.hit(box(0, 0, 0, 3, 1)), null);
  assert.ok(p.fp.hit(box(20, 0, 0, 1, 1)));
  scene.canals = [];
  assert.deepEqual(placeAll(scene, layout).wallSpans.get(wall.id), [[-80, 0, 80, 0]]);
});

test('tower fronts face out at edges and corners in either wall order', () => {
  const { scene, wall } = fixture();
  wall.closed = true;
  wall.points = [[10, 10], [90, 10], [90, 90], [10, 90]];
  wall.towers = [[50, 10], [90, 90]];
  for (let i = 0; i < 2; i++) {
    const { towerAngles } = placeAll(scene, layout);
    assert.deepEqual(towerAngles, [-Math.PI / 2, Math.PI / 4]);
    assert.deepEqual(towerAngles.map(towerYaw), [0, -3 * Math.PI / 4]);
    wall.points.reverse();
  }
  wall.closed = false;
  wall.points = [[-50, 20], [50, 20]];
  assert.equal(towerAngle(scene.walls, [0, 19]), Math.PI / 2);
});

test('manual towers persist, snap to the wall and keep clear of water and each other', () => {
  const { scene, wall } = fixture();
  assert.deepEqual(placeAll(scene, layout).towers, [[-80, 0]]);
  wall.towers = [[-30, 2], [-28, 0], [0, 0], [8, 0], [40, 0]];
  create(scene, 'canals', { points: [[0, 0]], width: 10 });
  const saved = migrate(JSON.parse(JSON.stringify(scene)));
  const p = placeAll(saved, layout);
  assert.deepEqual(p.towers, [[-30, 0], [40, 0]]);
  assert.equal(p.towerSites.get(wall.id).length, 5);
  saved.walls[0].towers = [];
  assert.deepEqual(placeAll(saved, layout).towers, []);
  delete saved.walls[0].towers;
  assert.deepEqual(placeAll(saved, layout).towers, [[-80, 0]]);
});

test('closed wall uses its closing edge for snapping and river gaps', () => {
  const { scene, wall } = fixture();
  wall.points = [[0, -40], [50, -40], [50, 40], [0, 40]];
  wall.closed = true;
  assert.deepEqual(towerPoint(wall, [-1, 10]), [0, 10]);
  create(scene, 'rivers', { polygon: [[-10, -5], [10, -5], [10, 5], [-10, 5]] });
  const spans = placeAll(scene, layout).wallSpans.get(wall.id);
  assert.equal(spans.length, 5);
  assert.ok(spans[3][3] > 5 && spans[4][1] < -5);
});

test('a city gate opens the wall for its road, and the wall ends inside the masonry', () => {
  const { scene, wall } = fixture();
  const gate = create(scene, 'landmarks', { name: 'Gate', asset: 'gate_kleiweg', pos: [0, -4], rot: -90, size: [14, 11, 19] });
  const p = placeAll(scene, layout);
  const spans = p.wallSpans.get(wall.id);
  assert.equal(spans.length, 2);
  // masonry 4.5 m either side of the road; the passage itself is 1.5 m either side
  assert.ok(spans[0][2] > -4.5 && spans[0][2] < -3.5);
  assert.ok(spans[1][0] < 4.5 && spans[1][0] > 3.5);
  assert.ok(!p.fp.boxes.some(b => b.tag.startsWith('wall') && Math.abs(b.x) < 1.5 + b.hx));
  gate.asset = 'church';
  assert.deepEqual(placeAll(scene, layout).wallSpans.get(wall.id), [[-80, 0, 80, 0]]);
});
