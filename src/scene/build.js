// Scene model -> three.js objects. Rebuilt per category when the model changes:
//
//   canals / rivers -> land + quays (polygon booleans, draped over the terrain), roads clip to land
//   roads           -> ribbons draped on the land
//   bridges         -> scaled bridge.glb
//   landmarks       -> GLB clones, or placeholder blocks to be filled in later
//   anything        -> houses, trees, wall + towers (placement.js)

import * as THREE from 'three';
import polygonClipping from 'polygon-clipping';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { offsetPolyline, polylineCapsules, segmentsOf, rng, footprint, pointInPolygon, HOUSES } from './geometry.js';
import { dressCity, projectSurface } from './materials.js';
import { placeAll, placeTrees, towerAngle, towerYaw, wallOverlap } from './placement.js';
import { createTreeCards } from './impostors.js';
import { createNightGlow } from './nightGlow.js';
import { addStreetTrees } from './streetTrees.js';
import { createInstancer, trackInstances } from './instances.js';
import { houseDetails, paint } from './houseDetails.js';
import { STREET, NEIGHBOURHOOD } from './visibility.js';
import { FLOATING, FOOTED, TREE_VARIANTS, WATERSIDE } from './model.js';
import { createTerrain, lowest, rectPoints } from './terrain.js';
import { gardenPlots, PATTERNS, ringArea, ringBounds } from './gardens.js';
import { createSmoke } from './smoke.js';
import { normWind, windVector, faceWindRot } from './wind.js';
import { windowLight, hearth } from './sun.js';
import { createTowerClocks } from './towerClocks.js';

export const HOUSE_VARIANTS = ['house_a', 'house_b', 'house_c'];
const WALL_COLORS = ['#a4573b', '#9c5a3c', '#b0623f', '#8f4c33', '#b86e4c', '#a86a4a', '#c58a64'];   // brick
const SMOKERS = 0.34;     // share of chimneys that light up now and then
const MILL_TURN = 0.35;   // rad/s a post mill turns into a new wind
const SAIL_SPIN = 0.16;   // sail speed (rad/s) per m/s of wind
const SMOKE_DAY = new THREE.Color(0.98, 0.97, 0.95);
const SMOKE_NIGHT = new THREE.Color(0.05, 0.06, 0.085);
const SMOKE_OPACITY = { day: 0.6, night: 1 };   // daylight shows smoke up; keep it lighter
const ROOF_COLORS = ['#b3472d', '#a63e28', '#c25535', '#8f3a26', '#4a5560'];
const FOLIAGE = new Set(['foliage', 'foliage_dark']);   // linden leaves: each tree a slightly different green
const UNLABELLED = new Set(['Windmill', 'Wall tower', 'Barge', 'Ship']);
const WALL_ASSET = { height: 6, thickness: 2.2 };   // wall_segment.glb native size
const QUAY_EDGE = 5;     // quay walls are split so their top follows the ground (m)
const ROAD_EDGE = 8;     // longest triangle edge of the draped roads (m)
const WALL_PIECE = 12;   // wall segments are split so they follow the ground
const QUAY_FOOT = -1.5;  // quay walls reach down to the canal bed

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

/** A ring without its closing point, no segment longer than maxLen. */
function densify(ring, maxLen) {
  const n = ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1]
    ? ring.length - 1 : ring.length;
  const out = [];
  for (let i = 0; i < n; i++) {
    const [ax, az] = ring[i];
    const [bx, bz] = ring[(i + 1) % n];
    const k = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / maxLen));
    for (let s = 0; s < k; s++) out.push([ax + ((bx - ax) * s) / k, az + ((bz - az) * s) / k]);
  }
  return out;
}

/**
 * Split triangle edges longer than maxLen at their midpoints until none is.
 * The decision depends on the edge alone and midpoints are shared, so
 * neighbouring triangles always agree: no cracks once the points are lifted.
 */
function refine(verts, tris, maxLen) {
  const L2 = maxLen * maxLen;
  const long = (a, b) => {
    const dx = verts[a][0] - verts[b][0];
    const dz = verts[a][1] - verts[b][1];
    return dx * dx + dz * dz > L2;
  };
  const d2 = (a, b) => (verts[a][0] - verts[b][0]) ** 2 + (verts[a][1] - verts[b][1]) ** 2;
  for (let iter = 0; iter < 24; iter++) {
    const mids = new Map();
    const mid = (a, b) => {
      const key = a < b ? a * 8388608 + b : b * 8388608 + a;
      let m = mids.get(key);
      if (m === undefined) {
        m = verts.length;
        verts.push([(verts[a][0] + verts[b][0]) / 2, (verts[a][1] + verts[b][1]) / 2]);
        mids.set(key, m);
      }
      return m;
    };
    const out = [];
    let split = false;
    for (const t of tris) {
      let [a, b, c] = t;
      const s0 = long(a, b);
      const s1 = long(b, c);
      const s2 = long(c, a);
      const n = s0 + s1 + s2;
      if (!n) { out.push(t); continue; }
      split = true;
      if (n === 3) {
        const m1 = mid(a, b);
        const m2 = mid(b, c);
        const m3 = mid(c, a);
        out.push([a, m1, m3], [m1, b, m2], [m3, m2, c], [m1, m2, m3]);
      } else if (n === 1) {
        if (s1) [a, b, c] = [b, c, a];
        else if (s2) [a, b, c] = [c, a, b];
        const m = mid(a, b);
        out.push([a, m, c], [m, b, c]);
      } else {
        if (!s0) [a, b, c] = [b, c, a];
        else if (!s1) [a, b, c] = [c, a, b];
        const m1 = mid(a, b);
        const m2 = mid(b, c);
        out.push([m1, b, m2]);
        if (d2(a, m2) < d2(m1, c)) out.push([a, m1, m2], [a, m2, c]);
        else out.push([a, m1, c], [m1, m2, c]);
      }
    }
    tris = out;
    if (!split) break;
  }
  return tris;
}

/**
 * Surface over a MultiPolygon [x, z], lifted by yAt(x, z): {positions, index}.
 * The rings are triangulated as they are and refine() then splits long edges,
 * boundary ones included: densifying first leaves runs of collinear points,
 * which earcut can answer with triangles outside the shape.
 */
