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
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('normal', new THREE.BufferAttribute(gridNormals(pos, W, H), 3));
  const mat = new THREE.MeshStandardMaterial({ map: ortho, roughness: 0.96, metalness: 0 });
  const mesh = new THREE.Mesh(g, mat); g.setDrawRange(0, 0);         // rysują tylko fragmenty (dzieci)
  const parts: Part[] = [];
  for (let j = 0; j < H - 1; j += CH) for (let i = 0; i < W - 1; i += CH) {
    const m = new THREE.Mesh(new THREE.BufferGeometry(), mat); m.receiveShadow = true; m.visible = false; m.name = 'okolica'; m.matrixAutoUpdate = false;
    for (const k of ['position', 'uv', 'normal']) m.geometry.setAttribute(k, g.getAttribute(k)); mesh.add(m);
    parts.push({ m, i, j, step: 0, ver: -1, x: (pos[(j * W + i) * 3] + pos[(Math.min(H - 1, j + CH) * W + Math.min(W - 1, i + CH)) * 3]) / 2, z: (pos[(j * W + i) * 3 + 2] + pos[(Math.min(H - 1, j + CH) * W + Math.min(W - 1, i + CH)) * 3 + 2]) / 2 });
  }
  GRIDS.push({ mesh, W, H, parts });
  return mesh;
}

// Siatka terenu podzielona na fragmenty 48×48 oczek: rysowane tylko widoczne, w gęstości zależnej od odległości,
// bez oczek leżących pod wodą (wcześniej dwie siatki okolicy miały razem ponad 1,2 mln trójkątów w każdej klatce).
const CH = 48;
interface Part { geo?: Record<number, THREE.BufferGeometry | null>; m: THREE.Mesh; i: number; j: number; step: number; ver: number; x: number; z: number }
const GRIDS: { mesh: THREE.Mesh; W: number; H: number; parts: Part[] }[] = [];
function gridNormals(p: Float32Array, W: number, H: number) {
  const n = new Float32Array(p.length), y = (i: number, j: number) => p[(Math.min(H - 1, Math.max(0, j)) * W + Math.min(W - 1, Math.max(0, i))) * 3 + 1], dx = p[3] - p[0], dz = p[W * 3 + 2] - p[2];
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const a = -(y(i + 1, j) - y(i - 1, j)) / (2 * dx), b = -(y(i, j + 1) - y(i, j - 1)) / (2 * dz), l = 1 / Math.hypot(a, 1, b), o = (j * W + i) * 3; n[o] = a * l; n[o + 1] = l; n[o + 2] = b * l; }
  return n;
}
let lastT = 0;
export function updateTerrain(cam: THREE.Vector3) {
  const now = performance.now(); if (now - lastT < 200) return; const first = !lastT; lastT = now; let built = 0;
  for (const g of GRIDS) {
    if (!g.mesh.visible) continue;
    const pos = g.mesh.geometry.getAttribute('position') as THREE.BufferAttribute, P = pos.array as Float32Array, { W, H } = g;
    for (const c of g.parts) {
      const d = Math.max(0, Math.hypot(c.x - cam.x, c.z - cam.z, Math.max(0, cam.y - 60)) - CH * 0.7 * Math.abs(P[3] - P[0])), step = d < 260 ? 1 : d < 900 ? 2 : d < 2600 ? 4 : 8;
      if ((step === c.step && c.ver === pos.version) || (built > 10 && !first)) continue;
      if (c.ver !== pos.version || !c.geo) c.geo = {};
      if (step in c.geo) { const G = c.geo[step]; c.step = step; c.m.visible = !!G; if (G) c.m.geometry = G; continue; }
      built++;
      const ix: number[] = [], i1 = Math.min(W - 1, c.i + CH), j1 = Math.min(H - 1, c.j + CH);
      for (let j = c.j; j < j1; j += step) for (let i = c.i; i < i1; i += step) {
        const ib = Math.min(i1, i + step), jb = Math.min(j1, j + step), a = j * W + i, b = j * W + ib, e = jb * W + i, f = jb * W + ib;
        if (P[a * 3 + 1] < -1 && P[b * 3 + 1] < -1 && P[e * 3 + 1] < -1 && P[f * 3 + 1] < -1) continue; ix.push(a, e, b, b, e, f);
      }
      c.step = step; c.ver = pos.version; c.m.visible = ix.length > 0; c.geo[step] = null; if (!ix.length) continue;
      const G = new THREE.BufferGeometry(); for (const k of ['position', 'uv', 'normal']) G.setAttribute(k, g.mesh.geometry.getAttribute(k)); G.setIndex(new THREE.Uint32BufferAttribute(ix, 1));
      const bx = new THREE.Box3(), v = new THREE.Vector3(); for (const k of ix) bx.expandByPoint(v.fromBufferAttribute(pos, k)); G.boundingBox = bx; G.boundingSphere = bx.getBoundingSphere(new THREE.Sphere());
      c.geo[step] = G; c.m.geometry = G;
    }
  }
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
