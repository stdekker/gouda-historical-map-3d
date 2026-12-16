import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { HOUSES, rng } from './geometry.js';
import { brickWindows } from './windows.js';

// One tile for painted boards and unpainted oak. The instance supplies the tint.
function boarding() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d'), r = rng(1650);
  ctx.fillStyle = '#fafafa';
  ctx.fillRect(0, 0, 256, 256);
  for (let x = 0; x < 256; x += 32) {
    ctx.fillStyle = 'rgba(36,21,8,' + r() * 0.13 + ')';
    ctx.fillRect(x, 0, 32, 256);
    ctx.fillStyle = '#909090';
    ctx.fillRect(x, 0, 1.5, 256);
    for (let i = 0; i < 80; i++) {
      ctx.fillStyle = 'rgba(64,41,20,' + r() * 0.16 + ')';
      ctx.fillRect(x + r() * 32, r() * 256, 0.7, r() * 90);
    }
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 4;
  return map;
}

export const boards = boarding();

// Two-sided painted cobbler's board and a sparse climbing plant, each one quad.
function paintedPanel(draw) {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  draw(c.getContext('2d'));
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return new THREE.MeshStandardMaterial({ map, alphaTest: 0.5, side: THREE.DoubleSide });
}

export const tradeSigns = ['boot', 'loaf', 'fish'].map(symbol => paintedPanel(ctx => {
  ctx.fillStyle = '#42291c';
  ctx.fillRect(0, 0, 256, 256);
  ctx.fillStyle = { boot: '#344837', loaf: '#793930', fish: '#274053' }[symbol];
  ctx.fillRect(9, 9, 238, 238);
  ctx.strokeStyle = ctx.fillStyle = '#e5bb6e';
  ctx.lineWidth = 6;
  ctx.strokeRect(16, 16, 224, 224);
  if (symbol === 'fish') {
    ctx.fill(new Path2D('M40 128 Q107 58 176 122 L214 91 L214 165 L176 134 Q107 198 40 128'));
    ctx.fillStyle = '#274053';
    ctx.fillRect(73, 118, 10, 10);
    return;
  }
  if (symbol === 'loaf') {
    ctx.fill(new Path2D('M43 158 C43 46 213 46 213 158 Q210 188 43 171 Z'));
    ctx.fillStyle = '#793930';
    for (const x of [83, 120, 157]) ctx.fillRect(x, 83, 9, 38);
    return;
  }
  ctx.fill(new Path2D('M58 50 H148 L135 125 Q145 145 196 161 Q218 170 210 191 H114 L102 180 V191 H55 L63 138 Z'));
  ctx.fillStyle = '#8f572b';
  ctx.fillRect(53, 49, 100, 19);
}));

export const climbingPlant = paintedPanel(ctx => {
  const r = rng(493);
  for (let stem = 0; stem < 9; stem++) {
    let x = 128;
    for (let y = 256, top = r() * 175; y > top; y -= 5) {
      ctx.fillStyle = '#574831';
      ctx.fillRect(x, y, 3, 7);
      x += r() * 12 - 6;
      ctx.fillStyle = ['#47512b', '#677537', '#81904b', '#384927'][Math.floor(r() * 4)];
      ctx.beginPath();
      ctx.ellipse(x + r() * 30 - 15, y, 7 + r() * 7, 5, r() * Math.PI, 0, 2 * Math.PI);
      ctx.fill();
    }
  }
});

export function ageFacade(geometry, material) {
  const { position: p, normal } = geometry.attributes;
  if (['oak', 'timber', 'door_green', 'batten'].includes(material.name)) {
    const uv = new THREE.BufferAttribute(new Float32Array(p.count * 2), 2);
    for (let i = 0; i < p.count; i++) {
      const top = Math.abs(normal.getY(i)) > 0.7;
      const side = Math.abs(normal.getZ(i)) > 0.7;
      uv.setXY(i, (side ? p.getX(i) : p.getZ(i)) / 1.48, (top ? p.getX(i) : p.getY(i)) / 3);
    }
    geometry.setAttribute('uv', uv);
    material.map = boards;
  }
  if (material.name !== 'wall' && material.name !== 'stone') return;
  // Local coordinates keep the damp line anchored when a house is rotated.
  material.onBeforeCompile = shader => {
    shader.vertexShader = 'varying vec3 vMasonry;\n' + shader.vertexShader
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMasonry = position;');
    shader.fragmentShader = 'varying vec3 vMasonry;\n' + shader.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
        float alongWall = vMasonry.x + vMasonry.z;
        float tide = 0.32 + 0.10 * sin(alongWall * 3.2) + 0.04 * sin(alongWall * 9.3);
        float damp = 1.0 - smoothstep(0.0, tide + 0.28, vMasonry.y);
        diffuseColor.rgb *= mix(vec3(1.), vec3(.43,.50,.44), damp);`);
  };
}

// Merge once per house type. No per-house geometry or per-fitting draw calls.
export function streetJoinery(name) {
  const [depth, width, eaves, rise] = HOUSES[name];
  const front = depth / 2, pieces = [];
  const stone = '#b7a587', cream = '#e2d3b3', iron = '#31271f', oak = '#795130';
  function box(x, y, z, d, h, w, tint, tilt = 0) {
    const g = new THREE.BoxGeometry(d, h, w).rotateZ(tilt).translate(front + x, y, z);
    const color = new THREE.Color(tint);
    const colors = new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 3), 3);
    for (let i = 0; i < colors.count; i++) colors.setXYZ(i, color.r, color.g, color.b);
    pieces.push(g.setAttribute('color', colors));
  }
  for (const [z, sill, w] of brickWindows[name] || [])
    box(0.025, sill - 0.15, z, 0.14, 0.085, w + 0.32, stone);
  const shop = name === 'house_a', tall = name === 'house_b';
  const door = -width * (shop ? 0.25 : 0.225);
  const height = tall ? 3.15 : 2.34;
  for (const s of [-1, 1])
    box(0.09, height / 2, door + s * 0.58, 0.15, height, 0.11, shop ? oak : cream);
  box(0.12, height, door, 0.22, 0.14, 1.41, shop ? oak : cream);
  box(0.12, 0.06, door, 0.26, 0.12, 1.27, stone);
  box(0.08, 1.02, door - 0.37, 0.055, 0.21, 0.08, iron);
  box(0.13, 1.07, door - 0.33, 0.09, 0.05, 0.14, '#b48a47');
  for (const y of [0.34, shop ? 1.05 : 1.89])
    box(0.07, y, door + 0.31, 0.04, 0.055, 0.43, iron);
  if (shop) {
    for (const s of [-1, 1]) {
      const z = width * 0.165 + s * width * 0.238;
      box(0.44, 2.25, z, 0.82, 0.085, 0.095, oak, 0.61);
      box(0.25, 0.79, z, 0.57, 0.09, 0.09, oak, 0.78);
      box(0.1, 1.82, z, 0.14, 1.46, 0.11, oak);
    }
    box(0.85, 2.44, width * 0.165, 0.09, 0.14, width * 0.48 + 0.3, oak);
  }
  for (const s of [-1, 1])
    box(-front, eaves - 0.16, s * (width / 2 + 0.06), depth, 0.13, 0.14, '#584537');
  box(-front, eaves + rise + 0.26, 0, depth, 0.17, 0.23, '#88442d');
  return mergeGeometries(pieces);
}