function drape(mp, maxLen, yAt, positions = [], index = []) {
  for (const [outer, ...holes] of mp) {
    const rings = [outer, ...holes].map((r) => densify(r, Infinity)).filter((r) => r.length >= 3);
    if (!rings.length) continue;
    const v2 = (r) => r.map(([x, z]) => new THREE.Vector2(x, z));
    let tris;
    try {
      tris = THREE.ShapeUtils.triangulateShape(v2(rings[0]), rings.slice(1).map(v2));
    } catch (err) {
      console.warn('triangulation failed', err);
      continue;
    }
    const verts = rings.flat();
    tris = refine(verts, tris, maxLen);
    const base = positions.length / 3;
    for (const [x, z] of verts) positions.push(x, yAt(x, z), z);
    for (const [a, b, c] of tris) {
      const [ax, az] = verts[a];
      const up = (verts[b][1] - az) * (verts[c][0] - ax) - (verts[b][0] - ax) * (verts[c][1] - az);
      if (up > 0) index.push(base + a, base + b, base + c);
      else index.push(base + a, base + c, base + b);
    }
  }
  return { positions, index };
}

export function createWorld({ layers, assets, layout, mapTex, renderer, terrainData = null, relief = 1 }) {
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
  // ground height: world.groundY(x, z); the terrain is swapped when the relief changes
  let terrain = createTerrain(terrainData, H, relief);
  world.terrain = terrain;
  world.groundY = (x, z) => terrain.y(x, z);
  world.setRelief = (r) => {
    terrain = createTerrain(terrainData, H, r);
    world.terrain = terrain;
    buildGround();
    if (world.model) world.rebuild();
  };
  const ground = (x, z) => terrain.y(x, z);

  // ---------------------------------------------------------------- materials
  mapTex.colorSpace = THREE.SRGBColorSpace;
  mapTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const landTop = new THREE.MeshStandardMaterial({ map: mapTex, roughness: 1 });
  const quay = new THREE.MeshStandardMaterial({ color: '#8a4b32', roughness: 0.95, side: THREE.DoubleSide });
  const roadMat = new THREE.MeshStandardMaterial({
    ...dressCity(assets, mapTex.anisotropy),
    color: '#b8b0a1', roughness: .91, transparent: true, opacity: 0.85,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const channelMat = roadMat.clone();
  channelMat.color.set('#675849');
  channelMat.polygonOffsetUnits = -4;
  let channels;
  const placeholderMat = new THREE.MeshStandardMaterial({ color: '#b48cff', roughness: 0.9, transparent: true, opacity: 0.6 });
  const placeholderRoof = new THREE.MeshStandardMaterial({ color: '#7f55d6', roughness: 0.9, transparent: true, opacity: 0.7 });
  const placeholderEdge = new THREE.LineBasicMaterial({ color: '#3d1f8a' });

  // "Historic map" layer toggles the texture on the land top. With "Water &
  // terrain" hidden the map is still shown, as a sheet over the whole frame
  // (water included) on the same ground grid, so the models stand on it.
  let groundTex = mapTex;
  const sheetMat = new THREE.MeshStandardMaterial({ map: mapTex, roughness: 1, transparent: true, depthWrite: false });
  // Blend the map into opaque land without fading the terrain or its canal mask.
  const mapOpacity = { value: 1 };
  const landColor = new THREE.Color('#b8a98a');
  landTop.onBeforeCompile = shader => {
    shader.uniforms.mapOpacity = mapOpacity;
    shader.uniforms.landColor = { value: landColor };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float mapOpacity;\nuniform vec3 landColor;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        diffuseColor.rgb = mix(landColor, diffuseColor.rgb, mapOpacity);`);
  };
  let opacity = 1;
  world.setMapOpacity = value => {
    opacity = value;
    mapOpacity.value = sheetMat.opacity = groundTex === mapTex ? value : 1;
  };
  let mapSheet = null;
  const syncSheet = () => {
    if (mapSheet) mapSheet.visible = layers.map.userData.on && !layers.terrain.visible;
  };
  layers.map.userData.toggle = (on) => {
    layers.map.userData.on = on;
    landTop.map = on ? groundTex : null;
    if (on) landTop.color.set('#ffffff');
    else landTop.color.copy(landColor);
    landTop.needsUpdate = true;
    sheetMat.map = groundTex;
    sheetMat.needsUpdate = true;
    syncSheet();
  };
  layers.map.userData.on = true;
  layers.terrain.userData.toggle = (on) => {
    layers.terrain.visible = on;
    syncSheet();
  };
  world.setGroundTexture = (tex) => {
    groundTex = tex || mapTex;
    world.setMapOpacity(opacity);
    layers.map.userData.toggle(layers.map.userData.on);
  };

  // ---------------------------------------------------------------- static parts
  // Flat surroundings outside the map frame at land height (a ring, so it
  // never covers the water inside the frame), water at y = 0 over a dark bed.
  const ringMat = new THREE.MeshStandardMaterial({ color: '#a9966e', roughness: 1 });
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
    new THREE.MeshStandardMaterial({ color: '#706751', roughness: 0.12, metalness: 0.25, transparent: true, opacity: 0.9 }),
  );
  water.position.set(gcx, 0, gcz);
  water.receiveShadow = true;
  layers.terrain.add(water);
  world.water = water;
  const bed = new THREE.Mesh(
    new THREE.PlaneGeometry(gw, gd).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: '#362c13', roughness: 1 }),
  );
  bed.position.set(gcx, -1.5, gcz);
  layers.terrain.add(bed);

  // ---------------------------------------------------------------- groups
  const groups = {};
  for (const [name, parent] of [['ground', layers.terrain], ['land', layers.terrain], ['roads', layers.roads], ['bridges', layers.bridges],
    ['landmarks', layers.landmarks], ['landmarkLabels', layers.labels], ['houses', layers.houses],
    ['walls', layers.walls], ['trees', layers.trees], ['gardens', layers.gardens || layers.terrain]]) {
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
        o.userData.dispose?.();
        if (o.isInstancedMesh) o.dispose();        // its geometry is the shared, cached one
        else o.geometry?.dispose();
      });
      group.remove(child);
    }
  }

  // ---------------------------------------------------------------- instancing
  const instanced = createInstancer(assets);
  const treeCards = new URLSearchParams(location.search).get('impostors') === '0'
    ? null : createTreeCards(renderer);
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

    // land top: the ground grid shows only where the mask is white
    drawLandMask(land);
    // quay walls: a strip under every (densified) ring, canal bed to ground
    clear(groups.land);
    const positions = [];
    const index = [];
    for (const poly of land) {
      for (const ring of poly) {
        const pts = densify(ring, QUAY_EDGE);
        for (let i = 0; i < pts.length; i++) {
          const [ax, az] = pts[i];
          const [bx, bz] = pts[(i + 1) % pts.length];
          const v = positions.length / 3;
          positions.push(ax, QUAY_FOOT, az, ax, ground(ax, az), az, bx, ground(bx, bz), bz, bx, QUAY_FOOT, bz);
          index.push(v, v + 1, v + 2, v, v + 2, v + 3);
        }
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, quay);
    mesh.userData.own = true;
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    mesh.name = 'quays';
    groups.land.add(mesh);
    world.landMeshes = [mesh];     // quay walls; the ground grid is world.groundMesh
  }

  // The land top is one grid over the whole frame, lifted onto the terrain
  // (rebuilt when the relief changes) and cut to the land by an alpha mask
  // drawn from the land polygons (redrawn when canals or rivers change).
  //
  // Near the shore the mask holds the signed distance to it rather than
  // in/out, so the filtered texture crosses 0.5 exactly on the bank line: a
  // straight bank stays straight between texels instead of stepping (0.5 m).
  const maskCanvas = document.createElement('canvas');
  maskCanvas.width = 4096;
  maskCanvas.height = Math.round((4096 * gd) / gw);
  const maskTex = new THREE.CanvasTexture(maskCanvas);
  maskTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  landTop.alphaMap = maskTex;
  landTop.alphaTest = 0.5;
  const MASK_BAND = 2;     // texels each side of the shore that hold a distance
  const maskDist = new Float32Array(maskCanvas.width * maskCanvas.height);

  function drawLandMask(land) {
    const W = maskCanvas.width;
    const Hm = maskCanvas.height;
    const g = maskCanvas.getContext('2d', { willReadFrequently: true });
    const sx = W / gw;
    const sz = Hm / gd;
    g.fillStyle = '#000';
    g.fillRect(0, 0, W, Hm);
    g.fillStyle = '#fff';
    for (const poly of land) {
      g.beginPath();
      for (const ring of poly) {
        ring.forEach(([x, z], i) => (i ? g.lineTo : g.moveTo).call(g, (x - x0) * sx, (z - z0) * sz));
        g.closePath();
      }
      g.fill('evenodd');
    }

    // distance (texels) from each texel centre near the shore to the nearest bank segment
    maskDist.fill(MASK_BAND);
    const touched = [];
    for (const poly of land) {
      for (const ring of poly) {
        const pts = densify(ring.map(([x, z]) => [(x - x0) * sx, (z - z0) * sz]), 8);
        for (let k = 0; k < pts.length; k++) {
          const [ax, az] = pts[k];
          const [bx, bz] = pts[(k + 1) % pts.length];
          const dx = bx - ax;
          const dz = bz - az;
          const L2 = dx * dx + dz * dz;
          const i0 = Math.max(0, Math.floor(Math.min(ax, bx) - MASK_BAND));
          const i1 = Math.min(W - 1, Math.ceil(Math.max(ax, bx) + MASK_BAND));
          const j0 = Math.max(0, Math.floor(Math.min(az, bz) - MASK_BAND));
          const j1 = Math.min(Hm - 1, Math.ceil(Math.max(az, bz) + MASK_BAND));
          for (let j = j0; j <= j1; j++) {
            for (let i = i0; i <= i1; i++) {
              const px = i + 0.5 - ax;
              const pz = j + 0.5 - az;
              const t = L2 ? Math.max(0, Math.min(1, (px * dx + pz * dz) / L2)) : 0;
              const d = Math.hypot(px - t * dx, pz - t * dz);
              const n = j * W + i;
              if (d < maskDist[n]) {
                if (maskDist[n] === MASK_BAND) touched.push(n);
                maskDist[n] = d;
              }
            }
          }
        }
      }
    }
    // inside or out comes from the fill (a texel more than half covered has its centre on land)
    const img = g.getImageData(0, 0, W, Hm);
    const px = img.data;
    for (const n of touched) {
      const d = px[n * 4] >= 128 ? maskDist[n] : -maskDist[n];
      const v = Math.round(127.5 + (d / MASK_BAND) * 127.5);
      px[n * 4] = v;
      px[n * 4 + 1] = v;
      px[n * 4 + 2] = v;
    }
    g.putImageData(img, 0, 0);
    maskTex.needsUpdate = true;
  }

  /** Is [x, z] on land (not in a canal or river)? */
  world.isLand = (x, z) => world.landMP.some(([outer, ...holes]) =>
    pointInPolygon(x, z, outer) && !holes.some((h) => pointInPolygon(x, z, h)));

  let groundMesh = null;
  function buildGround() {
    if (groundMesh) {
      groups.ground.remove(groundMesh);
      layers.map.remove(mapSheet);
      groundMesh.geometry.dispose();    // shared with the map sheet
    }
    const cell = terrain.relief && terrain.data ? terrain.data.cell : 50;
    const nx = Math.ceil(gw / cell) + 1;
    const nz = Math.ceil(gd / cell) + 1;
    const pos = new Float32Array(nx * nz * 3);
    const uv = new Float32Array(nx * nz * 2);
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        const x = Math.min(x0 + i * cell, x1);
        const z = Math.min(z0 + j * cell, z1);
        const k = j * nx + i;
        pos.set([x, ground(x, z), z], k * 3);
        uv.set([(x - x0) / gw, 1 - (z - z0) / gd], k * 2);
      }
    }
    const index = [];
    for (let j = 0; j < nz - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        const a = j * nx + i;
        index.push(a, a + nx, a + 1, a + 1, a + nx, a + nx + 1);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    groundMesh = new THREE.Mesh(geometry, landTop);
    groundMesh.receiveShadow = true;
    groundMesh.name = 'land';
    groups.ground.add(groundMesh);
    mapSheet = new THREE.Mesh(geometry, sheetMat);
    mapSheet.receiveShadow = true;
    mapSheet.name = 'map sheet';
    layers.map.add(mapSheet);
    syncSheet();
    // It spans the canals too (the alpha mask hides it there, raycasts do not
    // see the mask): pick the ground with world.groundY / world.isLand instead.
    world.groundMesh = groundMesh;
  }

  // ---------------------------------------------------------------- roads
  function buildRoads() {
    clear(groups.roads);
    channels = null;
    const polys = [], drains = [];
    for (const r of world.model.roads) {
      if (r.points.length < 2) continue;
      for (const ring of polylineCapsules(r.points, r.width)) polys.push([closeRing(ring)]);
    }
    // The historic street network is drawn into the map. Pave a strip on
    // the street side of each house row without adding placement obstacles.
    for (const row of world.model.rows) {
      if (row.points.length < 2) continue;
      const side = row.side === 'left' ? -1 : 1;
      const front = offsetPolyline(row.points,side * (row.setback || 0));
      const curb = offsetPolyline(row.points,side * ((row.setback || 0) - 3.5));
      polys.push([closeRing(front.concat(curb.reverse()))]);
      const a = offsetPolyline(row.points, side * ((row.setback || 0) - 2.85));
      const b = offsetPolyline(row.points, side * ((row.setback || 0) - 3.06));
      drains.push([closeRing(a.concat(b.reverse()))]);
    }
    let mp = union(polys);
    try { if (mp.length) mp = polygonClipping.intersection(mp, world.landMP); } catch (err) { console.warn(err); }
    if (!mp.length) return;
    const { positions, index } = drape(mp, ROAD_EDGE, (x, z) => ground(x, z) + 0.05);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    projectSurface(geometry,'cobble');
    const mesh = new THREE.Mesh(geometry, roadMat);
    mesh.receiveShadow = true;
    mesh.userData.own = true;
    groups.roads.add(mesh);
    if (!drains.length) return;
    // Narrow darker courses along the paving, clipped at the same quay edges.
    let strips;
    try { strips = polygonClipping.intersection(union(drains), mp); }
    catch (err) { console.warn(err); return; }
    const channel = drape(strips, ROAD_EDGE, (x, z) => ground(x, z) + 0.065);
    if (!channel.index.length) return;
    const bed = new THREE.BufferGeometry();
    bed.setAttribute('position', new THREE.Float32BufferAttribute(channel.positions, 3));
    bed.setIndex(channel.index);
    bed.computeVertexNormals();
    projectSurface(bed, 'cobble');
    channels = new THREE.Mesh(bed, channelMat);
    channels.renderOrder = mesh.renderOrder + 1;
    channels.userData.own = channels.receiveShadow = true;
    groups.roads.add(channels);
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
      // deck level: the mean of the ground at both landings
      const r = rad(b.rot);
      const reach = b.span / 2 + 1;
      const [ux, uz] = [Math.cos(r) * reach, Math.sin(r) * reach];
      const y = (ground(b.pos[0] + ux, b.pos[1] + uz) + ground(b.pos[0] - ux, b.pos[1] - uz)) / 2;
      obj.position.set(b.pos[0], y, b.pos[1]);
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

  const towerClocks = createTowerClocks();
  function buildLandmarks() {
    clear(groups.landmarks);
    clear(groups.landmarkLabels);
    world.mills = [];
    world.windmills = [];
    world.landmarks = [];
    for (const lm of world.model.landmarks) {
      // Keep the editor pointer and collision footprint aligned with the mesh.
      if (lm.asset === 'tower') lm.rot = towerAngle(world.model.walls, lm.pos) * 180 / Math.PI;
      const asset = lm.asset && assets[lm.asset];
      const obj = asset ? asset.clone(true) : placeholder(lm);
      const atWater = FLOATING.has(lm.asset) || WATERSIDE.has(lm.asset);
      const y = atWater ? 0 : FOOTED.has(lm.asset) ? ground(lm.pos[0], lm.pos[1]) : lowest(terrain, rectPoints(lm.pos[0], lm.pos[1], rad(lm.rot), lm.size[0] / 2, lm.size[1] / 2));
      obj.position.set(lm.pos[0], y, lm.pos[1]);
      // post mills face the wind rather than their stored rotation
      const angle = rad(lm.asset === 'windmill' ? faceWindRot(normWind(world.model.wind).from) : lm.rot);
      obj.rotation.y = lm.asset === 'tower' ? towerYaw(angle) : -angle;
      obj.userData.landmark = lm;
      obj.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      if (asset) towerClocks.attach(obj, lm.asset);
      groups.landmarks.add(obj);
      world.landmarks.push(obj);
      const sails = obj.getObjectByName('sails');
      if (sails) world.mills.push(sails);
      if (lm.asset === 'windmill') world.windmills.push(obj);   // turned into the wind in update()
      if (!lm.name?.trim()) continue;
      if (!asset) {
        label(groups.landmarkLabels, `${lm.name} · placeholder`, lm.pos[0], y + lm.size[2] + 6, lm.pos[1], 'label label-placeholder');
      } else if (!UNLABELLED.has(lm.name)) {
        label(groups.landmarkLabels, lm.name, lm.pos[0], y + ({ church: 80, sluis: 12 }[lm.asset] ?? (FOOTED.has(lm.asset) ? lm.size[2] + 4 : 40)), lm.pos[1]);
      }
    }
  }

  // ---------------------------------------------------------------- gardens
  // Plot patterns: small tiling textures, tinted per plot by vertex colour.
  function patternTexture(pattern) {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, 128, 128);
    g.fillStyle = 'rgba(40, 60, 20, 0.28)';
    g.strokeStyle = 'rgba(40, 60, 20, 0.3)';
    if (pattern === 'furrows') {
      for (let y = 8; y < 128; y += 16) g.fillRect(0, y, 128, 5);
    } else if (pattern === 'dots') {
      for (let y = 16; y < 128; y += 32) for (let x = 16; x < 128; x += 32) { g.beginPath(); g.arc(x, y, 7, 0, 7); g.fill(); }
    } else if (pattern === 'parterre') {
      g.lineWidth = 6;
      g.beginPath();
      g.moveTo(0, 0); g.lineTo(128, 128); g.moveTo(128, 0); g.lineTo(0, 128);
      g.rect(8, 8, 112, 112);
      g.stroke();
    } else {
      const R = rng(7);
      for (let i = 0; i < 260; i++) g.fillRect(R() * 128, R() * 128, 2, 2);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    return tex;
  }
  const PATTERN_SIZE = { furrows: 4, dots: 5, parterre: 8, lawn: 6 };   // metres per texture tile
  const plotMats = Object.fromEntries(PATTERNS.map((p) => [p, new THREE.MeshStandardMaterial({
    map: patternTexture(p), vertexColors: true, roughness: 1, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
  })]));
  const pathMat = new THREE.MeshStandardMaterial({
    color: '#d6c49a', roughness: 1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const hedgeMat = new THREE.MeshStandardMaterial({ color: '#4c6a35', roughness: 1 });
  const hedgeBox = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const HEDGE = { height: 1.1, width: 0.8, piece: 8 };

  function surfaceMesh(positions, index, material, extra = {}) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    for (const [name, [data, size]] of Object.entries(extra)) geometry.setAttribute(name, new THREE.Float32BufferAttribute(data, size));
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, material);
    mesh.receiveShadow = true;
    mesh.userData.own = true;
    return mesh;
  }

  const onLand = (mp, x, z) => mp.some(([outer, ...holes]) =>
    pointInPolygon(x, z, outer) && !holes.some((h) => pointInPolygon(x, z, h)));

  /** The part of a garden that is on land: canals and rivers cut through it (cached until the water changes). */
  let landCache = { water: null, map: new Map() };
  function gardenOnLand(polygon) {
    if (landCache.water !== world.waterMP) landCache = { water: world.waterMP, map: new Map() };
    const key = JSON.stringify(polygon);
    if (!landCache.map.has(key)) landCache.map.set(key, clipToLand(polygon));
    return landCache.map.get(key);
  }
  function clipToLand(polygon) {
    const subject = [closeRing(polygon)];
    const b = ringBounds(polygon);
    const water = (world.waterMP || []).filter(([outer]) => {
      const w = ringBounds(outer);
      return w[0] < b[2] && w[2] > b[0] && w[1] < b[3] && w[3] > b[1];
    });
    if (!water.length) return { mp: [subject], whole: true };
    try {
      const mp = polygonClipping.difference(subject, ...water);
      const area = mp.reduce((s, poly) => s + poly.reduce((a, r, i) => a + (i ? -1 : 1) * Math.abs(ringArea(r)), 0), 0);
      return { mp, whole: Math.abs(area - Math.abs(ringArea(polygon))) < 0.5 };
    } catch (err) {
      console.warn('garden clip failed', err);
      return { mp: [subject], whole: true };
    }
  }

  function buildGardens() {
    clear(groups.gardens);
    const path = { positions: [], index: [] };
    const plots = Object.fromEntries(PATTERNS.map((p) => [p, { positions: [], index: [], color: [], uv: [] }]));
    const hedges = [];
    const color = new THREE.Color();
    for (const g of world.model.gardens || []) {
      if (g.polygon.length < 3) continue;
      // only the land part: the water stays on top of a garden drawn over it
      const land = gardenOnLand(g.polygon);
      if (!land.mp.length) continue;
      // the paths: the whole garden, just above the ground
      drape(land.mp, ROAD_EDGE, (x, z) => ground(x, z) + 0.06, path.positions, path.index);
      const { axis, plots: list } = gardenPlots(g);
      const [ux, uz] = [Math.cos(axis), Math.sin(axis)];
      for (const plot of list) {
        let mp = [[plot.ring]];
        if (!land.whole) {
          try { mp = polygonClipping.intersection([closeRing(plot.ring)], land.mp); } catch { continue; }
          if (!mp.length) continue;
        }
        const buf = plots[plot.pattern];
        const start = buf.positions.length / 3;
        drape(mp, ROAD_EDGE, (x, z) => ground(x, z) + 0.12, buf.positions, buf.index);
        color.set(plot.color);
        const tile = PATTERN_SIZE[plot.pattern];
        for (let i = start; i < buf.positions.length / 3; i++) {
          const x = buf.positions[i * 3];
          const z = buf.positions[i * 3 + 2];
          buf.color.push(color.r, color.g, color.b);
          buf.uv.push((x * ux + z * uz) / tile, (-x * uz + z * ux) / tile);
        }
      }
      // a low hedge round the garden, in pieces that follow the ground
      if (g.hedge) {
        for (const [ax, az, bx, bz] of segmentsOf(g.polygon, true)) {
          const len = Math.hypot(bx - ax, bz - az);
          const k = Math.max(1, Math.ceil(len / (land.whole ? HEDGE.piece : HEDGE.piece / 2)));
          for (let s = 0; s < k; s++) {
            const [pax, paz] = [ax + ((bx - ax) * s) / k, az + ((bz - az) * s) / k];
            const [pbx, pbz] = [ax + ((bx - ax) * (s + 1)) / k, az + ((bz - az) * (s + 1)) / k];
            // no hedge across the water
            if (!land.whole && !onLand(land.mp, (pax + pbx) / 2, (paz + pbz) / 2)) continue;
            hedges.push(matrix((pax + pbx) / 2, Math.min(ground(pax, paz), ground(pbx, pbz)), (paz + pbz) / 2,
              -Math.atan2(bz - az, bx - ax), len / k + HEDGE.width, HEDGE.height, HEDGE.width));
          }
        }
      }
    }
    if (path.index.length) groups.gardens.add(surfaceMesh(path.positions, path.index, pathMat));
    for (const p of PATTERNS) {
      const buf = plots[p];
      if (buf.index.length) groups.gardens.add(surfaceMesh(buf.positions, buf.index, plotMats[p], { color: [buf.color, 3], uv: [buf.uv, 2] }));
    }
    if (hedges.length) {
      const mesh = new THREE.InstancedMesh(hedgeBox, hedgeMat, hedges.length);
      hedges.forEach((m, i) => mesh.setMatrixAt(i, m));
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData.own = true;
      mesh.computeBoundingSphere();
      groups.gardens.add(mesh);
    }
  }

  // ---------------------------------------------------------------- walls, houses, trees
  const houseBatches = [], treeBatches = [], cardMeshes = [];
  const frustum = new THREE.Frustum(), projection = new THREE.Matrix4(), light = new THREE.Vector3();
  world.visibleCounts = { houses: 0, trees: 0 };
  world.updateVisibility = (camera, sun, reflect = false) => {
    if (channels) channels.visible = camera.position.y < (channels.visible ? NEIGHBOURHOOD.exit : NEIGHBOURHOOD.enter);
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    light.subVectors(sun.position, sun.target.position).normalize();
    const shadow = sun.shadow;
    const pad = 2 * (shadow.camera.right - shadow.camera.left) / shadow.mapSize.x;
    // Include the canal bed and foundations below the terrain.
    const floor = Math.min(QUAY_FOOT, groundMesh.geometry.boundingBox.min.y) - 10;
    let changed = false;
    for (const select of houseBatches) if (select(frustum.planes, light, floor, pad, reflect, camera.position)) changed = true;
    for (const select of treeBatches) select(frustum.planes, light, floor, pad, reflect, camera.position);
    if (changed && lastHour !== null) setWindowLights(lastHour);
    const count = (sum, group) => sum + (group.children[0]?.count || 0) + (group.userData.streetTree?.count || 0);
    world.visibleCounts.houses = layers.houses.visible ? groups.houses.children.reduce(count, 0) : 0;
    world.visibleCounts.cards = layers.trees.visible
      ? cardMeshes.reduce((sum, mesh) => sum + mesh.count, 0) : 0;
    world.visibleCounts.trees = layers.trees.visible ? groups.trees.children.reduce(count, world.visibleCounts.cards) : 0;
  };

  function buildPlaced() {
    const placement = placeAll(world.model, layout);
    world.placement = placement;

    clear(groups.walls);
    const wallMatrices = [];
    for (const w of world.model.walls) {
      for (const [ax, az, bx, bz] of placement.wallSpans.get(w.id)) {
        // pieces short enough to follow the ground, each at its lower end
        const len = Math.hypot(bx - ax, bz - az);
        const k = Math.max(1, Math.ceil(len / WALL_PIECE));
        for (let s = 0; s < k; s++) {
          const [pax, paz] = [ax + ((bx - ax) * s) / k, az + ((bz - az) * s) / k];
          const [pbx, pbz] = [ax + ((bx - ax) * (s + 1)) / k, az + ((bz - az) * (s + 1)) / k];
          wallMatrices.push(matrix((pax + pbx) / 2, Math.min(ground(pax, paz), ground(pbx, pbz)), (paz + pbz) / 2,
            -Math.atan2(bz - az, bx - ax), len / k + 2 * wallOverlap(w), w.height / WALL_ASSET.height, w.thickness / WALL_ASSET.thickness));
        }
      }
    }
    groups.walls.add(instanced('wall_segment', wallMatrices));
    groups.walls.add(instanced('tower', placement.towers.map(([x, z], i) =>
      matrix(x, ground(x, z), z, towerYaw(placement.towerAngles[i]), 0.85, 0.85, 0.85))));

    clear(groups.houses);
    houseBatches.length = 0;
    windowSets = [];
    const byVariant = HOUSE_VARIANTS.map(() => []);
    const records = HOUSE_VARIANTS.map(() => []);
    const bases = [];
    households = [];
    placement.houses.forEach(([x, z, rot, variant, hs, sx, sz, src], index) => {
      const rec = { index, x, z, rot, variant: HOUSE_VARIANTS[variant], hs, sx, sz, src };
      rec.seed = windowSeed(rec);
      households.push(rec);
      records[variant].push(rec);
      // stand on the lowest corner of the footprint, so no corner floats
      const [depth, width] = footprint(variant, sx, sz);
      const y = lowest(terrain, rectPoints(x, z, -rot, depth / 2, width / 2)) - 0.05;
      bases.push(matrix(x, y, z, rot, sx, hs, sz));
      byVariant[variant].push(bases[index]);
    });
    byVariant.forEach((matrices, v) => {
      // colours follow the house position, so they stay put when others change
      const pick = (list, rec, salt) => new THREE.Color(list[Math.floor(rng(Math.round(rec.x * 13 + rec.z * 7) + salt)() * list.length)]);
      const group = instanced(HOUSE_VARIANTS[v], matrices, (matName, i) => {
        if (matName === 'wall') return pick(WALL_COLORS, records[v][i], 1);
        if (matName === 'roof') return pick(ROOF_COLORS, records[v][i], 2);
        if (matName === 'timber' || matName.startsWith('shutter_')) return pick(paint, records[v][i], 3);
        if (matName === 'door_green') return pick(paint, records[v][i], 4);
        if (matName === 'oak') return pick(['#735237', '#513724', '#885634', '#493e31'], records[v][i], 5);
        return null;
      });
      for (const range of [STREET, NEIGHBOURHOOD]) {
        const children = group.children.filter(mesh => mesh.userData.range === range);
        if (!children.length) continue;
        houseBatches.push(trackInstances({ children }, matrices, records[v], null, range));
        groups.houses.add(...children);
      }
      houseBatches.push(trackInstances(group, matrices, records[v]));
      for (const mesh of group.children) if (mesh.material.name === 'window') lightWindows(mesh);
      groups.houses.add(group);
    });
    for (const details of houseDetails(placement, bases, ground, matrix, HOUSE_VARIANTS.map(flues))) {
      const owners = details.owners?.map(i => households[i]);
      houseBatches.push(trackInstances({ children: [details.mesh] }, details.parts, owners, null, details.range));
      if (owners) lightWindows(details.mesh);
      groups.houses.add(details.mesh);
    }
    nightGlow = createNightGlow(households.map((rec, i) => {
      const [depth, width, wall] = HOUSES[rec.variant];
      const y = bases[i].elements[13];
      return { x: rec.x, y, z: rec.z, rot: rec.rot, front: depth / 2 * rec.sx, width: width * rec.sz, height: wall * rec.hs };
    }));
    groups.houses.add(...nightGlow.meshes);
    lastHour = null;                     // new houses: set their window lights next frame
    smokeSources = smokeEmitters(byVariant, records);
    world.smoke = createSmoke(smokeSources);
    groups.houses.add(world.smoke);

    buildTrees(placement);
  }

  function buildTrees(placement) {
    clear(groups.trees);
    treeBatches.length = 0;
    cardMeshes.length = 0;
    function addTrees(name, matrices, colorFor, greens) {
      if (!matrices.length) return;
      const group = instanced(name, matrices, colorFor);
      const cards = greens && treeCards?.(name, group, matrices, greens);
      if (cards) cardMeshes.push(cards.mesh);
      addStreetTrees(name, group, matrices, greens);
      treeBatches.push(trackInstances(group, matrices, null, cards));
      groups.trees.add(group);
    }
    const byTree = [[], ...TREE_VARIANTS.map(() => [])];      // fruit trees, then the lindens
    for (const [x, z, s, v] of placement.trees) byTree[v + 1].push([x, z, s]);
    const treeMatrix = ([x, z, s]) => matrix(x, ground(x, z), z, rng(Math.round(x * 31 + z * 17))() * Math.PI * 2, s, s, s);
    addTrees('tree', byTree[0].map(treeMatrix));
    TREE_VARIANTS.forEach((name, v) => {
      const spots = byTree[v + 1];
      // a multiplier on the modelled greens (light and dark stay apart), fixed by position
      const greens = spots.map(([x, z]) => {
        const r = rng(Math.round(x * 13 + z * 29) + 3);
        const k = 0.85 + 0.25 * r();
        return new THREE.Color(k * (0.95 + 0.12 * r()), k, k * (0.9 + 0.12 * r()));
      });
      addTrees(name, spots.map(treeMatrix), (matName, i) => (FOLIAGE.has(matName) ? greens[i] : null), greens);
    });

    world.counts = { houses: placement.houses.length, trees: placement.trees.length, towers: placement.towers.length };
  }

  // ---------------------------------------------------------------- smoke, wind
  const fluesCache = new Map();
  /** Markers centre the flues, but their height varies relative to the cap. */
  function flues(name) {
    if (!fluesCache.has(name)) {
      const root = assets[name];
      root.updateMatrixWorld(true);
      const list = [];
      let cap = -Infinity;
      root.traverse((o) => {
        if (o.name.startsWith('smoke')) list.push(o.getWorldPosition(new THREE.Vector3()));
        if (o.isMesh && o.material.name === 'trim')
          cap = Math.max(cap, new THREE.Box3().setFromObject(o).max.y);
      });
      // The cottage has a solid lid. Its added rim extends 10 cm above it.
      if (Number.isFinite(cap)) for (const f of list)
        f.y = cap + (name === 'house_c' ? 0.1 : 0) - 0.06;
      fluesCache.set(name, list);
    }
    return fluesCache.get(name);
  }

  /** Chimneys that smoke now and then, picked by position (so they stay put when others change). */
  function smokeEmitters(byVariant, records) {
    const out = [];
    const p = new THREE.Vector3();
    byVariant.forEach((matrices, v) => {
      const local = flues(HOUSE_VARIANTS[v]);
      matrices.forEach((m, i) => {
        const house = records[v][i].seed;
        for (const f of local) {
          p.copy(f).applyMatrix4(m);
          const r = rng(Math.round(p.x * 13 + p.z * 7) + 5);
          if (r() > SMOKERS) continue;
          out.push({ pos: [p.x, p.y, p.z], seed: [r(), r(), r()], house, fireSeed: r() });
        }
      });
    });
    return out;
  }

  // ---------------------------------------------------------------- window lights
  // The window glass of each house variant gets a per-instance brightness
  // (attribute aLight) that the material adds as a warm emissive glow.
  let windowSets = [];
  let nightGlow = null, households = [];
  const daylight = { value: 1 };
  let lastHour = null;
  let smokeSources = [];
  /** Fixed per house (by position): who lights up when; see windowLight(). */
  function windowSeed(rec) {
    const r = rng(Math.round(rec.x * 13 + rec.z * 7) + 11);
    return [r(), r(), r()];
  }

  function lightWindows(mesh) {
    const geo = mesh.geometry.clone();                            // the cached one is shared
    const level = new THREE.InstancedBufferAttribute(new Float32Array(mesh.count), 1);
    level.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aLight', level);
    mesh.geometry = geo;
    mesh.userData.dispose = () => geo.dispose();
    glowing(mesh.material, !!geo.attributes.opening);
    windowSets.push({ level, records: mesh.userData.houses });
  }

  function glowing(material, front) {
    if (material.userData.glow) return;
    material.userData.glow = true;
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uDaylight = daylight;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
          attribute float aLight;
          ${front ? 'attribute vec3 opening; attribute vec2 openingSize;' : ''}
          varying vec2 vRecess;
          varying vec4 vRoom;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vec3 room = ${front ? 'opening' : 'vec3(uv, 0.0)'};
          // Project the eye ray onto a pane 16 cm behind the wall. The
          // instance axes include both house scale and the panel dimensions.
          mat4 frame = modelViewMatrix * instanceMatrix;
          vec3 right = ${front ? '-frame[2].xyz * openingSize.x' : 'frame[0].xyz'};
          vec3 up = frame[1].xyz ${front ? '* openingSize.y' : ''};
          vec3 toPane = (frame * vec4(position, 1.0)).xyz;
          vRecess = vec2(0.);
          if (dot(right,right) > 0.001 && length(toPane) < 70.0) {
            float facing = max(0.01, -dot(toPane, normalize(cross(right, up))));
            float depth = 0.16 * (1.0 - smoothstep(40.0, 70.0, length(toPane)));
            vRecess = depth / facing * vec2(dot(toPane,right) / dot(right,right),
                                            dot(toPane,up) / dot(up,up));
          }
          float seed = dot(instanceMatrix[3].xyz, vec3(0.137, 0.319, 0.257)) + room.z * 0.618;
          vRoom = vec4(room.xy, fract(seed), aLight);`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uDaylight;\nvarying vec4 vRoom;\nvarying vec2 vRecess;')
        .replace('#include <map_fragment>', `
          vec2 pane = vRoom.xy + vRecess;
          vec2 border = min(pane, 1.0 - pane);
          float inside = min(border.x, border.y);
          vec4 glazing = texture2D(map, vMapUv + vRecess);
          // Shadow the inner jambs and head. Keep the sill lighter.
          if (inside < 0.0) {
            vec3 reveal = border.x < border.y ? vec3(.19,.084,.043)
              : (pane.y > 1.0 ? vec3(.085,.045,.025) : vec3(.38,.30,.21));
            float t = clamp(-inside / max(.001, max(abs(vRecess.x), abs(vRecess.y))), 0., 1.);
            glazing.rgb = reveal * mix(.4, 1., t);
          }
          diffuseColor *= glazing;`)
        // The glass fakes its sky reflection below; skip the environment map.
        .replace('#include <lights_fragment_maps>', '')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          // Cool glass only. Keep the dark lead and warm painted frames opaque.
          float glass = smoothstep(0.012, 0.038, diffuseColor.g)
                      * smoothstep(0.0, 0.009, diffuseColor.b - diffuseColor.r);
          vec3 eye = normalize(vViewPosition);
          vec3 ray = inverseTransformDirection(reflect(-eye, normal), viewMatrix);
          float grazing = pow(1.0 - clamp(dot(eye, normal), 0.0, 1.0), 4.0);
          float sky = smoothstep(-0.25, 0.32, ray.y + diffuseColor.g - 0.07);
          vec3 reflection = mix(vec3(0.08,0.07,0.05), vec3(0.53,0.72,0.87), sky);
          totalEmissiveRadiance += glass * reflection * (0.055 + grazing * 0.38) * uDaylight;

          // A weak lamp behind the glass, with some rooms left dark.
          float id = vRoom.z;
          // A few drawn linen curtains behind the lower panes.
          float edge = border.x;
          float linen = step(0.65, fract(id * 6.1)) * (1.0 - smoothstep(0.1, 0.22, edge))
                      * (1.0 - smoothstep(0.5, 0.61, pane.y));
          totalEmissiveRadiance += glass * linen * vec3(0.17,0.14,0.11) * uDaylight;
          vec2 lamp = vec2(0.18 + 0.64 * fract(id * 17.3), 0.16 + 0.33 * fract(id * 9.7));
          vec2 delta = (pane - lamp) * vec2(1.0, 1.27);
          float falloff = 0.055 + exp(-7.5 * dot(delta, delta));
          float level = smoothstep(0.22, 0.93, id) * vRoom.w * (1.0 - 0.65 * linen);
          totalEmissiveRadiance += glass * vec3(0.38, 0.137, 0.037) * level * falloff;`);
    };
    material.customProgramCacheKey = () => front ? 'window-front' : 'window-cross';
  }

  function setWindowLights(hour) {
    for (const { level, records } of windowSets) {
      for (let i = 0; i < records.length; i++) level.array[i] = windowLight(hour, records[i].seed);
      level.needsUpdate = true;
    }
    nightGlow?.setLevels(households.map(rec => windowLight(hour, rec.seed)));
  }

  let clock = 0;
  const smokeTint = new THREE.Color();
  /**
   * Per frame: smoke, sails, post mills turning (slowly) into the wind, and,
   * given the time of day, window lights and the smoke's colour.
   * sky: { hour, light } (light 0 at night .. 1 by day)
   */
  world.update = (dt, sky = null) => {
    clock += dt;
    const { from, speed } = normWind(world.model?.wind);
    if (sky) {
      daylight.value = sky.light;
      nightGlow?.setNight(1 - THREE.MathUtils.smoothstep(sky.light, 0.25, 0.75));
      towerClocks.update(sky.hour);
      smokeTint.lerpColors(SMOKE_NIGHT, SMOKE_DAY, sky.light);
      if (lastHour === null || Math.abs(sky.hour - lastHour) > 0.004) {   // about every 15 game seconds
        setWindowLights(sky.hour);
        world.smoke?.userData.setFire(smokeSources.map((e) => hearth(sky.hour, e.fireSeed, windowLight(sky.hour, e.house))));
        lastHour = sky.hour;
      }
    }
    const opacity = sky ? THREE.MathUtils.lerp(SMOKE_OPACITY.night, SMOKE_OPACITY.day, sky.light) : 1;
    world.smoke?.userData.update(clock, windVector(from), speed, sky && smokeTint, opacity);
    const target = -(faceWindRot(from) * Math.PI) / 180;
    for (const mill of world.windmills) {
      const diff = Math.atan2(Math.sin(target - mill.rotation.y), Math.cos(target - mill.rotation.y));
      mill.rotation.y += Math.sign(diff) * Math.min(Math.abs(diff), MILL_TURN * dt);
    }
    for (const sails of world.mills) sails.rotation.x += dt * speed * SAIL_SPIN;
  };

  // ---------------------------------------------------------------- rebuild
  const ALL = ['canals', 'rivers', 'walls', 'roads', 'rows', 'houses', 'bridges', 'landmarks', 'gardens', 'trees'];
  /** Rebuild what depends on the changed kinds (default: everything). */
  world.rebuild = (kinds = ALL) => {
    const k = new Set(kinds);
    const t0 = performance.now();
    if (k.has('canals') || k.has('rivers')) buildLand();
    if (k.has('roads') || k.has('rows') || k.has('canals') || k.has('rivers')) buildRoads();
    if (k.has('bridges')) buildBridges();
    if (k.has('landmarks') || k.has('walls')) buildLandmarks();
    if (k.has('gardens') || k.has('canals') || k.has('rivers')) buildGardens();   // water cuts gardens
    if (k.size === 1 && k.has('trees') && world.placement) {
      Object.assign(world.placement, placeTrees(world.model, layout, world.placement));
      buildTrees(world.placement);
    } else buildPlaced();
    world.lastBuildMs = Math.round(performance.now() - t0);
    for (const fn of listeners) fn(k);
  };

  buildGround();

  world.setModel = (model) => {
    world.model = model;
    world.rebuild();
  };

  return world;
}
