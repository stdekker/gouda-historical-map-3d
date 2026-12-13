import test from 'node:test';
import assert from 'node:assert/strict';
import { facadeShadows, instanceCells, selectInstances, inView } from '../src/scene/visibility.js';

const sun = { x: 0, y: 1, z: 0 };
const rightOf = (x) => [{ normal: { x: 1, y: 0, z: 0 }, constant: -x }];
const bounds = (x) => ({ min: { x: x - 2, y: 0, z: -1 }, max: { x: x + 2, y: 10, z: 1 } });

test('cell boundaries, overhangs and stable source indices after panning', () => {
  const matrices = [64, -1, 0, 68, 63].map(x => ({ elements: { 12: x, 14: 0 } }));
  const cells = instanceCells(matrices, m => bounds(m.elements[12]));
  assert.deepEqual(cells.map(c => c.indices), [[0, 3], [1], [2, 4]]);
  const ids = [];
  const pan = x => selectInstances(cells, ids, rightOf(x), sun, 0, 0);
  assert.equal(pan(65), true);
  assert.deepEqual(ids, [0, 2, 3, 4]);
  assert.equal(pan(64), false);
  pan(71);
  assert.deepEqual(ids, []);
  pan(-5);
  assert.deepEqual(ids, [0, 1, 2, 3, 4]);
});

test('reflected rooftops remain visible even if the whole cell is above the view', () => {
  const sideLight = { x: 1, y: 0.1, z: 0 };
  const cell = bounds(0);
  const sloping = [{ normal: { x: 1, y: -1, z: 0 }, constant: -5 }];
  assert.equal(inView(cell, sloping, sideLight, 0, 0), false);
  assert.equal(inView(cell, sloping, sideLight, 0, 0, true), true);
});

test('retain offscreen casters, filtered edges and horizon shadows', () => {
  const visible = (light, pad = 0) => inView(bounds(-12), rightOf(0), light, 0, pad);
  assert.equal(visible(sun), false);
  assert.equal(visible({ x: -1, y: 1, z: 0 }), true);
  assert.equal(visible({ x: 1, y: 1, z: 0 }), false);
  assert.equal(visible({ x: -0.9, y: 1, z: 0 }, 1), true);
  assert.equal(visible({ x: 1, y: 0, z: 0 }), true);
});

test('house shadow tiers react to movement without losing visible instances', () => {
  const cells = [450, 10, 350, 80].map((x, i) => ({ ...bounds(x), indices: [i] }));
  const ids = [], far = [];
  const move = (x, y = 0, light = sun) =>
    selectInstances(cells, ids, [], light, 0, 0, false, { x, y, z: 0 }, far);
  assert.equal(move(0), true);
  assert.deepEqual(ids, [1, 3, 0, 2]);
  assert.deepEqual(far, [0, 2]);
  assert.equal(move(0, 255), false);
  assert.equal(move(0, 300), true);
  assert.deepEqual(far, [0, 1, 2, 3]);
  assert.equal(move(0, 255), false);
  move(450);
  assert.deepEqual(ids, [0, 2, 1, 3]);
  move(0, 0, { x: 1, y: 0.04, z: 0 });
  assert.deepEqual(far, []); // long shadows reach the camera
  move(0, 500, { x: 1, y: 0, z: 0 });
  assert.deepEqual(far, []);
});

test('facade shadows restrict only the depth draw and recover after zooming in', () => {
  const mesh = { count: 4, castShadow: true };
  const update = facadeShadows(mesh);
  update(4, 2);
  mesh.onBeforeShadow();
  assert.equal(mesh.count, 2);
  mesh.onAfterShadow();
  assert.equal(mesh.count, 4);
  update(4, 4);
  assert.equal(mesh.castShadow, false);
  assert.equal(mesh.count, 4);
  mesh.count = 3;
  update(3, 0);
  assert.equal(mesh.castShadow, true);
  mesh.onBeforeShadow();
  assert.equal(mesh.count, 3);
  mesh.onAfterShadow();
  assert.equal(mesh.count, 3);
});
