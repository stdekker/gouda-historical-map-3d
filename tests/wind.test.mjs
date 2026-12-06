import test from 'node:test';
import assert from 'node:assert/strict';
import { normWind, windVector, faceWindRot, compass, beaufort, WIND_DEFAULT } from '../src/scene/wind.js';

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);

test('normWind fills in and clamps', () => {
  assert.deepEqual(normWind(), WIND_DEFAULT);
  assert.deepEqual(normWind({ from: -90, speed: 99 }), { from: 270, speed: 15 });
  assert.deepEqual(normWind({ from: 720.4, speed: -1 }), { from: 0, speed: 0 });
});

test('wind blows away from where it comes from (north = -z)', () => {
  const [nx, nz] = windVector(0);       // northerly: blows south, +z
  close(nx, 0); close(nz, 1);
  const [wx, wz] = windVector(270);     // westerly: blows east, +x
  close(wx, 1); close(wz, 0);
});

test('a mill faces into the wind', () => {
  for (const from of [0, 90, 225, 300]) {
    const r = (faceWindRot(from) * Math.PI) / 180;
    const [fx, fz] = [Math.cos(r), Math.sin(r)];   // the asset's +X (sails) in x-z
    const [wx, wz] = windVector(from);
    close(fx * wx + fz * wz, -1);                  // sails point upwind
  }
});

test('compass and Beaufort', () => {
  assert.equal(compass(225), 'SW');
  assert.equal(compass(350), 'N');
  assert.equal(beaufort(0), 0);
  assert.equal(beaufort(5), 3);
  assert.equal(beaufort(15), 7);
});
