import { CROWD_SPOTS } from './humans';
import * as THREE from 'three';
import { Batcher } from './batch';

// Ludzie, flagi, latarnie, łódki szkoleniowe — drobne elementy, które ożywiają scenę.

export function registerLife(b: Batcher) {
  const body = new THREE.CapsuleGeometry(0.2, 0.85, 3, 8); body.translate(0, 0.62, 0);
  const legs = new THREE.CapsuleGeometry(0.15, 0.55, 2, 6); legs.scale(1.25, 1, 0.8); legs.translate(0, 0.425, 0);
  const head = new THREE.SphereGeometry(0.12, 10, 8); head.translate(0, 1.6, 0);
  b.register('p_body', body, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 }));
  b.register('p_legs', legs, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 }));
  b.register('p_head', head, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7 }));
  b.register('lamp_post', new THREE.CylinderGeometry(0.05, 0.07, 1, 6), new THREE.MeshStandardMaterial({ color: 0x2c3136, metalness: 0.5, roughness: 0.5 }));
  b.register('lamp_head', new THREE.SphereGeometry(0.18, 10, 8), new THREE.MeshStandardMaterial({ color: 0xfff4d8, emissive: 0x3a3426, roughness: 0.3 }), false);
  // Optimist (pram) na wózku
  const opt = new THREE.BoxGeometry(1.1, 0.4, 2.3); opt.translate(0, 0.2, 0);
  b.register('opti', opt, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 }));
  b.register('trolley', new THREE.BoxGeometry(0.9, 0.5, 1.6), new THREE.MeshStandardMaterial({ color: 0x3b3f44, roughness: 0.7 }));
  b.register('kayak', new THREE.CapsuleGeometry(0.28, 3.6, 2, 8).rotateX(Math.PI / 2).scale(1, 0.55, 1), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 }));
  b.register('rack', new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0x6d5a48, roughness: 0.9 }));
  b.register('bench', new THREE.BoxGeometry(1.8, 0.45, 0.45), new THREE.MeshStandardMaterial({ color: 0x8a6a4c, roughness: 0.9 }));
}

const SHIRTS = [0xd9473c, 0x2f6db5, 0xf2f2f2, 0x2a2a2a, 0xf0b23c, 0x3a8f5a, 0x7c4da8, 0x1f3f66, 0xff7a1a, 0xe57fa4];
const PANTS = [0x2b3a55, 0x3b3b3b, 0x6b6155, 0x1f2a3a, 0xc7b89a];
const SKIN = [0xf1c9a5, 0xe0ac86, 0xc68b5f, 0xf5d7bd, 0x8d5a3b];

export function addPerson(b: Batcher, x: number, y: number, z: number, rot: number, rng: () => number, opts: { kid?: boolean; vest?: boolean } = {}) {
  // animowane modele ludzi (humans.ts) zamiast figurek; figurki tylko gdy modele wyłączone
  CROWD_SPOTS.push({ x, y, z, rot: rot + Math.PI, kid: !!opts.kid });
  if (CROWD_SPOTS.length) return;
  const s = opts.kid ? 0.68 + rng() * 0.1 : 0.95 + rng() * 0.12;
  const sc = { x: s, y: s, z: s };
  const shirt = opts.vest ? 0xff6a00 : SHIRTS[Math.floor(rng() * SHIRTS.length)];
  b.add('p_legs', { x, y, z }, rot, sc, PANTS[Math.floor(rng() * PANTS.length)]);
  // tułów: kapsuła 0.2..1.45 m (skala Y 0.8 + podniesienie na biodra)
  b.add('p_body', { x, y: y + 0.55 * s, z }, rot, { x: s * (opts.vest ? 1.15 : 1), y: s * 0.72, z: s * (opts.vest ? 1.1 : 0.8) }, shirt);
  b.add('p_head', { x, y, z }, rot, sc, SKIN[Math.floor(rng() * SKIN.length)]);
}

/** Maszt flagowy z powiewającą flagą (wierzchołki animowane w shaderze). */
export function flagpole(x: number, y: number, z: number, h: number, colors: string[], uTime: { value: number }) {
  const g = new THREE.Group();
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.09, h, 10), new THREE.MeshStandardMaterial({ color: 0xf5f5f5, roughness: 0.4, metalness: 0.2 }));
  pole.position.set(0, h / 2, 0); pole.castShadow = true; g.add(pole);
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), new THREE.MeshStandardMaterial({ color: 0xd8b04a, metalness: 0.8, roughness: 0.3 }));
  ball.position.y = h + 0.06; g.add(ball);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.45, 0.3, 12), new THREE.MeshStandardMaterial({ color: 0x9a968e, roughness: 1 }));
  base.position.y = 0.15; g.add(base);
  const c = document.createElement('canvas'); c.width = 64; c.height = 40; const ctx = c.getContext('2d')!;
  colors.forEach((col, i) => { ctx.fillStyle = col; ctx.fillRect(0, (i * 40) / colors.length, 64, 40 / colors.length + 1); });
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const fw = h * 0.2, fh = fw * 0.625;
  const geo = new THREE.PlaneGeometry(fw, fh, 16, 6); geo.translate(fw / 2, 0, 0);
  const mat = new THREE.MeshStandardMaterial({ map: tex, side: THREE.DoubleSide, roughness: 0.8 });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uTime;
    sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      float k = position.x / ${fw.toFixed(3)};
      transformed.z += sin(position.x * 3.2 - uTime * 6.0) * 0.16 * k + sin(position.y * 2.0 - uTime * 3.0) * 0.04 * k;
      transformed.y -= k * k * 0.08;`);
  };
  const flag = new THREE.Mesh(geo, mat); flag.position.set(0.08, h - fh / 2 - 0.12, 0); flag.castShadow = true;
  g.add(flag);
  g.position.set(x, y, z);
  return g;
}
