import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rng } from './geometry.js';

// Crown centre, vertical and horizontal radii, seed. Match the four GLB silhouettes.
const shapes = {
  tree: [4.2, 2.35, 2.16, 5],
  linde_a: [7.05, 3.28, 2.45, 11],
  linde_b: [7.13, 3.51, 3.04, 23],
  linde_c: [5.48, 2.32, 1.82, 37],
};
const cache = new Map();
const up = new THREE.Vector3(0, 1, 0);

function texture(draw) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  draw(canvas.getContext('2d'), rng(1650));
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

const bark = texture((ctx, r) => {
  ctx.fillStyle = '#795b40';
  ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 2500; i++) {
    const x = r() * 512, y = r() * 512, h = 12 + r() * 136;
    const w = 0.6 + r() ** 3 * 8;
    ctx.fillStyle = r() < 0.53 ? 'rgba(42,27,18,.34)' : 'rgba(204,179,134,.23)';
    for (const top of [y, y - 512]) {
      ctx.beginPath();
      ctx.moveTo(x, top);
      ctx.lineTo(x + w, top + h * 0.44);
      ctx.lineTo(x - 2, top + h);
      ctx.lineTo(x - w * 0.45, top + h * 0.62);
      ctx.fill();
    }
  }
});
bark.wrapS = bark.wrapT = THREE.RepeatWrapping;
const wood = new THREE.MeshStandardMaterial({ map: bark, roughness: 1 });

// A spray of overlapping leaves with transparent gaps and a branching twig.
const leaves = texture((ctx, r) => {
  const blade = new Path2D('M0 0 C-21 7 -22 -12 0 -35 C22 -12 21 7 0 0');
  const half = new Path2D('M0 0 C-21 7 -22 -12 0 -35 Z');
  function twig(x, y, u, v, width) {
    ctx.strokeStyle = '#5a482d';
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(u, v);
    ctx.stroke();
  }
  twig(256, 501, 256, 60, 6);
  for (let i = 0; i < 15; i++) {
    const start = 464 - i * 24;
    const end = 256 + (i % 2 ? -1 : 1) * (144 + r() * 54) * (i > 10 ? 0.6 : 1);
    const top = start - 60 - r() * 70;
    twig(256, start, end, top, 3);
    for (let j = 0; j < 23; j++) {
      const t = r(), x = 256 + (end - 256) * t, y = start + (top - start) * t;
      ctx.save();
      ctx.translate(x + r() * 40 - 20, y + r() * 58 - 29);
      ctx.rotate((r() - 0.5) * 4.7);
      const size = 0.58 + r() * 0.77;
      ctx.scale(size, size);
      const light = 27 + r() * 27 - y * 0.015;
      ctx.fillStyle = `hsl(${57 + r() * 26},31%,${light}%)`;
      ctx.fill(blade);
      ctx.fillStyle = 'rgba(34,49,11,.2)';
      ctx.fill(half);
      twig(0, 2, 0, -28, 0.85);
      ctx.restore();
    }
  }
});
const foliage = new THREE.MeshLambertMaterial({
  map: leaves, side: THREE.DoubleSide, alphaTest: 0.42, vertexColors: true,
});

// Bake overlapping sprays into one opaque, seamless tile for the low-poly crowns.
// The same tile is sampled when rendering the distant linden atlas.
const canopy = texture((ctx, r) => {
  ctx.fillStyle = '#414329';
  ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 38; i++) {
    const x = r() * 512, y = r() * 512, angle = r() * Math.PI * 2;
    const size = 180 + r() * 140;
    for (const dx of [-512, 0, 512]) for (const dy of [-512, 0, 512]) {
      ctx.save();
      ctx.translate(x + dx, y + dy);
      ctx.rotate(angle);
      ctx.drawImage(leaves.image, -size / 2, -size / 2, size, size);
      ctx.restore();
    }
  }
});
canopy.wrapS = canopy.wrapT = THREE.RepeatWrapping;

export function textureTree(name, geometry, material) {
  const trunk = material.name === 'wood' || material.name === 'bark';
  material.map = trunk ? bark : canopy;
  material.color.setScalar(material.name === 'foliage_dark' ? 0.65 : 1);
  const { position: p, normal } = geometry.attributes;
  const uv = new THREE.BufferAttribute(new Float32Array(p.count * 2), 2);
  const [center, height, radius] = shapes[name];
  const n = new THREE.Vector3(), radial = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    n.fromBufferAttribute(normal, i);
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    // Project along the dominant face axis to avoid stretching at the poles.
    const side = Math.abs(n.x) > Math.abs(n.z);
    const top = !trunk && Math.abs(n.y) > Math.max(Math.abs(n.x), Math.abs(n.z));
    const repeat = trunk ? 1.4 : 3.2;
    uv.setXY(i, (top || !side ? x : z) / repeat, (top ? z : y) / (trunk ? 2 : repeat));
    if (!trunk) {
      radial.set(x, (y - center) * (radius / height) ** 2, z).normalize();
      n.lerp(radial, 0.7).normalize();
      normal.setXYZ(i, n.x, n.y, n.z);
    }
  }
  geometry.setAttribute('uv', uv);
}

