import * as THREE from 'three';
import { Batcher } from '../objects/batch';
import { yachtTemplates } from '../objects/fleet';
import { buildBuilding } from '../objects/building';
import type { Rect } from './centrum';

// Obiekty charakterystyczne wzdłuż Przestrzennej (wg ortofoto GUGiK, OSM i nagrania przelotu).
// Współrzędne: metry lokalne (x = wschód, z = południe).

const G = 0.9; // poziom terenu przy nabrzeżach

/** Nadpisania wyglądu budynków z OSM (punkt wewnątrz obrysu -> styl). */
export const OSM_OVERRIDES: { at: [number, number]; name: string; wall?: string; roofColour?: string; height?: number; roof?: string }[] = [
  { at: [-450, 17], name: 'Hangar Przestrzenna 11', wall: '#a7abae', roofColour: '#3b4045', height: 11, roof: 'flat' },
  { at: [-485, 25], name: 'Hangar (biuro)', wall: '#c9ccce', roofColour: '#3b4045', height: 9, roof: 'flat' },
];
/** Punkty, w których budynek z OSM zastępujemy własnym modelem. */
export const OSM_REPLACED: [number, number][] = [[-630, -339]];

export const LANDMARK_RECTS: Rect[] = [
  { x: -630, z: -339, w: 22, d: 24, rot: 0 },          // hala YKP
  { x: -650, z: -337, w: 12, d: 18, rot: 0 },          // łódki YKP na lądzie
  { x: -422, z: -34, w: 110, d: 58, rot: 0 },          // plac zimowiska LOK
  { x: 345, z: 16, w: 36, d: 42, rot: 0 },             // niebieska hala
  { x: 373, z: 16, w: 20, d: 42, rot: 0 },             // jasna hala
  { x: 300, z: -15, w: 60, d: 50, rot: 0 },            // plac remontowy
  { x: 282, z: 30, w: 28, d: 28, rot: 0 },             // kopuła
  { x: 54, z: 37, w: 12, d: 50, rot: 0 },              // długi budynek przy hali TSUNAMI
];

function textTexture(lines: string[], w: number, h: number, bg: string, fg: string) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d')!;
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
  let fs = Math.floor(h / (lines.length + 0.6)); g.font = `800 ${fs}px system-ui, Segoe UI, Roboto, sans-serif`;
  const widest = Math.max(...lines.map((t) => g.measureText(t).width));
  if (widest > w * 0.9) { fs = Math.floor(fs * (w * 0.9) / widest); g.font = `800 ${fs}px system-ui, Segoe UI, Roboto, sans-serif`; }
  lines.forEach((t, i) => g.fillText(t, w / 2, h / 2 + (i - (lines.length - 1) / 2) * fs * 1.05));
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

