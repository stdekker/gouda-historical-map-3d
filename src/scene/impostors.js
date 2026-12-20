import * as THREE from 'three';

// Eight azimuths and seven elevations, including views from below for canal reflections.
const COLUMNS = 8, ROWS = 7, TILE = 64;

function bake(renderer, group, center, radius) {
  const target = new THREE.WebGLRenderTarget(COLUMNS * TILE, ROWS * TILE);
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x777777, Math.PI));
  for (const part of group.children) {
    const { color, map } = part.material;
    scene.add(new THREE.Mesh(part.geometry, new THREE.MeshLambertMaterial({ color, map })));
  }
  const camera = new THREE.OrthographicCamera(-radius, radius, radius, -radius, 0, 4 * radius);
  const previous = renderer.getRenderTarget();
  const color = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha();
  const auto = renderer.autoClear;
  try {
    renderer.autoClear = false;
    renderer.setClearColor(0, 0);
    renderer.setRenderTarget(target);
    renderer.clear();
    for (let y = 0; y < ROWS; y++) {
      const pitch = (y / (ROWS - 1) - 0.5) * Math.PI;
      for (let x = 0; x < COLUMNS; x++) {
        const yaw = x * 2 * Math.PI / COLUMNS;
        camera.rotation.set(-pitch, yaw, 0, 'YXZ');
        camera.position.set(0, 0, 2 * radius).applyQuaternion(camera.quaternion).add(center);
        target.viewport.set(x * TILE, y * TILE, TILE, TILE);
        renderer.setRenderTarget(target);
        renderer.render(scene, camera);
      }
    }
  } finally {
    renderer.setRenderTarget(previous);
    renderer.setClearColor(color, alpha);
    renderer.autoClear = auto;
    for (const part of scene.children) part.material?.dispose();
  }
  return target;
}

// Use the current pass's view, including the sun's orthographic shadow camera.
// Orient each quad in the same local basis as its baked view. Tree matrices
// contain only translation, yaw and uniform scale.
function orient(shader, center) {
  shader.uniforms.treeCenter = { value: center };
  shader.vertexShader = 'uniform vec3 treeCenter;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
    vec3 eye = (modelViewMatrix * instanceMatrix * vec4(treeCenter, 1.)).xyz;
    vec3 ray = projectionMatrix[2][3] == 0.0 ? vec3(0., 0., 1.) : -eye;
    vec3 dir = normalize(ray * mat3(modelViewMatrix * instanceMatrix));
    float col = abs(dir.y) > 0.99999 ? 0. : mod(floor(atan(dir.x, dir.z) * ${COLUMNS}.0 / PI2 + 0.5), ${COLUMNS}.0);
    float row = floor((asin(clamp(dir.y, -1., 1.)) / PI + 0.5) * ${ROWS - 1}.0 + 0.5);
    float yaw = col * PI2 / ${COLUMNS}.0;
    float pitch = (row / ${ROWS - 1}.0 - 0.5) * PI;
    vec3 rightAxis = vec3(cos(yaw), 0., -sin(yaw));
    vec3 upAxis = vec3(-sin(yaw)*sin(pitch), cos(pitch), -cos(yaw)*sin(pitch));
    vec3 transformed = treeCenter + rightAxis * position.x + upAxis * position.y;
    vMapUv = (vec2(col, row) + uv) / vec2(${COLUMNS}.0, ${ROWS}.0);
  `);
}

// Cache one atlas per variant across editor rebuilds, just like the source geometry.
export function createTreeCards(renderer) {
  const cache = new Map();
  return (name, group, matrices, greens) => {
    if (!cache.has(name)) {
      const box = new THREE.Box3();
      for (const part of group.children) {
        part.geometry.computeBoundingBox();
        box.union(part.geometry.boundingBox);
      }
      const center = box.getCenter(new THREE.Vector3());
      const radius = box.getSize(new THREE.Vector3()).length() * 0.53;
      const atlas = bake(renderer, group, center, radius);
      const geometry = new THREE.PlaneGeometry(2 * radius, 2 * radius);
      geometry.boundingSphere = new THREE.Sphere(center, Math.SQRT2 * radius);
      for (let i = 0; i < 4; i++) geometry.attributes.normal.setXYZ(i, 0, 1, 0);
      const params = { map: atlas.texture, alphaTest: 0.45 };
      // Standard, like the near trees, so the cards share their sky light.
      const material = new THREE.MeshStandardMaterial({ ...params, roughness: 1 });
      material.shadowSide = THREE.DoubleSide;
      const depth = new THREE.MeshDepthMaterial({ ...params, depthPacking: THREE.RGBADepthPacking });
      material.onBeforeCompile = depth.onBeforeCompile = shader => orient(shader, center);
      cache.set(name, { geometry, material, depth });
    }
    const { geometry, material, depth } = cache.get(name);
    const mesh = new THREE.InstancedMesh(geometry, material, matrices.length);
    mesh.customDepthMaterial = depth;
    mesh.userData.own = true;
    mesh.castShadow = mesh.receiveShadow = true;
    matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.computeBoundingSphere();
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.count = 0;
    return { mesh, greens };
  };
}
