// Debug view: information for improving the map data.
//
//  * cursor readout: world metres, source-image pixels (the coordinates used in
//    blender/landmarks.py), land/water, the house/landmark/canal under the cursor
//  * click copies the source pixel coordinates, e.g. "(4352, 2638)"
//  * overlays: canal centre lines and widths, city wall outline and vertices,
//    landmark clearance boxes and +X axes, map frame, a 500 px source grid
//  * ground texture: historic map, colour classification (classes.png) or the
//    terrain heights (terrain.jpg, from blender/terrain.py)
//  * cursor readout includes the ground height in m NAP
//  * render stats
//
// Enable with the "Debug" checkbox, or open the page with ?debug.

const GRID_PX = 500;

export function createDebug({ THREE, scene, camera, renderer, controls, layers, world, CSS2DObject }) {
  const { layout, H } = world;
  const M = layout.metersPerPixel;
  const [CX, CY] = layout.centerPx;
  const toPx = (x, z) => [Math.round(x / M + CX), Math.round(z / M + CY)];
  const fromPx = (px, py) => [(px - CX) * M, (py - CY) * M];

  const group = new THREE.Group();
  group.userData.overlay = true;
  group.visible = false;
  scene.add(group);
  const overlays = new THREE.Group();     // redrawn from the model after every rebuild
  group.add(overlays);

  // ---------------------------------------------------------------- overlays
  const Y = H + 0.4;
  const lift = Y - H;          // overlays float this far above the ground
  const lineMat = (color) => new THREE.LineBasicMaterial({ color, depthTest: false, transparent: true });

  /** Line segments [ax, az, bx, bz] dy above the ground. */
  function segments(pairs, color, dy = lift) {
    const g0 = world.groundY;
    const pos = new Float32Array(pairs.length * 6);
    pairs.forEach(([ax, az, bx, bz], i) => pos.set([ax, g0(ax, az) + dy, az, bx, g0(bx, bz) + dy, bz], i * 6));
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const l = new THREE.LineSegments(g, lineMat(color));
    l.renderOrder = 10;
    return l;
  }

  function label(text, x, y, z, cls = 'debug-label', parent = group) {
    const el = document.createElement('div');
    el.className = cls;
    el.textContent = text;
    const o = new CSS2DObject(el);
    o.position.set(x, y, z);
    parent.add(o);
    return o;
  }

  /** Canal runs as [ax, az, bx, bz, width, canal] from the live model. */
  let canals = [];

  function drawOverlays() {
    for (const o of [...overlays.children]) {
      o.traverse((c) => { c.geometry?.dispose(); if (c.isCSS2DObject) c.element.remove(); });
      overlays.remove(o);
    }
    const model = world.model;
    canals = model.canals.flatMap((c) => c.points.slice(1).map((b, i) => [...c.points[i], ...b, c.width, c]));
    // canals: centre line (red) and the two banks implied by the width (cyan)
    const banks = [];
    for (const [ax, az, bx, bz, w] of canals) {
      const len = Math.hypot(bx - ax, bz - az) || 1;
      const nx = (-(bz - az) / len) * (w / 2);
      const nz = ((bx - ax) / len) * (w / 2);
      banks.push([ax + nx, az + nz, bx + nx, bz + nz], [ax - nx, az - nz, bx - nx, bz - nz]);
    }
    overlays.add(segments(canals.map(([ax, az, bx, bz]) => [ax, az, bx, bz]), '#ff2a2a', lift - 1.6));
    overlays.add(segments(banks, '#2ad4ff', 0.2));

    // city walls (yellow) with vertex dots
    for (const wall of model.walls) {
      const pts = wall.points;
      overlays.add(segments(world.placement.wallSpans.get(wall.id), '#ffd400'));
      const dots = new THREE.Points(
        new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(pts.flatMap(([x, z]) => [x, world.groundY(x, z) + lift, z])), 3)),
        new THREE.PointsMaterial({ color: '#ffd400', size: 6, sizeAttenuation: false, depthTest: false }),
      );
      dots.renderOrder = 11;
      overlays.add(dots);
    }

    // landmarks: footprint box (magenta), +X axis arrow, info label
    for (const b of world.placement.zones) {
      const pts = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([su, sv]) =>
        [b.x + su * b.hx * b.ux + sv * b.hz * b.vx, b.z + su * b.hx * b.uz + sv * b.hz * b.vz]);
      overlays.add(segments(pts.map((p, i) => [...p, ...pts[(i + 1) % 4]]), '#ff3df0'));
    }
    for (const lm of model.landmarks) {
      const [x, z] = lm.pos;
      const r = THREE.MathUtils.degToRad(lm.rot);
      const gy = world.groundY(x, z);
      const arrow = new THREE.ArrowHelper(new THREE.Vector3(Math.cos(r), 0, Math.sin(r)), new THREE.Vector3(x, gy + lift, z), 25, 0xff3df0, 8, 5);
      arrow.traverse((o) => { if (o.material) { o.material.depthTest = false; o.renderOrder = 12; } });
      overlays.add(arrow);
      const [px, py] = toPx(x, z);
      label(`${lm.name} · ${lm.asset || 'placeholder'} · (${px}, ${py}) · ${lm.rot}°`, x, gy + 12, z, 'debug-label', overlays);
    }
  }

  // map frame (white) and a source-pixel grid every GRID_PX px, labelled px/100
  const { x0, z0, x1, z1 } = layout.ground;
  group.add(segments([[x0, z0, x1, z0], [x1, z0, x1, z1], [x1, z1, x0, z1], [x0, z1, x0, z0]], '#ffffff'));
  const [px0, py0] = toPx(x0, z0);
  const [px1, py1] = toPx(x1, z1);
  const grid = [];
  for (let px = Math.ceil(px0 / GRID_PX) * GRID_PX; px <= px1; px += GRID_PX) {
    const [gx] = fromPx(px, 0);
    grid.push([gx, z0, gx, z1]);
    label(`x ${px}`, gx, Y, z0 - 10, 'debug-label debug-grid');
  }
  for (let py = Math.ceil(py0 / GRID_PX) * GRID_PX; py <= py1; py += GRID_PX) {
    const [, gz] = fromPx(0, py);
    grid.push([x0, gz, x1, gz]);
    label(`y ${py}`, x0 - 20, Y, gz, 'debug-label debug-grid');
  }
  const gridLines = segments(grid, '#000000', lift - 0.2);
  gridLines.material.opacity = 0.35;
  group.add(gridLines);

  // cursor marker
  const marker = new THREE.Mesh(
    new THREE.RingGeometry(3, 4.5, 24).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: '#ff2a2a', depthTest: false }),
  );
  marker.renderOrder = 13;
  marker.visible = false;
  group.add(marker);
  const houseBox = new THREE.Box3Helper(new THREE.Box3(), 0xffff00);
  houseBox.material.depthTest = false;
  houseBox.renderOrder = 13;
  houseBox.visible = false;
  group.add(houseBox);

  // ---------------------------------------------------------------- panel
  const panel = document.createElement('section');
  panel.className = 'debug-panel';
  panel.hidden = true;
  panel.innerHTML = `
    <h2>Debug</h2>
    <label>Ground
      <select class="debug-ground">
        <option value="map">Historic map</option>
        <option value="classes">Classification</option>
        <option value="terrain">Terrain heights (2006)</option>
      </select>
    </label>
    <p class="debug-legend">
      <span style="--c:#ff2a2a">canal centre</span>
      <span style="--c:#2ad4ff">canal banks</span>
      <span style="--c:#ffd400">city wall</span>
      <span style="--c:#ff3df0">landmark clearance / +X</span>
    </p>
    <pre class="debug-readout">Move the cursor over the map.</pre>
    <p class="debug-hint">Click to copy the source-pixel coordinates.</p>
    <pre class="debug-stats"></pre>`;
  document.body.appendChild(panel);
  const readout = panel.querySelector('.debug-readout');
  const statsEl = panel.querySelector('.debug-stats');
  const hint = panel.querySelector('.debug-hint');

  const groundTex = {};
  const GROUND_FILES = { classes: 'public/textures/classes.png', terrain: 'public/textures/terrain.jpg' };
  panel.querySelector('.debug-ground').addEventListener('change', async (e) => {
    const which = e.target.value;
    if (!GROUND_FILES[which]) return world.setGroundTexture(null);
    if (!groundTex[which]) {
      const tex = await new THREE.TextureLoader().loadAsync(GROUND_FILES[which]);
      tex.colorSpace = THREE.SRGBColorSpace;
      if (which === 'classes') tex.magFilter = THREE.NearestFilter;
      groundTex[which] = tex;
    }
    world.setGroundTexture(groundTex[which]);
  });

  // ---------------------------------------------------------------- picking
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let pending = false;
  let lastPx = null;
  let houseMeshes = [];
  function refresh() {
    houseMeshes = [];
    layers.houses.traverse((o) => { if (o.isInstancedMesh) houseMeshes.push(o); });
    drawOverlays();
  }
  refresh();
  world.on(refresh);

  const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -H);
  const waterPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

  /** Where the ray meets the ground: a plane at the ground height there, iterated. */
  function groundPoint(ray) {
    let p = null;
    let y = H;
    for (let i = 0; i < 6; i++) {
      groundPlane.constant = -y;
      const q = ray.intersectPlane(groundPlane, new THREE.Vector3());
      if (!q) break;
      p = q;
      const ny = world.groundY(q.x, q.z);
      if (Math.abs(ny - y) < 0.01) break;
      y = ny;
    }
    if (p) p.y = world.groundY(p.x, p.z);
    return p;
  }
  const shown = (o) => {
    for (; o; o = o.parent) if (!o.visible) return false;
    return true;
  };

  function nearestCanal(x, z) {
    let best = null;
    canals.forEach(([ax, az, bx, bz, w, canal]) => {
      const dx = bx - ax;
      const dz = bz - az;
      const L2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
      const d = Math.hypot(x - (ax + t * dx), z - (az + t * dz));
      if (!best || d < best.d) best = { id: canal.id, d, w, len: Math.sqrt(L2) };
    });
    return best;
  }

  function pick() {
    pending = false;
    raycaster.setFromCamera(pointer, camera);
    const { landMeshes, water } = world;
    const targets = [...houseMeshes, ...world.landmarks, ...world.bridges, ...landMeshes, water];
    const hits = raycaster.intersectObjects(targets, true).filter((h) => shown(h.object));
    marker.visible = false;
    houseBox.visible = false;
    // ground point: the terrain on land, the water surface elsewhere, unless a
    // quay wall is in front; with the terrain hidden, the bare ground height
    const ray = raycaster.ray;
    let groundHit = null;
    const onGround = groundPoint(ray);
    if (!shown(world.groundMesh)) {
      if (onGround) groundHit = { point: onGround, surface: '(terrain hidden)' };
    } else {
      if (onGround && world.isLand(onGround.x, onGround.z)) groundHit = { point: onGround, surface: 'land' };
      else {
        const w = ray.intersectPlane(waterPlane, new THREE.Vector3());
        if (w) groundHit = { point: w, surface: 'water' };
      }
      const quayHit = hits.find((h) => landMeshes.includes(h.object));
      if (quayHit && (!groundHit || quayHit.distance < ray.origin.distanceTo(groundHit.point))) {
        groundHit = { point: quayHit.point, surface: 'quay wall' };
      }
    }
    if (!groundHit) {
      readout.textContent = 'Outside the map.';
      lastPx = null;
      return;
    }
    const p = groundHit.point;
    const [px, py] = toPx(p.x, p.z);
    lastPx = [px, py];
    marker.position.set(p.x, p.y + 0.3, p.z);
    marker.visible = true;
    const { surface } = groundHit;
    const nap = world.terrain.nap(p.x, p.z);
    const lines = [
      `world   x ${p.x.toFixed(1)} m   z ${p.z.toFixed(1)} m`,
      `source  (${px}, ${py}) px`,
      `surface ${surface}`,
      surface === 'water' ? 'ground  (water, 0 m)' : nap === null ? 'ground  flat (no terrain.json)'
        : `ground  ${nap >= 0 ? '+' : ''}${nap.toFixed(2)} m NAP (2006) · y ${world.groundY(p.x, p.z).toFixed(2)} · relief ×${world.terrain.relief}`,
    ];

    const top = hits[0] || { object: {} };
    if (top.object.isInstancedMesh && top.object.userData.houses) {
      const rec = top.object.userData.houses[top.instanceId];
      const m = new THREE.Matrix4();
      top.object.getMatrixAt(top.instanceId, m);
      houseBox.box.setFromBufferAttribute(top.object.geometry.attributes.position).applyMatrix4(m);
      houseBox.visible = true;
      const [hx, hy] = toPx(rec.x, rec.z);
      lines.push('', `house   #${rec.index} ${rec.variant}`, `        at (${hx}, ${hy}) px`,
        `        ridge ${(-THREE.MathUtils.radToDeg(rec.rot)).toFixed(0)}°  height ×${rec.hs}  depth ×${rec.sx}  width ×${rec.sz}`,
        rec.src !== -1 ? `        in ${rec.src} (gable faces the row line)` : '        infill from the map analysis (gable faces open space)');
    } else {
      let o = top.object;
      while (o && !o.userData?.landmark && !o.userData?.bridge) o = o.parent;
      if (o?.userData.landmark) {
        const lm = o.userData.landmark;
        const [lx, ly] = toPx(...lm.pos);
        lines.push('', `landmark ${lm.id} ${lm.name} (${lm.asset || 'placeholder'})`,
          `        at (${lx}, ${ly}) px  rot ${lm.rot}°  size ${lm.size.join(' × ')} m`);
      } else if (o?.userData.bridge) {
        const b = o.userData.bridge;
        lines.push('', `bridge  ${b.id}  span ${b.span} m  width ${b.width} m  rot ${b.rot}°`);
      }
    }
    const c = nearestCanal(p.x, p.z);
    if (c && c.d < c.w / 2 + 15) {
      lines.push('', `canal   ${c.id}  width ${c.w} m  run ${c.len.toFixed(0)} m`,
        `        ${c.d.toFixed(1)} m from centre line`);
    }
    readout.textContent = lines.join('\n');
  }

  function onMove(e) {
    if (!group.visible) return;
    pointer.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
    if (!pending) {
      pending = true;
      requestAnimationFrame(pick);
    }
  }
  let downAt = null;
  renderer.domElement.addEventListener('pointermove', onMove);
  renderer.domElement.addEventListener('pointerdown', (e) => { downAt = [e.clientX, e.clientY]; });
  renderer.domElement.addEventListener('pointerup', async (e) => {
    if (!group.visible || !lastPx || !downAt) return;
    if (Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 4) return;  // was a drag
    const text = `(${lastPx[0]}, ${lastPx[1]})`;
    try {
      await navigator.clipboard.writeText(text);
      hint.textContent = `Copied ${text}`;
    } catch {
      hint.textContent = `Source px ${text} (clipboard unavailable)`;
    }
  });

  // ---------------------------------------------------------------- toggle
  const checkbox = document.querySelector('[data-debug]');
  function setEnabled(on) {
    group.visible = on;
    panel.hidden = !on;
    checkbox.checked = on;
    if (!on) marker.visible = houseBox.visible = false;
    try { localStorage.setItem('gouda-debug', on ? '1' : '0'); } catch { /* private mode */ }
  }
  checkbox.addEventListener('change', () => setEnabled(checkbox.checked));
  let initial = new URLSearchParams(location.search).has('debug');
  try { initial ||= localStorage.getItem('gouda-debug') === '1'; } catch { /* ignore */ }
  setEnabled(initial);

  // ---------------------------------------------------------------- stats
  let acc = 0;
  let frames = 0;
  function update(dt) {
    if (!group.visible) return;
    acc += dt;
    frames++;
    if (acc >= 0.5) {
      const info = renderer.info.render;
      const t = controls.target;
      const [tx, ty] = toPx(t.x, t.z);
      statsEl.textContent = [
        `${(frames / acc).toFixed(0)} fps   ${info.calls} draw calls   ${(info.triangles / 1000).toFixed(0)}k tris`,
        `${world.counts.houses} houses  ${world.counts.trees} trees  ${world.model.landmarks.length} landmarks  ${world.model.bridges.length} bridges`,
        `${world.model.canals.length} canals (${canals.length} runs)  ${world.model.rows.length} rows  ${world.model.roads.length} roads  ${world.counts.towers} towers`,
        `view + shadows: ${world.visibleCounts.houses} houses  ${world.visibleCounts.trees} trees  ${renderer.info.memory.geometries} geometries`,
        `last rebuild ${world.lastBuildMs} ms   scene from ${world.source}`,
        `view centre (${tx}, ${ty}) px  distance ${camera.position.distanceTo(t).toFixed(0)} m`,
      ].join('\n');
      acc = 0;
      frames = 0;
    }
  }

  return { setEnabled, update };
}
