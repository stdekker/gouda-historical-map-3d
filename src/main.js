import * as THREE from 'three';
import { MapControls } from 'three/addons/controls/MapControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { createDebug } from './debug.js'; // dev-only
import { createWorld, HOUSE_VARIANTS } from './scene/build.js';
import { FOOTED, migrate, seedFromLayout, TREE_VARIANTS } from './scene/model.js';
import { normWind, compass, beaufort } from './scene/wind.js';
import { createDayNight } from './scene/daynight.js';
import { skyQuality } from './scene/graphics.js';
import { createBirds } from './scene/birds.js';
import { bindRealism } from './scene/realism.js';
import { DAY_SECONDS, clockText } from './scene/sun.js';
import { ASSETS, take } from './scene/downloads.js';
import { useBakedOcclusion } from './scene/occlusion.js';

const LANDMARK_ASSETS = ['church', 'townhall', 'gasthuis', 'gate', 'tower', 'windmill', 'ship', 'boat', 'sluis',
  'gate_kleiweg', 'gate_tiendeweg', 'gate_potters', 'gate_dijk',
  'gate_veerstal', 'gate_tolhuis', 'ijsseltoren'];

// ------------------------------------------------------------------ downloads
// index.html started the downloads (scene/downloads.js) while this code was
// loading. Decode them as they arrive, before and during the WebGL setup below.
const gltfLoader = new GLTFLoader();
const loadGLB = (name) => take(name)
  .then((res) => res.arrayBuffer())
  .then((data) => gltfLoader.parseAsync(data, ASSETS))
  .then((g) => [name, useBakedOcclusion(g.scene)]);

/** The historic map, decoded off the main thread before its upload. */
async function loadMap() {
  const res = await take('map');
  if (!res) throw new Error('Missing public/textures/map.jpg');
  const image = new Image();
  image.src = URL.createObjectURL(await res.blob());
  try {
    await image.decode();
  } finally {
    URL.revokeObjectURL(image.src);
  }
  const texture = new THREE.Texture(image);
  texture.needsUpdate = true;
  return texture;
}

/** Ground heights (blender/terrain.py); without them the land is flat. */
async function loadTerrain() {
  const res = await take('terrain');
  return res ? res.json() : null;
}

let sceneSource = 'scene.json';
async function loadSceneFile() {
  const res = await take('scene');
  if (!res) return null;
  if (res.url.endsWith('/scene.local.json')) sceneSource = 'scene.local.json'; // dev-only
  return res.json();
}

const MODELS = [...HOUSE_VARIANTS, ...LANDMARK_ASSETS, 'tree', ...TREE_VARIANTS, 'wall_segment', 'bridge'];
const downloads = [
  take('layout').then((res) => res.json()),
  loadMap(),
  loadSceneFile().catch(() => null),
  loadTerrain().catch(() => null),
  ...MODELS.map(loadGLB),
];

const canvas = document.getElementById('scene');
const statusEl = document.querySelector('.status');

// ------------------------------------------------------------------ setup
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
const gl = renderer.getContext();
const info = gl.getExtension('WEBGL_debug_renderer_info');
const quality = skyQuality(info && gl.getParameter(info.UNMASKED_RENDERER_WEBGL));
renderer.setPixelRatio(Math.min(window.devicePixelRatio, quality.pixelRatio));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.NeutralToneMapping;

const labelRenderer = new CSS2DRenderer();
labelRenderer.setSize(window.innerWidth, window.innerHeight);
Object.assign(labelRenderer.domElement.style, { position: 'fixed', top: '0', left: '0', pointerEvents: 'none' });
document.body.appendChild(labelRenderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color('#cfd9de');
scene.fog = new THREE.Fog('#cfd9de', 1800, 4200);

const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 1, 10000);
camera.position.set(-150, 750, 1150);

const controls = new MapControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.maxPolarAngle = Math.PI * 0.47;
controls.minDistance = 30;
controls.maxDistance = 3500;
controls.target.set(0, 0, 50);

const hemi = new THREE.HemisphereLight('#e8eef2', '#8a7a5a', 1.3);
scene.add(hemi);
const sun = new THREE.DirectionalLight('#fff1d6', 2.4);
sun.position.set(-700, 900, 500);
sun.castShadow = true;
sun.shadow.mapSize.setScalar(quality.shadowSize);
Object.assign(sun.shadow.camera, { near: 100, far: 3000 });
// Phones redraw the shadow map every other frame. The map and its matrix stay
// a matched pair, so shadows stay put; only moving shadows update at half rate.
renderer.shadowMap.autoUpdate = quality.shadowEvery === 1;
let shadowFrame = 0;
scene.add(sun, sun.target);

