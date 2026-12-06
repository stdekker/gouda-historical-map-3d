// Where the houses, trees and wall towers go, given the edited scene.
// Pure (no three.js) so node can test it.
//
// Order of precedence: fixed obstacles (city wall and towers, roads, bridge
// landings, landmark zones), then the house rows in scene order, then the
// analysis' infill houses that still fit and are not in a garden, then the
// trees: the gardens' own fruit trees, and the analysis' trees outside gardens.

import {
  Footprints, SegmentIndex, box, segmentBox, boxSamples, packRow, placeHouse, polylineLength, segmentsOf, pointInPolygon,
} from './geometry.js';
import { FLOATING } from './model.js';
import { gardenPlots, ringBounds } from './gardens.js';

export const WATER_MARGIN = 2.5;   // quay strip kept free of houses along all water (m)
const TOWER_HALF = 4.5;
const BRIDGE_LANDING = 10;         // street kept open beyond each end of a bridge (m)

const rad = (deg) => (deg * Math.PI) / 180;

export function waterIndex(scene) {
  const water = new SegmentIndex();
  for (const c of scene.canals) {
    if (c.points.length === 1) water.add(...c.points[0], ...c.points[0], c.width / 2, c.id);
    for (const [ax, az, bx, bz] of segmentsOf(c.points)) water.add(ax, az, bx, bz, c.width / 2, c.id);
  }
  for (const r of scene.rivers) if (r.polygon.length >= 3) water.addPolygon(r.polygon, r.id);
  return water;
}

/** Oriented box of a landmark's footprint, or null for floating ones. */
export function landmarkBox(lm) {
  if (FLOATING.has(lm.asset)) return null;
  return box(lm.pos[0], lm.pos[1], rad(lm.rot), lm.size[0] / 2, lm.size[1] / 2, `landmark:${lm.id}`);
}

/** Tower spots along a wall: every towerSpacing metres, not inside a landmark zone (gates). */
export function wallTowers(wall, zones) {
  const out = [];
  if (!wall.towerSpacing || wall.points.length < 2) return out;
  let since = 0;
  for (const [ax, az, bx, bz] of segmentsOf(wall.points, wall.closed)) {
    since += Math.hypot(bx - ax, bz - az);
    if (since > wall.towerSpacing && !zones.some((z) => inBox(z, ax, az))) {
      out.push([ax, az]);
      since = 0;
    }
  }
  return out;
}

export function inBox(b, x, z) {
  const dx = x - b.x;
  const dz = z - b.z;
  return Math.abs(dx * b.ux + dz * b.uz) < b.hx && Math.abs(dx * b.vx + dz * b.vz) < b.hz;
}

/**
 * scene: the edited model; layout: the analysis (infill houses, trees, frame).
 * Returns {houses, trees, towers, rejects, fp, water}.
 */
export function placeAll(scene, layout) {
  const water = waterIndex(scene);
  const fp = new Footprints();
  const { x0, z0, x1, z1 } = layout.ground;

  // fixed obstacles
  const zones = scene.landmarks.map(landmarkBox).filter(Boolean);
  zones.forEach((b) => fp.add(b));
  const towers = [];
  for (const w of scene.walls) {
    for (const [ax, az, bx, bz] of segmentsOf(w.points, w.closed)) {
      fp.add(segmentBox(ax, az, bx, bz, w.thickness / 2 + 1.0, 0.5, `wall:${w.id}`));
    }
    for (const t of wallTowers(w, zones)) {
      towers.push(t);
      fp.add(box(t[0], t[1], 0, TOWER_HALF, TOWER_HALF, `wall:${w.id}`));
    }
  }
  for (const r of scene.roads) {
    for (const [ax, az, bx, bz] of segmentsOf(r.points)) {
      fp.add(segmentBox(ax, az, bx, bz, r.width / 2, r.width / 2, `road:${r.id}`));
    }
  }
  for (const b of scene.bridges) {
    fp.add(box(b.pos[0], b.pos[1], rad(b.rot), b.span / 2 + 1 + BRIDGE_LANDING, b.width / 2, `bridge:${b.id}`));
  }

  // a house site must be inside the map frame and off the water and quay strip
  const isBlocked = (b) => {
    const pts = boxSamples(b, 0.3);
    if (!pts.every(([x, z]) => x > x0 && x < x1 && z > z0 && z < z1)) return 'frame';
    if (pts.some(([x, z]) => water.contains(x, z, WATER_MARGIN))) return 'water';
    return null;
  };

  const houses = [];
  const rejects = {};
  const count = (r) => { for (const [k, v] of Object.entries(r)) rejects[k] = (rejects[k] || 0) + v; };
  for (const row of scene.rows) {
    if (row.points.length < 2 || polylineLength(row.points) < 4) continue;
    const res = packRow(row, fp, isBlocked);
    houses.push(...res.houses);
    count(res.rejects);
  }
  // gardens keep the infill houses and the map's trees out (house rows win)
  const gardens = (scene.gardens || []).filter((g) => g.polygon.length >= 3).map((g) => ({ g, b: ringBounds(g.polygon) }));
  const inGarden = (x, z) => gardens.some(({ g, b }) =>
    x >= b[0] && x <= b[2] && z >= b[1] && z <= b[3] && pointInPolygon(x, z, g.polygon));
  const infillBlocked = (b) => isBlocked(b) || (boxSamples(b, 0.3).some(([x, z]) => inGarden(x, z)) ? 'garden' : null);

  if (scene.infill?.enabled !== false) {
    for (const [x, z, rot, variant, hs, sx = 1, sz = 1, src = -1] of layout.houses) {
      if (src !== -1) continue;
      const res = placeHouse(fp, infillBlocked, x, z, -rot, variant, sx, sz, hs, -1);
      if (Array.isArray(res)) houses.push(res);
      else count({ [`infill ${res}`]: 1 });
    }
  }

  const treeFits = ([x, z, s]) => !fp.hit(box(x, z, 0, 1.2 * s, 1.2 * s)) && !water.contains(x, z, 1.0)
    && x > x0 && x < x1 && z > z0 && z < z1;
  const trees = [
    ...gardens.flatMap(({ g }) => gardenPlots(g).trees).filter(treeFits),
    ...layout.trees.filter((t) => !inGarden(t[0], t[1]) && treeFits(t)),
  ];

  return { houses, trees, towers, rejects, fp, water, zones };
}
