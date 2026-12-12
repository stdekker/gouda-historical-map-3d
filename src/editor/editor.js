// In-browser scene editor: walls, canals, roads, house rows, bridges,
// (placeholder) landmarks, gardens and trees. Edits public/data/scene.local.json
// through tools/serve.py.
//
// Tools: V select · W wall · C canal · R road · H house row · B bridge · L landmark · G garden · E tree
// Drawing: click adds a point (snaps to vertices within 4 m; hold Alt to not
// snap), Enter or double-click finishes, Backspace removes the last point, Esc
// cancels. Select: drag vertices, drag the small midpoints to insert one, drag
// bridges/landmarks/trees; Delete removes the hovered vertex or the selection;
// [ and ] rotate (Shift: 15 deg), or drag the tip of the pointer (Shift snaps to 15 deg). T toggles a top-down view. Ctrl+Z / Ctrl+Y undo
// and redo, Ctrl+S saves.

import * as THREE from 'three';
import { create, seedFromLayout, migrate, validate, TREE_VARIANTS } from '../scene/model.js';
import { nearestOnPolyline, quayRows, segmentsOf, pointInPolygon } from '../scene/geometry.js';
import { towerPoint, towerAllowed } from '../scene/placement.js';
import { ringArea } from '../scene/gardens.js';
import { createOverlay, shapeOf, rectOf, pointerTip, LIFT, treeRadius } from './handles.js';

const TOOLS = [
  { id: 'select', key: 'v', label: 'Select', hint: 'Click an item to select it. Drag handles to move; drag the small midpoints to add a vertex; drag the tip of a building\'s pointer to rotate it (Shift: 15° steps).' },
  { id: 'walls', key: 'w', label: 'Wall', hint: 'Click to add wall points; Enter or double-click to finish.' },
  { id: 'canals', key: 'c', label: 'Canal', hint: 'Click to add canal points; Enter or double-click to finish. The land and quays rebuild.' },
  { id: 'roads', key: 'r', label: 'Road', hint: 'Click to add road points; Enter or double-click to finish. Houses on the road are removed.' },
  { id: 'rows', key: 'h', label: 'House row', hint: 'Draw the facade line. Houses stand on the right of the drawing direction, gables facing the line (flip in the properties).' },
  { id: 'houses', key: 'i', label: 'House', hint: 'Click to place one house. Drag to move it, rotate with [ and ], or choose a model in the properties.' },
  { id: 'bridges', key: 'b', label: 'Bridge', hint: 'Click on a canal to place a bridge across it.' },
  { id: 'landmarks', key: 'l', label: 'Landmark', hint: 'Click to place a placeholder landmark; name it and pick a model later.' },
  { id: 'gardens', key: 'g', label: 'Garden', hint: 'Click the corners of a garden; Enter or double-click to close it. Individual houses and trees inside give way.' },
  { id: 'trees', key: 'e', label: 'Tree', hint: 'Click to plant a linden; keep clicking to plant more. A new tree is the type last picked in the properties, else a random one. Trees on a house, road or water, or in a garden, are left out: grey with a cross.' },
];
const SNAP = 4;            // m
const PICK_PX = 8;         // screen distance for picking lines and handles
const DRAFT_KEY = 'gouda-scene-draft';
const MAX_UNDO = 100;
const LINE_KINDS = ['walls', 'canals', 'rivers', 'roads', 'rows', 'gardens'];
const TREE_LEFT_OUT = { garden: 'it stands in a garden', house: 'a house, wall, road or landmark is in the way', water: 'it stands in the water', frame: 'it is outside the map' };

const r2 = (v) => Math.round(v * 100) / 100;
const deg = (rad) => Math.round((rad * 180) / Math.PI * 10) / 10;
const normDeg = (d) => Math.round((((d + 180) % 360 + 360) % 360 - 180) * 10) / 10;

