import test from 'node:test';
import assert from 'node:assert/strict';
import { facadeShadows, splitTrees, instanceCells, selectInstances, inView, STREET, NEIGHBOURHOOD } from '../src/scene/visibility.js';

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

test('street and neighbourhood details use separate distances and stable return bands', () => {
  for (const range of [STREET, NEIGHBOURHOOD]) {
    const cells = [{ ...bounds(0), indices: [1, 3] }];
    const ids = [], far = [];
    const move = (y, planes = []) => selectInstances(cells, ids, planes, sun, 0, 0, false,
      { x: 0, y: y + 10, z: 0 }, far, range);
    move(range.enter + 1);
    assert.deepEqual(ids, []);
    assert.ok(move(range.enter));
    assert.deepEqual(ids, [1, 3]);
    assert.equal(move(range.exit), false);
    assert.ok(move(range.exit + 1));
    assert.deepEqual(ids, []);
    assert.equal(move(range.enter + 1), false);
    move(0, rightOf(10));
    assert.deepEqual(ids, []);
    move(0);
    assert.deepEqual(ids, [1, 3]);
  }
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

test('street trees switch individually, including fruit trees without distant cards', () => {
  for (const far of [[], null]) {
    const cells = [{ min: { x: 0, y: 0, z: 0 }, max: { x: 60, y: 10, z: 2 }, indices: [0, 1] }];
    const matrices = [0, 60].map(x => ({ elements: { 5: 1, 12: x, 13: 0, 14: 0 } }));
    const street = { matrices, active: new Uint8Array(2), indices: [] };
    const normal = [];
    function move(x, y = 4) {
      const changed = selectInstances(cells, normal, [], sun, 0, 0);
      return splitTrees(cells, { x, y, z: 0 }, normal, far, changed, street);
    }
    move(0);
    assert.deepEqual(street.indices, [0]);
    assert.deepEqual(normal, [1]);
    assert.equal(move(10), false);
    assert.ok(move(20));
    assert.deepEqual(street.indices, [0, 1]);
    assert.deepEqual(normal, []);
    move(60);
    assert.deepEqual(street.indices, [1]);
    assert.deepEqual(normal, [0]);
    move(60, 800);
    assert.deepEqual(street.indices, []);
    assert.deepEqual(normal, far ? [] : [0, 1]);
    if (far) assert.deepEqual(far, [0, 1]);
    move(0);
    assert.deepEqual(street.indices, [0]);
    assert.deepEqual(normal, [1]);
  }
});

test('linden cells switch once per threshold and never duplicate a tree', () => {
  const cells = [0, 600].map((x, i) => ({ ...bounds(x), indices: [i, i + 2] }));
  const near = [], far = [];
  const move = (x, y, planes = []) => {
    const changed = selectInstances(cells, near, planes, sun, 0, 0);
    return splitTrees(cells, { x, y, z: 0 }, near, far, changed);
  };
  assert.equal(move(0, 0), true);
  assert.deepEqual(near, [0, 2]);
  assert.deepEqual(far, [1, 3]);
  assert.equal(move(0, 490), false); // crown is 10 m above ground
  assert.equal(move(0, 491), true);
  assert.deepEqual(near, []);
  assert.deepEqual(far, [0, 2, 1, 3]);
  assert.equal(move(0, 411), false);
  assert.equal(move(0, 410), true);
  assert.deepEqual(near, [0, 2]);
  assert.equal(move(600, 0, rightOf(10)), true);
  assert.deepEqual(near, [1, 3]);
  assert.deepEqual(far, []);
  move(0, 0, rightOf(900));
  assert.deepEqual([near, far], [[], []]);
  move(0, 0);
  assert.deepEqual([near, far], [[0, 2], [1, 3]]);
});
