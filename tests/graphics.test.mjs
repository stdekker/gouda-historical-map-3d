import test from 'node:test';
import assert from 'node:assert/strict';
import { realismEnabled, skyQuality } from '../src/scene/graphics.js';

test('lighter cloud sampling on mobile and software renderers', () => {
  assert.equal(skyQuality('NVIDIA').steps, 16);
  assert.equal(skyQuality('Adreno').steps, 8);
  assert.equal(skyQuality(null).shadowSize, 4096);
  assert.equal(skyQuality('ANGLE SwiftShader').shadowSize, 1024);
});

test('phone GPUs trade shadow resolution and pixel density for lighting', () => {
  assert.deepEqual(skyQuality('Mali-G78'), { steps: 8, shadowSize: 2048, pixelRatio: 1.5, shadowEvery: 2 });
  assert.deepEqual(skyQuality('Apple GPU'), skyQuality('Adreno (TM) 740'));
  assert.deepEqual(skyQuality('NVIDIA GeForce'), { steps: 16, shadowSize: 4096, pixelRatio: 2, shadowEvery: 1 });
  // A hidden adapter keeps full shadows: it is as likely to be a desktop.
  assert.equal(skyQuality(null).pixelRatio, 2);
  assert.equal(skyQuality(null).shadowEvery, 1);
});

test('default to reflections only on an identified hardware renderer', () => {
  for (const adapter of ['ANGLE (Intel, Iris Xe Graphics)', 'Apple M2', 'AMD Radeon', 'NVIDIA GeForce']) {
    assert.equal(realismEnabled(adapter, null, true), true);
  }
  for (const adapter of [null, '', 'WebGL Renderer', 'ANGLE (Google, Vulkan SwiftShader Device)', 'llvmpipe', 'Microsoft Basic Render Driver']) {
    assert.equal(realismEnabled(adapter, null, true), false);
  }
});

test('respect saved choices within device capabilities', () => {
  assert.equal(realismEnabled('NVIDIA', 'off', true), false);
  assert.equal(realismEnabled(null, 'on', true), true);
  assert.equal(realismEnabled('Intel', 'on', false), false);
});
