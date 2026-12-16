// node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  Footprints, box, overlap, packRow, capsule, offsetPolyline, nearestOnPolyline, pointInPolygon, houseBox, MARGIN,
} from '../src/scene/geometry.js';
import { seedFromLayout, migrate, validate, create } from '../src/scene/model.js';
import { placeAll } from '../src/scene/placement.js';

const layout = JSON.parse(readFileSync(new URL('../public/data/layout.json', import.meta.url)));

/** Every pair of houses checked with the boxes shrunk by MARGIN (the stored geometry itself). */
function overlappingPairs(houses) {
  const fp = new Footprints();
  let bad = 0;
  for (const [x, z, rot, v, , sx, sz] of houses) {
    const b = houseBox(x, z, -rot, v, sx, sz);
    b.hx -= MARGIN * 0.5;
    b.hz -= MARGIN * 0.5;
    if (fp.hit(b)) bad++;
    fp.add(b);
  }
  return bad;
}

test('separating-axis overlap', () => {
  assert.ok(overlap(box(0, 0, 0, 2, 1), box(3, 0, 0, 1.5, 1)));
  assert.ok(!overlap(box(0, 0, 0, 2, 1), box(3.6, 0, 0, 1.5, 1)));
  // rotated 45 deg: the corner reaches 2.83 along x
  assert.ok(overlap(box(0, 0, Math.PI / 4, 2, 2), box(4, 0, 0, 1.3, 1)));
  assert.ok(!overlap(box(0, 0, Math.PI / 4, 2, 2), box(4.2, 0, 0, 1.3, 1)));
});

test('packRow fills a line on its side, gables facing the line, no overlaps', () => {
  for (const side of ['right', 'left']) {
    const line = [[0, 0], [100, 0], [100, 80]];
    const fp = new Footprints();
    const { houses } = packRow({ id: 'r', points: line, side, seed: 3, setback: 2 }, fp, () => null);
    assert.ok(houses.length > 15, `${houses.length} houses`);
    assert.equal(overlappingPairs(houses), 0);
    for (const [x, z, rot] of houses) {
      const near = nearestOnPolyline(line, x, z);
      const gx = Math.cos(-rot);
      const gz = Math.sin(-rot);
      assert.ok((near.x - x) * gx + (near.z - z) * gz > 0, 'gable faces the line');
      // right of the first segment (travelling +x) is +z
      if (near.i === 0 && near.t > 0.05 && near.t < 0.95) assert.equal(Math.sign(z), side === 'right' ? 1 : -1);
    }
  }
});

test('gates only span consecutive houses and corners face outwards', () => {
  for (const side of ['left', 'right']) {
    const row = { points: [[0, 0], [100, 0]], side, alleyChance: 1 };
    const pack = (blocked = () => null) => packRow(row, new Footprints(), blocked);
    const { houses, gates, corners } = pack();
    assert.equal(gates.length, houses.length - 1);
    assert.deepEqual(pack().gates, gates);
    assert.equal(pack(b => b.tag === 'gate' ? 'road' : null).gates.length, 0);
    assert.equal(corners.size, 2);
    assert.deepEqual(corners.get(houses[0]), [side === 'right' ? -1 : 1]);
    assert.deepEqual(corners.get(houses.at(-1)), [side === 'right' ? 1 : -1]);
    gates.forEach(({ x }, i) => assert.ok(houses[i][0] < x && x < houses[i + 1][0]));
    assert.ok(houses.every(h => h[5] > 1));
    assert.ok(new Set(houses.map(h => h[4])).size > 1);
    assert.equal(packRow({ ...row, alleyChance: 0 }, new Footprints()).gates.length, 0);
  }
});

test('capsule and offset', () => {
  const ring = capsule(0, 0, 10, 0, 2);
  assert.ok(pointInPolygon(5, 1.9, ring) && pointInPolygon(11.9, 0, ring) && !pointInPolygon(5, 2.2, ring));
  const off = offsetPolyline([[0, 0], [10, 0], [10, 10]], 2);
  assert.deepEqual(off[0], [0, 2]);
  assert.deepEqual(off[1], [8, 2]);
  assert.deepEqual(off[2], [8, 10]);
});

