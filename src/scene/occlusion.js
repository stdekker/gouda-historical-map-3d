// Ambient occlusion without a bake or a screen pass: sky light and ambient
// fade towards the ground where a wall meets the street, and on the long
// sides of a house just under the eaves. Asset space has the ground at y = 0
// and the ridge along +X, so position and normal before instancing say where
// a fragment sits on the building. Sunlight is left alone, like baked AO.

const vertex = /* glsl */ `
  #include <begin_vertex>
  // Long side walls only: roof slopes face the same way but are not under the eaves.
  vOcclusion = vec2(position.y, step(0.5, abs(normal.z)) * step(abs(normal.y), 0.3));
`;
const fragment = /* glsl */ `
  #include <aomap_fragment>
  {
    float contact = mix(0.35, 1.0, smoothstep(0.0, 2.5, vOcclusion.x));
    float below = occlusionEaves - vOcclusion.x;
    float eaves = 1.0 - 0.4 * vOcclusion.y * step(-0.05, below) * (1.0 - smoothstep(0.0, 1.0, below));
    float occlusion = contact * eaves;
    reflectedLight.indirectDiffuse *= occlusion;
    #if defined( USE_ENVMAP ) && defined( STANDARD )
      float occlusionNV = saturate( dot( geometryNormal, geometryViewDir ) );
      reflectedLight.indirectSpecular *= computeSpecularOcclusion( occlusionNV, occlusion, material.roughness );
    #endif
  }
`;

const patched = new WeakSet();

/**
 * Darken ambient light near the ground (and under the eaves at `eaves`
 * metres, if given) on a Standard material of an asset-space part.
 */
export function occlude(material, eaves = -100) {
  if (!material.isMeshStandardMaterial || patched.has(material)) return;
  patched.add(material);
  const compile = material.onBeforeCompile, key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => key + '-occlusion';
  material.onBeforeCompile = function(shader, renderer) {
    compile.call(this, shader, renderer);
    shader.uniforms.occlusionEaves = { value: eaves };
    shader.vertexShader = 'varying vec2 vOcclusion;\n' + shader.vertexShader
      .replace('#include <begin_vertex>', vertex);
    shader.fragmentShader = 'varying vec2 vOcclusion;\nuniform float occlusionEaves;\n' + shader.fragmentShader
      .replace('#include <aomap_fragment>', fragment);
  };
}
