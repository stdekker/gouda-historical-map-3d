// Where the houses, trees and wall towers go, given the edited scene.
// Pure (no three.js) so node can test it.
//
// Order of precedence: fixed obstacles (city wall and towers, roads, bridge
// landings, landmark zones), then the house rows in scene order, then the
// individually placed houses that fit outside gardens, then the
// trees: the gardens' own fruit trees, and the scene's trees outside gardens.

import {
  Footprints, SegmentIndex, box, segmentBox, boxSamples, packRow, placeHouse, polylineLength, segmentsOf, pointInPolygon, nearestOnPolyline, distToSegment,
} from './geometry.js';
import { FLOATING, GATES, treeVariant } from './model.js';
import { gardenPlots, ringBounds } from './gardens.js';

export const WATER_MARGIN = 2.5;   // quay strip kept free of houses along all water (m)
const TOWER_HALF = 4.5;
const BRIDGE_LANDING = 10;         // street kept open beyond each end of a bridge (m)

const rad = (deg) => (deg * Math.PI) / 180;

export function waterIndex(scene, banks = false) {
  const water = new SegmentIndex();
  for (const c of scene.canals) {
    if (c.points.length === 1) water.add(...c.points[0], ...c.points[0], c.width / 2, c.id);
    for (const [ax, az, bx, bz] of segmentsOf(c.points)) water.add(ax, az, bx, bz, c.width / 2, c.id);
  }
  for (const r of scene.rivers) {
    if (r.polygon.length < 3) continue;
    water.addPolygon(r.polygon, r.id);
    // Polygon containment alone doesn't account for the width of the wall.
    if (banks) for (const edge of segmentsOf(r.polygon, true)) water.add(...edge, 0, r.id);
  }
  return water;
}

/** Oriented box of a landmark's footprint, or null for floating ones. */
export function landmarkBox(lm) {
  if (FLOATING.has(lm.asset)) return null;
  return box(lm.pos[0], lm.pos[1], rad(lm.rot), lm.size[0] / 2, lm.size[1] / 2, `landmark:${lm.id}`);
}

// The 2.2 m wall asset has a 3.2 m walk and overlaps its neighbours at joins.
export const wallOverlap = wall => wall.thickness * 0.35;

/** The road through a city gate, where the wall stops. The wall ends half a metre
 * inside the masonry on either side. Null for other landmarks. */
export function gateOpening(lm) {
  if (!GATES.has(lm.asset)) return null;
  return box(lm.pos[0], lm.pos[1], rad(lm.rot), lm.size[0] / 2, GATES.get(lm.asset) - 0.5, `gate:${lm.id}`);
}

/** Split at water and city gates without changing the editable wall path. Bound each
 * half-metre slice by a circle including the walk and the overlap at either end. */
export function dryWallSegments(wall, water, openings = []) {
  const spans = [];
  for (const [ax, az, bx, bz] of segmentsOf(wall.points, wall.closed)) {
    const length = Math.hypot(bx - ax, bz - az);
    if (!length) continue;
    const n = Math.ceil(length / 0.5);
    const dx = (bx - ax) / n, dz = (bz - az) / n;
    const radius = Math.hypot(wall.thickness * 1.6 / 2.2, length / (2 * n) + wallOverlap(wall));
    let start = null;
    for (let i = 0; i <= n; i++) {
      const x = ax + dx * (i + 0.5), z = az + dz * (i + 0.5);
      if (i < n && !water.contains(x, z, radius) && !openings.some((o) => inBox(o, x, z))) {
        if (start === null) start = i;
      } else if (start !== null) {
        spans.push([ax + dx * start, az + dz * start, ax + dx * i, az + dz * i]);
        start = null;
      }
    }
  }
  return spans;
}

// The rounded face of tower.glb points along -Z after its built-in rotation.
export function towerYaw(angle) {
  return -angle - Math.PI / 2;
}

// Outward map angle. Open walls face away from city centre.
export function towerAngle(walls, [x, z]) {
  let best = Infinity, nx = x, nz = z;
  for (const wall of walls) {
    const edges = segmentsOf(wall.points, wall.closed);
    const winding = wall.closed && Math.sign(edges.reduce((area, [a, b, c, d]) => area + a*d - b*c, 0));
    let distance = Infinity, ux = 0, uz = 0;
    for (const [ax, az, bx, bz] of edges) {
      const length = Math.hypot(bx - ax, bz - az);
      if (!length) continue;
      const { d } = distToSegment(x, z, ax, az, bx, bz);
      if (d > distance + 1e-6) continue;
      // Average unit normals at a shared corner.
      if (d < distance - 1e-6) ux = uz = 0;
      distance = Math.min(distance, d);
      ux += (bz - az) / length;
      uz -= (bx - ax) / length;
    }
    if (distance >= best || Math.hypot(ux, uz) < 1e-6) continue;
    best = distance;
    const side = winding || (ux*x + uz*z < 0 ? -1 : 1);
    nx = side * ux;
    nz = side * uz;
  }
  return Math.atan2(nz, nx);
}

