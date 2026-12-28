// The editable scene: public/data/scene.json.
//
// All positions are world metres [x, z] (the same frame as layout.json).
// Rotations (`rot`) are degrees clockwise in the map image, as in
// blender/landmarks.py: three.js rotation.y = -rot, and the object's +X axis
// points along (cos rot, sin rot) in x-z.
//
// On first start there is no scene.json; seedFromLayout() builds one from the
// map analysis (layout.json), so the scene starts out as analysed. Older
// files without a `trees` list get the map's trees when they are migrated.

import { QUAY, ROW_DEFAULTS, footprint, rng } from './geometry.js';
import { normWind, WIND_DEFAULT } from './wind.js';

export const VERSION = 1;
export const KINDS = ['walls', 'canals', 'rivers', 'roads', 'rows', 'houses', 'bridges', 'landmarks', 'gardens', 'trees'];

export const DEFAULTS = {
  walls: { points: [], closed: true, height: 6, thickness: 2.2, towerSpacing: 110 },
  canals: { points: [], width: 12 },
  rivers: { polygon: [] },
  roads: { points: [], width: 6 },
  rows: { points: [], ...ROW_DEFAULTS },
  houses: { pos: [0, 0], rot: 0, variant: 0 },
  bridges: { pos: [0, 0], rot: 0, span: 10, width: 6 },   // span: water width crossed
  landmarks: { name: 'New landmark', asset: null, pos: [0, 0], rot: 0, size: [20, 14, 18], notes: '' },
  // plot: [length along the axis, depth] (m); angle: plot direction in degrees, null = longest edge
  gardens: { polygon: [], plot: [12, 8], path: 1.2, angle: null, hedge: true, trees: 0.25, seed: 1 },
  trees: { pos: [0, 0], scale: 1, variant: null },   // variant: index into TREE_VARIANTS
};

/** Linden models of the scene's trees (garden fruit trees use `tree`). */
export const TREE_VARIANTS = ['linde_a', 'linde_b', 'linde_c'];
/** Crown radius (m) of each variant at scale 1, from the GLBs. */
export const TREE_CROWNS = [2.5, 3.1, 1.9];

