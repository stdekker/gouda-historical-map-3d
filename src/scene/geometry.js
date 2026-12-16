// Pure 2D geometry for the scene builder and the editor (no three.js, so node
// can test it). Coordinates are world metres in the ground plane: [x, z].
//
// House placement is a port of blender/houses.py: oriented-box footprints in a
// spatial hash with a separating-axis overlap test, and rows of narrow houses
// packed along a line with their gables facing it.

// --------------------------------------------------------------- house sizes
// Mirrors blender/house_specs.py: depth along +X, width, wall height, roof height.
export const HOUSES = {
  house_a: [9.0, 6.0, 4.0, 5.0],
  house_b: [10.0, 6.5, 7.0, 5.5],
  house_c: [8.0, 7.5, 3.8, 4.6],
};
export const VARIANTS = Object.keys(HOUSES);
export const EAVE = 0.06; // short side eaves on attached houses

/** Roof footprint [depth, width] of a house variant (index) with its scales. */
export function footprint(variant, sx = 1, sz = 1) {
  const [depth, width] = HOUSES[VARIANTS[variant]];
  return [(depth + 0.35) * sx, (width + 2 * EAVE) * sz];
}

export const QUAY = 5.0;          // quay street between a canal bank and the facades
export const GAP = 0.15;          // gap between neighbouring roofs in a row
export const ALLEY = [1.15, 1.65];
export const MARGIN = 0.05;       // clearance added around every house footprint
const CELL = 16;                  // spatial-hash cell size

// --------------------------------------------------------------- random
/** Small deterministic PRNG (mulberry32); returns () => [0, 1). */
export function rng(seed) {
  let a = (seed >>> 0) || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const uniform = (r, lo, hi) => lo + (hi - lo) * r();
const round = (v, d = 2) => Math.round(v * 10 ** d) / 10 ** d;

// --------------------------------------------------------------- basics
export function distToSegment(px, pz, ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  const L2 = dx * dx + dz * dz;
  const t = L2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / L2)) : 0;
  const x = ax + t * dx;
  const z = az + t * dz;
  return { d: Math.hypot(px - x, pz - z), t, x, z };
}

/** Nearest point on a polyline: {d, i (segment index), t, x, z}. */
export function nearestOnPolyline(points, px, pz, closed = false) {
  let best = null;
  const n = closed ? points.length : points.length - 1;
  for (let i = 0; i < n; i++) {
    const [ax, az] = points[i];
    const [bx, bz] = points[(i + 1) % points.length];
    const r = distToSegment(px, pz, ax, az, bx, bz);
    if (!best || r.d < best.d) best = { ...r, i };
  }
  if (!best && points.length) best = { d: Math.hypot(px - points[0][0], pz - points[0][1]), i: 0, t: 0, x: points[0][0], z: points[0][1] };
  return best;
}