const layers = {
  map: new THREE.Group(),
  water: new THREE.Group(),
  houses: new THREE.Group(),
  landmarks: new THREE.Group(),
  walls: new THREE.Group(),
  roads: new THREE.Group(),
  bridges: new THREE.Group(),
  trees: new THREE.Group(),
  birds: new THREE.Group(),
  gardens: new THREE.Group(),
  labels: new THREE.Group(),
  terrain: new THREE.Group(),     // land, quays, surroundings, canal bed
};
Object.values(layers).forEach((g) => scene.add(g));

async function load() {
  const bar = document.querySelector('#loading progress');
  const message = document.querySelector('#loading p');
  bar.max = downloads.length + 1; // Reserve the final step for the first rendered frame.
  bar.value = 0;
  message.textContent = 'Loading city…';
  const [layout, mapTex, sceneFile, terrainData, ...assetList] = await Promise.all(
    downloads.map(async file => {
      const result = await file;
      bar.value++;
      return result;
    })
  );
  message.textContent = 'Building the city…';
  // Give the browser a paint before the synchronous geometry work.
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const assets = Object.fromEntries(assetList);
  const world = createWorld({ layers, assets, layout, mapTex, renderer, terrainData });
  const transparency = document.querySelector('[data-map-transparency]');
  const updateMap = () => {
    document.querySelector('[data-map-value]').value = `${transparency.value}%`;
    world.setMapOpacity(1 - transparency.valueAsNumber / 100);
  };
  transparency.addEventListener('input', updateMap);
  updateMap();
  world.assets = assets;
  world.layout = layout;
  world.source = sceneFile ? sceneSource : 'map analysis (no scene.json yet)';
  world.on(() => {
    const c = world.counts;
    statusEl.textContent = `${c.houses} houses · ${world.model.landmarks.length} landmarks · ${c.trees} trees`;
  });
  world.on((kinds) => { if (kinds.has('landmarks')) refreshPlaces(world); });
  world.on(() => showWind(world));
  bindWind(world);
  world.setModel(sceneFile ? migrate(sceneFile, layout) : seedFromLayout(layout));
  return world;
}

// ------------------------------------------------------------------ time of day
// A full day takes DAY_SECONDS (10 minutes). ?time=21.5 starts at 21:30.
let dayNight;
const timeInput = document.querySelector('[data-time]');
const timeOut = document.querySelector('[data-time-value]');
const timePlay = document.querySelector('[data-time-play]');
const startHour = Number(new URLSearchParams(location.search).get('time') || 10);
const time = { hour: Number.isFinite(startHour) && startHour >= 0 ? startHour % 24 : 10, running: true, scrubbing: false };

function showTime() {
  timeOut.textContent = clockText(time.hour);
  if (!time.scrubbing) timeInput.value = time.hour;
  timePlay.textContent = time.running ? '❚❚' : '▶';
  timePlay.title = time.running ? 'Pause the clock' : 'Run the clock';
}
timeInput.addEventListener('pointerdown', () => { time.scrubbing = true; });
window.addEventListener('pointerup', () => { time.scrubbing = false; });
timeInput.addEventListener('input', () => { time.hour = Number(timeInput.value); showTime(); });
timePlay.addEventListener('click', () => { time.running = !time.running; showTime(); });
showTime();

/** Advance the clock by dt seconds and light the scene for it. */
function tickTime(dt) {
  if (time.running && !time.scrubbing) time.hour = (time.hour + (dt * 24) / DAY_SECONDS) % 24;
  const sky = dayNight(time.hour, camera, controls.target, dt);
  showTime();
  return { hour: time.hour, light: sky.light };
}

// ------------------------------------------------------------------ wind
const windFrom = document.querySelector('[data-wind-from]');
const windSpeed = document.querySelector('[data-wind-speed]');
const windFromOut = document.querySelector('[data-wind-from-value]');
const windSpeedOut = document.querySelector('[data-wind-speed-value]');
const windArrow = document.querySelector('.wind-arrow');
const windBft = document.querySelector('[data-wind-bft]');

