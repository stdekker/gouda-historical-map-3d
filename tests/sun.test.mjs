import test from 'node:test';
import assert from 'node:assert/strict';
import { skyAt, sunAt, daylight, windowLight, hearth, clockMinutes, clockText, shadowExtent, SUNRISE, SUNSET } from '../src/scene/sun.js';

test('full moon and stars follow the solar clock across midnight', () => {
  const midnight = skyAt(0);
  assert.ok(midnight.moon[1] > 0 && midnight.moon[2] > 0);
  assert.ok(skyAt(SUNSET).moon[0] > 0 && skyAt(SUNRISE).moon[0] < 0);
  assert.equal(midnight.stars, 1);
  assert.equal(skyAt(12).stars, 0);
  assert.ok(skyAt(20).stars > 0 && skyAt(20).stars < 1);
  assert.ok(skyAt(SUNSET).twilight > .9);
  assert.ok(Math.abs(skyAt(24).rotation - midnight.rotation - 2*Math.PI) < 1e-10);
});

test('shadows focus on streets and expand for shallow, wide and overview views', () => {
  assert.equal(shadowExtent(30, 0.1, 16 / 9), 96);
  const normal = shadowExtent(150, 0.7, 16 / 9);
  assert.ok(shadowExtent(150, 0.1, 16 / 9) > normal);
  assert.ok(shadowExtent(150, 0.7, 2.4) > normal);
  assert.equal(shadowExtent(1350, 0.7, 1), 1300);
});

/** Window lights of many houses with deterministic seeds. */
const houses = Array.from({ length: 2000 }, (_, i) => [((i * 0.6180339) % 1), ((i * 0.4142135) % 1), ((i * 0.7320508) % 1)]);
const litShare = (hour) => houses.filter((s) => windowLight(hour, s) > 0.5).length / houses.length;

test('the sun rises in the east around 5, peaks in the south, sets in the west', () => {
  assert.ok(SUNRISE > 4.5 && SUNRISE < 6 && SUNSET > 18 && SUNSET < 19.5);
  const noon = sunAt(12);
  assert.ok(noon.elevation > 40 && noon.elevation < 55);
  assert.ok(noon.dir[2] > 0.5, 'south is +z');
  assert.ok(sunAt(7).dir[0] > 0.5, 'morning sun in the east (+x)');
  assert.ok(sunAt(17).dir[0] < -0.5, 'evening sun in the west');
  assert.ok(Math.abs(sunAt(SUNRISE).elevation) < 0.5);
  assert.ok(sunAt(0).elevation < -20);
});

test('daylight is 0 at night and 1 by day', () => {
  assert.equal(daylight(sunAt(1).elevation), 0);
  assert.equal(daylight(sunAt(12).elevation), 1);
});

test('windows: dark by day, many (not all) lit in the evening until ten, a few after', () => {
  assert.equal(litShare(12), 0);
  assert.equal(litShare(17), 0);
  assert.ok(litShare(21) > 0.5 && litShare(21) < 0.65, `21:00 ${litShare(21)}`);
  assert.ok(litShare(22.5) < 0.06 && litShare(22.5) > 0.01, `22:30 ${litShare(22.5)}`);
  assert.ok(litShare(1) < litShare(22.5), 'the late ones fade out over the night');
  assert.equal(litShare(SUNRISE + 0.1), 0, 'all out by morning light');
});

test('lights come on gradually from dusk', () => {
  const at = (h) => houses.filter((s) => windowLight(h, s) > 0.05).length;
  assert.ok(at(SUNSET - 0.5) > 0, 'some before sunset, as it gets dark');
  assert.ok(at(SUNSET - 0.5) < at(SUNSET) && at(SUNSET) < at(SUNSET + 0.6), 'more and more');
  const one = houses.find((s) => { const v = windowLight(SUNSET + 0.2, s); return v > 0.1 && v < 0.5; });
  assert.ok(one, 'a light half-way up: they brighten slowly');
});

test('late lights fade slowly, not at once', () => {
  const owl = houses.find((s) => windowLight(23.9, s) > 0 && windowLight(23.9, s) < 1);
  assert.ok(owl, 'some window is half-faded around midnight');
});

test('hearths: on by day and evening, mostly out at night, back in the morning', () => {
  const burning = (h) => houses.filter((s, i) => hearth(h, (i * 0.377) % 1, windowLight(h, s)).fire > 0.5).length / houses.length;
  assert.equal(burning(12), 1);
  assert.equal(burning(21), 1);
  const night = burning(1);
  assert.ok(night > 0 && night < 0.05, `01:00 ${night}`);
  const late = houses.findIndex((s) => windowLight(1, s) > 0.5);
  assert.ok(hearth(1, 0.5, windowLight(1, houses[late])).keep > 0.5, 'a house with a light burning keeps its fire up');
  assert.equal(burning(SUNRISE + 1.8), 1, 'all lit again after first light');
});

test('tower dials follow the panel minute and wrap at noon and midnight', () => {
  for (const [hour, dial, panel] of [
    [10.15, 609, '10:09'], [12, 0, '12:00'], [15.5, 210, '15:30'],
    [23.999, 719, '23:59'], [24, 0, '00:00'],
  ]) {
    assert.equal(clockMinutes(hour) % 720, dial);
    assert.equal(clockText(hour), panel);
  }
});

test('clockText', () => {
  assert.equal(clockText(0), '00:00');
  assert.equal(clockText(21.5), '21:30');
  assert.equal(clockText(24.25), '00:15');
});
