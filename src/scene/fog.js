// Aerial perspective on top of the scene's linear fog: a faint haze that
// already starts within the city, and light scattered towards the viewer
// around the sun, warm at dawn and dusk. Every fogged material gets the same
// two shared uniforms, so updating them costs nothing per material; materials
// it does not reach keep Three's plain fog.

import * as THREE from 'three';

const HAZE = { start: 250, scale: 4000, max: 0.4 };    // metres; ~7% at 1 km, ~11% at 1.5 km

const vertexPars = /* glsl */ `
  #include <fog_pars_vertex>
  #ifdef USE_FOG
    varying vec3 vFogRay;
  #endif
`;
const vertex = /* glsl */ `
  #include <fog_vertex>
  #ifdef USE_FOG
    vFogRay = (vec4(mvPosition.xyz, 0.0) * viewMatrix).xyz;
  #endif
`;
const fragmentPars = /* glsl */ `
  #include <fog_pars_fragment>
  #ifdef USE_FOG
    varying vec3 vFogRay;
    uniform vec3 fogSun, fogSunColor;
  #endif
`;
const fragment = /* glsl */ `
  #ifdef USE_FOG
    float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
    float haze = ${HAZE.max.toFixed(3)} * (1.0 - exp( -max( vFogDepth - ${HAZE.start.toFixed(1)}, 0.0 ) / ${HAZE.scale.toFixed(1)} ));
    float sunward = pow( max( dot( normalize( vFogRay ), fogSun ), 0.0 ), 6.0 );
    vec3 airColor = fogColor + fogSunColor * sunward;
    gl_FragColor.rgb = mix( gl_FragColor.rgb, airColor, max( fogFactor, haze ) );
  #endif
`;

export function createAerialFog(scene, world) {
  const uniforms = {
    fogSun: { value: new THREE.Vector3(0, 1, 0) },
    fogSunColor: { value: new THREE.Color(0) },
  };
  const seen = new WeakSet();
  function patch(m) {
    if (!m || seen.has(m) || m.fog === false || !(m.isShaderMaterial || m.isMeshStandardMaterial
        || m.isMeshLambertMaterial || m.isMeshPhongMaterial || m.isMeshBasicMaterial)) return;
    seen.add(m);
    if (m.isShaderMaterial && !m.fog) return;
    const compile = m.onBeforeCompile, key = m.customProgramCacheKey();
    m.customProgramCacheKey = () => key + '-air';
    m.onBeforeCompile = function(shader, renderer) {
      compile.call(this, shader, renderer);
      if (!shader.fragmentShader.includes('#include <fog_fragment>')) return;
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <fog_pars_vertex>', vertexPars)
        .replace('#include <fog_vertex>', vertex);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <fog_pars_fragment>', fragmentPars)
        .replace('#include <fog_fragment>', fragment);
    };
    m.needsUpdate = true;
  }
  const attach = () => scene.traverse(obj => {
    if (Array.isArray(obj.material)) obj.material.forEach(patch);
    else patch(obj.material);
  });
  world.on(attach);
  attach();
  let water = world.water.material;
  return {
    /** sun: unit direction to the sun; color: linear sun colour already scaled. */
    update(sun, color) {
      if (water !== world.water.material) {    // Realism swaps the water material
        water = world.water.material;
        attach();
      }
      uniforms.fogSun.value.copy(sun).normalize();
      uniforms.fogSunColor.value.copy(color);
    },
  };
}
