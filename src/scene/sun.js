// Time of day: the sun's path over Gouda and when the window lights burn.
//
// Hours are 0..24 local solar time. The sun follows a late-spring day at 52°N
// (rises about 5:10, sets about 18:50). Directions are in world space: map
// north is -z, east +x, up +y.

export const DAY_SECONDS = 600;            // one full day takes 10 minutes
const LAT = (52 * Math.PI) / 180;
const DEC = (10 * Math.PI) / 180;          // solar declination: early May
const D2R = Math.PI / 180;

/** Hour angle (degrees) at which the sun crosses the horizon. */
const H0 = Math.acos(-Math.tan(LAT) * Math.tan(DEC)) / D2R;
export const SUNRISE = 12 - H0 / 15;
export const SUNSET = 12 + H0 / 15;

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Sun elevation (degrees) and unit direction towards it [x, y, z]. */
export function sunAt(hour) {
  const H = (hour - 12) * 15 * D2R;
  const sinEl = Math.sin(LAT) * Math.sin(DEC) + Math.cos(LAT) * Math.cos(DEC) * Math.cos(H);
  const el = Math.asin(sinEl);
  // east, north and up components of the direction to the sun
  const east = -Math.cos(DEC) * Math.sin(H);
  const north = Math.cos(LAT) * Math.sin(DEC) - Math.sin(LAT) * Math.cos(DEC) * Math.cos(H);
  return { elevation: el / D2R, dir: [east, sinEl, -north] };
}

/** 0 at night, 1 in full daylight (civil twilight in between). */
export function daylight(elevation) {
  return smooth(-6, 10, elevation);
}

// A representative full moon rises opposite the setting sun.
export function skyAt(hour) {
  const { dir, elevation } = sunAt(hour);
  return {
    dir, elevation, moon: dir.map(n => -n),
    stars: smooth(4, 14, -elevation),
    rotation: hour * Math.PI / 12,
    twilight: Math.exp(-(((elevation - 1) / 5) ** 2)),
  };
}

/** Night time as a continuous number: evening hours stay, after midnight +24. */
const night = (hour) => (hour < 12 ? hour + 24 : hour);

/** Share of houses that light their windows at all. */
export const LIT_SHARE = 0.6;

/**
 * Brightness 0..1 of one house's window light at `hour`.
 * seed: three numbers 0..1 fixed per house.
 *  - About 60% of houses light up at all. They come on one by one from
 *    about 40 minutes before sunset, as it starts to get dark, until well
 *    after it; each light takes half an hour to brighten fully.
 *  - Lamps differ a little in brightness.
 *  - Most go out around 22:00. A few stay lit past ten and fade out slowly,
 *    each at its own time, all dark before the morning light.
 */
export function windowLight(hour, [a, b, c]) {
  if (a > LIT_SHARE) return 0;                         // nobody home, or no light to spare
  const t = night(hour);
  if (t < 16) return 0;                                // daytime (12..16 h)
  const on = SUNSET - 0.7 + (a / LIT_SHARE) * 1.4;     // staggered from dusk into the evening
  const rise = smooth(on, on + 0.5, t);
  const lamp = 0.65 + 0.35 * ((a * 7.31 + b * 3.17) % 1);
  if (c < 0.05) {                                      // night owls
    const dawn = SUNRISE + 24 - 0.4;
    const off = 22.5 + b * (dawn - 1.5 - 22.5);        // start of a slow 1.5 h fade
    return lamp * rise * (1 - smooth(off, off + 1.5, t)) * (1 - smooth(dawn - 0.2, dawn, t));
  }
  const off = 21.75 + b * 0.5;                         // 21:45 .. 22:15
  return lamp * rise * (1 - smooth(off, off + 0.25, t));
}

/**
 * Chimney smoke over the day: { fire, keep }, both 0..1.
 *  - fire: the hearth is in use. Most are banked between 22:00 and 22:45 and
 *    lit again from first light (staggered over 1.5 h). A house that still
 *    has a light burning keeps its fire going.
 *  - keep: the fire is kept up steadily, rather than burning and dying down
 *    on its own cycle: only for those late houses.
 * seed: 0..1 per chimney; lightOn: that house's window light (windowLight).
 */
export function hearth(hour, seed, lightOn = 0) {
  const t = night(hour);
  const out = 22 + seed * 0.75;
  const relit = SUNRISE + 24 - 0.2 + seed * 1.5;
  const usual = Math.min(1, 1 - smooth(out, out + 0.5, t) + smooth(relit, relit + 0.4, t));
  const late = Math.min(1, lightOn * 3);
  return { fire: Math.max(usual, late), keep: Math.max(0, late - usual) };
}

/** Whole minutes since midnight, shared by the panel and tower dials. */
export function clockMinutes(hour) {
  return Math.floor((((hour % 24) + 24) % 24) * 60 + 1e-6) % 1440;
}

/** "hh:mm" of an hour value. */
export function clockText(hour) {
  const m = clockMinutes(hour);
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

// Half-width in metres. Low viewing angles need more room beyond the target.
export function shadowExtent(distance, elevation, aspect) {
  const span = distance * Math.max(1.6, aspect) * (1 + Math.max(0, 0.6 - elevation));
  return Math.min(1300, Math.max(96, span));
}
