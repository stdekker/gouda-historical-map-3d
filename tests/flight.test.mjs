import test from 'node:test';
import assert from 'node:assert/strict';
import { flightFocus, flightPoint, updateRoute } from '../src/scene/flight.js';

const camera = (x, y, z) => ({ position: { x, y, z }, fov: 45, aspect: 1.6 });

test('a moving viewpoint postpones route changes, then the centre moves gradually', () => {
  for (const delay of [3, 5]) {
    const flock = { direction: 1, speed: 9.5, delay };
    const focus = { x: 0, z: 0, altitude: 20, radius: 32 };
    const step = x => updateRoute(flock, { ...focus, x }, 0.25, () => false);
    step(0);
    const start = flock.x;
    for (let x = 4; x <= 100; x += 4) step(x);
    for (let i = 1; i < delay * 4; i++) step(100);
    assert.equal(flock.x, start);
    step(100);
    assert.ok(flock.x > start && flock.x <= start + 1);
  }
});

test('distant passes can restart only when both positions are outside the view', () => {
  const flock = { direction: 1, speed: 9.5, delay: 3, angle: 0 };
  const start = { x: 0, z: 0, altitude: 20, radius: 32 };
  const end = { ...start, x: 400 };
  updateRoute(flock, start, 0, () => true);
  updateRoute(flock, end, 0, () => true);
  updateRoute(flock, end, 3, route => route.x < 100);
  assert.ok(flock.x < 100);
  updateRoute(flock, end, 0.1, () => true);
  assert.equal(flock.x, 432);
});

test('close routes stay wide and birds vary their paths between laps', () => {
  const focus = flightFocus(camera(0, 30, 30), { x: 0, y: 1, z: 0 }, 1);
  const flock = { direction: 1, speed: 9.5, delay: 3, angle: 0 };
  updateRoute(flock, focus, 0, () => false);
  assert.ok(flock.rx >= 32);
  const start = flightPoint(flock, 0, 0, 0);
  flock.angle += 2 * Math.PI;
  const next = flightPoint(flock, 0, 0, flock.angle / flock.rate);
  assert.ok(Math.abs(start.x - next.x) > 0.1);
});

test('street and elevated viewpoints frame the nearby route above house roofs', () => {
  const target = { x: 0, y: 0, z: 0 };
  for (const view of [camera(0, 4, 34), camera(0, 36, 34), camera(0, 122, 120)]) {
    const focus = flightFocus(view, target, 1);
    const { y, z } = view.position;
    const angle = Math.atan2(y - 1 - focus.altitude, z - focus.z);
    assert.ok(Math.abs(Math.atan2(y, z) - angle) < Math.PI / 8);
    assert.ok(focus.altitude >= 18 && focus.altitude <= 26);
    assert.equal(focus.x, 0);
  }
});

test('the flight centre follows a pan and stays finite directly overhead', () => {
  const target = { x: 120, y: 2, z: -35 };
  const focus = flightFocus(camera(120, 55, -35), target, 2);
  assert.equal(focus.x, 120);
  assert.equal(focus.z, -35);
  assert.ok(Number.isFinite(focus.radius));
  const rotated = flightFocus(camera(170, 45, -35), target, 2);
  assert.equal(rotated.z, -35);
  assert.ok(rotated.x > target.x && rotated.x < 170);
});
