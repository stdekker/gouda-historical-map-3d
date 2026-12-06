// Scene model -> three.js objects. Rebuilt per category when the model changes:
//
//   canals / rivers -> land + quays (polygon booleans, extruded), roads clip to land
//   roads           -> ribbons on the land
//   bridges         -> scaled bridge.glb
//   landmarks       -> GLB clones, or placeholder blocks to be filled in later
//   anything        -> houses, trees, wall + towers (placement.js)

import * as THREE from 'three';
import polygonClipping from 'polygon-clipping';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { polylineCapsules, segmentsOf, rng } from './geometry.js';
import { placeAll } from './placement.js';
import { FLOATING } from './model.js';

export const HOUSE_VARIANTS = ['house_a', 'house_b', 'house_c'];
const WALL_COLORS = ['#c9a27e', '#b9825f', '#d8c3a0', '#a86a4a', '#cfae8a', '#9c5a3c', '#e2d4b8'];
const ROOF_COLORS = ['#b3472d', '#a63e28', '#c25535', '#8f3a26', '#4a5560'];
const UNLABELLED = new Set(['Windmill', 'Wall tower', 'Barge', 'Ship']);
const WALL_ASSET = { height: 6, thickness: 2.2 };   // wall_segment.glb native size

const rad = (deg) => (deg * Math.PI) / 180;
const closeRing = (ring) => {
  const [a, b] = [ring[0], ring[ring.length - 1]];
  return a[0] === b[0] && a[1] === b[1] ? ring : [...ring, a];
};

/** Union of polygons; skips any input the library chokes on rather than failing. */
function union(polys) {
  if (!polys.length) return [];
  try {
    return polygonClipping.union(...polys);
  } catch (err) {
    console.warn('polygon union failed, retrying one by one', err);
    let acc = [];
    for (const p of polys) {
      try { acc = polygonClipping.union(acc, p); } catch { console.warn('skipped polygon', p); }
    }
    return acc;
  }
}

/** MultiPolygon in [x, z] -> THREE.Shapes in the (x, -z) plane (see toGround). */
function shapesOf(mp) {
  const v = ([x, z]) => new THREE.Vector2(x, -z);
  return mp.map(([outer, ...holes]) => {
    const s = new THREE.Shape(outer.map(v));
    s.holes = holes.map((h) => new THREE.Path(h.map(v)));
    return s;
  });
}
/** Lay a geometry built in the (x, -z) plane flat: its +Z becomes world +Y. */
const toGround = (g) => g.rotateX(-Math.PI / 2);

