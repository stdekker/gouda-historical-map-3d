// Chimney smoke, animated entirely on the GPU.
//
// One mesh of instanced camera-facing quads for all chimneys. Each puff loops
// through its life in the vertex shader from the time, its emitter and a
// phase: it rises (slowing as it cools), drifts with the wind, wobbles and
// grows while it fades. Every chimney has its own slow cycle of burning and
// going out, so only some of them smoke at any moment; a puff that left the
// flue before the fire went out still finishes its life.

import * as THREE from 'three';

const PUFFS = 27;        // puffs per chimney (one every half second)
const LIFE = 13.5;       // seconds a puff lives (± 20% per chimney)

const vertexShader = /* glsl */ `
  attribute vec3 aEmitter;
  attribute vec3 aSeed;      // per chimney: cycle length, cycle phase, fire strength (0..1)
  attribute float aPhase;    // per puff: offset in the loop (0..1)
  attribute vec2 aFire;      // per chimney: hearth in use, kept burning steadily (0..1)
  uniform float uTime;
  uniform vec2 uWind;        // direction the wind blows towards (x, z), unit
  uniform float uWindSpeed;  // m/s
  varying vec2 vUv;
  varying float vAlpha;
  varying float vShade;
  varying float vSeed;
  #include <common>
  #include <fog_pars_vertex>

  // 0..1: is this chimney burning at time t?
  float burning(float t) {
    float period = mix(80.0, 220.0, aSeed.x);
    float c = fract(t / period + aSeed.y);
    float duty = mix(0.3, 0.75, aSeed.z);
    return smoothstep(0.0, 0.06, c) * (1.0 - smoothstep(duty - 0.06, duty, c));
  }

  void main() {
    float life = ${LIFE.toFixed(1)} * mix(0.8, 1.2, aSeed.z);
    // Keep successive puffs close together at the mouth without adding quads.
    float phase = fract(uTime / life + aPhase);
    float a = mix(phase * phase, phase, 0.16);
    float age = a * life;
    float strength = mix(0.55, 1.1, aSeed.z);
    vAlpha = aFire.x * max(burning(uTime - phase * life), aFire.y) * smoothstep(0.0, 0.12, age) * pow(1.0 - a, 1.1) * 0.9 * strength;
    if (vAlpha < 0.002) {                            // not burning: drop the quad
      gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
      return;
    }
    // warm smoke rises fast, then slows; the wind leans it over
    float calm = 1.0 / (1.0 + 0.25 * uWindSpeed);
    float rise = (3.5 * (1.0 - exp(-age / 2.0)) * strength + 0.3 * age) * mix(0.55, 1.0, calm);
    vec3 p = aEmitter + vec3(0.0, rise, 0.0);
    float clearRim = smoothstep(0.08, 0.85, rise);
    float drift = uWindSpeed * 0.8 * max(age - 0.25, 0.0) * clearRim;
    p.xz += uWind * drift;
    float k = aPhase * 43.0 + aSeed.y * 17.0;
    p.xz += vec2(sin(age * 1.3 + k), cos(age * 1.1 + k * 1.7)) * (0.15 + 0.22 * age) * clearRim;
    p.y += sin(age * 0.9 + k) * 0.1 * age;
    float size = mix(0.35, mix(1.2, 5.5 + 0.25 * uWindSpeed, pow(a, 0.7)), clearRim) * (0.85 + 0.3 * fract(k));

    vec4 mvPosition = viewMatrix * vec4(p, 1.0);
    float ang = k + age * 0.25;
    mat2 spin = mat2(cos(ang), -sin(ang), sin(ang), cos(ang));
    mvPosition.xy += spin * position.xy * size;
    gl_Position = projectionMatrix * mvPosition;
    vUv = uv;
    vShade = mix(0.55, 0.88, a);                      // fresh smoke is darker
    vSeed = fract(k);
    #include <fog_vertex>
  }
`;

