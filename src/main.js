import * as THREE from 'three';
import { MapControls } from 'three/addons/controls/MapControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { createDebug } from './debug.js';
import { createWorld, HOUSE_VARIANTS } from './scene/build.js';
import { migrate, seedFromLayout } from './scene/model.js';

const ASSETS = 'public/assets/';
const LANDMARK_ASSETS = ['church', 'townhall', 'gate', 'tower', 'windmill', 'ship', 'boat'];

const canvas = document.getElementById('scene');
const statusEl = document.querySelector('.status');

// ------------------------------------------------------------------ setup
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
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

scene.add(new THREE.HemisphereLight('#e8eef2', '#8a7a5a', 1.3));
const sun = new THREE.DirectionalLight('#fff1d6', 2.4);
sun.position.set(-700, 900, 500);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
Object.assign(sun.shadow.camera, { left: -1300, right: 1300, top: 1300, bottom: -1300, near: 100, far: 3000 });
sun.shadow.bias = -0.0004;
scene.add(sun);

const layers = {
  map: new THREE.Group(),
  water: new THREE.Group(),
  houses: new THREE.Group(),
  landmarks: new THREE.Group(),
  walls: new THREE.Group(),
  roads: new THREE.Group(),
  bridges: new THREE.Group(),
  trees: new THREE.Group(),
  labels: new THREE.Group(),
  terrain: new THREE.Group(),     // land, quays, surroundings, canal bed (+ water)
};
Object.values(layers).forEach((g) => scene.add(g));
layers.terrain.add(layers.water); // hiding the terrain hides the water too

// ------------------------------------------------------------------ loading
const gltfLoader = new GLTFLoader();
const loadGLB = (name) => gltfLoader.loadAsync(`${ASSETS}${name}.glb`).then((g) => [name, g.scene]);

async function loadSceneFile() {
  const res = await fetch('public/data/scene.json', { cache: 'no-store' });
  if (!res.ok) return null;
  return res.json();
}

async function load() {
  const [layout, mapTex, assetList, sceneFile] = await Promise.all([
    fetch('public/data/layout.json', { cache: 'no-store' }).then((r) => r.json()),
    new THREE.TextureLoader().loadAsync('public/textures/map.jpg'),
    Promise.all([...HOUSE_VARIANTS, ...LANDMARK_ASSETS, 'tree', 'wall_segment', 'bridge'].map(loadGLB)),
    loadSceneFile().catch(() => null),
  ]);
  const assets = Object.fromEntries(assetList);
  const world = createWorld({ layers, assets, layout, mapTex, renderer });
  world.assets = assets;
  world.layout = layout;
  world.source = sceneFile ? 'scene.json' : 'map analysis (no scene.json yet)';
  world.on(() => {
    const c = world.counts;
    statusEl.textContent = `${c.houses} houses · ${world.model.landmarks.length} landmarks · ${c.trees} trees`;
  });
  world.on((kinds) => { if (kinds.has('landmarks')) refreshPlaces(world); });
  world.setModel(sceneFile ? migrate(sceneFile) : seedFromLayout(layout));
  return world;
}

// ------------------------------------------------------------------ places
function refreshPlaces(world) {
  const places = document.querySelector('.places');
  places.replaceChildren();
  const overview = document.createElement('button');
  overview.textContent = 'Overview';
  overview.addEventListener('click', () => flyTo(0, 50, 1350, true));
  places.append(overview);
  const seen = new Set();
  for (const lm of world.model.landmarks) {
    if (seen.has(lm.name) || lm.asset === 'tower' || lm.asset === 'boat') continue;
    seen.add(lm.name);
    const btn = document.createElement('button');
    btn.textContent = lm.name;
    btn.addEventListener('click', () => flyTo(lm.pos[0], lm.pos[1], lm.asset === 'church' ? 260 : 160));
    places.append(btn);
  }
}

// ------------------------------------------------------------------ camera moves
let flight = null;
function flyTo(x, z, dist, overview = false) {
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
  const at = hashName.match(/^@(-?[\d.]+),(-?[\d.]+)(?:,([\d.]+))?$/);
  const lm = world.model.landmarks.find((l) => l.name === hashName);
  const start = at
    ? { pos: [Number(at[1]), Number(at[2])], dist: Number(at[3] || 160) }
    : lm && { pos: lm.pos, dist: lm.asset === 'church' ? 260 : 160 };
  if (!start) return;
  flyTo(start.pos[0], start.pos[1], start.dist);
  camera.position.copy(flight.toPos);
  controls.target.copy(flight.toTarget);
  flight = null;
}

// ------------------------------------------------------------------ UI
document.querySelectorAll('[data-layer]').forEach((input) => {
  input.addEventListener('change', () => {
    const layer = layers[input.dataset.layer];
    if (layer.userData.toggle) layer.userData.toggle(input.checked);
    else layer.visible = input.checked;
    if (input.dataset.layer === 'labels') labelRenderer.domElement.style.display = input.checked ? '' : 'none';
  });
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  labelRenderer.setSize(window.innerWidth, window.innerHeight);
});

// ------------------------------------------------------------------ loop
const clock = new THREE.Clock();
const app = { THREE, scene, camera, renderer, controls, layers, labelRenderer, CSS2DObject, flyTo };
window.gouda = app;     // handy from the browser console (and for automated checks)

load().then((world) => {
  app.world = world;
  applyDeepLink(world);
  const debug = createDebug({ ...app, world });
  const editButton = document.querySelector('[data-edit]');
  let editor = null;
  async function startEditor() {
    if (!editor) {
      const { createEditor } = await import('./editor/editor.js');
      editor = createEditor({ ...app, world, debug });
      app.editor = editor;
    }
    editor.setActive(true);
  }
  editButton.addEventListener('click', () => (editor?.active ? editor.setActive(false) : startEditor()));
  if (new URLSearchParams(location.search).has('edit')) startEditor();

  renderer.setAnimationLoop(() => {
    const dt = clock.getDelta();
    debug.update(dt);
    editor?.update(dt);
    for (const s of world.mills) s.rotation.x += dt * 0.8;
    if (flight) {
      flight.t = Math.min(1, flight.t + dt / 1.6);
      const k = flight.t * flight.t * (3 - 2 * flight.t);
      camera.position.lerpVectors(flight.fromPos, flight.toPos, k);
      controls.target.lerpVectors(flight.fromTarget, flight.toTarget, k);
      if (flight.t >= 1) flight = null;
    }
    controls.update();
    renderer.render(scene, camera);
    labelRenderer.render(scene, camera);
  });
}).catch((err) => {
  statusEl.textContent = `Failed to load: ${err.message}`;
  console.error(err);
});
