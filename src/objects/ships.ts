import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Statki handlowe i pasażerskie (masowiec, tankowiec, barka, statek pasażerski) — ustawione wg ortofoto GUGiK.
// Wymiary w metrach, dziób w stronę -z w lokalnym układzie modelu.

function col(g: THREE.BufferGeometry, c: number) {
  const cc = new THREE.Color(c), n = g.getAttribute('position').count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([cc.r, cc.g, cc.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g.deleteAttribute('uv'); return g;
}
function box(w: number, h: number, d: number, x: number, y: number, z: number, c: number) {
  return col(new THREE.BoxGeometry(w, h, d).toNonIndexed().translate(x, y, z), c);
}

/** Kadłub: prostopadłościan z zaostrzonym dziobem (pryzmat) — wystarczający z odległości kamery. */
function hull(L: number, B: number, H: number, draft: number, top: number, bottom: number, stripe?: number) {
  const parts: THREE.BufferGeometry[] = [];
  const bowL = Math.min(B * 1.4, L * 0.18), body = L - bowL;
  parts.push(box(B, H - draft, body, 0, (H - draft) / 2, bowL / 2, top));
  parts.push(box(B * 0.98, draft + 0.5, body, 0, -draft / 2 + 0.25, bowL / 2, bottom));
  if (stripe !== undefined) parts.push(box(B + 0.05, 0.6, body, 0, H - draft - 0.4, bowL / 2, stripe));
  // dziób: trójkątny pryzmat
  const s = new THREE.Shape(); s.moveTo(-B / 2, 0); s.lineTo(B / 2, 0); s.lineTo(0, -bowL); s.lineTo(-B / 2, 0);
  const bow = new THREE.ExtrudeGeometry(s, { depth: H, bevelEnabled: false }).toNonIndexed();
  bow.rotateX(-Math.PI / 2); bow.translate(0, -draft, -body / 2 + bowL / 2);
  parts.push(col(bow, top));
  return parts;
}

export type ShipKind = 'cargo' | 'tanker' | 'barge' | 'passenger';

export function shipGeometry(kind: ShipKind, L: number) {
  const parts: THREE.BufferGeometry[] = [];
  if (kind === 'tanker') {
    const B = L * 0.16, H = B * 0.6, d = H * 0.6;
    parts.push(...hull(L, B, H, d, 0xb3322e, 0x5a1f22));
    parts.push(box(B * 0.95, 0.15, L * 0.7, 0, H - d + 0.07, -L * 0.05, 0x8f2a26));               // pokład
    for (const x of [-B * 0.15, 0, B * 0.15]) parts.push(box(0.5, 0.5, L * 0.65, x, H - d + 0.4, -L * 0.05, 0xd9d6cf)); // rurociągi
    const sup = L * 0.14; parts.push(box(B * 0.8, B * 0.75, sup, 0, H - d + B * 0.37, L * 0.37, 0xf2f2f0));
    parts.push(box(B * 0.95, 1.2, sup * 0.6, 0, H - d + B * 0.8, L * 0.37, 0xf2f2f0));
    parts.push(box(1.6, B * 0.4, 1.6, 0, H - d + B * 0.95, L * 0.42, 0x2b2b2b));                    // komin
  } else if (kind === 'cargo') {
    const B = L * 0.15, H = B * 0.7, d = H * 0.55;
    parts.push(...hull(L, B, H, d, 0x2b3f57, 0x5a1f22, 0xf2f2f0));
    const n = Math.max(3, Math.round(L / 22));
    for (let i = 0; i < n; i++) parts.push(box(B * 0.78, 1.4, L * 0.62 / n - 1.5, 0, H - d + 0.7, -L * 0.36 + (i + 0.5) * (L * 0.62 / n), [0x2f6a3a, 0x8a3a2a, 0x2f6a3a][i % 3]));
    const sup = L * 0.13; parts.push(box(B * 0.85, B * 0.85, sup, 0, H - d + B * 0.42, L * 0.38, 0xf2f2f0));
    parts.push(box(B, 1, sup * 0.5, 0, H - d + B * 0.9, L * 0.36, 0xf2f2f0));
    parts.push(box(1.8, B * 0.35, 2.2, 0, H - d + B * 1.0, L * 0.43, 0xd23a2a));
    for (let i = 1; i < n; i += 2) parts.push(col(new THREE.CylinderGeometry(0.4, 0.5, B * 0.9, 6).toNonIndexed().translate(B * 0.3, H - d + B * 0.45, -L * 0.36 + i * (L * 0.62 / n)), 0xd8b23a));
  } else if (kind === 'barge') {
    const B = L * 0.2, H = 3, d = 1.8;
    parts.push(box(B, H, L, 0, H / 2 - d, 0, 0x3b3f44));
    parts.push(box(B * 0.86, 0.5, L * 0.86, 0, H - d - 0.1, 0, 0x6b5d4f));
    parts.push(box(B * 0.6, 3, 3, 0, H - d + 1.5, L * 0.44, 0xf2f2f0));
  } else {
    const B = L * 0.17, H = 3.2, d = 1.6;
    parts.push(...hull(L, B, H, d, 0xffffff, 0x1f3550, 0x1f5a8a));
    for (let k = 0; k < 2; k++) {
      const dl = L * (0.78 - k * 0.2), y = H - d + 1.3 + k * 2.6;
      parts.push(box(B * (0.92 - k * 0.1), 2.6, dl, 0, y, L * 0.06, 0xf6f6f4));
      parts.push(box(B * (0.93 - k * 0.1), 0.9, dl * 0.96, 0, y + 0.3, L * 0.06, 0x24303a));             // pas okien
    }
    parts.push(box(B * 0.5, 2, L * 0.14, 0, H - d + 6.2, -L * 0.1, 0xf6f6f4));                           // sterówka
  }
  return mergeGeometries(parts)!;
}

export interface ShipSpec { kind: ShipKind; a: [number, number]; b: [number, number] }   // a = rufa, b = dziób

export function buildShips(list: ShipSpec[], uTime: { value: number }) {
  const g = new THREE.Group(); g.name = 'statki';
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.1 });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uTime;
    sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n transformed.y += 0.04 * sin(uTime * 0.6 + modelMatrix[3].x * 0.1);');
  };
  for (const s of list) {
    const L = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]);
    const m = new THREE.Mesh(shipGeometry(s.kind, L), mat);
    m.position.set((s.a[0] + s.b[0]) / 2, 0, (s.a[1] + s.b[1]) / 2);
    m.rotation.y = Math.atan2(-(s.b[0] - s.a[0]), -(s.b[1] - s.a[1]));
    m.castShadow = m.receiveShadow = true;
    g.add(m);
  }
  return g;
}

// Statki z filmu przelotu, ustawione wg ortofotomapy (metry lokalne). Te same dane czyta scripts/prep_area.py (woda pod kadłubami).
import shipsData from '../data/ships.json';
export const SHIPS = shipsData as ShipSpec[];
