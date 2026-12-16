import test from 'node:test';
import assert from 'node:assert/strict';
import { realismEnabled, skyQuality } from '../src/scene/graphics.js';

test('lighter cloud sampling on mobile and software renderers', () => {
  assert.equal(skyQuality('NVIDIA').steps, 16);
  assert.equal(skyQuality('Adreno').steps, 8);
  assert.equal(skyQuality(null).shadowSize, 4096);
  assert.deepEqual(skyQuality('ANGLE SwiftShader'), { steps: 8, shadowSize: 1024 });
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