test('model: seed, ids, validate, migrate', () => {
  const scene = seedFromLayout(layout);
  assert.equal(validate(scene), null);
  assert.equal(scene.landmarks.length, layout.landmarks.length);
  assert.equal(scene.canals.length, layout.canalLines.length);
  const it = create(scene, 'roads', { points: [[0, 0], [10, 0]] });
  assert.equal(validate(scene), null);
  assert.equal(it.width, 6);
  const m = migrate({ version: 1, roads: [{ points: [[0, 0], [1, 1]] }] });
  assert.equal(m.roads[0].id, 'road-1');
  assert.deepEqual(m.canals, []);
});

test('individual houses replace automatic infill and survive saving and moving', () => {
  const scene = migrate({ version: 1, infill: { enabled: true } });
  const frame = { ground: { x0: -100, x1: 100, z0: -100, z1: 100 }, houses: [[35, 40, 0, 0, 1, 1, 1, -1]] };
  assert.deepEqual(placeAll(scene, frame).houses, []);
  const first = create(scene, 'houses', { pos: [0, 0], rot: 90, variant: 2 });
  const second = create(scene, 'houses');
  const saved = migrate(JSON.parse(JSON.stringify(scene)));
  assert.equal(validate(saved), null);
  const placed = placeAll(saved, frame);
  assert.deepEqual(placed.houses, [[0, 0, -1.5708, 2, 1, 1, 1, first.id]]);
  assert.equal(placed.houseRejects[second.id], 'collision');
  saved.houses[1].pos = [20, 0];
  assert.equal(placeAll(saved, frame).houses.length, 2);
  create(saved, 'canals', { points: [[20, -40], [20, 40]], width: 8 });
  assert.equal(placeAll(saved, frame).houseRejects[second.id], 'water');
});

test('seeded scene reproduces the analysis: rows on the quays, no overlaps', () => {
  const scene = seedFromLayout(layout);
  const { houses, trees, rejects } = placeAll(scene, layout);
  const rowHouses = houses.filter((h) => h[7] !== -1);
  const target = layout.houses.filter((h) => h[7] >= 0).length;
  console.log(`rows=${scene.rows.length} row houses=${rowHouses.length} (analysis ${target}) ` +
    `infill=${houses.length - rowHouses.length} trees=${trees.length}`, rejects);
  assert.ok(Math.abs(rowHouses.length - target) / target < 0.15, 'row count within 15% of the analysis');
  assert.equal(houses.length, rowHouses.length);
  assert.equal(overlappingPairs(houses), 0);

  // every row house: gable faces its row line and the nearest canal is in front of it
  const rows = Object.fromEntries(scene.rows.map((r) => [r.id, r]));
  let facing = 0;
  for (const [x, z, rot, , , , , src] of rowHouses) {
    const gx = Math.cos(-rot);
    const gz = Math.sin(-rot);
    let best = null;
    for (const c of scene.canals) {
      const n = nearestOnPolyline(c.points, x, z);
      if (n && (!best || n.d - c.width / 2 < best.d)) best = { ...n, d: n.d - c.width / 2 };
    }
    if ((best.x - x) * gx + (best.z - z) * gz > 0) facing++;
    assert.ok(rows[src]);
  }
  assert.ok(facing / rowHouses.length > 0.97, `${facing}/${rowHouses.length} gables face the water`);
});

test('a road through houses removes them', () => {
  const scene = seedFromLayout(layout);
  const before = placeAll(scene, layout).houses;
  const inRoad = before.filter(([x, z]) => nearestOnPolyline([[-300, -100], [300, 100]], x, z).d <= 4);
  assert.ok(inRoad.length > 0);
  create(scene, 'roads', { points: [[-300, -100], [300, 100]], width: 8 });
  const { houses } = placeAll(scene, layout);
  assert.ok(houses.length < before.length);
  for (const [x, z] of houses) {
    // centre of every remaining house is clear of the road strip
    const n = nearestOnPolyline([[-300, -100], [300, 100]], x, z);
    assert.ok(n.d > 4);
  }
});
