// Ground height of the city (pure, no three.js).
//
// public/data/terrain.json (blender/terrain.py) is a grid of heights in cm NAP
// over the map frame, read from the 2006 elevation map. The model shows
// `base` m NAP at the quay height H; `relief` exaggerates (0 = flat).

/** Terrain sampler; without data the ground is flat at H. */
export function createTerrain(data, H, relief = 1) {
  if (!data) return { H, relief: 0, data, y: () => H, nap: () => null };
  const { x0, z0, cell, nx, nz, base, heights } = data;
  const nap = (x, z) => {
    const fx = Math.min(Math.max((x - x0) / cell, 0), nx - 1.000001);
    const fz = Math.min(Math.max((z - z0) / cell, 0), nz - 1.000001);
    const i = Math.floor(fx);
    const j = Math.floor(fz);
    const tx = fx - i;
    const tz = fz - j;
    const k = j * nx + i;
    const h = heights[k] * (1 - tx) * (1 - tz) + heights[k + 1] * tx * (1 - tz)
      + heights[k + nx] * (1 - tx) * tz + heights[k + nx + 1] * tx * tz;
    return h / 100;
  };
  const y = relief ? (x, z) => H + (nap(x, z) - base) * relief : () => H;
  return { H, relief, data, nap, y };
}

/** Lowest ground under a set of [x, z] points. */
export function lowest(terrain, points) {
  let m = Infinity;
  for (const [x, z] of points) m = Math.min(m, terrain.y(x, z));
  return m;
}

/** Corners and centre of an oriented rectangle (half sizes hx along rot, hz across). */
export function rectPoints(x, z, rot, hx, hz) {
  const ux = Math.cos(rot);
  const uz = Math.sin(rot);
  return [[x, z], ...[[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([a, b]) =>
    [x + a * hx * ux - b * hz * uz, z + a * hx * uz + b * hz * ux])];
}
