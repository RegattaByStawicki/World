import * as THREE from 'three';
import type { Layer, Extent } from '../core/geo';

export interface HeightField { w: number; h: number; data: Uint8ClampedArray; layer: Layer }

/** Wysokość terenu (m) w punkcie (x,z) z heightmapy — interpolacja dwuliniowa. */
export function sampleHeight(f: HeightField, x: number, z: number): number | null {
  const e = f.layer.extent;
  const u = (x - e.x0) / (e.x1 - e.x0) * (f.w - 1), v = (z - e.z0) / (e.z1 - e.z0) * (f.h - 1);
  if (u < 0 || v < 0 || u > f.w - 1 || v > f.h - 1) return null;
  const i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j;
  const at = (a: number, b: number) => f.data[Math.min(b, f.h - 1) * f.w + Math.min(a, f.w - 1)];
  const q = (at(i, j) * (1 - fu) + at(i + 1, j) * fu) * (1 - fv) + (at(i, j + 1) * (1 - fu) + at(i + 1, j + 1) * fu) * fv;
  return f.layer.hmin + (q / 255) * (f.layer.hmax - f.layer.hmin);
}

/**
 * Siatka terenu z heightmapy, teksturowana ortofotomapą.
 * hole: obszar (np. wizytówka o wyższej rozdzielczości), w którym ten teren chowamy pod wodę.
 */
export function buildTerrain(f: HeightField, ortho: THREE.Texture, holes: Extent[] = [], range?: { i0: number; i1: number; j0: number; j1: number }) {
  const e = f.layer.extent;
  const FW = f.w, FH = f.h;
  const r = range ?? { i0: 0, i1: FW - 1, j0: 0, j1: FH - 1 };
  const W = r.i1 - r.i0 + 1, H = r.j1 - r.j0 + 1;
  const pos = new Float32Array(W * H * 3), uv = new Float32Array(W * H * 2);
  for (let jl = 0; jl < H; jl++) for (let il = 0; il < W; il++) {
    const k = jl * W + il, i = il + r.i0, j = jl + r.j0;
    const x = e.x0 + (i / (FW - 1)) * (e.x1 - e.x0), z = e.z0 + (j / (FH - 1)) * (e.z1 - e.z0);
    // brzegi heightmapy bywają zafałszowane (morfologia przy krawędzi obrazu) — bierzemy wartość z wnętrza
    const ii = Math.min(Math.max(i, 3), FW - 4), jj = Math.min(Math.max(j, 3), FH - 4);
    let y = f.layer.hmin + (f.data[jj * FW + ii] / 255) * (f.layer.hmax - f.layer.hmin);
    for (const hole of holes) if (x > hole.x0 + 2 && x < hole.x1 - 2 && z > hole.z0 + 2 && z < hole.z1 - 2) y = -6;
    pos.set([x, y, z], k * 3);
    uv.set([il / (W - 1), 1 - jl / (H - 1)], k * 2);
  }
  const idx: number[] = [];
  for (let j = 0; j < H - 1; j++) for (let i = 0; i < W - 1; i++) {
    const a = j * W + i, b = a + 1, c = a + W, d = c + 1;
    // pomijamy kwadraty całkowicie pod wodą (oszczędność trójkątów)
    if (pos[a * 3 + 1] < -1.5 && pos[b * 3 + 1] < -1.5 && pos[c * 3 + 1] < -1.5 && pos[d * 3 + 1] < -1.5) continue;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx.length > 65535 ? new THREE.Uint32BufferAttribute(idx, 1) : new THREE.Uint16BufferAttribute(idx, 1));
  g.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ map: ortho, roughness: 0.96, metalness: 0 });
  const mesh = new THREE.Mesh(g, mat);
  mesh.receiveShadow = true;
  return mesh;
}

/** Daleki ląd poza zasięgiem danych (żeby horyzont nie kończył się w próżni). */
export function buildFarLand(outer: Layer) {
  const e = outer.extent;
  const mat = new THREE.MeshStandardMaterial({ color: 0x5d6b45, roughness: 1 });
  const grp = new THREE.Group();
  const punchable: THREE.Mesh[] = [];
  const add = (x0: number, x1: number, z0: number, z1: number, step = 0) => {
    if (x1 <= x0 || z1 <= z0) return;
    const sx = step ? Math.max(1, Math.round((x1 - x0) / step)) : 1, sz = step ? Math.max(1, Math.round((z1 - z0) / step)) : 1;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, z1 - z0, sx, sz), mat);
    m.geometry.rotateX(-Math.PI / 2); m.geometry.translate((x0 + x1) / 2, 0.6, (z0 + z1) / 2);
    grp.add(m); if (step) punchable.push(m);
  };
  const R = 14000;
  add(-R, R, e.z1 - 1, R);            // południe
  // zachód: przy śródmieściu gęsta siatka, żeby obszary szczegółowe (np. Most Długi) mogły „wyciąć” w niej rzekę
  const cx0 = -5700, cz0 = Math.max(-R, -4500), cz1 = Math.min(e.z1, -1500);
  add(-R, cx0, -R, e.z1);
  add(cx0, e.x0 + 1, -R, cz0);
  add(cx0, e.x0 + 1, cz1, e.z1);
  add(cx0, e.x0 + 1, cz0, cz1, 10);
  add(e.x1 - 1, R, -R, e.z1);         // wschód
  add(-R, R, -R, e.z0 + 1);           // północ
  grp.userData.punchable = punchable;
  return grp;
}