export function pointInPolygon(x, z, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i];
    const [xj, zj] = ring[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

export function polylineLength(points, closed = false) {
  let L = 0;
  const n = closed ? points.length : points.length - 1;
  for (let i = 0; i < n; i++) {
    const [ax, az] = points[i];
    const [bx, bz] = points[(i + 1) % points.length];
    L += Math.hypot(bx - ax, bz - az);
  }
  return L;
}

/** Segments [[ax, az, bx, bz], ...] of a polyline. */
export function segmentsOf(points, closed = false) {
  const out = [];
  const n = closed ? points.length : points.length - 1;
  for (let i = 0; i < n; i++) out.push([...points[i], ...points[(i + 1) % points.length]]);
  return out;
}

/**
 * Offset a polyline sideways by d (positive = right of travel, i.e. the normal
 * (-uz, ux) in x-z, which is screen-right in the top-down map view).
 * Mitred joins, limited to 3 x d.
 */
export function offsetPolyline(points, d) {
  const n = points.length;
  if (n < 2) return points.map((p) => [...p]);
  const normals = [];
  for (let i = 0; i < n - 1; i++) {
    const [ax, az] = points[i];
    const [bx, bz] = points[i + 1];
    const L = Math.hypot(bx - ax, bz - az) || 1;
    normals.push([-(bz - az) / L, (bx - ax) / L]);
  }
  return points.map(([x, z], i) => {
    const a = normals[Math.max(0, i - 1)];
    const b = normals[Math.min(n - 2, i)];
    let mx = a[0] + b[0];
    let mz = a[1] + b[1];
    const ml = Math.hypot(mx, mz);
    if (ml < 1e-6) return [x + b[0] * d, z + b[1] * d];
    mx /= ml;
    mz /= ml;
    const cos = mx * b[0] + mz * b[1];
    const k = Math.min(3, 1 / Math.max(cos, 1e-3));
    return [round(x + mx * d * k, 3), round(z + mz * d * k, 3)];
  });
}

/**
 * Stadium polygon around a segment (a capsule), as an open ring [[x, z], ...]
 * in counter-clockwise order. `n` points per round end. Coordinates are rounded
 * to 1 cm, which keeps polygon boolean operations stable.
 */
export function capsule(ax, az, bx, bz, r, n = 7) {
  let dx = bx - ax;
  let dz = bz - az;
  let L = Math.hypot(dx, dz);
  if (L < 1e-6) { dx = 1; dz = 0; L = 1; }
  const a0 = Math.atan2(dz, dx);
  const ring = [];
  // end cap at b: from +90 deg to -90 deg around the direction, then cap at a
  for (let i = 0; i <= n; i++) {
    const t = a0 - Math.PI / 2 + (Math.PI * i) / n;
    ring.push([round(bx + r * Math.cos(t)), round(bz + r * Math.sin(t))]);
  }
  for (let i = 0; i <= n; i++) {
    const t = a0 + Math.PI / 2 + (Math.PI * i) / n;
    ring.push([round(ax + r * Math.cos(t)), round(az + r * Math.sin(t))]);
  }
  return ring;
}

/** Capsules for every segment of a polyline (a buffered line). */
export function polylineCapsules(points, width, n = 7) {
  if (points.length === 1) return [capsule(...points[0], ...points[0], width / 2, n)];
  return segmentsOf(points).map(([ax, az, bx, bz]) => capsule(ax, az, bx, bz, width / 2, n));
}

// --------------------------------------------------------------- footprints
/** An oriented box: centre, +X direction angle phi, half extents along +X / across. */
export function box(x, z, phi, hx, hz, tag = null) {
  const c = Math.cos(phi);
  const s = Math.sin(phi);
  return { x, z, ux: c, uz: s, vx: -s, vz: c, hx, hz, r: Math.hypot(hx, hz), tag };
}

/** The oriented box covering a segment plus `extra` at both ends. */
export function segmentBox(ax, az, bx, bz, half, extra = 0, tag = null) {
  const L = Math.hypot(bx - ax, bz - az);
  return box((ax + bx) / 2, (az + bz) / 2, Math.atan2(bz - az, bx - ax), L / 2 + extra, half, tag);
}

/** 3 x 3 sample points over a box (corners, edge midpoints, centre), optionally inset. */
export function boxSamples(b, inset = 0) {
  const hx = Math.max(0, b.hx - inset);
  const hz = Math.max(0, b.hz - inset);
  const out = [];
  for (const su of [-1, 0, 1]) {
    for (const sv of [-1, 0, 1]) {
      out.push([b.x + su * hx * b.ux + sv * hz * b.vx, b.z + su * hx * b.uz + sv * hz * b.vz]);
    }
  }
  return out;
}

export function boxCorners(b) {
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([su, sv]) =>
    [b.x + su * b.hx * b.ux + sv * b.hz * b.vx, b.z + su * b.hx * b.uz + sv * b.hz * b.vz]);
}

export function overlap(a, b) {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  if (Math.hypot(dx, dz) > a.r + b.r) return false;
  for (const [ax, az] of [[a.ux, a.uz], [a.vx, a.vz], [b.ux, b.uz], [b.vx, b.vz]]) {
    const ra = a.hx * Math.abs(ax * a.ux + az * a.uz) + a.hz * Math.abs(ax * a.vx + az * a.vz);
    const rb = b.hx * Math.abs(ax * b.ux + az * b.uz) + b.hz * Math.abs(ax * b.vx + az * b.vz);
    if (Math.abs(dx * ax + dz * az) >= ra + rb) return false;
  }
  return true;
}