export function createWorld({ layers, assets, layout, mapTex, renderer }) {
  const H = layout.landHeight;
  const { x0, z0, x1, z1 } = layout.ground;
  const gw = x1 - x0;
  const gd = z1 - z0;
  const listeners = [];
  const world = {
    H, model: null, placement: null, landMeshes: [], landMP: [], mills: [], bridges: [], landmarks: [],
    counts: { houses: 0, trees: 0, towers: 0 },
    on: (fn) => listeners.push(fn),
  };

  // ---------------------------------------------------------------- materials
  mapTex.colorSpace = THREE.SRGBColorSpace;
  mapTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const landTop = new THREE.MeshStandardMaterial({ map: mapTex, roughness: 1 });
  const quay = new THREE.MeshStandardMaterial({ color: '#8a4b32', roughness: 0.95 });
  const roadMat = new THREE.MeshStandardMaterial({
    color: '#b8ab92', roughness: 1, transparent: true, opacity: 0.85,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const placeholderMat = new THREE.MeshStandardMaterial({ color: '#b48cff', roughness: 0.9, transparent: true, opacity: 0.6 });
  const placeholderRoof = new THREE.MeshStandardMaterial({ color: '#7f55d6', roughness: 0.9, transparent: true, opacity: 0.7 });
  const placeholderEdge = new THREE.LineBasicMaterial({ color: '#3d1f8a' });

  // "Historic map" layer toggles the texture on the land top.
  let groundTex = mapTex;
  layers.map.userData.toggle = (on) => {
    layers.map.userData.on = on;
    landTop.map = on ? groundTex : null;
    landTop.color.set(on ? '#ffffff' : '#b8a98a');
    landTop.needsUpdate = true;
  };
  layers.map.userData.on = true;
  world.setGroundTexture = (tex) => {
    groundTex = tex || mapTex;
    layers.map.userData.toggle(layers.map.userData.on);
  };

  // ---------------------------------------------------------------- static parts
  // Flat surroundings outside the map frame at land height (a ring, so it
  // never covers the water inside the frame), water at y = 0 over a dark bed.
  const ringMat = new THREE.MeshStandardMaterial({ color: '#9aa77a', roughness: 1 });
  const R = 4000;
  const gcx = (x0 + x1) / 2;
  const gcz = (z0 + z1) / 2;
  for (const [cx, cz, w, d] of [
    [gcx, z0 - R / 2, gw + 2 * R, R], [gcx, z1 + R / 2, gw + 2 * R, R],
    [x0 - R / 2, gcz, R, gd], [x1 + R / 2, gcz, R, gd],
  ]) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), ringMat);
    m.position.set(cx, H - 0.02, cz);
    m.receiveShadow = true;
    layers.terrain.add(m);
  }
  const water = new THREE.Mesh(
    new THREE.PlaneGeometry(gw, gd).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: '#3f6878', roughness: 0.12, metalness: 0.25, transparent: true, opacity: 0.9 }),
  );
  water.position.set(gcx, 0, gcz);
  water.receiveShadow = true;
  layers.water.add(water);
  world.water = water;
  const bed = new THREE.Mesh(
    new THREE.PlaneGeometry(gw, gd).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: '#2a3a36', roughness: 1 }),
  );
  bed.position.set(gcx, -1.5, gcz);
  layers.terrain.add(bed);

  // ---------------------------------------------------------------- groups
  const groups = {};
  for (const [name, parent] of [['land', layers.terrain], ['roads', layers.roads], ['bridges', layers.bridges],
    ['landmarks', layers.landmarks], ['landmarkLabels', layers.labels], ['houses', layers.houses],
    ['walls', layers.walls], ['trees', layers.trees]]) {
    groups[name] = new THREE.Group();
    groups[name].name = name;
    parent.add(groups[name]);
  }
  world.groups = groups;

  function clear(group) {
    for (const child of [...group.children]) {
      child.traverse((o) => {
        if (o.isCSS2DObject) o.element.remove();
        if (!o.userData.own) return;
        if (o.isInstancedMesh) o.dispose();        // its geometry is the shared, cached one
        else o.geometry?.dispose();
      });
      group.remove(child);
    }
  }

  // ---------------------------------------------------------------- instancing
  const partsCache = new Map();
  /** Asset -> [{geometry, material}] with transforms baked in (cached). */
  function meshParts(name, colored) {
    const key = `${name}:${colored}`;
    if (!partsCache.has(key)) {
      const root = assets[name];
      root.updateMatrixWorld(true);
      const parts = [];
      root.traverse((o) => {
        if (!o.isMesh) return;
        const material = o.material.clone();
        if (colored) material.color.set('#ffffff');
        parts.push({ geometry: o.geometry.clone().applyMatrix4(o.matrixWorld), material });
      });
      partsCache.set(key, parts);
    }
    return partsCache.get(key);
  }

  /** One InstancedMesh per part of an asset; colorFor(materialName, i) may return a THREE.Color. */
  function instanced(name, matrices, colorFor) {
    const group = new THREE.Group();
    if (!matrices.length) return group;
    for (const { geometry, material } of meshParts(name, !!colorFor)) {
      const mesh = new THREE.InstancedMesh(geometry, material, matrices.length);
      mesh.userData.own = true;          // instance buffers only; geometry is shared
      matrices.forEach((m, i) => {
        mesh.setMatrixAt(i, m);
        const c = colorFor?.(material.name, i);
        if (c) mesh.setColorAt(i, c);
      });
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.computeBoundingSphere();
      group.add(mesh);
    }
    return group;
  }
  const tmp = new THREE.Object3D();
  const matrix = (x, y, z, rotY, sx = 1, sy = 1, sz = 1) => {
    tmp.position.set(x, y, z);
    tmp.rotation.set(0, rotY, 0);
    tmp.scale.set(sx, sy, sz);
    tmp.updateMatrix();
    return tmp.matrix.clone();
  };

  function label(group, text, x, y, z, cls = 'label') {
    const el = document.createElement('div');
    el.className = cls;
    el.textContent = text;
    const obj = new CSS2DObject(el);
    obj.position.set(x, y, z);
    group.add(obj);
    return obj;
  }

  // ---------------------------------------------------------------- land
  function buildLand() {
    const { canals, rivers } = world.model;
    const polys = [];
    for (const c of canals) {
      if (!c.points.length || !(c.width > 0)) continue;
      for (const ring of polylineCapsules(c.points, c.width)) polys.push([closeRing(ring)]);
    }
    for (const r of rivers) if (r.polygon.length >= 3) polys.push([closeRing(r.polygon)]);
    const waterMP = union(polys);
    const frame = [[[x0, z0], [x1, z0], [x1, z1], [x0, z1], [x0, z0]]];
    let land;
    try {
      land = waterMP.length ? polygonClipping.difference(frame, waterMP) : [frame];
    } catch (err) {
      console.warn('land difference failed', err);
      land = [frame];
    }
    world.landMP = land;
    world.waterMP = waterMP;

    clear(groups.land);
    const geometry = toGround(new THREE.ExtrudeGeometry(shapesOf(land), { depth: H, bevelEnabled: false, curveSegments: 1 }));
    const pos = geometry.attributes.position;
    const uv = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      uv[i * 2] = (pos.getX(i) - x0) / gw;
      uv[i * 2 + 1] = 1 - (pos.getZ(i) - z0) / gd;
    }
    geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    const mesh = new THREE.Mesh(geometry, [landTop, quay]);   // groups: 0 caps, 1 sides
    mesh.userData.own = true;
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    mesh.name = 'land';
    groups.land.add(mesh);
    world.landMeshes = [mesh];
  }

  // ---------------------------------------------------------------- roads
  function buildRoads() {
    clear(groups.roads);
    const polys = [];
    for (const r of world.model.roads) {
      if (r.points.length < 2) continue;
      for (const ring of polylineCapsules(r.points, r.width)) polys.push([closeRing(ring)]);
    }
    let mp = union(polys);
    try { if (mp.length) mp = polygonClipping.intersection(mp, world.landMP); } catch (err) { console.warn(err); }
    if (!mp.length) return;
    const mesh = new THREE.Mesh(toGround(new THREE.ShapeGeometry(shapesOf(mp), 1)), roadMat);
    mesh.position.y = H + 0.04;
    mesh.receiveShadow = true;
    mesh.userData.own = true;
    groups.roads.add(mesh);
  }

  // ---------------------------------------------------------------- bridges
  let bridgeSize = null;
  function buildBridges() {
    clear(groups.bridges);
    world.bridges = [];
    if (!assets.bridge) return;
    if (!bridgeSize) bridgeSize = new THREE.Box3().setFromObject(assets.bridge).getSize(new THREE.Vector3());
    for (const b of world.model.bridges) {
      const obj = assets.bridge.clone(true);
      obj.position.set(b.pos[0], H, b.pos[1]);
      obj.rotation.y = -rad(b.rot);
      obj.scale.set((b.span + 2) / bridgeSize.x, 1, b.width / bridgeSize.z);
      obj.userData.bridge = b;
      obj.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      groups.bridges.add(obj);
      world.bridges.push(obj);
    }
  }

  // ---------------------------------------------------------------- landmarks
  function placeholder(lm) {
    const [w, d, h] = lm.size;
    const wallH = h * 0.65;
    const g = new THREE.Group();
    const bodyGeo = new THREE.BoxGeometry(w, wallH, d).translate(0, wallH / 2, 0);
    const body = new THREE.Mesh(bodyGeo, placeholderMat);
    const roof = new THREE.Mesh(
      new THREE.ConeGeometry(Math.SQRT1_2, 1, 4, 1).rotateY(Math.PI / 4).translate(0, 0.5, 0)
        .scale(w, Math.max(0.5, h - wallH), d).translate(0, wallH, 0),
      placeholderRoof,
    );
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(bodyGeo), placeholderEdge);
    // +X marker: a small slab on the front face, so the rotation reads
    const front = new THREE.Mesh(new THREE.BoxGeometry(0.6, wallH * 0.5, d * 0.3).translate(w / 2 + 0.3, wallH * 0.25, 0), placeholderRoof);
    for (const m of [body, roof, edges, front]) {
      m.userData.own = true;
      m.castShadow = !m.isLineSegments;
      g.add(m);
    }
    g.userData.placeholder = true;
    return g;
  }

  function buildLandmarks() {
    clear(groups.landmarks);
    clear(groups.landmarkLabels);
    world.mills = [];
    world.landmarks = [];
    for (const lm of world.model.landmarks) {
      const asset = lm.asset && assets[lm.asset];
      const obj = asset ? asset.clone(true) : placeholder(lm);
      const floating = FLOATING.has(lm.asset);
      obj.position.set(lm.pos[0], floating ? 0 : H, lm.pos[1]);
      obj.rotation.y = -rad(lm.rot);
      obj.userData.landmark = lm;
      obj.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      groups.landmarks.add(obj);
      world.landmarks.push(obj);
      const sails = obj.getObjectByName('sails');
      if (sails) world.mills.push(sails);
      if (!asset) {
        label(groups.landmarkLabels, `${lm.name} · placeholder`, lm.pos[0], H + lm.size[2] + 6, lm.pos[1], 'label label-placeholder');
      } else if (!UNLABELLED.has(lm.name)) {
        label(groups.landmarkLabels, lm.name, lm.pos[0], H + (lm.asset === 'church' ? 80 : 40), lm.pos[1]);
      }
    }
  }

  // ---------------------------------------------------------------- walls, houses, trees
  function buildPlaced() {
    const placement = placeAll(world.model, layout);
    world.placement = placement;

    clear(groups.walls);
    const wallMatrices = [];
    for (const w of world.model.walls) {
      for (const [ax, az, bx, bz] of segmentsOf(w.points, w.closed)) {
        const len = Math.hypot(bx - ax, bz - az);
        wallMatrices.push(matrix((ax + bx) / 2, H, (az + bz) / 2, -Math.atan2(bz - az, bx - ax),
          len + w.thickness * 0.7, w.height / WALL_ASSET.height, w.thickness / WALL_ASSET.thickness));
      }
    }
    groups.walls.add(instanced('wall_segment', wallMatrices));
    groups.walls.add(instanced('tower', placement.towers.map(([x, z]) => matrix(x, H, z, 0, 0.85, 0.85, 0.85))));

    clear(groups.houses);
    const byVariant = HOUSE_VARIANTS.map(() => []);
    const records = HOUSE_VARIANTS.map(() => []);
    placement.houses.forEach(([x, z, rot, variant, hs, sx, sz, src], index) => {
      records[variant].push({ index, x, z, rot, variant: HOUSE_VARIANTS[variant], hs, sx, sz, src });
      byVariant[variant].push(matrix(x, H, z, rot, sx, hs, sz));
    });
    byVariant.forEach((matrices, v) => {
      // colours follow the house position, so they stay put when others change
      const pick = (list, rec, salt) => new THREE.Color(list[Math.floor(rng(Math.round(rec.x * 13 + rec.z * 7) + salt)() * list.length)]);
      const group = instanced(HOUSE_VARIANTS[v], matrices, (matName, i) => {
        if (matName === 'wall') return pick(WALL_COLORS, records[v][i], 1);
        if (matName === 'roof') return pick(ROOF_COLORS, records[v][i], 2);
        return null;
      });
      group.children.forEach((m) => { m.userData.houses = records[v]; });
      groups.houses.add(group);
    });

    clear(groups.trees);
    groups.trees.add(instanced('tree', placement.trees.map(([x, z, s]) =>
      matrix(x, H, z, rng(Math.round(x * 31 + z * 17))() * Math.PI * 2, s, s, s))));

    world.counts = { houses: placement.houses.length, trees: placement.trees.length, towers: placement.towers.length };
  }

  // ---------------------------------------------------------------- rebuild
  const ALL = ['canals', 'rivers', 'walls', 'roads', 'rows', 'bridges', 'landmarks'];
  /** Rebuild what depends on the changed kinds (default: everything). */
  world.rebuild = (kinds = ALL) => {
    const k = new Set(kinds);
    const t0 = performance.now();
    if (k.has('canals') || k.has('rivers')) buildLand();
    if (k.has('roads') || k.has('canals') || k.has('rivers')) buildRoads();
    if (k.has('bridges')) buildBridges();
    if (k.has('landmarks')) buildLandmarks();
    buildPlaced();
    world.lastBuildMs = Math.round(performance.now() - t0);
    for (const fn of listeners) fn(k);
  };

  world.setModel = (model) => {
    world.model = model;
    world.rebuild();
  };

  return world;
}
