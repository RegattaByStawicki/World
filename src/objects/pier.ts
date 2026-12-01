import * as THREE from 'three';
import { Batcher } from './batch';

// Pomosty: wąskie deski na palach / na pływakach, w prawdziwej szerokości.
// Każdy element to instancja jednej geometrii — tysiące desek kosztują kilka draw calli.

export const pierMaterials = (() => {
  const wood = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 });
  const pile = new THREE.MeshStandardMaterial({ color: 0x5b4a3a, roughness: 0.95 });
  const steel = new THREE.MeshStandardMaterial({ color: 0x8d949a, roughness: 0.5, metalness: 0.6 });
  const float = new THREE.MeshStandardMaterial({ color: 0x3a3f44, roughness: 0.8 });
  const white = new THREE.MeshStandardMaterial({ color: 0xf1f1ee, roughness: 0.6 });
  const concrete = new THREE.MeshStandardMaterial({ color: 0xb9b4aa, roughness: 0.95 });
  const buoy = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 });
  return { wood, pile, steel, float, white, concrete, buoy };
})();

export function registerPierParts(b: Batcher) {
  const M = pierMaterials;
  b.register('board', new THREE.BoxGeometry(1, 1, 1), M.wood);
  b.register('beam', new THREE.BoxGeometry(1, 1, 1), M.pile);
  b.register('pile', new THREE.CylinderGeometry(1, 1, 1, 8), M.pile);
  b.register('guidepile', new THREE.CylinderGeometry(1, 1, 1, 10), M.steel);
  b.register('float', new THREE.BoxGeometry(1, 1, 1), M.float);
  b.register('cleat', new THREE.BoxGeometry(1, 1, 1), M.steel, false);
  b.register('pedestal', new THREE.BoxGeometry(1, 1, 1), M.white);
  b.register('buoy', new THREE.SphereGeometry(1, 10, 8), M.buoy);
  b.register('quay', new THREE.BoxGeometry(1, 1, 1), M.concrete);
  b.register('bollard', new THREE.CylinderGeometry(1, 1.15, 1, 10), M.float);
}

export interface PierSpec {
  a: [number, number]; b: [number, number];
  width: number;
  type: 'fixed' | 'floating';
  deck?: number;          // wysokość górnej powierzchni pokładu
  slots?: { left?: boolean; right?: boolean; spacing?: number; skipStart?: number; skipEnd?: number };
  pedestals?: boolean;
}

export interface Berth { x: number; z: number; heading: number; maxLen: number }

const WOOD = [0x9a7a58, 0x8d6e4f, 0xa58463, 0x917354, 0x86684b];

