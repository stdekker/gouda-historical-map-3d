// Global wind: scene.json `wind: { from, speed }`.
//
// `from` is the compass direction the wind blows from, in degrees, with north
// taken as up on the map (-z) and east as +x. `speed` is in m/s. The wind
// carries the chimney smoke, turns the post mills into the wind and sets how
// fast their sails go.

export const WIND_DEFAULT = { from: 225, speed: 5 };   // a fresh south-westerly, the prevailing wind
export const WIND_MAX = 15;

const POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const BEAUFORT = [0.3, 1.6, 3.4, 5.5, 8, 10.8, 13.9, 17.2, 20.8, 24.5, 28.5, 32.7];

/** Normalised wind settings (missing or bad values fall back to the default). */
export function normWind(w = {}) {
  const from = Number.isFinite(w.from) ? ((Math.round(w.from) % 360) + 360) % 360 : WIND_DEFAULT.from;
  const speed = Number.isFinite(w.speed) ? Math.min(WIND_MAX, Math.max(0, w.speed)) : WIND_DEFAULT.speed;
  return { from, speed };
}

/** Unit vector [x, z] the wind blows towards. */
export function windVector(from) {
  const a = (from * Math.PI) / 180;
  return [-Math.sin(a), Math.cos(a)];
}

/**
 * Landmark rotation (degrees, as `rot` in scene.json) that turns an asset's
 * +X side (the sails of a mill) to face into the wind.
 */
export function faceWindRot(from) {
  return from - 90;
}

/** Eight-point compass name of a direction, e.g. 225 -> "SW". */
export function compass(from) {
  return POINTS[Math.round((((from % 360) + 360) % 360) / 45) % 8];
}

/** Beaufort force of a speed in m/s. */
export function beaufort(speed) {
  const b = BEAUFORT.findIndex((limit) => speed < limit);
  return b < 0 ? 12 : b;
}
