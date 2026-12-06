// Patchwork gardens (pure, no three.js): a garden is a polygon drawn in the
// editor, cut into rows of rectangular plots with paths between them, like
// the walled gardens between the houses on Blaeu's map. Each plot gets a
// colour and a pattern (furrows, parterre, dots, lawn); some get a fruit tree.

import { rng, pointInPolygon } from './geometry.js';

export const PATTERNS = ['furrows', 'parterre', 'dots', 'lawn'];
const PATTERN_WEIGHTS = [0.45, 0.15, 0.2, 0.2];
// the greens, yellows and sea-greens of the hand-coloured map
export const GARDEN_COLORS = ['#a9c47f', '#cfd08a', '#86b27a', '#93c4a2', '#bdb56c', '#d8cc98', '#9cbc6c', '#b7d39a'];

/** Signed area (positive when the ring turns from +x towards +z). */
export function ringArea(ring) {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
  return a / 2;
}

/** Direction (rad) the plots line up with: the garden's angle, or its longest edge. */
export function gardenAxis(g) {
  if (g.angle != null && Number.isFinite(g.angle)) return (g.angle * Math.PI) / 180;
  let best = 0;
  let angle = 0;
  const p = g.polygon;
  for (let i = 0; i < p.length; i++) {
    const [ax, az] = p[i];
    const [bx, bz] = p[(i + 1) % p.length];
    const L = Math.hypot(bx - ax, bz - az);
    if (L > best) { best = L; angle = Math.atan2(bz - az, bx - ax); }
  }
  return angle;
}

/**
 * Sutherland-Hodgman: the part of `subject` (any simple polygon) inside the
 * convex polygon `clip`. A concave subject may come back with zero-width
 * slivers along the clip edges, which do no harm when drawn.
 */
export function clipConvex(subject, clip) {
  const s = ringArea(clip) > 0 ? 1 : -1;
  let out = subject;
  for (let i = 0; i < clip.length && out.length; i++) {
    const [ax, az] = clip[i];
    const [bx, bz] = clip[(i + 1) % clip.length];
    const side = ([x, z]) => s * ((bx - ax) * (z - az) - (bz - az) * (x - ax));
    const input = out;
    out = [];
    for (let k = 0; k < input.length; k++) {
      const p = input[k];
      const q = input[(k + 1) % input.length];
      const sp = side(p);
      const sq = side(q);
      if (sp >= 0) out.push(p);
      if ((sp >= 0) !== (sq >= 0)) {
        const t = sp / (sp - sq);
        out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
      }
    }
  }
  return out;
}

function pick(R, weights) {
  let r = R() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < weights.length; i++) if ((r -= weights[i]) < 0) return i;
  return weights.length - 1;
}

/**
 * Plots and tree spots of a garden.
 * Returns {axis, plots: [{ring, color, pattern}], trees: [[x, z, scale]]}.
 */
export function gardenPlots(g) {
  const poly = g.polygon;
  const out = { axis: 0, plots: [], trees: [] };
  if (!poly || poly.length < 3) return out;
  const axis = gardenAxis(g);
  out.axis = axis;
  const ux = Math.cos(axis);
  const uz = Math.sin(axis);
  const vx = -uz;
  const vz = ux;
  let u0 = Infinity; let u1 = -Infinity; let v0 = Infinity; let v1 = -Infinity;
  for (const [x, z] of poly) {
    const u = x * ux + z * uz;
    const v = x * vx + z * vz;
    u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
  }
  const R = rng(g.seed ?? 1);
  const [plotLen, plotDepth] = g.plot || [12, 8];
  const half = Math.max(0, g.path ?? 1.2) / 2;
  const world = (u, v) => [u * ux + v * vx, u * uz + v * vz];
  for (let v = v0; v < v1;) {
    const depth = Math.max(2, plotDepth * (0.7 + 0.6 * R()));
    for (let u = u0 + (R() - 0.5) * plotLen * 0.5; u < u1;) {
      const len = Math.max(2, plotLen * (0.6 + 0.9 * R()));
      const a = Math.max(u, u0 - 1) + half;
      const b = u + len - half;
      const c = v + half;
      const d = Math.min(v + depth, v1 + 1) - half;
      u += len;
      if (b - a < 1 || d - c < 1) continue;
      const rect = [world(a, c), world(b, c), world(b, d), world(a, d)];
      const ring = clipConvex(poly, rect);
      if (ring.length < 3 || Math.abs(ringArea(ring)) < 4) continue;
      const pattern = PATTERNS[pick(R, PATTERN_WEIGHTS)];
      out.plots.push({ ring, color: GARDEN_COLORS[Math.floor(R() * GARDEN_COLORS.length)], pattern });
      // fruit trees: one in some plots, a few in the dotted ones (orchards)
      const n = pattern === 'dots' ? 2 : 1;
      for (let k = 0; k < n; k++) {
        if (R() >= (g.trees ?? 0.25)) continue;
        const [x, z] = world(a + (b - a) * (0.25 + 0.5 * R()), c + (d - c) * (0.25 + 0.5 * R()));
        if (pointInPolygon(x, z, poly)) out.trees.push([x, z, 0.45 + 0.25 * R()]);
      }
    }
    v += depth;
  }
  return out;
}

/** Bounding box [x0, z0, x1, z1] of a ring. */
export function ringBounds(ring) {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, z] of ring) {
    b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], z); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], z);
  }
  return b;
}
