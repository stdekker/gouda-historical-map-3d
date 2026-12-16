import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { realismEnabled } from './graphics.js';
import { normWind, windVector } from './wind.js';

const KEY = 'gouda-realism';

export function bindRealism(renderer, world) {
  const input = document.querySelector('[data-realism]');
  const gl = renderer.getContext();
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const adapter = info && gl.getParameter(info.UNMASKED_RENDERER_WEBGL);
  const supported = !!gl.getExtension('EXT_color_buffer_float');
  let saved, effect;
  try { saved = localStorage.getItem(KEY); } catch { /* private mode */ }
  input.disabled = !supported;
  if (!supported) document.querySelector('[data-realism-info]').textContent = 'Water reflections unavailable';
  input.checked = realismEnabled(adapter, saved, supported);
  function apply() {
    effect?.dispose();
    effect = input.checked ? reflectiveWater(world.water) : null;
  }
  apply();
  input.addEventListener('change', () => {
    apply();
    try { localStorage.setItem(KEY, input.checked ? 'on' : 'off'); } catch { /* private mode */ }
  });
  const update = (dt) => {
    effect?.update(dt, world.model.wind);
    return !!effect;
  };
  /** Compile the reflection pass's shaders (linear output, no tone mapping) ahead of its first frame. */
  update.compile = (scene, camera) => effect?.compile(renderer, scene, camera);
  return update;
}

function reflectiveWater(water) {
  const original = water.material;
  const beforeRender = water.onBeforeRender;
  const material = original.clone();
  const mirror = new Reflector(new THREE.PlaneGeometry(1, 1), { multisample: 0 });
  // Reflector uses local XY. Its origin lies on the city's water plane at y = 0.
  mirror.rotation.x = -Math.PI / 2;
  mirror.updateMatrixWorld();
  const target = mirror.getRenderTarget();
  const wind = new THREE.Vector2();
  const phase = { value: 0 }, strength = { value: 0 };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      reflectionMap: { value: target.texture },
      reflectionTint: { value: new THREE.Color('#938974').lerp(new THREE.Color(0xffffff), 0.52) },
      reflectionMatrix: mirror.material.uniforms.textureMatrix,
      rippleDirection: { value: wind }, rippleTime: phase, rippleStrength: strength,
    });
    shader.vertexShader = 'varying vec3 waterPosition;\n' + shader.vertexShader.replace(
      '#include <project_vertex>',
      '#include <project_vertex>\nwaterPosition = (modelMatrix * vec4(transformed, 1.0)).xyz;',
    );
    shader.fragmentShader = /* glsl */ `
      varying vec3 waterPosition;
      uniform sampler2D reflectionMap;
      uniform vec3 reflectionTint;
      uniform mat4 reflectionMatrix;
      uniform vec2 rippleDirection;
      uniform float rippleTime, rippleStrength;
    ` + shader.fragmentShader.replace('#include <normal_fragment_maps>', /* glsl */ `
      #include <normal_fragment_maps>
      vec2 p = waterPosition.xz;
      vec2 along = rippleDirection;
      vec2 across = vec2(-along.y, along.x);
      float a = dot(p, along), b = dot(p, across);
      float footprint = length(fwidth(p));
      float detail = 1.0 - smoothstep(0.04, 0.24, footprint);
      float swell = sin(6.7*a + sin(2.1*b) - rippleTime);
      float chop = sin(15.3*a + 6.1*b - 1.6*rippleTime + swell)
                 + 0.55*sin(24.0*a - 9.3*b - 2.3*rippleTime);
      vec2 slope = along * (swell + detail * chop) + across * (0.6*sin(8.1*b + swell - rippleTime) - 0.45*detail*chop);
      slope *= rippleStrength * (1.0 - smoothstep(0.12, 0.65, footprint));
      vec3 rippleNormal = normalize(vec3(slope.x, 1.0, slope.y));
      normal = mat3(viewMatrix) * rippleNormal;
    `).replace('#include <opaque_fragment>', /* glsl */ `
      vec4 projected = reflectionMatrix * vec4(waterPosition.x, -waterPosition.z, 0.0, 1.0);
      vec2 uvMirror = projected.xy / projected.w;
      vec3 tilt = mat3(viewMatrix) * vec3(slope.x, 0.0, slope.y);
      uvMirror += vec2(tilt.x, tilt.y + tilt.z) * vec2(0.09, 0.22);
      vec3 reflected = texture2D(reflectionMap, clamp(uvMirror, 0.001, 0.999)).rgb;
      float grazing = 1.0 - clamp(dot(normalize(cameraPosition - waterPosition), rippleNormal), 0.0, 1.0);
      float fresnel = 0.12 + 0.78 * pow(grazing, 3.0);
      outgoingLight = mix(outgoingLight, reflected * reflectionTint, fresnel);
      diffuseColor.a = mix(diffuseColor.a, 1.0, fresnel);
      #include <opaque_fragment>
    `);
  };
  water.material = material;
  water.onBeforeRender = (renderer, scene, camera) => {
    // Keep the original mesh for picking and shadows. Render only the reflected
    // scene into a half-resolution texture, excluding UI and the water itself.
    const scale = Math.min(0.5, 1024 / Math.max(renderer.domElement.width, renderer.domElement.height));
    target.setSize(Math.max(1, Math.round(renderer.domElement.width * scale)),
      Math.max(1, Math.round(renderer.domElement.height * scale)));
    const overlays = scene.children.filter(o => o.visible && o.userData.overlay);
    for (const o of overlays) o.visible = false;
    water.visible = false;
    try {
      mirror.onBeforeRender(renderer, scene, camera);
    } finally {
      water.visible = true;
      for (const o of overlays) o.visible = true;
    }
  };
  return {
    compile(renderer, scene, camera) {
      const previous = renderer.getRenderTarget();
      renderer.setRenderTarget(target);
      const ready = renderer.compileAsync(scene, camera);
      renderer.setRenderTarget(previous);
      return ready;
    },
    update(dt, settings) {
      const { from, speed } = normWind(settings);
      wind.fromArray(windVector(from));
      phase.value += dt * (0.55 + speed * 0.4);
      strength.value = 0.006 + 0.019 * Math.sqrt(speed);
    },
    dispose() {
      water.onBeforeRender = beforeRender;
      water.material = original;
      material.dispose();
      mirror.dispose();
      mirror.geometry.dispose();
    },
  };
}