export function buildLandmarks(rng: () => number, uTime: { value: number }, aniso: number, isFree: (x: number, z: number) => boolean) {
  void uTime;
  const root = new THREE.Group();
  const b = new Batcher();
  const steel = new THREE.MeshStandardMaterial({ color: 0x6d7378, metalness: 0.6, roughness: 0.5 });
  const rust = new THREE.MeshStandardMaterial({ color: 0x7a4e36, roughness: 0.8 });
  b.register('post', new THREE.BoxGeometry(1, 1, 1), steel);
  b.register('cradleBeam', new THREE.BoxGeometry(1, 1, 1), rust);
  b.register('tarp', new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 }));
  b.register('dinghy', new THREE.BoxGeometry(1.4, 0.45, 4.2).translate(0, 0.22, 0), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 }));
  b.register('crane', new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0xe0b52a, roughness: 0.6 }));

  // jachty na kozłach: kadłub + detale (InstancedMesh z szablonów)
  const T = yachtTemplates();
  const hullMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, side: THREE.DoubleSide });
  const detMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, side: THREE.DoubleSide });
  T.forEach((t, i) => { b.register('lhull' + i, t.hull, hullMat); b.register('ldet' + i, t.details, detMat); });

  const onStands = (x: number, z: number, rot: number, ti: number, tarp: boolean) => {
    const t = T[ti]; const draft = 0.9 + t.L * 0.06; const y = G + draft * 0.9 + 0.15;
    const c = Math.cos(rot), s = Math.sin(rot);
    const P = (lx: number, lz: number) => ({ x: x + lx * c + lz * s, z: z - lx * s + lz * c });
    b.add('lhull' + ti, { x, y, z }, rot, { x: 1, y: 1, z: 1 }, [0xffffff, 0xffffff, 0xf4efe2, 0x1f3550, 0xffffff][Math.floor(rng() * 5)]);
    if (!tarp) b.add('ldet' + ti, { x, y, z }, rot);
    // kozioł: 4 słupki + 2 belki
    for (const [lx, lz] of [[-t.beam * 0.38, -t.L * 0.25], [t.beam * 0.38, -t.L * 0.25], [-t.beam * 0.38, t.L * 0.22], [t.beam * 0.38, t.L * 0.22]]) {
      const p = P(lx, lz); b.add('post', { x: p.x, y: G + (y - G) / 2 - 0.2, z: p.z }, rot, { x: 0.12, y: y - G - 0.1, z: 0.12 });
    }
    b.add('cradleBeam', { x, y: G + 0.15, z }, rot, { x: 0.25, y: 0.25, z: t.L * 0.6 });
    b.add('cradleBeam', { x, y: G + 0.15, z }, rot + Math.PI / 2, { x: 0.25, y: 0.25, z: t.beam * 0.9 });
    if (tarp) b.add('tarp', { x, y: y + 0.95 + t.L * 0.04, z }, rot, { x: t.beam * 0.95, y: 0.9, z: t.L * 0.85 }, rng() < 0.6 ? 0x2f6bd1 : 0xd8d8d0);
  };
  const emptyCradle = (x: number, z: number, rot: number) => {
    const L = 8 + rng() * 3;
    b.add('cradleBeam', { x, y: G + 0.15, z }, rot, { x: 0.25, y: 0.25, z: L * 0.6 });
    const c = Math.cos(rot), s = Math.sin(rot);
    for (const [lx, lz] of [[-1.1, -L * 0.25], [1.1, -L * 0.25], [-1.1, L * 0.22], [1.1, L * 0.22]]) {
      b.add('post', { x: x + lx * c + lz * s, y: G + 0.9, z: z - lx * s + lz * c }, rot, { x: 0.12, y: 1.8, z: 0.12 });
    }
  };

  // --- plac zimowiska LOK (beton, rzędy kozłów) ---
  for (let row = 0; row < 4; row++) for (let k = 0; k < 9; k++) {
    const x = -468 + k * 10.5 + (rng() - 0.5) * 1.5, z = -52 + row * 13 + (rng() - 0.5) * 1.5;
    if (!isFree(x, z)) continue;
    const r = Math.PI / 2 * 0 + (rng() - 0.5) * 0.15;
    const u = rng();
    if (u < 0.32) onStands(x, z, r, Math.floor(rng() * 4), rng() < 0.45);
    else if (u < 0.85) emptyCradle(x, z, r);
  }

  // --- YKP: hala z napisem na dachu + łódki szkoleniowe na lądzie ---
  const ykp = buildBuilding({ x: -630, z: -339, w: 17, d: 18, floors: 2, floorH: 3.4, roof: 'gable', roofH: 2.6, ridgeAlongX: true, wall: '#eef0f0', roofColor: '#e6e8ea', facade: 'hall' }, aniso);
  root.add(ykp);
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(14, 7.2), new THREE.MeshStandardMaterial({ map: textTexture(['YACHT KLUB', 'POLSKI SZCZECIN'], 1024, 528, '#e6e8ea', '#1f5a3a'), roughness: 0.8 }));
  // połać dachu od południa (widoczna z nabrzeża): nachylenie jak dach dwuspadowy
  const slope = Math.atan2(2.6, 9 + 0.45);
  sign.rotation.set(-Math.PI / 2 + slope, 0, 0, 'XYZ');
  sign.position.set(-630, G + 6.8 + 1.35 + 0.06, -339 + 4.6);
  root.add(sign);
  for (let i = 0; i < 2; i++) for (let k = 0; k < 7; k++) b.add('dinghy', { x: -655 + i * 2.2, y: G + 0.05 + (k % 2) * 0.0, z: -345 + k * 2.0 }, Math.PI / 2, { x: 1, y: 1, z: 1 }, [0xffffff, 0xf2f2f2, 0xdcdcdc][k % 3]);

  // --- niebieska hala + jasna hala (wschód, wg obrysów OSM) ---
  root.add(buildBuilding({ x: 345, z: 16, w: 30, d: 37, floors: 1, floorH: 7.5, roof: 'gable', roofH: 2.2, ridgeAlongX: false, wall: '#c9ced3', roofColor: '#2c62c9', facade: 'hall' }, aniso));
  root.add(buildBuilding({ x: 373, z: 16, w: 16, d: 37, floors: 1, floorH: 6, roof: 'gable', roofH: 1.6, ridgeAlongX: false, wall: '#cfd3d6', roofColor: '#b9c1c8', facade: 'hall' }, aniso));
  // plac remontowy: łodzie na kozłach, dźwigi
  for (let k = 0; k < 7; k++) onStands(306 + (k % 4) * 6.5, -30 + Math.floor(k / 4) * 13, (rng() - 0.5) * 0.2, Math.floor(rng() * 4), rng() < 0.3);
  for (const [x, z, r] of [[300, 5, 0.3], [318, 12, -0.6]] as const) {
    b.add('crane', { x, y: G + 1.2, z }, r, { x: 2.6, y: 2.2, z: 6 });
    b.add('crane', { x: x + Math.sin(r) * 2, y: G + 5.5, z: z + Math.cos(r) * 2 }, r, { x: 0.6, y: 0.6, z: 12 }, undefined, -0.6);
  }

  // --- kopuła pneumatyczna (położenie szacunkowe) ---
  const dome = new THREE.Mesh(new THREE.SphereGeometry(11, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xf4f6f7, roughness: 0.55 }));
  dome.scale.y = 0.8; dome.position.set(282, G, 30); dome.castShadow = dome.receiveShadow = true;
  const ring = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 0.6, 16), new THREE.MeshStandardMaterial({ color: 0x2f6bd1 }));
  ring.position.set(282, G + 8.9, 30); root.add(dome, ring);

  // --- długi budynek z rdzawym dachem obok hali TSUNAMI ---
  root.add(buildBuilding({ x: 54, z: 37, w: 8, d: 44, floors: 1, floorH: 4, roof: 'gable', roofH: 1.6, ridgeAlongX: false, wall: '#b9b2a6', roofColor: '#8a4a35', tiles: false, facade: 'hall' }, aniso));

  root.add(b.build());
  return root;
}