const fragmentShader = /* glsl */ `
  varying vec2 vUv;
  varying float vAlpha;
  varying float vShade;
  varying float vSeed;
  uniform vec3 uLight;       // sky light on the smoke (dim and bluish at night)
  uniform float uOpacity;    // overall opacity (lighter by day)
  #include <common>
  #include <fog_pars_fragment>

  void main() {
    vec2 d = vUv - 0.5;
    float r = length(d) * 2.0;
    // a soft puff with a lumpy edge
    float lumps = 0.5 + 0.5 * sin(atan(d.y, d.x) * 3.0 + vSeed * 40.0);
    float puff = smoothstep(1.0, 0.0, r + 0.08 * lumps * r);
    float alpha = puff * vAlpha * uOpacity;
    if (alpha < 0.003) discard;
    vec3 col = vec3(vShade + 0.1 * (vUv.y - 0.5)) * uLight;
    gl_FragColor = vec4(col, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

/**
 * emitters: [{ pos: [x, y, z], seed: [cycle, phase, strength] }] (seeds 0..1).
 * Returns the mesh; set time, wind, light and opacity through mesh.userData.update(t, windVec, speed, color, opacity).
 */
export function createSmoke(emitters) {
  const n = emitters.length * PUFFS;
  const geo = new THREE.InstancedBufferGeometry();
  const quad = new THREE.PlaneGeometry(1, 1);
  geo.index = quad.index;
  geo.setAttribute('position', quad.getAttribute('position'));
  geo.setAttribute('uv', quad.getAttribute('uv'));
  const pos = new Float32Array(n * 3);
  const seed = new Float32Array(n * 3);
  const phase = new Float32Array(n);
  emitters.forEach((e, i) => {
    for (let j = 0; j < PUFFS; j++) {
      const k = i * PUFFS + j;
      pos.set(e.pos, k * 3);
      seed.set(e.seed, k * 3);
      phase[k] = (j + 0.5 * ((j * 0.618) % 1)) / PUFFS + e.seed[1];
    }
  });
  geo.setAttribute('aEmitter', new THREE.InstancedBufferAttribute(pos, 3));
  geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 3));
  geo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phase, 1));
  const fire = new THREE.InstancedBufferAttribute(new Float32Array(n * 2).fill(1), 2);
  for (let k = 0; k < n; k++) fire.array[k * 2 + 1] = 0;
  fire.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('aFire', fire);
  geo.instanceCount = n;

  const material = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uTime: { value: 0 },
      uWind: { value: new THREE.Vector2(1, 0) },
      uWindSpeed: { value: 0 },
      uLight: { value: new THREE.Color(0.98, 0.97, 0.95) },
      uOpacity: { value: 1 },
    }]),
    vertexShader,
    fragmentShader,
    transparent: true,
    depthWrite: false,
    fog: true,
  });
  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false;       // the puffs are placed in the shader
  mesh.renderOrder = 5;
  mesh.name = 'smoke';
  mesh.userData.own = true;
  mesh.userData.update = (t, [wx, wz], speed, light, opacity = 1) => {
    material.uniforms.uOpacity.value = opacity;
    if (light) material.uniforms.uLight.value.copy(light);
    material.uniforms.uTime.value = t;
    material.uniforms.uWind.value.set(wx, wz);
    material.uniforms.uWindSpeed.value = speed;
  };
  mesh.userData.dispose = () => material.dispose();
  /** Per chimney { fire, keep } (see hearth() in sun.js), in emitter order. */
  mesh.userData.setFire = (values) => {
    values.forEach(({ fire: f, keep }, i) => {
      for (let j = 0; j < PUFFS; j++) {
        fire.array[(i * PUFFS + j) * 2] = f;
        fire.array[(i * PUFFS + j) * 2 + 1] = keep;
      }
    });
    fire.needsUpdate = true;
  };
  return mesh;
}
