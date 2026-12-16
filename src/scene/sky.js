import * as THREE from 'three';
import { normWind, windVector } from './wind.js';

// Seamless, seeded noise. Bake the octaves once so a cloud sample only
// needs one texture lookup, including in the reflected view.
function cloudTexture() {
  const size = 512;
  const pixels = new Uint8Array(size * size * 4);
  let seed = 1650;
  const random = () => (seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 4294967296;
  const smooth = t => t*t*(3-2*t);
  for (let channel = 0; channel < 3; channel++) {
    const field = new Float32Array(size * size);
    for (let n = 8, weight = .59; n <= size; n *= 2, weight *= .56) {
      const grid = Float32Array.from({ length: n*n }, () => random() - .5);
      for (let y = 0; y < size; y++) {
        const v = y*n/size, j = Math.floor(v), f = smooth(v-j);
        const a = j*n, b = ((j+1)%n)*n;
        for (let x = 0; x < size; x++) {
          const u = x*n/size, i = Math.floor(u), k = (i+1)%n, g = smooth(u-i);
          field[y*size+x] += weight*((1-f)*(grid[a+i]*(1-g)+grid[a+k]*g)
            + f*(grid[b+i]*(1-g)+grid[b+k]*g));
        }
      }
    }
    field.forEach((value,i) => { pixels[i*4+channel] = THREE.MathUtils.clamp(128+value*255,0,255); });
  }
  const tex = new THREE.DataTexture(pixels,size,size);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

const field = /* glsl */ `
  uniform sampler2D cloudMap;
  uniform vec2 cloudDrift;
  uniform vec3 lightDir;
  const float period = 18000.;
  const float base = 2100.;
`;

// Keep existing material hooks (window lights, tree cards, terrain and water).
function shadowClouds(scene, uniforms) {
  const seen = new WeakSet();
  const lights = THREE.ShaderChunk.lights_fragment_begin.replace(
    'getDirectionalLightInfo( directionalLight, directLight );', /* glsl */ `
    getDirectionalLightInfo( directionalLight, directLight );
    vec3 surface = cameraPosition - (vec4(vViewPosition,0.) * viewMatrix).xyz;
    vec2 sampleAt = surface.xz + lightDir.xz * (base-surface.y)/max(.12,lightDir.y);
    float cover = textureLod(cloudMap, (sampleAt-cloudDrift)/period, 1.8).r;
    directLight.color *= 1. - .43*smoothstep(.1,.32,lightDir.y)*smoothstep(.42,.64,cover);
  `);
  return () => scene.traverse(obj => {
    const m = obj.material;
    if (!obj.receiveShadow || !(m?.isMeshStandardMaterial || m?.isMeshPhongMaterial || m?.isMeshLambertMaterial)
        || seen.has(m)) return;
    seen.add(m);
    const compile = m.onBeforeCompile, key = m.customProgramCacheKey();
    m.customProgramCacheKey = () => key + '-clouds';
    m.onBeforeCompile = function(shader, renderer) {
      compile.call(this,shader,renderer);
      Object.assign(shader.uniforms, uniforms);
      shader.fragmentShader = field + shader.fragmentShader.replace('#include <lights_fragment_begin>', lights);
    };
    m.needsUpdate = true;
  });
}

export function createClouds(scene, world) {
  const uniforms = {
    cloudMap: { value: cloudTexture() },
    cloudDrift: { value: new THREE.Vector2() },
    lightDir: { value: new THREE.Vector3() },
  };
  const attach = shadowClouds(scene, uniforms);
  world.on(attach);
  // Patch the built city now, so its shaders compile once, before the first frame.
  attach();
  let water = world.water.material;
  return { uniforms, update(dt, direction) {
    // Realism swaps the water material independently of scene edits.
    if (water !== world.water.material) {
      water = world.water.material;
      attach();
    }
    const { from, speed } = normWind(world.model.wind);
    const [x,z] = windVector(from);
    const drift = uniforms.cloudDrift.value;
    drift.x += x*speed*dt;
    drift.y += z*speed*dt;
    uniforms.lightDir.value.copy(direction);
  }};
}

// Palette and cloud shapes from sky_holland.jpg and sky_holland_night.webp.
export const skyFragment = field + /* glsl */ `
  uniform vec3 uSky, uHorizon, uEarth, solar;
  uniform float daylight, twilight, night, rotation;
  varying vec3 vDir;

  float stars(vec3 d) {
    vec3 axis = vec3(0.,.78801,-.61566);
    vec3 p = (d*cos(rotation) + cross(axis,d)*sin(rotation)
      + axis*dot(axis,d)*(1.-cos(rotation))) * 52.;
    vec3 cell = floor(p);
    vec3 h = fract(cell*vec3(.1031,.1030,.0973));
    h += dot(h,h.yxz+33.33);
    h = fract((h.xxy+h.yxx)*h.zyx);
    float radius = length(fract(p)-(.2+.6*h));
    float width = clamp(length(fwidth(p))*.45,.036,.16);
    return (1.-smoothstep(.0,width,radius))*min(1.,.055/width)*(.3+.7*h.z);
  }

  void main() {
    vec3 d = normalize(vDir);
    float y = d.y;
    float ds = length(d-solar), dm = length(d+solar);
    float aa = max(.0001, length(fwidth(d))*.38);
    float horizon = smoothstep(.0,.13,y);
    vec3 sky = mix(uHorizon,uSky,smoothstep(.0,.55,y));
    sky += vec3(.78,.32,.10)*twilight*exp(-ds*2.7);
    sky += vec3(.92,.91,1.)*stars(d)*night*horizon*.84;
    float glare = exp(-ds*9.)*.33 + exp(-ds*47.)*.87;
    vec3 halo = vec3(.46,.65,1.) * (exp(-dm*7.)*.06 + exp(-dm*32.)*.15);
    vec3 sunlight = mix(vec3(1.,.55,.21),vec3(1.,.95,.77),smoothstep(.0,.24,solar.y));
    sky += sunlight*glare + halo;
    float sunDisc = 1.-smoothstep(.00465-aa,.00465+aa,ds);
    float moonDisc = 1.-smoothstep(.007-aa,.007+aa,dm);
    vec2 lunarUV = vec2(dot(d,normalize(cross(solar,vec3(0,1,0)))),y+solar.y);
    float maria = texture2D(cloudMap,lunarUV*26.).g;
    sky += sunlight*sunDisc*2.2 + vec3(.69,.82,1.)*moonDisc*(.65-.4*maria);

    // Slender high veils above banks of cumulus. Integrate the low layer
    // from its shaded base towards the sunlit crowns.
    // Curve the distant layer away from the viewer instead of repeating
    // a flat plane all the way to the horizon.
    float slope = .5*(y+sqrt(y*y+.215));
    vec2 eye = cameraPosition.xz-cloudDrift;
    float height = min(cameraPosition.y,base*.8);
    vec2 veilUV = (eye-.27*cloudDrift+d.xz*(4200.-height)/slope)/period;
    veilUV += .085*(texture2D(cloudMap,veilUV*.68).rg-.5);
    float veil = smoothstep(.39,.75,texture2D(cloudMap,veilUV*vec2(.62,1.43),.8).b);
    sky = mix(sky, mix(vec3(.025,.038,.065),vec3(.81,.8,.71),daylight)
      + halo + glare, veil*.38*horizon);
    vec3 clouds = vec3(0.);
    float transmission = 1.;
    vec3 shade = mix(vec3(.009,.015,.029),vec3(.18,.21,.23),daylight);
    vec3 cream = mix(vec3(.038,.059,.099),vec3(.91,.855,.72),daylight);
    cream += vec3(.38,.12,.02)*twilight;
    float forward = mix(pow(max(dot(d,-solar),0.),6.),pow(max(dot(d,solar),0.),6.),daylight);
    // Bend each bank independently. Filter to the spacing between samples
    // along the ray so small details never repeat as stacked silhouettes.
    vec2 foot = (eye+d.xz*(base-height)/slope)/period;
    vec3 warp = texture2D(cloudMap,foot*.63+.19*cloudDrift/period).rgb-.5;
    vec2 ray = d.xz*(650.+560.*warp.b)/(slope*period);
    float lod = max(.25,log2(max(1.,length(ray)*340./float(STEPS))));
    float grain = texture2D(cloudMap,foot*3.71+.28*warp.gb).b-.5;
    for (int i=0; i<STEPS; i++) {
      float t = (float(i)+.5)/float(STEPS);
      vec2 uv = foot+ray*t+.079*warp.rg;
      vec3 n = textureLod(cloudMap,uv,lod).rgb;
      vec2 eddy = mat2(2.42,1.51,-1.51,2.42)*uv + .09*n.gb + vec2(.032,-.041)*t;
      float detail = textureLod(cloudMap,eddy,lod+1.).g;
      float shape = n.r+.34*(n.g-.5)+.24*(detail-.5)+.23*warp.b+.10*grain-.24*t*t;
      float density = smoothstep(.415,.635,shape);
      float sunward = textureLod(cloudMap,uv+solar.xz*.019*(2.*daylight-1.),lod).r;
      float lit = clamp(.31 + t*.9 + (n.r-sunward)*2.6 + (detail-.5)*.63 + grain*.24,0.,1.);
      vec3 paint = mix(shade,cream,lit*lit);
      paint += cream*forward*(1.-density)*.75 + halo*.38;
      float opacity = 1.-exp(-density*6./float(STEPS));
      clouds += transmission*opacity*paint;
      transmission *= 1.-opacity;
    }
    sky = mix(sky,sky*transmission+clouds,smoothstep(.0,.16,y));
    gl_FragColor = vec4(mix(uEarth,sky,smoothstep(-.06,.0,y)),1.);
    #include <colorspace_fragment>
  }
`;
