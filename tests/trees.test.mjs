import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { seedFromLayout, create, migrate, validate, treeVariant, TREE_VARIANTS } from '../src/scene/model.js';
import { placeAll, placeTrees } from '../src/scene/placement.js';

const layout = JSON.parse(readFileSync(new URL('../public/data/layout.json', import.meta.url)));
const copy = (o) => JSON.parse(JSON.stringify(o));

test('tree-only edits match full placement', () => {
  const scene = seedFromLayout(layout);
  const base = placeAll(scene, layout);
  scene.trees[0].pos = [...scene.canals[0].points[0]];
  scene.trees.pop();
  const { trees, treeRejects } = placeAll(scene, layout);
  assert.deepEqual(placeTrees(scene, layout, base), { trees, treeRejects });
});

test('the map\'s trees are scene trees', () => {
  const scene = seedFromLayout(layout);
  assert.equal(scene.trees.length, layout.trees.length);
  const { variant, ...rest } = scene.trees[0];
  assert.deepEqual(rest, { id: 'tree-1', pos: layout.trees[0].slice(0, 2), scale: layout.trees[0][2] });
  assert.ok(variant >= 0 && variant < TREE_VARIANTS.length);
  assert.equal(validate(scene), null);
});

test('older scene files get the map\'s trees; an empty list stays empty', () => {
  const raw = copy(seedFromLayout(layout));
  delete raw.trees;
  assert.equal(migrate(raw, layout).trees.length, layout.trees.length);
  assert.deepEqual(migrate(raw).trees, []);                 // no analysis at hand
  assert.deepEqual(migrate({ ...raw, trees: [] }, layout).trees, []);
});

test('scene trees can be moved, added and deleted', () => {
  const scene = seedFromLayout(layout);
  const base = placeAll(scene, layout);
  const at = (p, x, z) => p.trees.some(([tx, tz]) => tx === x && tz === z);
  const placed = scene.trees.find((t) => !(t.id in base.treeRejects));
  assert.ok(at(base, ...placed.pos));

  const old = placed.pos;
  placed.pos = [old[0] + 0.5, old[1] + 0.5];
  const moved = placeAll(scene, layout);
  assert.ok(!at(moved, ...old) && at(moved, ...placed.pos));

  scene.trees.splice(scene.trees.indexOf(placed), 1);
  assert.equal(placeAll(scene, layout).trees.length, base.trees.length - 1);

  // a new tree in open country is planted; one in a canal is left out
  const free = create(scene, 'trees', { pos: [layout.ground.x0 + 15, layout.ground.z0 + 15], scale: 1 });
  const c = scene.canals[0];
  const wet = create(scene, 'trees', { pos: [...c.points[0]], scale: 1 });
  const after = placeAll(scene, layout);
  assert.ok(at(after, ...free.pos));
  assert.equal(after.treeRejects[wet.id], 'water');
});

test('each tree is one of the lindens, and keeps it when moved', () => {
  const scene = seedFromLayout(layout);
  const counts = TREE_VARIANTS.map((_, v) => scene.trees.filter((t) => t.variant === v).length);
  assert.ok(counts.every((n) => n > 40), `variants ${counts}`);
  assert.ok(counts[0] > counts[1] && counts[0] > counts[2], 'standard lindens are the most common');

  const old = copy(scene);
  for (const t of old.trees) delete t.variant;                 // a file from before variants
  assert.deepEqual(migrate(old).trees.map((t) => t.variant), scene.trees.map((t) => t.variant));

  const t = scene.trees.find((u) => !(u.id in placeAll(scene, layout).treeRejects));
  t.variant = 2;
  t.pos = [t.pos[0] + 0.25, t.pos[1]];
  const spot = placeAll(scene, layout).trees.find(([x, z]) => x === t.pos[0] && z === t.pos[1]);
  assert.equal(spot[3], 2);
  assert.equal(treeVariant({ id: 'tree-7' }), treeVariant({ id: 'tree-7' }));
});

test('garden fruit trees are not lindens', () => {
  const scene = seedFromLayout(layout);
  create(scene, 'gardens', { polygon: [[-40, -40], [40, -40], [40, 40], [-40, 40]], trees: 1, seed: 3 });
  const fruit = placeAll(scene, layout).trees.filter((t) => t[3] === -1);
  assert.ok(fruit.length > 0);
});