/** Oriented boxes in a spatial hash. */
export class Footprints {
  constructor() {
    this.grid = new Map();
    this.boxes = [];
  }

  *cells(b) {
    for (let i = Math.floor((b.x - b.r) / CELL); i <= Math.floor((b.x + b.r) / CELL); i++) {
      for (let j = Math.floor((b.z - b.r) / CELL); j <= Math.floor((b.z + b.r) / CELL); j++) yield `${i},${j}`;
    }
  }

  /** The first stored box that overlaps b, or null. */
  hit(b) {
    const seen = new Set();
    for (const c of this.cells(b)) {
      for (const k of this.grid.get(c) || []) {
        if (seen.has(k)) continue;
        seen.add(k);
        if (overlap(b, this.boxes[k])) return this.boxes[k];
      }
    }
    return null;
  }

  add(b) {
    const k = this.boxes.length;
    this.boxes.push(b);
    for (const c of this.cells(b)) {
      if (!this.grid.has(c)) this.grid.set(c, []);
      this.grid.get(c).push(k);
    }
    return b;
  }

  tryAdd(b) {
    if (this.hit(b)) return false;
    this.add(b);
    return true;
  }
}

// --------------------------------------------------------------- segment index
/**
 * Fast "is this point near any of these thick segments" lookups, e.g. canal
 * water: add(ax, az, bx, bz, half). Plus polygons (rivers) tested exactly.
 */
export class SegmentIndex {
  constructor(cell = 32) {
    this.cell = cell;
    this.grid = new Map();
    this.segs = [];
    this.polys = [];
  }

  add(ax, az, bx, bz, half, data = null) {
    const k = this.segs.length;
    this.segs.push({ ax, az, bx, bz, half, data });
    const C = this.cell;
    for (let i = Math.floor((Math.min(ax, bx) - half) / C); i <= Math.floor((Math.max(ax, bx) + half) / C); i++) {
      for (let j = Math.floor((Math.min(az, bz) - half) / C); j <= Math.floor((Math.max(az, bz) + half) / C); j++) {
        const key = `${i},${j}`;
        if (!this.grid.has(key)) this.grid.set(key, []);
        this.grid.get(key).push(k);
      }
    }
  }

  addPolygon(ring, data = null) {
    let x0 = Infinity; let z0 = Infinity; let x1 = -Infinity; let z1 = -Infinity;
    for (const [x, z] of ring) {
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
    }
    this.polys.push({ ring, x0, z0, x1, z1, data });
  }

  /** True if (x, z) lies within half + margin of a segment, or inside a polygon. */
  contains(x, z, margin = 0) {
    const C = this.cell;
    const reach = Math.ceil(margin / C);
    const ci = Math.floor(x / C);
    const cj = Math.floor(z / C);
    for (let i = ci - reach; i <= ci + reach; i++) {
      for (let j = cj - reach; j <= cj + reach; j++) {
        for (const k of this.grid.get(`${i},${j}`) || []) {
          const s = this.segs[k];
          if (distToSegment(x, z, s.ax, s.az, s.bx, s.bz).d <= s.half + margin) return true;
        }
      }
    }
    for (const p of this.polys) {
      if (x >= p.x0 && x <= p.x1 && z >= p.z0 && z <= p.z1 && pointInPolygon(x, z, p.ring)) return true;
    }
    return false;
  }
}

// --------------------------------------------------------------- houses
/** The collision box of a house (roof footprint plus MARGIN). */
export function houseBox(x, z, phi, variant, sx, sz) {
  const [depth, width] = footprint(variant, sx, sz);
  return box(x, z, phi, depth / 2 + MARGIN, width / 2 + MARGIN, 'house');
}

/**
 * Try to place one house. phi = angle of its gable (+X) direction.
 * isBlocked(box) -> reason string, or null if the site is fine.
 * Returns the house record [x, z, rotY, variant, hs, sx, sz, src] or a reason.
 */