/** A tree's variant: its own, or one picked from its id (half standard, a quarter each broad and young). */
export function treeVariant(tree) {
  if (tree.variant != null) return tree.variant;
  let h = 0;
  for (const ch of String(tree.id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const r = rng(h)();
  return r < 0.5 ? 0 : r < 0.75 ? 1 : 2;
}

const PREFIX = { walls: 'wall', canals: 'canal', rivers: 'river', roads: 'road', rows: 'row', houses: 'house', bridges: 'bridge', landmarks: 'landmark', gardens: 'garden', trees: 'tree' };

/** Landmark assets that float (no clearance zone, placed at water level). */
export const FLOATING = new Set(['ship', 'boat']);
/** Landmark assets built up from the water level (y = 0), but with a clearance zone. */
export const WATERSIDE = new Set(['sluis']);
/** City gates: half the width of the masonry beside the road (m). The city wall opens there. */
export const GATES = new Map([
  ['gate_kleiweg', 4.5], ['gate_tiendeweg', 5.25], ['gate_potters', 4],
  ['gate_dijk', 4.375], ['gate_veerstal', 4], ['gate_tolhuis', 3],
]);
/** Landmark assets with deep footings: they stand at the street level in their middle. */
export const FOOTED = new Set([...GATES.keys(), 'ijsseltoren']);
const LANDMARK_HEIGHT = {
  church: 80, townhall: 40, gate: 26, tower: 20, windmill: 30, ship: 17, boat: 17, sluis: 6,
  gate_kleiweg: 19, gate_tiendeweg: 22.5, gate_potters: 17.5, gate_dijk: 17.5, gate_veerstal: 16.5, gate_tolhuis: 10.5,
  ijsseltoren: 14.5,
};
const FLOATING_SIZE = { ship: [17, 4.5, 17], boat: [17, 4.5, 17] };

export function emptyScene() {
  return { version: VERSION, ...Object.fromEntries(KINDS.map((k) => [k, []])), wind: { ...WIND_DEFAULT } };
}

/** A fresh id for kind, unique within scene. */
export function newId(scene, kind) {
  const prefix = PREFIX[kind];
  let max = 0;
  for (const it of scene[kind]) {
    const m = String(it.id).match(/-(\d+)$/);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `${prefix}-${max + 1}`;
}

export function create(scene, kind, props = {}) {
  const item = { id: newId(scene, kind), ...structuredClone(DEFAULTS[kind]), ...props };
  scene[kind].push(item);
  return item;
}

/**
 * Fill in missing fields and ids (older or hand-edited files). With the
 * analysis (layout), a file that has no `trees` list yet gets the map's trees;
 * an empty list stays empty.
 */
export function migrate(raw, layout = null) {
  const scene = { ...emptyScene(), ...raw, version: VERSION };
  for (const kind of KINDS) {
    scene[kind] = (raw[kind] || []).map((it) => ({ ...structuredClone(DEFAULTS[kind]), ...it }));
    for (const it of scene[kind]) if (it.id == null) it.id = newId(scene, kind);
  }
  if (!Array.isArray(raw.trees) && layout) seedTrees(scene, layout);
  for (const t of scene.trees) t.variant = treeVariant(t);
  delete scene.infill;
  scene.wind = normWind(raw.wind);
  return scene;
}

const r2 = (v) => Math.round(v * 100) / 100;
/** Degrees in (-180, 180], one decimal. */
export const normDeg = (d) => Math.round((((d + 180) % 360 + 360) % 360 - 180) * 10) / 10;

/**
 * Rows of houses from the analysis: the canal-row houses of each canal run and
 * side become one row (split where the houses have a gap), whose line is the
 * quay facade line.
 */
function seedRows(layout) {
  const groups = new Map();
  layout.houses.forEach(([x, z, , variant, , sx = 1, sz = 1, canal = -1]) => {
    if (canal < 0) return;
    const [ax, az, bx, bz] = layout.canals[canal];
    const L = Math.hypot(bx - ax, bz - az);
    const ux = (bx - ax) / L;
    const uz = (bz - az) / L;
    const side = (x - ax) * -uz + (z - az) * ux > 0 ? 'right' : 'left';
    const t = (x - ax) * ux + (z - az) * uz;
    const width = footprint(variant, sx, sz)[1];
    const key = `${canal}:${side}`;
    if (!groups.has(key)) groups.set(key, { canal, side, spans: [] });
    groups.get(key).spans.push([t - width / 2, t + width / 2]);
  });
  const rows = [];
  const seeds = rng(1650);
  for (const { canal, side, spans } of groups.values()) {
    const [ax, az, bx, bz, w] = layout.canals[canal];
    const L = Math.hypot(bx - ax, bz - az);
    const ux = (bx - ax) / L;
    const uz = (bz - az) / L;
    const s = side === 'right' ? 1 : -1;
    const off = w / 2 + QUAY;
    const nx = -uz * s * off;
    const nz = ux * s * off;
    spans.sort((p, q) => p[0] - q[0]);
    const runs = [];
    for (const sp of spans) {
      const last = runs[runs.length - 1];
      if (last && sp[0] - last[1] < 12) last[1] = Math.max(last[1], sp[1]);
      else runs.push([...sp]);
    }
    for (const [t0, t1] of runs) {
      const a = t0 - 0.5;
      const b = t1 + 0.5;
      rows.push({
        points: [[r2(ax + ux * a + nx), r2(az + uz * a + nz)], [r2(ax + ux * b + nx), r2(az + uz * b + nz)]],
        side,
        seed: Math.floor(seeds() * 1e6),
      });
    }
  }
  return rows;
}

/** The trees found on the map, as scene trees. */
function seedTrees(scene, layout) {
  for (const [x, z, s] of layout.trees || []) {
    const t = create(scene, 'trees', { pos: [x, z], scale: s });
    t.variant = treeVariant(t);
  }
}

export function seedFromLayout(layout) {
  const scene = emptyScene();
  const deg = (rad) => Math.round((rad * 180) / Math.PI * 10) / 10;
  create(scene, 'walls', { points: layout.wall.map((p) => [...p]) });
  for (const c of layout.canalLines || []) create(scene, 'canals', { points: c.points, width: c.width });
  for (const poly of layout.rivers || []) create(scene, 'rivers', { polygon: poly });
  for (const r of seedRows(layout)) create(scene, 'rows', r);
  for (const b of layout.bridges || []) {
    create(scene, 'bridges', { pos: b.pos, rot: normDeg(deg(b.canalAngle) + 90), span: r2(b.span), width: b.width });
  }
  const clearance = layout.clearance || {};
  for (const lm of layout.landmarks) {
    const half = clearance[lm.asset];
    const size = half ? [half[0] * 2, half[1] * 2, LANDMARK_HEIGHT[lm.asset] || 30]
      : FLOATING_SIZE[lm.asset] || [20, 14, LANDMARK_HEIGHT[lm.asset] || 20];
    create(scene, 'landmarks', { name: lm.name, asset: lm.asset, pos: lm.pos, rot: lm.rot, size, notes: '' });
  }
  seedTrees(scene, layout);
  scene.seededFrom = { file: 'layout.json', at: new Date().toISOString() };
  return scene;
}

/** Light validation, shared with tools/serve.py's checks. Returns an error string or null. */
export function validate(scene) {
  if (!scene || typeof scene !== 'object') return 'not an object';
  if (scene.version !== VERSION) return `unknown version ${scene.version}`;
  for (const kind of KINDS) {
    if (!Array.isArray(scene[kind])) return `${kind} is not a list`;
    const ids = new Set();
    for (const it of scene[kind]) {
      if (ids.has(it.id)) return `duplicate id ${it.id}`;
      ids.add(it.id);
    }
  }
  return null;
}
