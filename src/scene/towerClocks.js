import * as THREE from 'three';
import { clockMinutes } from './sun.js';

// Asset-local metres. Yaw is measured from +Z towards +X. Use a single yaw
// and offset 0 for a clock mounted directly at its specified centre.
const towers = {
  // Clear the church GLB's blank dials, which extend 3.71 m from the axis.
  church: { center: [-55.5, 41.85, 0], offset: 3.75, radius: 1.42, faces: [0, 90, 180, 270] },
};

const gold = '#f4cd70', ink = '#121b22';
const turn = Math.PI * 2;

function dial() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = ink;
  ctx.fillRect(0, 0, 256, 256);
  ctx.translate(128, 128);
  ctx.strokeStyle = ctx.fillStyle = gold;
  ctx.lineWidth = 3;
  for (const r of [124, 84]) {
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, turn);
    ctx.stroke();
  }
  ctx.font = 'bold 23px serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const hours = ['XII', 'I', 'II', 'III', 'IIII', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];
  for (let i = 0; i < 60; i++) {
    if (i % 5 === 0) ctx.fillText(hours[i / 5], 0, -100);
    ctx.fillRect(-1, -122, 2, i % 5 === 0 ? 8 : 4);
    ctx.rotate(turn / 60);
  }
  return canvas;
}

export function createTowerClocks() {
  const background = dial();
  const canvas = background.cloneNode();
  const ctx = canvas.getContext('2d');
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const material = new THREE.MeshStandardMaterial({
    map, roughness: 0.8, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.045,
  });
  const disc = new THREE.CircleGeometry(1, 48);
  let lastMinute = -1;

  function hand(angle, length, width) {
    ctx.save();
    ctx.translate(128, 128);
    ctx.rotate(angle);
    ctx.fillStyle = gold;
    ctx.strokeStyle = ink;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-width / 2, 20);
    ctx.lineTo(-width, -length * 0.7);
    ctx.lineTo(0, -length);
    ctx.lineTo(width, -length * 0.7);
    ctx.lineTo(width / 2, 20);
    ctx.closePath();
    ctx.stroke();
    ctx.fill();
    ctx.restore();
  }

  return {
    attach(object, asset) {
      const tower = towers[asset];
      if (!tower) return;
      for (const degrees of tower.faces) {
        const face = new THREE.Mesh(disc, material);
        face.name = 'tower-clock';
        face.position.fromArray(tower.center);
        face.rotation.y = THREE.MathUtils.degToRad(degrees);
        face.translateZ(tower.offset);
        face.scale.setScalar(tower.radius);
        face.receiveShadow = true;
        object.add(face);
      }
    },
    update(hour) {
      // All faces share one upload, even across different landmarks.
      const minute = clockMinutes(hour) % 720;
      if (minute === lastMinute) return;
      lastMinute = minute;
      ctx.drawImage(background, 0, 0);
      hand(turn * minute / 720, 74, 10);
      hand(turn * (minute % 60) / 60, 115, 5);
      ctx.fillStyle = gold;
      ctx.beginPath();
      ctx.arc(128, 128, 9, 0, turn);
      ctx.fill();
      map.needsUpdate = true;
    },
  };
}
