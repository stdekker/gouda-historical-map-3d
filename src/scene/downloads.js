// The city's files, requested as soon as the page starts. index.html imports
// this module before main.js, and it imports nothing itself, so it runs while
// three.js and the scene code are still downloading. main.js collects the
// results with take(); a file not requested here is fetched then.

export const ASSETS = 'public/assets/';
// Every model main.js loads at startup. A missing name only loads later.
const MODELS = ['house_a', 'house_b', 'house_c', 'church', 'townhall', 'gasthuis', 'gate', 'tower',
  'windmill', 'ship', 'boat', 'sluis', 'gate_kleiweg', 'gate_tiendeweg', 'gate_potters', 'gate_dijk',
  'gate_veerstal', 'gate_tolhuis', 'ijsseltoren',
  'tree', 'linde_a', 'linde_b', 'linde_c', 'wall_segment', 'bridge'];
// publish.py fills in a stamp per model ('?v=' and a content hash), so a changed
// model gets a new URL and browsers can keep the others cached.
const VERSIONS = {};
const modelURL = (name) => `${ASSETS}${name}.glb${VERSIONS[name] || ''}`;

/**
 * The response, or null when the server has no such file. Network errors reject.
 * Low priority lets the viewer's code, needed first, download ahead of these.
 * The scene data is always fetched fresh; the map and models may come from the cache.
 */
const request = (url, cache = 'default') => fetch(url, { cache, priority: 'low' })
  .then((res) => (res.ok ? res : null));

const early = new Map([
  // publish.py versions the map and scene URLs: keep them as plain strings.
  ['layout', request('public/data/layout.json', 'no-store')],
  ['map', request('public/textures/map.jpg')],
  ['scene', request('public/data/scene.json', 'no-store')],
  ['terrain', request('public/data/terrain.json', 'no-store')],
  ...MODELS.map((name) => [name, request(modelURL(name))]),
]);
// Errors surface when main.js takes the file, not as unhandled rejections now.
for (const pending of early.values()) pending.catch(() => {});

/** The response for a file above (once), or for a model not listed, fetched now. */
export function take(name) {
  const pending = early.get(name);
  early.delete(name);
  return pending || request(modelURL(name));
}
