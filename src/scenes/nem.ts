import * as THREE from 'three';
import { Batcher } from '../objects/batch';
import { registerPierParts, buildPier, type Berth } from '../objects/pier';
import { placeYachts, type Seg } from '../objects/fleet';
import { addSegs } from '../sail/colliders';
import { Geo } from './hero';

// North East Marina (Łasztownia, basen przy Wałach): pływające pomosty z palcami, motorówki i jachty,
// pływające domy, pływający budynek mariny z panelami słonecznymi, latarnie i polery na bulwarach.
// Układ zmierzony na ortofoto GUGiK 0,125 m (2025) w układzie obróconym: środek (-4330, -3445), θ = -34°,
// u — wzdłuż basenu (na wschód), v — w poprzek (na południe). NMPT jest starszy od mariny, więc pomosty tylko z ortofoto.

const CX = -4330, CZ = -3445, TH = (-34 * Math.PI) / 180, CS = Math.cos(TH), SN = Math.sin(TH);
const W = (u: number, v: number): [number, number] => [CX + u * CS - v * SN, CZ + u * SN + v * CS];

// pomosty pływające: [u0, v0, u1, v1, szerokość, miejsca po bokach]
const PIERS: [number, number, number, number, number, boolean][] = [
  [-60, -25.6, 70, -28.6, 2.8, false],        // pomost główny wzdłuż północnego nabrzeża
  [-5, -25.5, -10, -2, 2.2, true],            // palce od północy
  [29.4, -26.6, 21.9, 0.6, 2.2, true],
  [62.5, -28.4, 53.8, 3.8, 2.2, true],
  [-53.8, 43.8, -46.9, 16.9, 2.4, false],     // od południowego bulwaru: S1 z dwoma ramionami
  [-60, 16.4, -33.5, 16.4, 2.0, true],
  [-63, 31.2, -36.3, 31.2, 2.0, true],
  [12.5, 52.5, 20, 25.6, 2.4, false],         // S2 z ramionami
  [6.9, 26.9, 33.8, 26.9, 2.0, true],
  [16.3, 40, 30, 40, 1.8, true],
];
// pływające domy: [u0, u1, v0, v1]
const HOUSES: [number, number, number, number][] = [[3.8, 16.2, 31.3, 35.9], [3.8, 16.2, 36.6, 41.2], [73.8, 83.8, 27.5, 32.4], [74.4, 82.5, 33.1, 38.0], [69.4, 80, 40.6, 51.9]];
// pływający budynek mariny: platforma i bryła
const OFFICE = { plat: [-82.5, -56.9, -24.5, -10] as const, body: [-81.9, -60.7, -22, -13.3] as const };
// krawędzie bulwarów (do latarni i polerów)
const QUAYS: [number, number][][] = [[[-40, -30], [70, -32.3]], [[-70, 45.3], [80, 62.2]]];

