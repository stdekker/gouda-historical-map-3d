// Lighting for a time of day: sun (or moon) direction, colour and strength,
// sky light, background and fog. The directional light doubles as the moon
// at night; it swaps over while both are dark, so there is no visible jump.
// The background is a dome around the camera: sky above the horizon, earth
// below it, blended over a narrow band at the horizon.

import * as THREE from 'three';
import { sunAt, daylight } from './sun.js';

const DIST = 1600;                         // light distance from the target (shadow camera)
const SKY = { day: '#cfd9de', dusk: '#d9a27c', night: '#0c1222' };
const HEMI = { day: ['#e8eef2', '#8a7a5a', 1.3], night: ['#4a5a84', '#16161e', 0.28] };
const SUN = { low: '#ffad66', high: '#fff1d6', strength: 2.4 };
const MOON = { color: '#8ea4ff', strength: 0.22 };
const EARTH = { day: '#a9966e', night: '#15130f' };   // background below the horizon

const domeVertex = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = position;
    // rotation only: the dome stays centred on the camera, at the far plane
    vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0);
    gl_Position = p.xyww;
  }
`;
const domeFragment = /* glsl */ `
  uniform vec3 uSky;
  uniform vec3 uEarth;
  varying vec3 vDir;
  void main() {
    float y = normalize(vDir).y;
    gl_FragColor = vec4(mix(uSky, uEarth, smoothstep(0.0, -0.06, y)), 1.0);
    #include <colorspace_fragment>
  }
`;

const smooth = (a, b, x) => THREE.MathUtils.smoothstep(x, a, b);

export function createDayNight({ scene, sun, hemi }) {
  const c = {
    sky: [new THREE.Color(SKY.night), new THREE.Color(SKY.day), new THREE.Color(SKY.dusk)],
    hemiSky: [new THREE.Color(HEMI.night[0]), new THREE.Color(HEMI.day[0])],
    hemiGround: [new THREE.Color(HEMI.night[1]), new THREE.Color(HEMI.day[1])],
    sun: [new THREE.Color(SUN.low), new THREE.Color(SUN.high)],
    moon: new THREE.Color(MOON.color),
  };
  c.earth = [new THREE.Color(EARTH.night), new THREE.Color(EARTH.day)];
  const v = new THREE.Vector3();

  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(1, 32, 16),
    new THREE.ShaderMaterial({
      uniforms: { uSky: { value: new THREE.Color() }, uEarth: { value: new THREE.Color() } },
      vertexShader: domeVertex,
      fragmentShader: domeFragment,
      side: THREE.BackSide,
      depthWrite: false,
      toneMapped: false,              // match the plain background colour it replaces
    }),
  );
  dome.name = 'sky';
  dome.frustumCulled = false;
  dome.renderOrder = -1;
  scene.add(dome);

  /** Light the scene for `hour`; returns { elevation, light } (light 0 night .. 1 day). */
  return function apply(hour) {
    const { elevation: el, dir } = sunAt(hour);
    const light = daylight(el);

    if (el > -1.5) {                       // the sun
      v.set(...dir);
      sun.intensity = SUN.strength * smooth(-1, 12, el);
      sun.color.lerpColors(c.sun[0], c.sun[1], smooth(0, 25, el));
    } else {                               // the moon: opposite the sun, high in the south
      v.set(-dir[0], 0.6, 0.5).normalize();
      sun.intensity = MOON.strength * (1 - smooth(-8, -1.5, el));
      sun.color.copy(c.moon);
    }
    sun.position.copy(sun.target.position).addScaledVector(v.normalize(), DIST);

    hemi.intensity = THREE.MathUtils.lerp(HEMI.night[2], HEMI.day[2], light);
    hemi.color.lerpColors(c.hemiSky[0], c.hemiSky[1], light);
    hemi.groundColor.lerpColors(c.hemiGround[0], c.hemiGround[1], light);

    // sky: night -> day, with a warm glow while the sun is near the horizon
    const glow = Math.exp(-(((el - 1) / 5) ** 2)) * 0.6;
    scene.background.lerpColors(c.sky[0], c.sky[1], light).lerp(c.sky[2], glow);
    scene.fog.color.copy(scene.background);
    dome.material.uniforms.uSky.value.copy(scene.background);
    dome.material.uniforms.uEarth.value.lerpColors(c.earth[0], c.earth[1], light);
    return { elevation: el, light };
  };
}
