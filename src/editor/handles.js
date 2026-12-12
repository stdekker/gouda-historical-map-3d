// Editor overlays: every editable item drawn as fat lines on top of the scene,
// the selection highlighted, vertex and midpoint handles, the drawing preview.

import * as THREE from 'three';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { footprint, offsetPolyline, segmentsOf } from '../scene/geometry.js';
import { TREE_CROWNS, treeVariant } from '../scene/model.js';

/** Overlays float this far above the ground. */
export const LIFT = 0.6;

export const COLORS = {
  walls: '#ffd400',
  canals: '#2f8fff',
  canalBanks: '#8cc4ff',
  rivers: '#39d0e0',
  roads: '#fff0b8',
  rows: '#4fe36a',
  houses: '#ffcf83',
  bridges: '#ff9f1a',
  landmarks: '#ff3df0',
  gardens: '#b5e655',
  trees: '#2ee6a6',
  treeHidden: '#8a9299',
  placeholder: '#b98cff',
  selection: '#ffffff',
  preview: '#ff5a36',
};

/** Points of an item and whether they form a closed ring. */
export function shapeOf(kind, item) {
  if (kind === 'rivers') return { pts: item.polygon, closed: true };
  if (kind === 'walls') return { pts: item.points, closed: !!item.closed };
  if (kind === 'gardens') return { pts: item.polygon, closed: true };
  return { pts: item.points, closed: false };
}

/** Crown radius of a scene tree (m). */
export const treeRadius = (tree) => TREE_CROWNS[treeVariant(tree)] * tree.scale;

/** Oriented rectangle corners for bridges, houses and landmarks. */
export function rectOf(kind, item) {
  const [depth, width] = kind === 'bridges' ? [item.span + 2, item.width]
    : kind === 'houses' ? footprint(item.variant) : item.size;
  const hx = depth / 2, hz = width / 2;
  const r = (item.rot * Math.PI) / 180;
  const ux = Math.cos(r);
  const uz = Math.sin(r);
  const [x, z] = item.pos;
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([su, sv]) =>
    [x + su * hx * ux - sv * hz * uz, z + su * hx * uz + sv * hz * ux]);
  return { corners, hx, hz, ux, uz };
}

/** Tip of the +X pointer of a bridge or landmark: drag it to rotate. */
export function pointerTip(kind, item) {
  const { hx, ux, uz } = rectOf(kind, item);
  return [item.pos[0] + ux * (hx + 4), item.pos[1] + uz * (hx + 4)];
}

/** Line segments [ax, az, bx, bz, color] drawn for an item; hidden: a tree that is left out of the scene. */
export function itemSegments(kind, item, hidden = false, wallSpans = null) {
  const out = [];
  const add = (segs, color) => segs.forEach((s) => out.push([...s, color]));
  if (kind === 'trees') {
    // an octagon round the crown, and a cross when it is left out
    const r = treeRadius(item);
    const [x, z] = item.pos;
    const ring = Array.from({ length: 8 }, (_, i) => [x + r * Math.cos((i * Math.PI) / 4), z + r * Math.sin((i * Math.PI) / 4)]);
    const color = hidden ? COLORS.treeHidden : COLORS.trees;
    add(segmentsOf(ring, true), color);
    if (hidden) add([[x - r, z - r, x + r, z + r], [x - r, z + r, x + r, z - r]], color);
    return out;
  }
  if (kind === 'bridges' || kind === 'landmarks' || kind === 'houses') {
    const { corners, hx, ux, uz } = rectOf(kind, item);
    const color = hidden ? COLORS.treeHidden : kind === 'landmarks' && !item.asset ? COLORS.placeholder : COLORS[kind];
    add(segmentsOf(corners, true), color);
    const [x, z] = item.pos;
    // +X direction (landmark front / bridge span direction); its tip is the rotate handle
    const [tx, tz] = pointerTip(kind, item);
    add([[x, z, tx, tz]], color);
    if (hidden || (kind === 'landmarks' && !item.asset)) add(segmentsOf([corners[0], corners[2]]).concat(segmentsOf([corners[1], corners[3]])), color);
    return out;
  }
  const { pts, closed } = shapeOf(kind, item);
  if (pts.length < 2) return out;
  add((kind === 'walls' && wallSpans) ? wallSpans.get(item.id) : segmentsOf(pts, closed), COLORS[kind]);
  if (kind === 'canals' || kind === 'roads') {
    for (const d of [item.width / 2, -item.width / 2]) add(segmentsOf(offsetPolyline(pts, d)), kind === 'canals' ? COLORS.canalBanks : COLORS.roads);
  }
  if (kind === 'rows') {
    // ticks on the side where the houses stand, pointing away from the line
    const s = item.side === 'left' ? -1 : 1;
    for (const [ax, az, bx, bz] of segmentsOf(pts)) {
      const L = Math.hypot(bx - ax, bz - az);
      if (L < 1) continue;
      const nx = (-(bz - az) / L) * s;
      const nz = ((bx - ax) / L) * s;
      for (let t = Math.min(4, L / 2); t < L; t += 12) {
        const x = ax + ((bx - ax) * t) / L;
        const z = az + ((bz - az) * t) / L;
        out.push([x, z, x + nx * 4, z + nz * 4, COLORS.rows]);
      }
    }
  }
  return out;
}