export function buildPier(b: Batcher, s: PierSpec, rng: () => number): Berth[] {
  const [ax, az] = s.a, [bx, bz] = s.b;
  const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz);
  const ux = dx / L, uz = dz / L;          // oś pomostu
  const nx = -uz, nz = ux;                 // normalna (lewa strona)
  const rotY = Math.atan2(-dz, dx);        // obrót tak, żeby lokalne x = oś
  const deck = s.deck ?? (s.type === 'floating' ? 0.45 : 0.95);
  const W = s.width;
  const P = (t: number, o: number, y: number) => ({ x: ax + ux * t + nx * o, y, z: az + uz * t + nz * o });

  // deski poprzeczne 14 cm z 2 cm szczeliną
  const pitch = 0.16, bw = 0.14, th = 0.04;
  for (let t = pitch / 2; t < L; t += pitch) {
    const c = WOOD[Math.floor(rng() * WOOD.length)];
    b.add('board', P(t, 0, deck - th / 2), rotY, { x: bw, y: th, z: W * (0.985 + rng() * 0.03) }, c);
  }
  // podłużnice i listwy odbojowe
  for (const o of [-W / 2 + 0.06, W / 2 - 0.06]) b.add('beam', P(L / 2, o, deck - th - 0.1), rotY, { x: L, y: 0.2, z: 0.1 });
  for (const o of [-W / 2 - 0.04, W / 2 + 0.04]) b.add('beam', P(L / 2, o, deck - 0.12), rotY, { x: L, y: 0.2, z: 0.08 }, 0x6b5848);

  if (s.type === 'fixed') {
    const n = Math.max(2, Math.round(L / 3) + 1);
    for (let i = 0; i < n; i++) {
      const t = (i / (n - 1)) * L;
      for (const o of [-W / 2 + 0.12, W / 2 - 0.12]) {
        const top = deck - th, bot = -3;
        b.add('pile', P(t, o, (top + bot) / 2), 0, { x: 0.13, y: top - bot, z: 0.13 });
      }
      b.add('beam', P(t, 0, deck - th - 0.25), rotY + Math.PI / 2, { x: W, y: 0.16, z: 0.12 });
    }
  } else {
    // pływaki pod całą długością + pale prowadzące co ~18 m
    b.add('float', P(L / 2, 0, deck - th - 0.32), rotY, { x: L, y: 0.55, z: W * 0.92 });
    const n = Math.max(2, Math.round(L / 18) + 1);
    for (let i = 0; i < n; i++) {
      const t = 1 + (i / (n - 1)) * (L - 2), side = i % 2 ? 1 : -1;
      b.add('guidepile', P(t, side * (W / 2 + 0.22), (deck + 1.6 - 3) / 2), 0, { x: 0.16, y: deck + 1.6 + 3, z: 0.16 });
    }
  }

  // knagi + słupki z prądem/wodą
  const spacing = s.slots?.spacing ?? 3.9;
  for (let t = spacing / 2; t < L; t += spacing) for (const o of [-W / 2 + 0.1, W / 2 - 0.1]) b.add('cleat', P(t, o, deck + 0.04), rotY, { x: 0.25, y: 0.07, z: 0.07 });
  if (s.pedestals !== false) for (let t = 8; t < L - 4; t += 14) {
    b.add('pedestal', P(t, 0, deck + 0.5), rotY, { x: 0.28, y: 1.0, z: 0.22 });
  }

  // miejsca postojowe (dziobem do pomostu, rufą do boi)
  const berths: Berth[] = [];
  const sl = s.slots;
  if (sl) {
    const t0 = sl.skipStart ?? 2, t1 = L - (sl.skipEnd ?? 1);
    for (const side of [1, -1]) {
      if ((side === 1 && !sl.left) || (side === -1 && !sl.right)) continue;
      for (let t = t0 + spacing / 2; t < t1; t += spacing) {
        const off = side * (W / 2 + 0.7);
        const p = P(t, off, 0);
        // kierunek dziobu: w stronę pomostu
        const hx = -nx * side, hz = -nz * side;
        berths.push({ x: p.x, z: p.z, heading: Math.atan2(-hx, -hz), maxLen: 12 });
        // boja rufowa
        if (rng() < 0.45) { const bp = P(t, side * (W / 2 + 13), 0.05); b.add('buoy', bp, 0, { x: 0.2, y: 0.18, z: 0.2 }, rng() < 0.6 ? 0xf3f3f3 : 0xff7a1a); }
      }
    }
  }
  return berths;
}

/** Nabrzeże betonowe wzdłuż linii brzegu + polery. */
export function buildQuay(b: Batcher, pts: [number, number][], top = 0.9, rng: () => number) {
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
    const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz), rot = Math.atan2(-dz, dx);
    const nx = dz / L, nz = -dx / L; // w stronę wody (na północ dla linii W->E)
    const cx = (ax + bx) / 2 + nx * 0.25, cz = (az + bz) / 2 + nz * 0.25;
    b.add('quay', { x: cx, y: (top - 2.2) / 2 + 0.02, z: cz }, rot, { x: L + 0.6, y: top + 2.2, z: 0.6 });
    b.add('quay', { x: cx, y: top + 0.08, z: cz }, rot, { x: L + 0.6, y: 0.16, z: 0.7 }, 0xd8d4ca);
    for (let t = 4; t < L; t += 9) {
      b.add('bollard', { x: ax + dx * t / L + nx * 0.2, y: top + 0.28, z: az + dz * t / L + nz * 0.2 }, 0, { x: 0.14, y: 0.4, z: 0.14 });
    }
  }
  void rng;
}