export function createEditor({ scene: scene3, camera, renderer, controls, world, flyTo }) {
  const { H, layout } = world;
  const M = layout.metersPerPixel;
  const [CX, CY] = layout.centerPx;
  const toPx = (x, z) => [Math.round(x / M + CX), Math.round(z / M + CY)];
  const overlay = createOverlay({ renderer, groundY: world.groundY });
  overlay.group.userData.overlay = true;
  scene3.add(overlay.group);

  const ed = {
    active: false,
    tool: 'select',
    sel: null,              // {kind, id}
    drawing: null,          // {kind, points}
    hoverVertex: null,      // {index} on the selection
    drag: null,
    dirty: false,
    canSave: false,
  };
  const undo = [];
  const redo = [];

  // ---------------------------------------------------------------- panel
  const bar = document.createElement('div');
  bar.className = 'editor-bar';
  bar.hidden = true;
  bar.innerHTML = TOOLS.map((t) =>
    `<button type="button" data-tool="${t.id}" title="${t.hint}">${t.label} <kbd>${t.key.toUpperCase()}</kbd></button>`).join('')
    + '<span class="sep"></span><button type="button" data-act="top" title="Top-down view">Top <kbd>T</kbd></button>'
    + '<button type="button" data-act="undo" title="Undo (Ctrl+Z)">Undo</button>'
    + '<button type="button" data-act="redo" title="Redo (Ctrl+Y)">Redo</button>';
  document.body.appendChild(bar);

  const panel = document.createElement('aside');
  panel.className = 'editor-panel';
  panel.hidden = true;
  panel.innerHTML = `
    <h2>Editor</h2>
    <p class="editor-hint"></p>
    <p class="editor-cursor"></p>
    <section class="editor-props"></section>
    <section class="editor-save">
      <button type="button" data-act="save" class="primary">Save <kbd>Ctrl+S</kbd></button>
      <span class="editor-state"></span>
      <p class="editor-message" role="status"></p>
      <details>
        <summary>More</summary>
        <button type="button" data-act="download">Download scene.json</button>
        <button type="button" data-act="reset">Reset from map analysis…</button>
        <p class="editor-source"></p>
      </details>
      <div class="editor-draft" hidden>
        <p></p>
        <button type="button" data-act="restore">Restore draft</button>
        <button type="button" data-act="discard">Discard</button>
      </div>
    </section>`;
  document.body.appendChild(panel);
  const $ = (s) => panel.querySelector(s);
  const hintEl = $('.editor-hint');
  const cursorEl = $('.editor-cursor');
  const propsEl = $('.editor-props');
  const stateEl = $('.editor-state');
  const messageEl = $('.editor-message');

  const message = (text, kind = '') => {
    messageEl.textContent = text;
    messageEl.dataset.kind = kind;
  };

  // ---------------------------------------------------------------- model access
  const model = () => world.model;
  const find = (kind, id) => model()[kind].find((it) => it.id === id);
  const selected = () => (ed.sel ? find(ed.sel.kind, ed.sel.id) : null);
  const towerSites = () => world.placement.towerSites.get(ed.sel.id);

  function editTower(index, point) {
    const wall = selected();
    const sites = towerSites();
    if (point) {
      const active = world.placement.towers;
      if (!towerAllowed(point, world.placement, active, active.indexOf(sites[index]))) {
        message('Choose dry wall clear of landmarks and other towers.', 'warn');
        refreshOverlay();
        return;
      }
    }
    change(['walls'], () => {
      wall.towers = sites.map(p => p.map(r2));
      if (point) wall.towers[index] = point.map(r2);
      else wall.towers.splice(index, 1);
      ed.sel.towerIndex = point ? index : null;
    });
    message(point ? 'Tower placed.' : 'Tower removed.');
  }

  function refreshOverlay() {
    const spans = ed.drag?.kind === 'walls' ? null : world.placement.wallSpans;
    overlay.drawAll(model(), { trees: world.placement.treeRejects, houses: world.placement.houseRejects }, spans);
    const item = selected();
    overlay.drawSelection(ed.sel?.kind, item, spans);
    if (item && ed.sel.towers) {
      const sites = towerSites();
      const active = world.placement.towers;
      overlay.setHandles(sites.filter(p => active.includes(p)), sites.filter(p => !active.includes(p)));
      overlay.setHover(sites[ed.sel.towerIndex]);
    } else if (item && ed.sel.kind === 'trees') {
      overlay.setHandles([item.pos], []);
    } else if (item && LINE_KINDS.includes(ed.sel.kind)) {
      const { pts, closed } = shapeOf(ed.sel.kind, item);
      overlay.setHandles(pts, segmentsOf(pts, closed).map(([ax, az, bx, bz]) => [(ax + bx) / 2, (az + bz) / 2]));
    } else if (item) {
      overlay.setHandles(item.asset === 'tower' ? [item.pos] : [item.pos, pointerTip(ed.sel.kind, item)], []);
    } else {
      overlay.setHandles([], []);
    }
    drawPreview();
  }

  // ---------------------------------------------------------------- undo / changes
  const snapshot = () => JSON.stringify(model());

  function markDirty() {
    ed.dirty = true;
    stateEl.textContent = '● unsaved changes';
    document.title = '• Gouda ca. 1650';
    scheduleDraft();
  }

  /** Apply a change: undo snapshot, mutate, rebuild the affected kinds. */
  function change(kinds, mutate, before = snapshot()) {
    const res = mutate?.();
    undo.push(before);
    if (undo.length > MAX_UNDO) undo.shift();
    redo.length = 0;
    world.rebuild(kinds);
    markDirty();
    refreshOverlay();
    renderProps();
    return res;
  }

  /** Swap in a whole new model (undoable). */
  function replaceModel(next) {
    if (ed.sel?.towers) select(null);
    undo.push(snapshot());
    redo.length = 0;
    world.setModel(next);
    if (ed.sel && !selected()) ed.sel = null;
    markDirty();
    refreshOverlay();
    renderProps();
  }

  function restore(json) {
    if (ed.sel?.towers) {
      ed.sel.towerIndex = null;
      message('');
    }
    world.setModel(migrate(JSON.parse(json), layout));
    if (ed.sel && !selected()) ed.sel = null;
    markDirty();
    refreshOverlay();
    renderProps();
  }
  function doUndo() {
    if (!undo.length) return message('Nothing to undo.');
    redo.push(snapshot());
    restore(undo.pop());
  }
  function doRedo() {
    if (!redo.length) return message('Nothing to redo.');
    undo.push(snapshot());
    restore(redo.pop());
  }

  // ---------------------------------------------------------------- saving
  let draftTimer = null;
  function scheduleDraft() {
    clearTimeout(draftTimer);
    draftTimer = setTimeout(() => {
      try { localStorage.setItem(DRAFT_KEY, JSON.stringify({ at: Date.now(), scene: model() })); } catch { /* full or private */ }
    }, 800);
  }
  function clearDraft() {
    clearTimeout(draftTimer);
    try { localStorage.removeItem(DRAFT_KEY); } catch { /* ignore */ }
  }

  function download() {
    const blob = new Blob([JSON.stringify(model(), null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'scene.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  async function save() {
    const err = validate(model());
    if (err) return message(`Not saved: ${err}`, 'error');
    if (!ed.canSave) {
      download();
      return message('Downloaded scene.json. Save it as public/data/scene.local.json and run python3 tools/serve.py.', 'warn');
    }
    try {
      const res = await fetch('api/scene', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(model()),
      });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error || res.statusText);
      ed.dirty = false;
      clearDraft();
      world.source = 'scene.local.json';
      $('.editor-source').textContent = 'Local map saved. The shared scene.json is unchanged.';
      stateEl.textContent = 'saved';
      document.title = 'Gouda ca. 1650';
      message(`Saved public/data/scene.local.json${out.backup ? ` (previous version in ${out.backup})` : ''}.`, 'ok');
    } catch (e) {
      message(`Save failed: ${e.message}. Your edits are kept as a draft in this browser.`, 'error');
    }
  }

  fetch('api/ping', { cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : null)).then((j) => { ed.canSave = !!j?.save; })
    .catch(() => { ed.canSave = false; })
    .finally(() => {
      $('.editor-source').textContent = `Scene loaded from ${world.source}. ${ed.canSave ? 'Saves stay local in scene.local.json.' : 'No save server: Save downloads the file.'}`;
    });

  // a draft left from an earlier session (cleared on every successful save)
  try {
    const draft = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null');
    if (draft?.scene && JSON.stringify(draft.scene) !== snapshot()) {
      const box = $('.editor-draft');
      box.hidden = false;
      box.querySelector('p').textContent = `Unsaved edits from ${new Date(draft.at).toLocaleString()} are stored in this browser.`;
      box.querySelector('[data-act=restore]').onclick = () => {
        replaceModel(migrate(draft.scene, layout));
        box.hidden = true;
        message('Draft restored. Save to keep it.', 'ok');
      };
      box.querySelector('[data-act=discard]').onclick = () => { clearDraft(); box.hidden = true; };
    }
  } catch { /* ignore a broken draft */ }

  window.addEventListener('beforeunload', (e) => {
    if (ed.dirty) e.preventDefault();
  });

  // ---------------------------------------------------------------- picking
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -H);
  const v3 = new THREE.Vector3();
  const hit = new THREE.Vector3();

  /** The ground point under the cursor: the ray meets the plane at the ground height there (iterated). */
  function groundAt(e) {
    const rect = renderer.domElement.getBoundingClientRect();
    ndc.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    let p = null;
    let y = H;
    for (let i = 0; i < 6; i++) {
      plane.constant = -y;
      if (!raycaster.ray.intersectPlane(plane, hit)) break;
      p = [hit.x, hit.z];
      const ny = world.groundY(hit.x, hit.z) + (ed.sel?.towers ? LIFT : 0);
      if (Math.abs(ny - y) < 0.01) break;
      y = ny;
    }
    return p;
  }
  /** Screen position of a point as drawn by the overlay (LIFT above the ground). */
  function screenOf([x, z]) {
    const rect = renderer.domElement.getBoundingClientRect();
    v3.set(x, world.groundY(x, z) + LIFT, z).project(camera);
    if (v3.z > 1) return null;
    return [rect.left + ((v3.x + 1) / 2) * rect.width, rect.top + ((1 - v3.y) / 2) * rect.height];
  }
  const pxDist = (e, p) => {
    const s = screenOf(p);
    return s ? Math.hypot(s[0] - e.clientX, s[1] - e.clientY) : Infinity;
  };

  /** Nearest vertex of any line item within SNAP m (excluding one vertex being dragged). */
  function snapPoint(p, e, skip = null) {
    if (e.altKey) return p;
    let best = null;
    for (const kind of LINE_KINDS) {
      for (const item of model()[kind]) {
        shapeOf(kind, item).pts.forEach((q, i) => {
          if (skip && skip.item === item && skip.index === i) return;
          const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
          if (d < SNAP && (!best || d < best.d)) best = { d, q };
        });
      }
    }
    if (ed.drawing) {
      ed.drawing.points.slice(0, -1).forEach((q) => {
        const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
        if (d < SNAP && (!best || d < best.d)) best = { d, q };
      });
    }
    return best ? [...best.q] : p;
  }

  /** Handle of the selection under the cursor: {type: 'vertex'|'mid'|'rotate'|'body', index}. */
  function handleAt(e, ground) {
    const item = selected();
    if (!item) return null;
    const kind = ed.sel.kind;
    if (ed.sel.towers) {
      let best = null;
      towerSites().forEach((p, index) => {
        const d = pxDist(e, p);
        if (d < PICK_PX + 2 && (!best || d < best.d)) best = { type: 'tower', index, d };
      });
      return best;
    }
    if (LINE_KINDS.includes(kind)) {
      const { pts, closed } = shapeOf(kind, item);
      let best = null;
      pts.forEach((p, i) => {
        const d = pxDist(e, p);
        if (d < PICK_PX + 2 && (!best || d < best.d)) best = { type: 'vertex', index: i, d };
      });
      if (best) return best;
      segmentsOf(pts, closed).forEach(([ax, az, bx, bz], i) => {
        const d = pxDist(e, [(ax + bx) / 2, (az + bz) / 2]);
        if (d < PICK_PX && (!best || d < best.d)) best = { type: 'mid', index: i, d };
      });
      return best;
    }
    if (kind === 'trees') return onTree(e, ground, item) ? { type: 'body' } : null;
    if (item.asset !== 'tower' && pxDist(e, pointerTip(kind, item)) < PICK_PX + 4) return { type: 'rotate' };
    if (ground && insideRect(kind, item, ground)) return { type: 'body' };
    return null;
  }

  function insideRect(kind, item, [x, z]) {
    const { hx, hz, ux, uz } = rectOf(kind, item);
    const dx = x - item.pos[0];
    const dz = z - item.pos[1];
    return Math.abs(dx * ux + dz * uz) <= Math.max(hx, 4) && Math.abs(-dx * uz + dz * ux) <= Math.max(hz, 4);
  }

  /** Is the cursor on a tree: inside its crown, or (loose) within a few pixels of its centre, for when zoomed out? */
  function onTree(e, ground, t, loose = true) {
    if (ground && Math.hypot(t.pos[0] - ground[0], t.pos[1] - ground[1]) <= treeRadius(t)) return true;
    return loose && pxDist(e, t.pos) < PICK_PX;
  }

  /** The tree under the cursor, nearest first. */
  function treeAt(e, ground, loose) {
    let best = null;
    for (const t of model().trees) {
      const d = Math.hypot(t.pos[0] - ground[0], t.pos[1] - ground[1]);
      if (d > 60 || (best && d >= best.d) || !onTree(e, ground, t, loose)) continue;
      best = { kind: 'trees', id: t.id, d };
    }
    return best;
  }

  /** The smallest bridge or landmark whose footprint holds the ground point. */
  function objectAt(kinds, ground) {
    let best = null;
    let area = Infinity;
    for (const kind of kinds) {
      for (const item of model()[kind]) {
        if (!insideRect(kind, item, ground)) continue;
        const { hx, hz } = rectOf(kind, item);
        if (hx * hz < area) { area = hx * hz; best = { kind, id: item.id }; }
      }
    }
    return best;
  }

  /**
   * The item under the cursor: bridges first (they sit on canals), then a tree
   * whose crown holds the cursor, then lines by screen distance, then trees
   * near the cursor on screen, then landmark footprints, then gardens.
   */
  function itemAt(e, ground) {
    const building = ground && objectAt(['bridges', 'houses'], ground);
    if (building) return building;
    const tree = ground && treeAt(e, ground, false);
    if (tree) return tree;
    let best = null;
    const rect = renderer.domElement.getBoundingClientRect();
    for (const kind of LINE_KINDS) {
      for (const item of model()[kind]) {
        // A completely submerged path must still be selectable to move it back.
        if (kind === 'walls' && world.placement.wallSpans.get(item.id)?.length) {
          for (const [ax, az, bx, bz] of world.placement.wallSpans.get(item.id)) {
            const a = screenOf([ax, az]), b = screenOf([bx, bz]);
            if (!a || !b) continue;
            const d = segDist(e.clientX, e.clientY, a, b);
            if (d < PICK_PX && (!best || d < best.d)) best = { kind, id: item.id, d };
          }
          continue;
        }
        const { pts, closed } = shapeOf(kind, item);
        const scr = pts.map(screenOf);
        const n = closed ? scr.length : scr.length - 1;
        for (let i = 0; i < n; i++) {
          const a = scr[i];
          const b = scr[(i + 1) % scr.length];
          if (!a || !b) continue;
          if (Math.max(a[0], b[0]) < rect.left - 50 || Math.min(a[0], b[0]) > rect.right + 50) continue;
          const d = segDist(e.clientX, e.clientY, a, b);
          if (d < PICK_PX && (!best || d < best.d)) best = { kind, id: item.id, d };
        }
      }
    }
    if (best) return best;
    const nearTree = ground && treeAt(e, ground, true);
    if (nearTree) return nearTree;
    const landmark = ground && objectAt(['landmarks'], ground);
    if (landmark) return landmark;
    // inside a garden: the smallest one under the cursor
    let garden = null;
    for (const g of ground ? model().gardens : []) {
      if (g.polygon.length < 3 || !pointInPolygon(ground[0], ground[1], g.polygon)) continue;
      const area = Math.abs(ringArea(g.polygon));
      if (!garden || area < garden.area) garden = { kind: 'gardens', id: g.id, area };
    }
    return garden;
  }
  function segDist(px, py, a, b) {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const L2 = dx * dx + dy * dy;
    const t = L2 ? Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / L2)) : 0;
    return Math.hypot(px - a[0] - t * dx, py - a[1] - t * dy);
  }

  /** Nearest canal run to p within its banks + `slack` m: {canal, x, z, angle}. */
  function canalAt(p, slack = 6) {
    let best = null;
    for (const c of model().canals) {
      const n = nearestOnPolyline(c.points, p[0], p[1]);
      if (!n || n.d > c.width / 2 + slack) continue;
      if (!best || n.d < best.d) {
        const [ax, az] = c.points[n.i];
        const [bx, bz] = c.points[Math.min(n.i + 1, c.points.length - 1)];
        best = { d: n.d, canal: c, x: n.x, z: n.z, angle: Math.atan2(bz - az, bx - ax) };
      }
    }
    return best;
  }
  /** Put a bridge across the canal under it (perpendicular, spanning its width). */
  function snapBridge(b) {
    const c = canalAt(b.pos);
    if (!c) return false;
    b.pos = [r2(c.x), r2(c.z)];
    b.rot = normDeg(deg(c.angle) + 90);
    b.span = r2(c.canal.width);
    return true;
  }

  // ---------------------------------------------------------------- tools
  function setTool(id) {
    if (ed.drawing) cancelDrawing();
    if (ed.sel?.towers) select(null);
    ed.tool = id;
    bar.querySelectorAll('[data-tool]').forEach((b) => b.classList.toggle('active', b.dataset.tool === id));
    hintEl.textContent = TOOLS.find((t) => t.id === id).hint;
    renderer.domElement.style.cursor = id === 'select' ? '' : 'crosshair';
  }

  function select(sel) {
    ed.hoverVertex = null;
    overlay.setHover(null);
    ed.sel = sel;
    refreshOverlay();
    renderProps();
  }

  function drawPreview(cursor = ed.cursor) {
    const d = ed.drawing;
    if (!d) return overlay.drawPreview([]);
    const pts = cursor ? [...d.points, cursor] : d.points;
    overlay.drawPreview(segmentsOf(pts, d.kind === 'gardens' && pts.length > 2));
  }

  function cancelDrawing() {
    ed.drawing = null;
    drawPreview();
  }

  function finishDrawing() {
    const d = ed.drawing;
    if (!d) return;
    const pts = d.points.filter((p, i) => i === 0 || Math.hypot(p[0] - d.points[i - 1][0], p[1] - d.points[i - 1][1]) > 0.3);
    ed.drawing = null;
    drawPreview();
    if (d.kind === 'gardens') {
      if (pts.length < 3) return message('A garden needs at least three corners.');
      const garden = change(['gardens'], () => create(model(), 'gardens', {
        polygon: pts.map(([x, z]) => [r2(x), r2(z)]), seed: Math.floor(Math.random() * 1e6),
      }));
      message(`Added ${garden.id}.`, 'ok');
      setTool('select');
      return select({ kind: 'gardens', id: garden.id });
    }
    if (pts.length < 2) return message('A line needs at least two points.');
    const props = { points: pts.map(([x, z]) => [r2(x), r2(z)]) };
    if (d.kind === 'walls') props.closed = false;
    if (d.kind === 'rows') props.seed = Math.floor(Math.random() * 1e6);
    const lastWidth = ed.lastWidth?.[d.kind];
    if (lastWidth && (d.kind === 'canals' || d.kind === 'roads')) props.width = lastWidth;
    const item = change([d.kind], () => create(model(), d.kind, props));
    message(`Added ${item.id}.`, 'ok');
    setTool('select');
    select({ kind: d.kind, id: item.id });
  }

  function placeAt(kind, p) {
    const item = change([kind], () => {
      if (kind === 'houses') {
        return create(model(), kind, { pos: p.map(r2), variant: ed.houseVariant ?? 0 });
      }
      if (kind === 'bridges') {
        const b = create(model(), 'bridges', { pos: [r2(p[0]), r2(p[1])] });
        if (!snapBridge(b)) message('No canal here: the bridge was placed as is. Drag it onto a canal to snap.', 'warn');
        return b;
      }
      const n = model().landmarks.filter((l) => !l.asset).length + 1;
      return create(model(), 'landmarks', { name: `Landmark ${n}`, pos: [r2(p[0]), r2(p[1])] });
    });
    setTool('select');
    select({ kind, id: item.id });
  }

  /** Plant a tree (the tool stays on, to plant the next one). */
  function plantTree(p) {
    const tree = change(['trees'], () => create(model(), 'trees', {
      pos: [r2(p[0]), r2(p[1])], scale: r2(0.8 + Math.random() * 0.4), variant: ed.treeVariant ?? Math.floor(Math.random() * TREE_VARIANTS.length),
    }));
    select({ kind: 'trees', id: tree.id });
    const why = world.placement.treeRejects[tree.id];
    message(why ? `Planted ${tree.id}, but it is left out: ${TREE_LEFT_OUT[why]}.` : `Planted ${tree.id}.`, why ? 'warn' : 'ok');
  }

  // ---------------------------------------------------------------- pointer
  let down = null;
  let movePending = false;
  let lastMove = null;

  function onPointerDown(e) {
    if (!ed.active || e.target !== renderer.domElement || e.button !== 0) return;
    const ground = groundAt(e);
    down = { x: e.clientX, y: e.clientY, ground };
    if (ed.tool !== 'select' || !ground) return;
    let h = handleAt(e, ground);
    if (ed.sel?.towers) {
      if (!h) return;
      controls.enabled = false;
      ed.sel.towerIndex = h.index;
      ed.drag = { tower: true, index: h.index, item: selected() };
      refreshOverlay();
      renderProps();
      return;
    }
    if (!h) {
      // pressing on an unselected bridge, landmark or tree selects it and starts dragging it
      const hit = itemAt(e, ground);
      if (!hit || !['bridges', 'landmarks', 'houses', 'trees'].includes(hit.kind)) return;
      // a tree only near the cursor on screen (zoomed out) is selected on click, not dragged: the map pans
      if (hit.kind === 'trees' && !onTree(e, ground, find('trees', hit.id), false)) return;
      select(hit);
      h = { type: 'body' };
    }
    // start dragging: keep the camera still
    controls.enabled = false;
    const item = selected();
    const before = snapshot();
    if (h.type === 'mid') {
      const { pts } = shapeOf(ed.sel.kind, item);
      pts.splice(h.index + 1, 0, [...ground]);
      ed.drag = { item, kind: ed.sel.kind, index: h.index + 1, before, moved: true };
    } else if (h.type === 'vertex') {
      ed.drag = { item, kind: ed.sel.kind, index: h.index, before, moved: false };
    } else if (h.type === 'rotate') {
      ed.drag = { item, kind: ed.sel.kind, rotate: true, before, moved: false };
    } else {
      ed.drag = { item, kind: ed.sel.kind, body: true, offset: [item.pos[0] - ground[0], item.pos[1] - ground[1]], before, moved: false };
    }
  }

  function onPointerMove(e) {
    if (!ed.active) return;
    lastMove = e;
    if (movePending) return;
    movePending = true;
    requestAnimationFrame(() => {
      movePending = false;
      const ev = lastMove;
      const ground = groundAt(ev);
      if (!ground) return;
      const [px, py] = toPx(...ground);
      cursorEl.textContent = `x ${ground[0].toFixed(1)}  z ${ground[1].toFixed(1)} m · source (${px}, ${py}) px`;
      const d = ed.drag;
      if (d) {
        if (d.tower) {
          overlay.setHover(towerPoint(d.item, ground));
          return;
        }
        if (d.rotate) {
          // the pointer follows the cursor around the item's centre
          const a = (Math.atan2(ground[1] - d.item.pos[1], ground[0] - d.item.pos[0]) * 180) / Math.PI;
          const step = ev.shiftKey ? 15 : 1;
          d.item.rot = normDeg(Math.round(a / step) * step);
          cursorEl.textContent = `rotation ${d.item.rot}°`;
        } else if (d.body) {
          d.item.pos = [r2(ground[0] + d.offset[0]), r2(ground[1] + d.offset[1])];
        } else {
          const p = snapPoint(ground, ev, { item: d.item, index: d.index });
          shapeOf(d.kind, d.item).pts[d.index] = [r2(p[0]), r2(p[1])];
        }
        d.moved = true;
        refreshOverlay();
        return;
      }
      if (ed.drawing) {
        ed.cursor = snapPoint(ground, ev);
        drawPreview();
        return;
      }
      if (ed.tool === 'select') {
        const h = handleAt(ev, ground);
        if (ed.sel?.towers) {
          overlay.setHover(towerSites()[h?.index ?? ed.sel.towerIndex]);
          renderer.domElement.style.cursor = h ? 'grab' : 'crosshair';
          return;
        }
        ed.hoverVertex = h?.type === 'vertex' ? h.index : null;
        overlay.setHover(h?.type === 'rotate' ? pointerTip(ed.sel.kind, selected()) : h?.type === 'vertex' ? shapeOf(ed.sel.kind, selected()).pts[h.index] : null);
        renderer.domElement.style.cursor = h ? (h.type === 'body' ? 'move' : 'grab') : '';
      } else {
        overlay.setHover(ed.tool === 'trees' ? ground : snapPoint(ground, ev));
      }
    });
  }

  function onPointerUp(e) {
    if (!ed.active) return;
    const d = ed.drag;
    if (d) {
      ed.drag = null;
      controls.enabled = true;
      if (d.tower) {
        const ground = groundAt(e);
        if (ed.sel?.towers && selected() === d.item && ground && Math.hypot(e.clientX - down.x, e.clientY - down.y) >= 3) {
          editTower(d.index, towerPoint(d.item, ground));
        }
        down = null;
        return;
      }
      if (d.moved) {
        if (d.kind === 'bridges' && !d.rotate) snapBridge(d.item);
        undo.push(d.before);
        if (undo.length > MAX_UNDO) undo.shift();
        redo.length = 0;
        world.rebuild([d.kind]);
        markDirty();
        refreshOverlay();
        renderProps();
      }
      down = null;
      return;
    }
    if (!down || e.target !== renderer.domElement) return;
    const click = Math.hypot(e.clientX - down.x, e.clientY - down.y) < 5;
    const ground = down.ground;
    down = null;
    if (!click || !ground) return;
    if (ed.sel?.towers) {
      const p = towerPoint(selected(), ground);
      if (pxDist(e, p) < PICK_PX + 2) editTower(towerSites().length, p);
      else message('Click the selected wall to add a tower. Esc exits tower editing.', 'warn');
    } else if (ed.tool === 'select') {
      select(itemAt(e, ground));
    } else if (ed.tool === 'bridges' || ed.tool === 'landmarks' || ed.tool === 'houses') {
      placeAt(ed.tool, ground);
    } else if (ed.tool === 'trees') {
      plantTree(ground);
    } else {
      const p = snapPoint(ground, e);
      if (!ed.drawing) ed.drawing = { kind: ed.tool, points: [] };
      ed.drawing.points.push(p);
      drawPreview();
    }
  }

  function onDblClick(e) {
    if (!ed.active || !ed.drawing || e.target !== renderer.domElement) return;
    finishDrawing();
  }

  // capture phase on window: runs before MapControls' own pointerdown, so a
  // handle drag can switch the controls off before they start panning
  window.addEventListener('pointerdown', onPointerDown, true);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp, true);
  renderer.domElement.addEventListener('dblclick', onDblClick);

  // ---------------------------------------------------------------- keys
  function deleteSelection() {
    const item = selected();
    if (!item) return;
    const kind = ed.sel.kind;
    if (ed.sel.towers) {
      if (ed.sel.towerIndex != null) editTower(ed.sel.towerIndex, null);
      else message('Select a tower first.', 'warn');
      return;
    }
    if (ed.hoverVertex != null && LINE_KINDS.includes(kind)) {
      const { pts, closed } = shapeOf(kind, item);
      if (pts.length <= (closed ? 3 : 2)) {
        message(`Can't remove that point: a ${closed ? 'ring needs 3' : 'line needs 2'}. Move the cursor off the point to delete ${item.id}.`, 'warn');
        return;
      }
      change([kind], () => pts.splice(ed.hoverVertex, 1));
      ed.hoverVertex = null;
      overlay.setHover(null);
      return;
    }
    change([kind], () => model()[kind].splice(model()[kind].indexOf(item), 1));
    message(`Deleted ${item.id}.`);
    select(null);
  }

  function rotateSelection(step) {
    const item = selected();
    if (!item || item.asset === 'tower' || !('rot' in item)) return;
    change([ed.sel.kind], () => { item.rot = normDeg(item.rot + step); });
  }

  let topDown = false;
  function toggleTopDown() {
    const t = controls.target;
    const dist = camera.position.distanceTo(t);
    topDown = !topDown;
    if (topDown) camera.position.set(t.x, t.y + dist, t.z + 0.01);
    else camera.position.set(t.x - 0.35 * dist * 0.75, t.y + 0.75 * dist * 0.75, t.z + 0.75 * dist * 0.75);
    controls.update();
  }

  function onKey(e) {
    if (!ed.active) return;
    if (e.target.closest?.('input, textarea, select')) {
      if (e.key === 'Escape') e.target.blur();
      return;
    }
    const k = e.key.toLowerCase();
    const mod = e.ctrlKey || e.metaKey;
    if (mod && k === 's') { e.preventDefault(); save(); return; }
    if (mod && k === 'z' && !e.shiftKey) { e.preventDefault(); doUndo(); return; }
    if (mod && (k === 'y' || (k === 'z' && e.shiftKey))) { e.preventDefault(); doRedo(); return; }
    if (mod || e.altKey) return;
    if (ed.drawing) {
      if (k === 'enter') { finishDrawing(); e.preventDefault(); return; }
      if (k === 'escape') { cancelDrawing(); return; }
      if (k === 'backspace') {
        ed.drawing.points.pop();
        if (!ed.drawing.points.length) cancelDrawing(); else drawPreview();
        e.preventDefault();
        return;
      }
    }
    const tool = TOOLS.find((t) => t.key === k);
    if (tool) { setTool(tool.id); return; }
    if (k === 't') toggleTopDown();
    else if (k === 'escape') select(ed.sel?.towers ? { kind: 'walls', id: ed.sel.id } : null);
    else if (k === 'delete' || k === 'backspace') { e.preventDefault(); deleteSelection(); }
    else if (e.key === '[' || e.key === '{') rotateSelection(e.shiftKey ? -15 : -5);
    else if (e.key === ']' || e.key === '}') rotateSelection(e.shiftKey ? 15 : 5);
  }
  window.addEventListener('keydown', onKey);

  // ---------------------------------------------------------------- properties
  const num = (label, key, step = 0.5, extra = '') =>
    `<label>${label}<input type="number" step="${step}" data-key="${key}" ${extra}></label>`;
  const FIELDS = {
    walls: (wall) => ed.sel.towers ? `
      <p>Drag a square along the wall. Click the wall to add a tower. Small blue squares mark blocked towers.</p>
      <button type="button" data-do="removeTower" ${ed.sel.towerIndex == null ? 'disabled' : ''}>Remove tower</button>
      <button type="button" data-do="finishTowers">Done</button>` : `
      <label class="check"><input type="checkbox" data-key="closed"> Closed ring</label>
      ${num('Height (m)', 'height')}${num('Thickness (m)', 'thickness', 0.1)}
      ${wall.towers ? '<button type="button" data-do="autoTowers">Restore automatic spacing</button>'
        : num('Tower every (m)', 'towerSpacing', 5, 'min="0"')}
      <button type="button" data-do="editTowers">Edit towers</button>`,
    canals: () => `${num('Width (m)', 'width', 0.5, 'min="1"')}
      <button type="button" data-do="quayRows">Add house rows on both quays</button>`,
    rivers: () => '<p class="muted">Natural water from the map analysis. Drag its vertices to reshape it.</p>',
    roads: () => num('Width (m)', 'width', 0.5, 'min="1"'),
    houses: (item) => {
      const why = world.placement.houseRejects[item.id];
      const reasons = { collision: 'overlaps another object', garden: 'inside a garden', water: 'too close to water', frame: 'outside the map' };
      return `<label>House model<select data-key="variant">
        <option value="0">A · Cobbler’s shop</option>
        <option value="1">B · Brick dwelling</option>
        <option value="2">C · Weaver’s cottage</option>
      </select></label>
      ${num('Rotation (°)', 'rot', 5)}
      ${why ? `<p>House hidden because it is blocked (${reasons[why]}). Drag it to a clear spot.</p>` : ''}`;
    },
    rows: () => `<label>Houses on the
        <select data-key="side"><option value="right">right</option><option value="left">left</option></select> of the line</label>
      <button type="button" data-do="flip">Flip side</button>
      ${num('Setback from line (m)', 'setback', 0.5)}
      ${num('Alley chance', 'alleyChance', 0.01, 'min="0" max="1"')}
      <fieldset class="inline"><legend>Height ×</legend>${num('min', 'heightRange.0', 0.05)}${num('max', 'heightRange.1', 0.05)}</fieldset>
      <fieldset class="inline"><legend>House types</legend>
        ${[0, 1, 2].map((v) => `<label class="check"><input type="checkbox" data-variant="${v}"> ${'abc'[v]}</label>`).join('')}</fieldset>
      ${num('Seed', 'seed', 1)}<button type="button" data-do="reshuffle">Reshuffle</button>`,
    bridges: () => `${num('Span: water width (m)', 'span', 0.5, 'min="2"')}${num('Deck width (m)', 'width', 0.5, 'min="2"')}
      ${num('Rotation (°)', 'rot', 5)}<button type="button" data-do="snap">Snap across the nearest canal</button>`,
    gardens: () => `${num('Plot length (m)', 'plot.0', 1, 'min="2"')}${num('Plot depth (m)', 'plot.1', 1, 'min="2"')}
      ${num('Path width (m)', 'path', 0.1, 'min="0"')}
      <label>Plot direction (°)<input type="number" data-key="angle" step="5" placeholder="auto: longest edge"></label>
      <label class="check"><input type="checkbox" data-key="hedge"> Hedge round the garden</label>
      ${num('Fruit trees (share of plots)', 'trees', 0.05, 'min="0" max="1"')}
      ${num('Seed', 'seed', 1)}<button type="button" data-do="reshuffle">Reshuffle plots</button>`,
    trees: (item) => {
      const why = world.placement?.treeRejects[item.id];
      return `<label>Linden<select data-key="variant">
          ${['standard (egg)', 'old (broad)', 'young (slender)'].map((t, v) => `<option value="${v}">${'abc'[v]}: ${t}</option>`).join('')}</select></label>
        ${num('Size ×', 'scale', 0.05, 'min="0.2" max="3"')}
        ${why ? `<p class="muted">Left out of the scene: ${TREE_LEFT_OUT[why]}. Drag it somewhere free.</p>` : ''}`;
    },
    landmarks: (item) => `<label>Name<input type="text" data-key="name"></label>
      <label>Model<select data-key="asset"><option value="">placeholder</option>
        ${Object.keys(world.assets).filter((a) => !/^house_|^tree$|^linde_|^wall_segment$|^bridge$/.test(a))
          .map((a) => `<option value="${a}">${a}</option>`).join('')}</select></label>
      <fieldset class="inline"><legend>Size (m)</legend>${num('w', 'size.0', 1, 'min="1"')}${num('d', 'size.1', 1, 'min="1"')}${num('h', 'size.2', 1, 'min="1"')}</fieldset>
      ${item.asset === 'tower' ? '<p>Faces outward automatically.</p>' : num('Rotation (°)', 'rot', 5)}
      <label>Notes<textarea data-key="notes" rows="2" placeholder="What should go here?"></textarea></label>`,
  };

  const getPath = (obj, path) => path.split('.').reduce((o, k) => o?.[k], obj);
  function setPath(obj, path, v) {
    const keys = path.split('.');
    const last = keys.pop();
    keys.reduce((o, k) => o[k], obj)[last] = v;
  }

  function renderProps() {
    const item = selected();
    if (!item) {
      propsEl.innerHTML = `<p class="muted">Nothing selected. ${model().rows.length} rows, ${model().canals.length} canals,
        ${model().roads.length} roads, ${model().bridges.length} bridges, ${model().landmarks.length} landmarks,
        ${model().gardens.length} gardens, ${model().trees.length} trees.</p>`;
      return;
    }
    const kind = ed.sel.kind;
    const [px, py] = toPx(...(item.pos || shapeOf(kind, item).pts[0] || [0, 0]));
    propsEl.innerHTML = `<h3>${item.id} <small>(${px}, ${py}) px</small></h3>${FIELDS[kind](item)}
      ${ed.sel.towers ? '' : '<div class="row-actions"><button type="button" data-do="zoom">Zoom to</button><button type="button" data-do="delete">Delete</button></div>'}`;
    propsEl.querySelectorAll('[data-key]').forEach((input) => {
      const v = getPath(item, input.dataset.key);
      if (input.type === 'checkbox') input.checked = !!v;
      else input.value = v ?? '';
      input.addEventListener('change', () => {
        let val = input.type === 'checkbox' ? input.checked : input.value;
        if (input.dataset.key === 'angle' && val === '') val = null;   // back to auto
        else if (input.type === 'number') {
          val = parseFloat(val);
          if (!Number.isFinite(val)) return renderProps();
        }
        if (input.dataset.key === 'asset') val = val || null;
        if (input.dataset.key === 'scale') val = Math.min(3, Math.max(0.2, val));
        if (input.dataset.key === 'variant') {
          val = Number(val);
          if (kind === 'houses') ed.houseVariant = val;
          else ed.treeVariant = val;
        }
        change([kind], () => {
          setPath(item, input.dataset.key, val);
          // a real model brings its own footprint (blender/landmarks.py CLEARANCE)
          const half = input.dataset.key === 'asset' && layout.clearance?.[val];
          if (half) item.size = [half[0] * 2, half[1] * 2, item.size[2]];
          if (input.dataset.key === 'rot') item.rot = normDeg(item.rot);
        });
      });
    });
    propsEl.querySelectorAll('[data-variant]').forEach((input) => {
      const v = Number(input.dataset.variant);
      input.checked = item.variants.includes(v);
      input.addEventListener('change', () => change([kind], () => {
        const set = new Set(item.variants);
        if (input.checked) set.add(v); else set.delete(v);
        item.variants = [...set].sort();
      }));
    });
    const act = {
      editTowers: () => { setTool('select'); select({ kind, id: item.id, towers: true }); },
      finishTowers: () => select({ kind, id: item.id }),
      removeTower: () => deleteSelection(),
      autoTowers: () => {
        change([kind], () => { delete item.towers; });
        message('Automatic tower spacing restored.');
      },
      zoom: () => { const p = item.pos || shapeOf(kind, item).pts[0]; flyTo(p[0], p[1], 180); },
      delete: () => deleteSelection(),
      flip: () => change([kind], () => { item.side = item.side === 'left' ? 'right' : 'left'; }),
      reshuffle: () => change([kind], () => { item.seed = Math.floor(Math.random() * 1e6); }),
      snap: () => { if (!change([kind], () => snapBridge(item))) message('No canal within reach of this bridge.', 'warn'); },
      quayRows: () => {
        const rows = change(['rows'], () => quayRows(item, Math.floor(Math.random() * 1e6)).map((r) => create(model(), 'rows', r)));
        message(`Added ${rows.map((r) => r.id).join(' and ')}.`, 'ok');
      },
    };
    propsEl.querySelectorAll('[data-do]').forEach((b) => b.addEventListener('click', () => act[b.dataset.do]()));
    if (kind === 'canals' || kind === 'roads') {
      propsEl.querySelector('[data-key=width]').addEventListener('change', (e) => {
        ed.lastWidth = { ...ed.lastWidth, [kind]: parseFloat(e.target.value) };
      });
    }
  }

  // ---------------------------------------------------------------- buttons
  bar.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.tool) setTool(b.dataset.tool);
    else if (b.dataset.act === 'top') toggleTopDown();
    else if (b.dataset.act === 'undo') doUndo();
    else if (b.dataset.act === 'redo') doRedo();
  });
  panel.querySelector('[data-act=save]').addEventListener('click', save);
  panel.querySelector('[data-act=download]').addEventListener('click', download);
  panel.querySelector('[data-act=reset]').addEventListener('click', () => {
    if (!window.confirm('Replace the whole scene with a fresh one from the map analysis (layout.json)? You can undo this until you reload.')) return;
    replaceModel(seedFromLayout(layout));
    select(null);
    message('Scene reset from the map analysis. Save to keep it.', 'ok');
  });

  // ---------------------------------------------------------------- activation
  const editToggle = document.querySelector('[data-edit]');
  ed.setActive = (on) => {
    ed.active = on;
    bar.hidden = !on;
    panel.hidden = !on;
    overlay.group.visible = on;
    editToggle.textContent = on ? 'Stop editing' : 'Edit scene';
    editToggle.classList.toggle('active', on);
    document.body.classList.toggle('editing', on);
    if (!on) {
      cancelDrawing();
      renderer.domElement.style.cursor = '';
    }
    const url = new URL(location.href);
    if (on) url.searchParams.set('edit', ''); else url.searchParams.delete('edit');
    history.replaceState(null, '', url.toString().replace(/([?&])edit=(?=&|#|$)/, '$1edit'));
  };
  ed.update = () => {};
  window.addEventListener('resize', () => overlay.resize(window.innerWidth, window.innerHeight));
  ed.save = save;
  ed.select = select;
  ed.setTool = setTool;
  ed.undoDepth = () => undo.length;
  ed.message = () => messageEl.textContent;

  // overlays follow rebuilds made elsewhere (undo, restore)
  world.on(() => { if (ed.active) refreshOverlay(); });

  setTool('select');
  refreshOverlay();
  renderProps();
  ed.markDirty = markDirty;
  return ed;
}
