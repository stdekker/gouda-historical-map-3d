import test from 'node:test';
import assert from 'node:assert/strict';
import { surfacePixels, surfaces } from '../src/scene/surfaces.js';

for (const kind of Object.keys(surfaces)) {
  test(kind + ' repeats consistently with opaque colour and unit normals', () => {
    const size = 128;
    const { color, normal } = surfacePixels(kind, size);
    assert.deepEqual(color, surfacePixels(kind, size).color);
    assert.equal(color.length, size*size*4);
    assert.equal(normal.length, color.length);
    assert.ok(new Set(color.filter((_,i) => i%4 === 0)).size > 32);
    for (let i=0; i<normal.length; i+=4) {
      assert.equal(color[i+3], 255);
      const length = Math.hypot(normal[i]-128,normal[i+1]-128,normal[i+2]-128);
      assert.ok(Math.abs(length-127) < 1 && normal[i+2] > 128);
    }
  });
}
