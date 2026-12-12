import test from 'node:test';
import assert from 'node:assert/strict';
import { realismEnabled } from '../src/scene/graphics.js';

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
