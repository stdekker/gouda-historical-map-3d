// Aim a little above the centre of the view. A street-level camera looks
// up to the birds, while an elevated camera looks down onto their flight plane.
export function flightFocus(camera, target, ground) {
  const { x, y, z } = camera.position;
  const dx = target.x - x, dz = target.z - z;
  const distance = Math.hypot(dx, dz);
  const pitch = Math.atan2(y - target.y, distance);
  const halfView = camera.fov * Math.PI / 360;
  const altitude = Math.max(18, Math.min(26, y - ground - 12));
  const drop = y - ground - altitude;
  const angle = pitch - halfView * (drop > 0 ? 0.32 : 0.73);
  const reach = drop > 0
    ? drop / Math.tan(Math.max(0.06, pitch * 0.85, angle)) + Math.max(0, 10 - drop)
    : Math.min(115, Math.max(18, -drop / Math.tan(Math.max(0.06, -angle))));
  const depth = Math.hypot(reach, drop);
  const radius = Math.max(32, Math.min(135, depth * Math.tan(halfView) * Math.min(camera.aspect, 1.4) * 0.95));
  return {
    x: x + dx * reach / (distance || 1),
    z: z + dz * reach / (distance || 1),
    altitude, radius, bearing: Math.atan2(dz, dx),
  };
}

// Keep flying the previous route while the camera moves. Ignore small changes
// from control damping and let the two flocks respond at different times.
export function updateRoute(flock, focus, dt, outsideView) {
  const { x, z, radius, altitude, bearing = 0 } = focus;
  const prev = flock.focus;
  if (!prev || Math.hypot(x - prev.x, z - prev.z, radius - prev.radius, altitude - prev.altitude) > 2) {
    flock.focus = focus;
    flock.settled = 0;
  } else {
    flock.settled += dt;
  }
  const initial = flock.x === undefined;
  if (!initial && flock.settled < flock.delay) return;

  // Offset the centres so one side of each broad circuit passes near the viewer.
  const r = flock.direction > 0 ? radius : radius * 1.45;
  // Orient the long axis along the sightline so the birds cross the frame.
  const cx = x + flock.direction * r * Math.cos(bearing);
  const cz = z + flock.direction * r * Math.sin(bearing);
  const aspect = flock.direction > 0 ? 0.73 : 0.84;
  const height = altitude + (flock.direction > 0 ? 0 : 6);
  if (initial) {
    Object.assign(flock, { x: cx, z: cz, rx: r, height, bearing });
  } else {
    const gap = Math.hypot(cx - flock.x, cz - flock.z, r - flock.rx);
    // When the previous flock is out of sight, start an incoming pass offscreen.
    // Check the flock itself, not the entire area it circles.
    if (gap > 18 && outsideView(flock)) {
      for (const lead of [1.15, 1.8, 2.85]) {
        const angle = flock.direction > 0 ? Math.PI - lead : lead;
        const next = { x: cx, z: cz, rx: r, rz: r * aspect, height, angle, bearing,
          count: flock.count, rate: flock.direction * flock.speed / r };
        if (outsideView(next)) {
          Object.assign(flock, next);
          break;
        }
      }
    }
    const step = Math.min(1 - Math.exp(-dt * 0.65), 4 * dt / Math.max(gap, 1));
    flock.x += (cx - flock.x) * step;
    flock.z += (cz - flock.z) * step;
    const turn = bearing - flock.bearing;
    flock.bearing += Math.atan2(Math.sin(turn), Math.cos(turn)) * step;
    flock.rx += (r - flock.rx) * step;
    flock.height += (height - flock.height) * step;
  }
  flock.rz = flock.rx * aspect;
  flock.rate = flock.direction * flock.speed / flock.rx;
}

function orbitPoint(flock, angle, rx, rz) {
  const c = Math.cos(flock.bearing || 0), s = Math.sin(flock.bearing || 0);
  const u = rx * Math.cos(angle), v = rz * Math.sin(angle);
  return { x: flock.x + u * c - v * s, z: flock.z + u * s + v * c };
}

// A shared curving path with a time lag and independent lateral drift per bird.
export function flightPoint(flock, i, seed, time) {
  const lag = i * 0.46 + 0.19 * Math.sin(time * 0.63 + seed);
  const a = flock.angle - flock.rate * lag;
  const bend = 0.11 * Math.sin(2 * a + time * 0.17) + 0.06 * Math.sin(3 * a - time * 0.23);
  const drift = 1.7 * Math.sin(time * 0.54 + seed) + 0.7 * Math.sin(time * 1.07 + seed * 3);
  const offset = (i % 2 ? -1 : 1) * (1.7 + 0.6 * i) + drift;
  const { x, z } = orbitPoint(flock, a, flock.rx * (1 + bend) + offset, flock.rz * (1 - bend) + offset);
  return { x, z, a };
}
