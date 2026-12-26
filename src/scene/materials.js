import * as THREE from 'three';
import { surfaces, surfacePixels } from './surfaces.js';

function maps(kind, anisotropy) {
  const { color, normal, size } = surfacePixels(kind);
  function repeat(bytes) {
    const texture = new THREE.DataTexture(bytes, size, size);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.generateMipmaps = true;
    texture.anisotropy = Math.min(4, anisotropy);
    texture.needsUpdate = true;
    return texture;
  }
  return { map: repeat(color), normalMap: repeat(normal) };
}

// Project in metres before placing the model. The first axis follows the
// eaves and the second runs uphill, including on the half-hipped roofs.
export function projectSurface(geometry, kind, matrix = new THREE.Matrix4()) {
  const { width, height } = surfaces[kind];
  const { position, normal } = geometry.attributes;
  const uv = new THREE.BufferAttribute(new Float32Array(position.count*2), 2);
  const transform = new THREE.Matrix3().getNormalMatrix(matrix);
  const p = new THREE.Vector3(), n = new THREE.Vector3();
  const along = new THREE.Vector3(), up = new THREE.Vector3();
  for (let i=0; i<position.count; i++) {
    p.fromBufferAttribute(position,i).applyMatrix4(matrix);
    n.fromBufferAttribute(normal,i).applyNormalMatrix(transform);
    if (kind === 'cobble' || Math.abs(n.y) > .999) {
      uv.setXY(i,p.x/width,-p.z/height);
    } else {
      along.set(n.z,0,-n.x).normalize();
      up.crossVectors(n,along);
      uv.setXY(i,p.dot(along)/width,p.dot(up)/height);
    }
  }
  geometry.setAttribute('uv',uv);
}

export function dressCity(assets, anisotropy) {
  const brick = maps('brick',anisotropy), tile = maps('tile',anisotropy), cobble = maps('cobble',anisotropy);
  for (const root of Object.values(assets)) {
    root.updateMatrixWorld(true);
    root.traverse(obj => {
      if (!obj.isMesh) return;
      const m = obj.material;
      if (m.name === 'cobble') {
        projectSurface(obj.geometry,'cobble',obj.matrixWorld);
        Object.assign(m,cobble);
        return;
      }
      const clay = ['roof','tile'].includes(m.name);
      if (!clay && !['brick','old brick','wall'].includes(m.name)) return;
      projectSurface(obj.geometry,clay ? 'tile' : 'brick',obj.matrixWorld);
      if (m.map) return;
      Object.assign(m,clay ? tile : brick);
      // Compensate for the texture's average colour. House tint comes
      // from the instance rather than the original GLB material.
      if (m.name === 'wall' || m.name === 'roof') m.color.setScalar(1);
      if (clay) m.color.multiplyScalar(1.23);
      else m.color.multiply(new THREE.Color(1.2,1.8,2.4));
    });
  }
  return cobble;
}