export function buildNEM(heightAt: (x: number, z: number) => number, uTime: { value: number }, rng: () => number, env: THREE.Texture | null) {
  const root = new THREE.Group(); root.name = 'north-east-marina';
  const isWater = (x: number, z: number) => heightAt(x, z) < -0.6;
  const b = new Batcher(); registerPierParts(b);
  const berths: Berth[] = [], segs: Seg[] = [];
  for (const [u0, v0, u1, v1, w, slots] of PIERS) {
    const a = W(u0, v0), c = W(u1, v1);
    segs.push({ a, b: c, width: w });
    const got = buildPier(b, { a, b: c, width: w, type: 'floating', slots: slots ? { left: true, right: true, skipStart: 1.2, skipEnd: 0.8, spacing: 4.2 } : undefined, pedestals: true }, rng);
    berths.push(...got);
    // krótkie palce co dwa miejsca (boksy na dwie łodzie)
    if (slots) {
      const L = Math.hypot(c[0] - a[0], c[1] - a[1]), ux = (c[0] - a[0]) / L, uz = (c[1] - a[1]) / L, nx = -uz, nz = ux;
      for (let t = 1.2; t < L - 0.8; t += 8.4) for (const s of [1, -1]) {
        const p0: [number, number] = [a[0] + ux * t + nx * s * (w / 2), a[1] + uz * t + nz * s * (w / 2)];
        const p1: [number, number] = [p0[0] + nx * s * 7.5, p0[1] + nz * s * 7.5];
        if (!isWater(p1[0], p1[1])) continue;
        segs.push({ a: p0, b: p1, width: 0.6 });
        buildPier(b, { a: p0, b: p1, width: 0.6, type: 'floating', pedestals: false }, rng);
      }
    }
  }
  addSegs(segs);
  const fleet = placeYachts(berths, segs, isWater, rng, uTime, 0.8, 0.78);
  root.add(fleet.group);

  // --- pływające domy i budynek mariny ---
  const G = new Geo(), glass = new Geo(), solar = new Geo();
  const cFloat = new THREE.Color(0x3b4045), cWall = new THREE.Color(0xe9ebec), cWood = new THREE.Color(0x8a6a4c), cDark = new THREE.Color(0x2b3035), cTrim = new THREE.Color(0xcfd3d6);
  const T: [number, number] = [CS, SN], N: [number, number] = [-SN, CS];
  const blk = (u0: number, u1: number, v0: number, v1: number, y0: number, y1: number, c: THREE.Color, to = G) => to.box(W(u0, v0), T, N, 0, u1 - u0, y0, y1, 0, v1 - v0, c, true);
  const house = (u0: number, u1: number, v0: number, v1: number, floors: number) => {
    blk(u0, u1, v0, v1, -0.5, 0.45, cFloat);                                        // ponton
    blk(u0 + 0.2, u1 - 0.2, v0 + 0.2, v1 - 0.2, 0.45, 0.5, cWood);                  // taras (deska)
    const iu0 = u0 + 1.2, iu1 = u1 - 1.0, iv0 = v0 + 0.8, iv1 = v1 - 0.8;
    for (let f = 0; f < floors; f++) {
      const y0 = 0.5 + f * 3.0, y1 = y0 + 2.9, sh = f ? 0.6 : 0;
      blk(iu0 + sh, iu1 - sh * 0.3, iv0 + sh * 0.3, iv1 - sh * 0.3, y0, y1, f ? cWall : cWood);
      // przeszklenia na dłuższych bokach
      for (const v of [iv0 + sh * 0.3 - 0.03, iv1 - sh * 0.3 + 0.03]) {
        for (let u = iu0 + sh + 0.6; u < iu1 - sh * 0.3 - 1.2; u += 2.2) glass.box(W(u, v), T, N, 0, 1.6, y0 + 0.4, y1 - 0.3, -0.02, 0.02, cDark, true);
      }
      blk(iu0 + sh - 0.25, iu1 - sh * 0.3 + 0.25, iv0 + sh * 0.3 - 0.25, iv1 - sh * 0.3 + 0.25, y1, y1 + 0.18, cTrim);   // okap / płaski dach
    }
    // panele słoneczne na dachu
    const yr = 0.5 + floors * 3.0 + 0.2;
    for (let u = iu0 + 0.6; u < iu1 - 1.6; u += 1.8) solar.box(W(u, iv0 + 0.6), T, N, 0, 1.6, yr, yr + 0.08, 0, iv1 - iv0 - 1.2, cDark, true);
    // reling tarasu
    for (const v of [v0 + 0.25, v1 - 0.25]) blk(u0 + 0.2, u1 - 0.2, v - 0.03, v + 0.03, 1.4, 1.46, cTrim);
  };
  for (const [u0, u1, v0, v1] of HOUSES) house(u0, u1, v0, v1, (u1 - u0) * (v1 - v0) > 90 ? 2 : 1);
  {
    const [pu0, pu1, pv0, pv1] = OFFICE.plat, [bu0, bu1, bv0, bv1] = OFFICE.body;
    blk(pu0, pu1, pv0, pv1, -0.6, 0.5, cFloat);
    blk(pu0 + 0.1, pu1 - 0.1, pv0 + 0.1, pv1 - 0.1, 0.5, 0.56, cWood);
    blk(bu0, bu1, bv0, bv1, 0.56, 3.6, cWall);
    blk(bu0 + 1.5, bu1 - 2.5, bv0 + 1.0, bv1 - 1.0, 3.6, 6.4, cWall);
    for (const [u0, u1, v0, v1, y0, y1] of [[bu0, bu1, bv0, bv1, 3.6, 3.85], [bu0 + 1.3, bu1 - 2.3, bv0 + 0.8, bv1 - 0.8, 6.4, 6.65]] as [number, number, number, number, number, number][]) blk(u0 - 0.3, u1 + 0.3, v0 - 0.3, v1 + 0.3, y0, y1, cTrim);
    for (const [v, y0, y1, ua, ub] of [[bv0 - 0.03, 1.0, 3.2, bu0 + 0.8, bu1 - 0.8], [bv1 + 0.03, 1.0, 3.2, bu0 + 0.8, bu1 - 0.8], [bv0 + 0.97, 4.0, 6.1, bu0 + 2.2, bu1 - 3.2], [bv1 - 0.97, 4.0, 6.1, bu0 + 2.2, bu1 - 3.2]] as [number, number, number, number, number][]) {
      for (let u = ua; u < ub - 1; u += 2.4) glass.box(W(u, v), T, N, 0, 2.0, y0, y1, -0.02, 0.02, cDark, true);
    }
    for (let u = bu0 + 0.5; u < bu1 - 1.5; u += 1.75) solar.box(W(u, bv0 + 0.5), T, N, 0, 1.6, 3.95, 4.3, 0, (bv1 - bv0) * 0.28, cDark, true);
    for (let u = bu0 + 2; u < bu1 - 3; u += 1.75) solar.box(W(u, bv0 + 1.3), T, N, 0, 1.6, 6.75, 7.0, 0, bv1 - bv0 - 2.6, cDark, true);
    // maszt z flagami
    blk(pu1 - 1.2, pu1 - 1.05, pv0 + 1.0, pv0 + 1.15, 0.5, 9.5, cTrim);
    blk(pu1 - 1.1, pu1 - 1.1 + 1.6, pv0 + 1.05, pv0 + 1.1, 8.5, 9.4, new THREE.Color(0x2a5fa8));
  }
  // --- bulwary: nowoczesne latarnie co 18 m, polery co 9 m ---
  for (const [[u0, v0], [u1, v1]] of QUAYS) {
    const L = Math.hypot(u1 - u0, v1 - v0);
    for (let t = 4; t < L; t += 9) {
      const u = u0 + ((u1 - u0) * t) / L, v = v0 + ((v1 - v0) * t) / L, [x, z] = W(u, v), y = Math.max(0.6, heightAt(x, z));
      b.add('bollard', { x, y: y + 0.28, z }, 0, { x: 0.15, y: 0.42, z: 0.15 });
      if (Math.round(t / 9) % 2 === 0) {
        const [lx, lz] = W(u, v + (v0 > 0 ? 3 : -3)), ly = Math.max(0.6, heightAt(lx, lz));
        G.box([lx, lz], T, N, -0.07, 0.07, ly, ly + 6.0, -0.07, 0.07, cDark, true);
        G.box([lx, lz], T, N, -0.45, 0.45, ly + 6.0, ly + 6.15, -0.2, 0.2, cDark, true);
        glass.box([lx, lz], T, N, -0.4, 0.4, ly + 5.95, ly + 6.0, -0.15, 0.15, new THREE.Color(0xfff3d0), true);
      }
    }
  }
  root.add(b.build());
  const mk = (g: Geo, m: THREE.Material, sh = true) => { if (!g.pos.length) return; const me = new THREE.Mesh(g.build(), m); me.castShadow = sh; me.receiveShadow = true; root.add(me); };
  mk(G, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 }));
  mk(glass, new THREE.MeshStandardMaterial({ color: 0x24323b, roughness: 0.06, metalness: 0.85, envMap: env, envMapIntensity: 0.9 }), false);
  mk(solar, new THREE.MeshStandardMaterial({ color: 0x1d2a44, roughness: 0.2, metalness: 0.5, envMap: env, envMapIntensity: 0.6 }));
  return root;
}