export function towerPoint(wall, [x, z]) {
  const p = nearestOnPolyline(wall.points, x, z, wall.closed);
  return [p.x, p.z];
}

export function towerAllowed([x, z], { banks, zones }, others, skip = -1) {
  return !banks.contains(x, z, TOWER_HALF) && !zones.some(zone => inBox(zone, x, z))
    && !others.some(([a, b], i) => i !== skip && Math.hypot(x - a, z - b) < 2 * TOWER_HALF);
}

/** Missing towers means automatic spacing. An empty list means no towers. */
export function wallTowers(wall, zones) {
  const out = [];
  if (wall.points.length < 2) return out;
  if (wall.towers) return wall.towers.map(p => towerPoint(wall, p));
  if (!wall.towerSpacing) return out;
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
 * scene: the edited model; layout: the analysis frame.
 * Returns {houses, trees, towers, rejects, treeRejects, fp, water}. trees:
 * [x, z, scale, variant], variant -1 for a garden's fruit tree. treeRejects
 * maps the id of each scene tree that was left out to why ('garden', 'house', 'water', 'frame').
 */
export function placeAll(scene, layout) {
  const water = waterIndex(scene);
  const banks = waterIndex(scene, true);
  const fp = new Footprints();
  const { x0, z0, x1, z1 } = layout.ground;

  // fixed obstacles
  const zones = scene.landmarks.map(landmarkBox).filter(Boolean);
  zones.forEach((b) => fp.add(b));
  const towers = [];
  const towerAngles = [];
  const towerSites = new Map();
  const wallSpans = new Map();
  const openings = scene.landmarks.map(gateOpening).filter(Boolean);
  for (const w of scene.walls) {
    const spans = dryWallSegments(w, banks, openings);
    wallSpans.set(w.id, spans);
    for (const [ax, az, bx, bz] of spans) {
      fp.add(segmentBox(ax, az, bx, bz, w.thickness / 2 + 1.0, 0.5, `wall:${w.id}`));
    }
    const sites = wallTowers(w, zones);
    towerSites.set(w.id, sites);
    for (const t of sites) {
      if (!towerAllowed(t, { banks, zones }, towers)) continue;
      towers.push(t);
      towerAngles.push(towerAngle([w], t));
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
  const gates = [], corners = new Map();
  const rejects = {};
  const count = (r) => { for (const [k, v] of Object.entries(r)) rejects[k] = (rejects[k] || 0) + v; };
  for (const row of scene.rows) {
    if (row.points.length < 2 || polylineLength(row.points) < 4) continue;
    const res = packRow(row, fp, isBlocked);
    houses.push(...res.houses);
    gates.push(...res.gates);
    for (const [house, sides] of res.corners) corners.set(house, sides);
    count(res.rejects);
  }
  // Gardens keep individual houses and scene trees out (house rows win).
  const gardens = (scene.gardens || []).filter((g) => g.polygon.length >= 3).map((g) => ({ g, b: ringBounds(g.polygon) }));
  const inGarden = (x, z) => gardens.some(({ g, b }) =>
    x >= b[0] && x <= b[2] && z >= b[1] && z <= b[3] && pointInPolygon(x, z, g.polygon));
  const houseBlocked = (b) => isBlocked(b) || (boxSamples(b, 0.3).some(([x, z]) => inGarden(x, z)) ? 'garden' : null);
  const houseRejects = {};
  for (const { id, pos, rot, variant } of scene.houses || []) {
    const res = placeHouse(fp, houseBlocked, pos[0], pos[1], rad(rot), variant, 1, 1, 1, id);
    if (Array.isArray(res)) houses.push(res);
    else {
      houseRejects[id] = res;
      count({ [res]: 1 });
    }
  }

  const fruit = gardens.flatMap(({ g }) => gardenPlots(g).trees);
  const placement = { houses, gates, corners, houseRejects, towers, towerAngles, towerSites, wallSpans, banks, rejects, fp, water, zones, inGarden, fruit };
  return { ...placement, ...placeTrees(scene, layout, placement) };
}

export function placeTrees(scene, layout, { fp, water, inGarden, fruit }) {
  const { x0, z0, x1, z1 } = layout.ground;
  const treeBlocked = ([x, z, s]) => {
    if (!(x > x0 && x < x1 && z > z0 && z < z1)) return 'frame';
    if (water.contains(x, z, 1.0)) return 'water';
    if (fp.hit(box(x, z, 0, 1.2 * s, 1.2 * s))) return 'house';
    return null;
  };
  const trees = fruit.filter((t) => !treeBlocked(t)).map((t) => [...t, -1]);
  const treeRejects = {};
  for (const t of scene.trees || []) {
    const spot = [t.pos[0], t.pos[1], t.scale, treeVariant(t)];
    const why = inGarden(spot[0], spot[1]) ? 'garden' : treeBlocked(spot);
    if (why) treeRejects[t.id] = why;
    else trees.push(spot);
  }

  return { trees, treeRejects };
}