function showWind(world) {
  const { from, speed } = normWind(world.model?.wind);
  windFrom.value = from;
  windSpeed.value = speed;
  windFromOut.textContent = `${compass(from)} ${from}°`;
  windSpeedOut.textContent = `${speed} m/s`;
  windBft.textContent = `Bft ${beaufort(speed)}`;
  windArrow.style.transform = `rotate(${from + 180}deg)`;   // points where the wind goes
}

/** Wind changes take effect immediately in the current scene. */
function bindWind(world) {
  const set = () => {
    world.model.wind = normWind({ from: Number(windFrom.value), speed: Number(windSpeed.value) });
    showWind(world);
    app.editor?.markDirty(); // dev-only
  };
  windFrom.addEventListener('input', set);
  windSpeed.addEventListener('input', set);
}

// ------------------------------------------------------------------ places
/** How far the camera stands off a landmark (m). */
const viewDistance = (lm) => ({ church: 260, sluis: 65 }[lm.asset] ?? (FOOTED.has(lm.asset) ? 85 : 160));

function refreshPlaces(world) {
  const places = document.querySelector('.places');
  places.replaceChildren();
  const overview = document.createElement('button');
  overview.textContent = 'Overview';
  overview.addEventListener('click', () => flyTo(0, 50, 1350, true));
  places.append(overview);
  const seen = new Set();
  for (const lm of world.model.landmarks) {
    if (!lm.name?.trim() || seen.has(lm.name) || lm.asset === 'tower' || lm.asset === 'boat') continue;
    seen.add(lm.name);
    const btn = document.createElement('button');
    btn.textContent = lm.name;
    btn.addEventListener('click', () => flyTo(lm.pos[0], lm.pos[1], viewDistance(lm)));
    places.append(btn);
  }
}

// ------------------------------------------------------------------ camera moves
let flight = null;
const movement = new Set();
const pan = new THREE.Vector3();
let movedAt = 0;
function moveCamera() {
  const now = performance.now();
  const dt = Math.min((now - movedAt) / 1000, 0.1);
  movedAt = now;
  if (!movement.size) return;
  const forward = movement.has('w') - movement.has('s');
  const right = movement.has('d') - movement.has('a');
  const yaw = controls.getAzimuthalAngle();
  const speed = controls.getDistance() * 0.38;
  pan.set(right * Math.cos(yaw) - forward * Math.sin(yaw), 0,
    -forward * Math.cos(yaw) - right * Math.sin(yaw)).setLength(speed * dt);
  camera.position.add(pan);
  controls.target.add(pan);
}
window.addEventListener('keydown', e => {
  const key = e.key.toLowerCase();
  if (!['w', 'a', 's', 'd'].includes(key) || e.repeat || e.defaultPrevented ||
      e.ctrlKey || e.metaKey || e.altKey || !controls.enabled ||
      e.target.isContentEditable || e.target.closest?.('input, textarea, select')) return;
  if (app.editor?.active) return; // dev-only
  flight = null;
  moveCamera();
  movement.add(key);
});
window.addEventListener('keyup', e => {
  const key = e.key.toLowerCase();
  if (!movement.has(key)) return;
  moveCamera();
  movement.delete(key);
});
window.addEventListener('blur', () => movement.clear());
document.addEventListener('focusin', () => movement.clear());

function flyTo(x, z, dist, overview = false) {
  movement.clear();
  const target = new THREE.Vector3(x, 2, z);
  const offset = overview ? new THREE.Vector3(-150, 750, 1100) : new THREE.Vector3(-0.35, 0.75, 0.75).multiplyScalar(dist);
  flight = {
    t: 0,
    fromPos: camera.position.clone(),
    fromTarget: controls.target.clone(),
    toPos: target.clone().add(offset),
    toTarget: target,
  };
}

/** Deep link: index.html#Stadhuis starts at that landmark; #@x,z[,distance] at a world position. */
function applyDeepLink(world) {
  const hashName = decodeURIComponent(location.hash.slice(1));
  if (!hashName) {
    const hall = world.model.landmarks.find(l => l.asset === 'townhall');
    if (hall) {
      const [x, z] = hall.pos;
      if (camera.aspect < 1 && window.innerWidth <= 600) {
        // Stack the landmarks above the bottom panel on phones.
        controls.target.set(x + 90, 2, z + 134);
        camera.position.set(x + 245, 247, z + 350);
      } else {
        // Face the Stadhuis from the southwest, with the Sint-Jan on the right.
        controls.target.set(x + 17, 2, z + 26);
        const zoomOut = Math.max(1, 1.6 / camera.aspect);
        camera.position.copy(controls.target).addScaledVector(new THREE.Vector3(-142, 122, 210), zoomOut);
      }
    }
    return;
  }
  const at = hashName.match(/^@(-?[\d.]+),(-?[\d.]+)(?:,([\d.]+))?$/);
  const lm = world.model.landmarks.find((l) => l.name === hashName);
  const start = at
    ? { pos: [Number(at[1]), Number(at[2])], dist: Number(at[3] || 160) }
    : lm && { pos: lm.pos, dist: viewDistance(lm) };
  if (!start) return;
  flyTo(start.pos[0], start.pos[1], start.dist);
  camera.position.copy(flight.toPos);
  controls.target.copy(flight.toTarget);
  flight = null;
}