export function createOverlay({ renderer, groundY }) {
  const y = (x, z) => groundY(x, z) + LIFT;
  const group = new THREE.Group();
  group.renderOrder = 20;
  const size = renderer.getSize(new THREE.Vector2());

  const material = (width, opts = {}) => new LineMaterial({
    linewidth: width, vertexColors: true, depthTest: false, transparent: true, resolution: size.clone(), ...opts,
  });
  const mats = [material(2, { opacity: 0.85 }), material(5), material(2.5, { dashed: false })];

  function lines(mat) {
    const l = new LineSegments2(new LineSegmentsGeometry(), mat);
    l.renderOrder = 20;
    l.frustumCulled = false;
    l.visible = false;
    group.add(l);
    return l;
  }
  const all = lines(mats[0]);
  const selected = lines(mats[1]);
  const preview = lines(mats[2]);

  const color = new THREE.Color();
  function setSegments(l, segs) {
    l.geometry.dispose();
    l.geometry = new LineSegmentsGeometry();
    l.visible = segs.length > 0;
    if (!segs.length) return;
    const pos = new Float32Array(segs.length * 6);
    const col = new Float32Array(segs.length * 6);
    segs.forEach(([ax, az, bx, bz, c], i) => {
      pos.set([ax, y(ax, az), az, bx, y(bx, bz), bz], i * 6);
      color.set(c);
      col.set([color.r, color.g, color.b, color.r, color.g, color.b], i * 6);
    });
    l.geometry.setPositions(pos);
    l.geometry.setColors(col);
  }

  // handles: vertices (big squares) and segment midpoints (small, "+" to insert)
  function points(sizePx, c) {
    const p = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({
      color: c, size: sizePx, sizeAttenuation: false, depthTest: false, transparent: true,
    }));
    p.renderOrder = 22;
    p.frustumCulled = false;
    group.add(p);
    return p;
  }
  const vertices = points(11, '#ffffff');
  const mids = points(7, '#9fd0ff');
  const hover = points(15, '#ff5a36');
  const setPoints = (p, pts) => {
    p.geometry.dispose();
    p.geometry = new THREE.BufferGeometry().setAttribute('position',
      new THREE.BufferAttribute(new Float32Array(pts.flatMap(([x, z]) => [x, y(x, z) + 0.1, z])), 3));
    p.visible = pts.length > 0;
  };

  return {
    group,
    /** Hidden houses and trees remain selectable to correct blocked positions. */
    drawAll(model, hidden = {}, wallSpans = null) {
      const segs = [];
      for (const kind of ['rivers', 'gardens', 'canals', 'walls', 'roads', 'rows', 'houses', 'bridges', 'landmarks', 'trees']) {
        for (const item of model[kind]) segs.push(...itemSegments(kind, item, !!hidden[kind]?.[item.id], wallSpans));
      }
      setSegments(all, segs);
    },
    drawSelection(kind, item, wallSpans) {
      setSegments(selected, item ? itemSegments(kind, item, false, wallSpans).map((s) => [...s.slice(0, 4), COLORS.selection]) : []);
    },
    drawPreview(segs) { setSegments(preview, segs.map((s) => [...s.slice(0, 4), COLORS.preview])); },
    setHandles(vs, ms) { setPoints(vertices, vs); setPoints(mids, ms); },
    setHover(pt) { setPoints(hover, pt ? [pt] : []); },
    resize(w, h) { mats.forEach((m) => m.resolution.set(w, h)); },
  };
}
