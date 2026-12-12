import * as THREE from 'three';
import { SUNRISE, SUNSET } from './sun.js';
import { flightFocus, flightPoint, updateRoute } from './flight.js';

export function createBirds(layer, world) {
  const flocks = [
    { angle: 3.35, count: 6, direction: 1, speed: 9.5, delay: 3 },
    { angle: 1.65, count: 5, direction: -1, speed: 10.5, delay: 5 },
    { x: -90, z: 235, rx: 153, rz: 96, height: 39, angle: 0.8, rate: 0.079, count: 7 },
    { x: 38, z: -343, rx: 156, rz: 98, height: 43, angle: 0.2, rate: -0.078, count: 4 },
  ];
  // One moving mesh. Each bird has a tapered body, tail and two jointed wings.
  const faces = [
    0, 1, 2, 0, 2, 3, 0, 3, 1, 1, 4, 2, 2, 4, 3, 3, 4, 1, 4, 5, 6,
    1, 7, 8, 1, 8, 4, 7, 9, 8, 2, 10, 11, 2, 11, 4, 10, 12, 11,
  ];
  const count = flocks.reduce((n, flock) => n + flock.count, 0);
  const geometry = new THREE.BufferGeometry();
  const positions = new THREE.BufferAttribute(new Float32Array(count * 13 * 3), 3);
  positions.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('position', positions);
  const indices = [];
  const colors = [];
  const tips = new THREE.Color('#17171a');
  for (let i = 0; i < count; i++) {
    for (const index of faces) indices.push(13 * i + index);
    const plumage = new THREE.Color(i % 3 ? '#393635' : '#292a2c');
    for (let j = 0; j < 13; j++) colors.push(...(j === 9 || j === 12 ? tips : plumage).toArray());
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  const birds = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({
    vertexColors: true, side: THREE.DoubleSide, flatShading: true,
  }));
  birds.name = 'Daytime flocks';
  layer.add(birds);

  const states = Array.from({ length: count }, () => ({ bank: 0, pitch: 0 }));
  const frustum = new THREE.Frustum(), projection = new THREE.Matrix4(), bounds = new THREE.Sphere();
  let time = 0, id = 0;
  const outsideView = (route) => {
    bounds.radius = 4;
    for (let i = 0; i < route.count; i++) {
      const { x, z } = flightPoint(route, i, (id + i) * 2.4, time);
      bounds.center.set(x, world.groundY(x, z) + route.height, z);
      if (frustum.intersectsSphere(bounds)) return false;
    }
    return true;
  };
  return (dt, hour, camera, target) => {
    birds.visible = hour >= SUNRISE && hour < SUNSET;
    if (!birds.visible || !layer.visible) return;
    time += dt;
    const focus = flightFocus(camera, target, world.groundY(target.x, target.z));
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    id = 0;
    for (const flock of flocks) {
      if (flock.delay) updateRoute(flock, focus, dt, outsideView);
      flock.angle += flock.rate * dt * (1 + 0.12 * Math.sin(time * 0.54 + id));
      for (let i = 0; i < flock.count; i++, id++) {
        const seed = id * 2.4;
        const { x, z, a } = flightPoint(flock, i, seed, time);
        let height = flock.height;
        for (const lm of world.model.landmarks) {
          const [width, depth, top] = lm.size;
          if (top < flock.height - 4) continue;
          const dx = x - lm.pos[0], dz = z - lm.pos[1];
          const clearance = Math.hypot(dx, dz) - Math.hypot(width, depth) / 2;
          // The church's 70 m spire stands 50 m west of its 28 m nave.
          if (lm.asset === 'church') {
            const rot = lm.rot * Math.PI / 180;
            const tower = Math.hypot(dx + 50 * Math.cos(rot), dz + 50 * Math.sin(rot));
            height = Math.max(height, 34 - Math.max(0, clearance) * 0.4, 76 - Math.max(0, tower - 10) * 0.8);
          } else {
            height = Math.max(height, top + 5 - Math.max(0, clearance) * 0.5);
          }
        }
        const y = world.groundY(x, z) + height + 1.6 * Math.sin(2 * a + time * 0.23) + 1.1 * Math.sin(seed + time * 0.64);
        const state = states[id];
        const dx = x - state.x, dz = z - state.z;
        const travel = Math.hypot(dx, dz);
        const moving = dt > 0 && travel > 0.0001 && travel < 10;
        const heading = moving ? Math.atan2(dz, dx)
          : (flock.bearing || 0) + Math.atan2(flock.rz * Math.cos(a) * flock.rate, -flock.rx * Math.sin(a) * flock.rate);
        // Lean into the actual turn, including changes in formation and drift.
        if (moving) {
          const turn = Math.sin(heading - state.heading) / dt;
          state.bank = THREE.MathUtils.damp(state.bank, -Math.atan(turn * travel / dt / 9.81), 5, dt);
          state.pitch = THREE.MathUtils.damp(state.pitch, Math.atan2(y - state.y, travel), 4, dt);
        }
        Object.assign(state, { x, y, z, heading });
        const fx = Math.cos(heading), fz = Math.sin(heading);
        const scale = 0.48 + 0.05 * Math.sin(seed);
        const phase = time * (31 + 2.3 * Math.sin(seed)) + seed + 0.8 * Math.sin(time * 2 + seed);
        const rhythm = Math.sin(time * 2.2 + seed) + 0.55 * Math.sin(time * 3.7 + seed * 2);
        const beat = THREE.MathUtils.smoothstep(rhythm + state.pitch, -0.6, 0.6);
        const roll = Math.cos(state.bank), lean = Math.sin(state.bank);
        const pitch = Math.cos(state.pitch), climb = Math.sin(state.pitch);
        const base = id * 13;
        const point = (index, forward, sideways, lift) => {
          const side = sideways * roll - lift * lean, up = lift * roll + sideways * lean;
          const ahead = forward * pitch - up * climb;
          positions.setXYZ(base + index, x + scale * (ahead * fx - side * fz), y + scale * (up * pitch + forward * climb),
            z + scale * (ahead * fz + side * fx));
        };
        point(0, 0.36, 0, 0.04);
        point(1, 0.1, -0.08, 0);
        point(2, 0.1, 0.08, 0);
        point(3, 0, 0, -0.11);
        point(4, -0.22, 0, 0);
        point(5, -0.4, -0.13, 0.03);
        point(6, -0.4, 0.13, 0.03);
        const inner = 0.18 + beat * 0.72 * Math.sin(phase);
        const outer = -0.1 + beat * 0.94 * Math.sin(phase - 0.65);
        const wrist = 0.42 * Math.cos(inner), lift = 0.42 * Math.sin(inner);
        for (const side of [-1, 1]) {
          const j = side < 0 ? 7 : 10;
          point(j, 0.17, side * wrist, lift);
          point(j + 1, -0.11, side * wrist, lift);
          point(j + 2, -0.19, side * (wrist + 0.45 * Math.cos(outer)), lift + 0.45 * Math.sin(outer));
        }
      }
    }
    positions.needsUpdate = true;
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
  };
}