// ------------------------------------------------------------------ UI
/** Show or hide a layer as its checkbox says. */
function applyLayer(input) {
  const layer = layers[input.dataset.layer];
  if (input.dataset.layer === 'map') document.querySelector('[data-map-transparency]').disabled = !input.checked;
  if (layer.userData.toggle) layer.userData.toggle(input.checked);
  else layer.visible = input.checked;
  if (input.dataset.layer === 'labels') labelRenderer.domElement.style.display = input.checked ? '' : 'none';
}
document.querySelectorAll('[data-layer]').forEach((input) => {
  input.addEventListener('change', () => applyLayer(input));
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  labelRenderer.setSize(window.innerWidth, window.innerHeight);
});

// ------------------------------------------------------------------ loop
const clock = new THREE.Clock();
// dev-start
const app = { THREE, scene, camera, renderer, controls, layers, labelRenderer, CSS2DObject, flyTo };
window.gouda = app;     // handy from the browser console (and for automated checks)
// dev-end

await load().then(async (world) => {
  app.world = world; // dev-only
  const updateRealism = bindRealism(renderer, world);
  dayNight = createDayNight({ scene, sun, hemi, world, quality, renderer });
  tickTime(0);   // lights, fog and sky light in place before the shaders compile
  const updateBirds = createBirds(layers.birds, world);
  // Count the reflection pass and main view together in the debug panel.
  renderer.info.autoReset = false;
  document.querySelectorAll('[data-layer]').forEach(applyLayer);   // start as the checkboxes say
  applyDeepLink(world);
  // dev-start
  const debug = createDebug({ ...app, world });
  const editButton = document.querySelector('[data-edit]');
  let editor = null;
  async function startEditor() {
    movement.clear();
    if (!editor) {
      const { createEditor } = await import('./editor/editor.js');
      editor = createEditor({ ...app, world, debug });
      app.editor = editor;
    }
    editor.setActive(true);
  }
  editButton.addEventListener('click', () => (editor?.active ? editor.setActive(false) : startEditor()));
  if (new URLSearchParams(location.search).has('edit')) startEditor();
  // dev-end

  function renderFrame() {
    const dt = clock.getDelta();
    debug.update(dt); // dev-only
    editor?.update(dt); // dev-only
    if (movement.size) moveCamera();
    if (flight) {
      flight.t = Math.min(1, flight.t + dt / 1.6);
      const k = flight.t * flight.t * (3 - 2 * flight.t);
      camera.position.lerpVectors(flight.fromPos, flight.toPos, k);
      controls.target.lerpVectors(flight.fromTarget, flight.toTarget, k);
      if (flight.t >= 1) flight = null;
    }
    controls.update();
    const sky = tickTime(dt);
    world.update(dt, sky);
    updateBirds(dt, sky.hour, camera, controls.target);
    const reflect = layers.water.visible && updateRealism(dt);
    world.updateVisibility(camera, sun, reflect);
    renderer.info.reset();
    if (!renderer.shadowMap.autoUpdate) renderer.shadowMap.needsUpdate = shadowFrame++ % quality.shadowEvery === 0;
    renderer.render(scene, camera);
    labelRenderer.render(scene, camera);
  }
  // Compile every shader before the first frame, the reflection pass's too.
  // Where the browser compiles in parallel this doesn't block the page. It
  // also sets up the lights first: otherwise the first shadow pass builds its
  // depth shaders for an unlit scene and the second frame builds them again.
  document.querySelector('#loading p').textContent = 'Preparing the view…';
  await Promise.all([renderer.compileAsync(scene, camera), updateRealism.compile(scene, camera)]);
  renderFrame();
  const bar = document.querySelector('#loading progress');
  bar.value = bar.max;
  renderer.setAnimationLoop(renderFrame);
});
