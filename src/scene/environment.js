// Sky light for image-based lighting: a small cube of the sky, horizon and
// ground colours (plus a broad glow towards a low sun), filtered by PMREM into
// scene.environment. It is redrawn only once the colours or the sun have moved
// visibly, into the same target, so materials never recompile and the per-frame
// cost is the one environment lookup in each lit fragment.

import * as THREE from 'three';

const SIZE = 32;                 // a smooth gradient needs no more
const MIN_INTERVAL = 0.25;       // seconds between redraws while scrubbing the clock
const COLOR_STEP = 0.006;        // linear colour change that triggers a redraw
const SUN_STEP = Math.cos(THREE.MathUtils.degToRad(3));

const fragmentShader = /* glsl */ `
  uniform vec3 uSky, uHorizon, uEarth, uGlow, uSun;
  varying vec3 vDir;
  void main() {
    vec3 d = normalize(vDir);
    vec3 c = d.y >= 0.0
      ? mix(uHorizon, uSky, smoothstep(0.0, 0.5, d.y))
      : mix(uHorizon, uEarth, smoothstep(0.0, 0.12, -d.y));
    // A wide warm halo where the sun is low; the direct light draws the highlight.
    c += uGlow * pow(max(dot(d, uSun), 0.0), 4.0) * smoothstep(-0.25, 0.05, d.y);
    gl_FragColor = vec4(c, 1.0);
  }
`;

export function createEnvironment(renderer, scene) {
  const uniforms = {
    uSky: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() },
    uEarth: { value: new THREE.Color() }, uGlow: { value: new THREE.Color() },
    uSun: { value: new THREE.Vector3(0, 1, 0) },
  };
  const sky = new THREE.Scene();
  sky.add(new THREE.Mesh(new THREE.SphereGeometry(1, 24, 12), new THREE.ShaderMaterial({
    uniforms, fragmentShader, side: THREE.BackSide, depthWrite: false, depthTest: false,
    vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  })));
  const cube = new THREE.WebGLCubeRenderTarget(SIZE, { type: THREE.HalfFloatType });
  const camera = new THREE.CubeCamera(0.1, 10, cube);
  const pmrem = new THREE.PMREMGenerator(renderer);
  let target = null;

  const drawn = { colors: [new THREE.Color(), new THREE.Color(), new THREE.Color(), new THREE.Color()], sun: new THREE.Vector3() };
  const current = () => [uniforms.uSky.value, uniforms.uHorizon.value, uniforms.uEarth.value, uniforms.uGlow.value];
  let wait = 0;

  function draw() {
    camera.update(renderer, sky);
    target = pmrem.fromCubemap(cube.texture, target);
    scene.environment = target.texture;
    current().forEach((c, i) => drawn.colors[i].copy(c));
    drawn.sun.copy(uniforms.uSun.value);
  }

  function moved() {
    if (uniforms.uSun.value.dot(drawn.sun) < SUN_STEP) return true;
    return current().some((c, i) => {
      const d = drawn.colors[i];
      return Math.max(Math.abs(c.r - d.r), Math.abs(c.g - d.g), Math.abs(c.b - d.b)) > COLOR_STEP;
    });
  }

  /** Set the sky colours (linear) and sun direction; redraw when it shows. */
  function update({ sky: skyColor, horizon, earth, glow, sun }, dt = 0) {
    uniforms.uSky.value.copy(skyColor);
    uniforms.uHorizon.value.copy(horizon);
    uniforms.uEarth.value.copy(earth);
    uniforms.uGlow.value.copy(glow);
    uniforms.uSun.value.copy(sun).normalize();
    wait -= dt;
    if (!target || (wait <= 0 && moved())) {
      draw();
      wait = MIN_INTERVAL;
    }
  }
  return { update };
}