function model(name) {
  const [center, height, radius, seed] = shapes[name];
  const r = rng(seed), fruit = name === 'tree';
  const limbs = [], sprays = [];
  function limb(a, b, base, tip, sides = 5) {
    const axis = b.clone().sub(a);
    const g = new THREE.CylinderGeometry(tip, base, axis.length(), sides, 1, true);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) * axis.length() / 2);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, axis.normalize()));
    g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    limbs.push(g);
  }
  const foot = new THREE.Vector3(0, -0.07, 0);
  const fork = new THREE.Vector3(0, center - height * 1.25, 0);
  limb(foot, fork, 0.275, 0.17, 10);
  limb(fork, new THREE.Vector3(0.08, center + height * 0.65, 0), 0.17, 0.04, 8);
  for (let i = 0; i < 7; i++) {
    const angle = i * 0.898;
    limb(new THREE.Vector3(0, 0.4 + r() * 0.25, 0),
      new THREE.Vector3(Math.cos(angle) * 0.48, -0.065, Math.sin(angle) * 0.48), 0.105, 0.05);
  }
  // Spiral boughs around the trunk. Each carries several intersecting sprays
  // at different angles, so the crown has depth when viewed from underneath.
  const count = Math.round(radius * height * 3.6);
  for (let i = 0; i < count; i++) {
    const t = (i + 0.5) / count, angle = i * 2.4 + r() * 0.35;
    const y = center + (t * 2 - 1) * height * 0.78;
    const span = radius * Math.sqrt(1 - (2 * t - 1) ** 2) * (0.66 + r() * 0.19);
    const start = new THREE.Vector3(0, fork.y + t * height * 1.24, 0);
    const tip = new THREE.Vector3(Math.sin(angle) * span, y, Math.cos(angle) * span);
    const bend = start.clone().lerp(tip, 0.53);
    bend.y -= 0.15 + r() * 0.27;
    limb(start, bend, 0.09 - t * 0.045, 0.042);
    limb(bend, tip, 0.043, 0.012, 4);
    for (let j = 0; j < 7; j++) {
      const pos = bend.clone().lerp(tip, 0.55 + r() * 0.58);
      pos.x += r() * 0.74 - 0.37;
      pos.y += r() * 0.74 - 0.37;
      pos.z += r() * 0.74 - 0.37;
      const size = (fruit ? 1.23 : 1.46) * (0.8 + r() * 0.4);
      const g = new THREE.PlaneGeometry(size, size, 2, 2);
      const p = g.attributes.position;
      for (let k = 0; k < p.count; k++)
        p.setZ(k, -0.6 * (p.getX(k) ** 2 + p.getY(k) ** 2) / size);
      g.computeVertexNormals();
      g.rotateZ(r() * 2 - 1).rotateX(r() * 2.8 - 1.4).rotateY(angle + j * 2.4);
      g.translate(pos.x, pos.y, pos.z);
      const shade = 0.54 + t * 0.47 + r() * 0.24;
      const colors = new THREE.BufferAttribute(new Float32Array(p.count * 3), 3);
      for (let k = 0; k < p.count; k++) colors.setXYZ(k, shade, shade, shade * 0.9);
      sprays.push(g.setAttribute('color', colors));
    }
  }
  return [mergeGeometries(limbs), mergeGeometries(sprays)];
}

export function addStreetTrees(name, group, matrices, greens) {
  if (!cache.has(name)) cache.set(name, model(name));
  cache.get(name).forEach((geometry, i) => {
    const mesh = new THREE.InstancedMesh(geometry, i ? foliage : wood, matrices.length);
    mesh.userData.own = mesh.userData.streetTree = true;
    mesh.castShadow = mesh.receiveShadow = true;
    matrices.forEach((m, j) => {
      mesh.setMatrixAt(j, m);
      if (i && greens) mesh.setColorAt(j, greens[j]);
    });
    mesh.computeBoundingSphere();
    mesh.count = 0;
    if (!i) group.userData.streetTree = mesh;
    group.add(mesh);
  });
}
