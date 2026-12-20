// Lamplight outside lit houses, without real lights: a warm pool on the street
// in front of each gable, and from farther away a soft halo on the facade that
// stands in for bloom once the windows themselves are too small to see. One
// instanced mesh each; a house whose lamps are out collapses to nothing in the
// vertex shader, so it costs no fill.

import * as THREE from 'three';

// Colours are added to the finished (display) image, so the falloff reads as drawn.
const POOL = { reach: 6, spread: 1.4, color: new THREE.Vector3(0.5, 0.24, 0.07) };
const HALO = { near: 60, far: 140, color: new THREE.Vector3(0.62, 0.36, 0.13) };

const hidden = 'gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return;';

const poolVertex = /* glsl */ `
  attribute float aLight;
  uniform float uNight;
  varying vec2 vUv;
  varying float vLight;
  void main() {
    vLight = aLight * uNight;
    if (vLight < 0.004) { ${hidden} }
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  }
`;
const poolFragment = /* glsl */ `
  uniform vec3 uColor;
  varying vec2 vUv;
  varying float vLight;
  void main() {
    float out_ = vUv.x;                   // 0 at the facade, 1 at the far edge
    float across = vUv.y * 2.0 - 1.0;
    // A soft oval, brightest at the doorstep, gone before the quad's edges.
    float a = exp(-2.2 * out_ - 3.2 * across * across)
            * (1.0 - smoothstep(0.6, 1.0, out_)) * (1.0 - smoothstep(0.75, 1.0, abs(across)));
    gl_FragColor = vec4(uColor * vLight * a, 1.0);
  }
`;

const haloVertex = /* glsl */ `
  attribute float aLight;
  uniform float uNight;
  varying vec2 vUv;
  varying float vLight;
  void main() {
    vec4 center = modelViewMatrix * vec4(instanceMatrix[3].xyz, 1.0);
    float dist = -center.z;
    vLight = aLight * uNight * smoothstep(${HALO.near.toFixed(1)}, ${HALO.far.toFixed(1)}, dist)
           * (1.0 - smoothstep(1800.0, 3600.0, dist));
    if (vLight < 0.004) { ${hidden} }
    vUv = uv * 2.0 - 1.0;
    // A few pixels across at any distance, like the glare around a lamp.
    float size = clamp(dist * 0.011, 1.5, 14.0);
    gl_Position = projectionMatrix * (center + vec4(position.xy * size, 0.0, 0.0));
  }
`;
const haloFragment = /* glsl */ `
  uniform vec3 uColor;
  varying vec2 vUv;
  varying float vLight;
  void main() {
    float r = dot(vUv, vUv);
    float a = (exp(-12.0 * r) + 0.2 * exp(-4.0 * r)) * (1.0 - smoothstep(0.6, 1.0, r));
    gl_FragColor = vec4(uColor * vLight * a, 1.0);
  }
`;

function material(vertexShader, fragmentShader, color, night, offset) {
  return new THREE.ShaderMaterial({
    vertexShader, fragmentShader,
    uniforms: { uColor: { value: color }, uNight: night },
    blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false,
    polygonOffset: offset, polygonOffsetFactor: -6, polygonOffsetUnits: -6,
  });
}

/**
 * houses: [{ x, y, z, rot, front, width, height }] — ground position, yaw,
 * distance from centre to the gable, gable width and wall height (metres).
 * Returns the two meshes and setLevels(levels 0..1 per house) / setNight(0..1).
 */
export function createNightGlow(houses) {
  const night = { value: 0 };
  const level = new THREE.InstancedBufferAttribute(new Float32Array(houses.length), 1);
  level.setUsage(THREE.DynamicDrawUsage);

  // Lies flat, starts just behind the facade line and runs out along local +X.
  const poolGeometry = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0.5 - 0.03, 0, 0);
  poolGeometry.setAttribute('aLight', level);
  const pools = new THREE.InstancedMesh(poolGeometry, material(poolVertex, poolFragment, POOL.color, night, true), houses.length);

  const haloGeometry = new THREE.PlaneGeometry(1, 1);
  haloGeometry.setAttribute('aLight', level);
  const halos = new THREE.InstancedMesh(haloGeometry, material(haloVertex, haloFragment, HALO.color, night, false), houses.length);

  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  houses.forEach((h, i) => {
    const out = new THREE.Vector3(Math.cos(h.rot), 0, -Math.sin(h.rot));
    q.setFromAxisAngle(up, h.rot);
    p.set(h.x, h.y + 0.06, h.z).addScaledVector(out, h.front);
    pools.setMatrixAt(i, m.compose(p, q, s.set(POOL.reach, 1, h.width * POOL.spread)));
    p.set(h.x, h.y + h.height * 0.5, h.z).addScaledVector(out, h.front + 0.8);
    halos.setMatrixAt(i, m.makeTranslation(p));
  });
  for (const mesh of [pools, halos]) {
    mesh.computeBoundingSphere();
    mesh.raycast = () => {};              // never in the way of picking
    mesh.renderOrder = 2;                 // after the opaque city
    mesh.userData.own = true;             // the builder's clear() disposes it
    mesh.userData.dispose = () => { mesh.geometry.dispose(); mesh.material.dispose(); };
    mesh.visible = false;
  }
  pools.name = 'lamplight';
  halos.name = 'lamp halos';
  return {
    meshes: [pools, halos],
    setLevels(levels) {
      level.array.set(levels);
      level.needsUpdate = true;
    },
    setNight(value) {
      night.value = value;
      pools.visible = halos.visible = value > 0.001;
    },
  };
}