export function placeHouse(fp, isBlocked, x, z, phi, variant, sx, sz, hs, src) {
  // round first, so the stored house is exactly the one that was tested
  x = round(x); z = round(z); phi = round(phi, 4); sx = round(sx); sz = round(sz);
  const b = houseBox(x, z, phi, variant, sx, sz);
  const why = isBlocked?.(b);
  if (why) return why;
  if (fp.hit(b)) return 'collision';
  b.house = true;
  fp.add(b);
  return [x, z, round(-phi, 4), variant, round(hs), sx, sz, src];
}

export const ROW_DEFAULTS = {
  side: 'right',
  setback: 0,
  seed: 1,
  variants: [0, 1, 2],
  alleyChance: 0.16,
  heightRange: [0.9, 1.25],
};

/**
 * Pack a row of houses along a polyline. The houses stand on the row's `side`
 * of the line ('right' = normal (-uz, ux)), `setback` metres from it, with
 * their gables (+X) facing the line.
 * Returns {houses: [[x, z, rotY, variant, hs, sx, sz, rowId]], rejects: {...}}.
 */
export function packRow(row, fp, isBlocked) {
  const opt = { ...ROW_DEFAULTS, ...row };
  const r = rng(opt.seed * 7919 + 17);
  const variants = opt.variants.length ? opt.variants : [0, 1, 2];
  const sign = opt.side === 'left' ? -1 : 1;
  const houses = [];
  const gates = [], corners = new Map();
  const rejects = {};
  const pts = opt.points;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[i + 1];
    const L = Math.hypot(bx - ax, bz - az);
    if (L < 4) continue;
    const ux = (bx - ax) / L;
    const uz = (bz - az) / L;
    const nx = -uz * sign;          // from the line towards the houses
    const nz = ux * sign;
    const phi = Math.atan2(-nz, -nx); // gable faces the line
    let t = 0.4;
    let first, last, passage;
    for (let guard = 0; guard < 2000; guard++) {
      const variant = variants[Math.floor(r() * variants.length)];
      const sx = round(uniform(r, 1.08, 1.42));
      const sz = round(uniform(r, 0.84, 1.1));
      const hs = uniform(r, opt.heightRange[0], opt.heightRange[1]);
      const [depth, width] = footprint(variant, sx, sz);
      if (t + width > L - 0.4) break;
      const tc = t + width / 2;
      const off = opt.setback + depth / 2;
      const x = ax + ux * tc + nx * off, z = az + uz * tc + nz * off;
      // Leave space for the returning frontage at inside bends.
      const res = pts.length > 2 && nearestOnPolyline(pts, x, z).d < off - 0.01
        ? 'bend' : placeHouse(fp, isBlocked, x, z, phi, variant, sx, sz, hs, opt.id ?? -1);
      if (Array.isArray(res)) {
        first ??= res;
        last = res;
        if (passage) {
          const d = opt.setback + 0.55;
          const x = ax + ux * (t - passage / 2) + nx * d;
          const z = az + uz * (t - passage / 2) + nz * d;
          const gate = box(x, z, phi, 0.23, passage / 2 - 0.08, 'gate');
          if (!isBlocked?.(gate) && !fp.hit(gate)) {
            fp.add(gate);
            gates.push({ x, z, rot: -phi, width: passage + 0.17 });
          }
        }
        houses.push(res);
        passage = r() < opt.alleyChance ? uniform(r, ...ALLEY) : 0;
        t += width + (passage || GAP);
      } else {
        passage = 0;
        rejects[res] = (rejects[res] || 0) + 1;
        t += 1.0;
      }
    }
    // Local +Z follows the row on its right bank.
    if (first) corners.set(first, first === last ? [-1, 1] : [-sign]);
    if (last && last !== first) corners.set(last, [sign]);
  }
  return { houses, rejects, gates, corners };
}

/** Rows on both quays of a canal polyline (the analysis' canal-row rule). */
export function quayRows(canal, seed = 1) {
  const off = canal.width / 2 + QUAY;
  return [
    { points: offsetPolyline(canal.points, off), side: 'right', seed },
    { points: offsetPolyline(canal.points, -off), side: 'left', seed: seed + 1 },
  ];
}
