// Lighting for a time of day: sun (or moon) direction, colour and strength,
// sky light, background and fog. The directional light doubles as the moon
// at night; it swaps over while both are dark, so there is no visible jump.
// The background is a dome around the camera: sky above the horizon, earth
// below it, blended over a narrow band at the horizon.

import * as THREE from 'three';
import { skyAt, daylight, shadowExtent } from './sun.js';
import { createClouds, skyFragment } from './sky.js';

const DIST = 1600;                         // light distance from the target (shadow camera)
// Clear sky, horizon haze and warm cloud light from colors_trees_water_sky.jpg.
const SKY = { day: '#709cc6', haze: '#c5d4cd', cream: '#f0e3bb', dusk: '#aa8271', night: '#192536' };
const HEMI = { day: ['#e8eef2', '#8a7a5a', 1.3], night: ['#8794a2', '#4b433b', 0.49] };
const SUN = { low: '#ffad66', high: '#fff1d6', strength: 2.4 };
const MOON = { color: '#e9e3cb', strength: 0.31 };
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

const smooth = (a, b, x) => THREE.MathUtils.smoothstep(x, a, b);

export function createDayNight({ scene, sun, hemi, world, quality }) {
  const clouds = createClouds(scene, world);
  const c = {
    sky: [new THREE.Color(SKY.night), new THREE.Color(SKY.day), new THREE.Color(SKY.dusk)],
    horizon: new THREE.Color(SKY.haze).lerp(new THREE.Color(SKY.cream), 0.24),
    hemiSky: [new THREE.Color(HEMI.night[0]), new THREE.Color(HEMI.day[0])],
    hemiGround: [new THREE.Color(HEMI.night[1]), new THREE.Color(HEMI.day[1])],
    sun: [new THREE.Color(SUN.low), new THREE.Color(SUN.high)],
    moon: new THREE.Color(MOON.color),
  };
  c.earth = [new THREE.Color(EARTH.night), new THREE.Color(EARTH.day)];
  const v = new THREE.Vector3();
  const right = new THREE.Vector3(), up = new THREE.Vector3();

  function focusShadows(camera, target) {
    const distance = camera.position.distanceTo(target);
    const extent = shadowExtent(distance, (camera.position.y - target.y) / distance, camera.aspect);
    const { shadow } = sun;
    const cam = shadow.camera;
    if (cam.right !== extent) {
      Object.assign(cam, { left: -extent, right: extent, top: extent, bottom: -extent });
      cam.updateProjectionMatrix();
    }
    const texel = 2 * extent / shadow.mapSize.x;
    const close = 1 - smooth(100, 500, extent);
    shadow.bias = -0.0004 * (extent / 1300) * (1 - 0.5 * close);
    shadow.normalBias = texel * 1.5 * close;

    // Snap in the shadow camera's plane so panning doesn't shimmer.
    const center = sun.target.position.copy(target).multiplyScalar(1 - smooth(900, 1300, extent));
    right.crossVectors(cam.up, v).normalize();
    up.crossVectors(v, right);
    for (const axis of [right, up]) {
      const offset = center.dot(axis);
      center.addScaledVector(axis, Math.round(offset / texel) * texel - offset);
    }
    sun.position.copy(center).addScaledVector(v, DIST);
    return close;
  }

  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(1, 32, 16),
    new THREE.ShaderMaterial({
      defines: { STEPS: quality.steps },
      uniforms: {
        ...clouds.uniforms,
        uSky: { value: new THREE.Color() }, uHorizon: { value: scene.fog.color }, uEarth: { value: new THREE.Color() },
        solar: { value: new THREE.Vector3() }, daylight: { value: 0 },
        twilight: { value: 0 }, night: { value: 0 }, rotation: { value: 0 },
      },
      vertexShader: domeVertex,
      fragmentShader: skyFragment,
      side: THREE.BackSide,
      depthWrite: false,
      toneMapped: false,              // match the plain background colour it replaces
    }),
  );
  dome.name = 'sky';
  dome.frustumCulled = false;
  dome.renderOrder = 999; // Let opaque city geometry reject hidden sky fragments.
  scene.add(dome);

  /** Light the scene for `hour`; returns { elevation, light } (light 0 night .. 1 day). */
  return function apply(hour, camera, target, dt) {
    const { elevation: el, dir, moon, rotation, stars, twilight } = skyAt(hour);
    const light = daylight(el);

    if (el > -1.5) {                       // the sun
      v.set(...dir);
      sun.intensity = SUN.strength * smooth(-1, 12, el);
      sun.color.lerpColors(c.sun[0], c.sun[1], smooth(0, 25, el));
    } else {
      v.set(...moon);
      sun.intensity = MOON.strength * (1 - smooth(-8, -1.5, el));
      sun.color.copy(c.moon);
    }
    v.normalize();
    clouds.update(dt, v);
    const u = dome.material.uniforms;
    u.solar.value.fromArray(dir);
    u.daylight.value = light;
    u.twilight.value = twilight;
    u.night.value = stars;
    u.rotation.value = rotation;
    const close = focusShadows(camera, target);

    hemi.intensity = THREE.MathUtils.lerp(HEMI.night[2], HEMI.day[2], light);
    // Stronger daytime contrast and a little more moonlight in dark streets.
    sun.intensity *= 1 + close * THREE.MathUtils.lerp(0.45, 0.12, light);
    hemi.intensity *= 1 + close * THREE.MathUtils.lerp(0.25, -0.09, light);
    hemi.color.lerpColors(c.hemiSky[0], c.hemiSky[1], light);
    hemi.groundColor.lerpColors(c.hemiGround[0], c.hemiGround[1], light);

    // sky: night -> day, with a warm glow while the sun is near the horizon
    const glow = twilight * 0.6;
    scene.background.lerpColors(c.sky[0], c.sky[1], light).lerp(c.sky[2], glow);
    scene.fog.color.copy(scene.background).lerp(c.horizon, light * (1 - glow));
    dome.material.uniforms.uSky.value.copy(scene.background);
    dome.material.uniforms.uEarth.value.lerpColors(c.earth[0], c.earth[1], light);
    return { elevation: el, light };
  };
}
