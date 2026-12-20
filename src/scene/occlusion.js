// Ambient occlusion baked in Blender (blender/update_assets.py): one texture
// per model on its own UV set, exported as the glTF occlusion map. Three's
// aoMap darkens only sky light and ambient, never the sun.
//
// The models have no other UVs, so the AO set arrives as `uv`. The viewer
// projects bricks, tiles and window panes into `uv` itself, so move the AO
// coordinates to `uv1` before any of that happens.

// Deep concave corners bake almost black; keep a little sky light in them.
const STRENGTH = 0.75;

/** Point each baked occlusion map at uv1 instead of uv, at STRENGTH. */
export function useBakedOcclusion(root) {
  root.traverse((o) => {
    if (!o.isMesh || !o.material.aoMap) return;
    const g = o.geometry;
    if (g.attributes.uv && !g.attributes.uv1) {
      g.setAttribute('uv1', g.attributes.uv);
      g.deleteAttribute('uv');
    }
    o.material.aoMap.channel = 1;
    o.material.aoMapIntensity = STRENGTH;
  });
  return root;
}
