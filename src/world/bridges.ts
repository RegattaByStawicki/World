import * as THREE from 'three';
import { Batcher } from '../objects/batch';

// Mosty z OSM: pomost z rampami na końcach, nawierzchnia, bariery, filary nad wodą; mosty kolejowe z kratownicą.

export interface Bridge { pts: [number, number][]; kind: string; width: number; deck: number; name?: string }

export function buildBridges(list: Bridge[], heightAt: (x: number, z: number) => number) {
  const b = new Batcher();
  const box = new THREE.BoxGeometry(1, 1, 1);
  b.register('deck', box, new THREE.MeshStandardMaterial({ color: 0xa9a59d, roughness: 0.9 }));
  b.register('asphalt', box, new THREE.MeshStandardMaterial({ color: 0x3c3f42, roughness: 0.95 }), false);
  b.register('rail', box, new THREE.MeshStandardMaterial({ color: 0x8b9196, metalness: 0.5, roughness: 0.5 }), false);
  b.register('truss', box, new THREE.MeshStandardMaterial({ color: 0x4d5a5f, metalness: 0.4, roughness: 0.6 }));
  b.register('ballast', box, new THREE.MeshStandardMaterial({ color: 0x6b5d4f, roughness: 1 }), false);
  b.register('pillar', new THREE.CylinderGeometry(1, 1, 1, 12), new THREE.MeshStandardMaterial({ color: 0x9a968d, roughness: 0.95 }));
  let segs = 0;
  for (const br of list) {
    const P = br.pts; if (P.length < 2) continue;
    const cum = [0]; for (let i = 1; i < P.length; i++) cum.push(cum[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
    const L = cum[cum.length - 1]; if (L < 8) continue;
    const g0 = Math.max(0.6, heightAt(P[0][0], P[0][1])), g1 = Math.max(0.6, heightAt(P[P.length - 1][0], P[P.length - 1][1]));
    const ramp = Math.min(45, L * 0.28);
    const H = br.deck;
    const yAt = (s: number) => {
      const a = THREE.MathUtils.smoothstep(s, 0, ramp), c = THREE.MathUtils.smoothstep(L - s, 0, ramp);
      const base = g0 + (g1 - g0) * (s / L);
      return base + (Math.max(H, base + 1) - base) * Math.min(a, c);
    };
    const W = br.width, rail = br.kind === 'rail', foot = ['footway', 'cycleway', 'path', 'pedestrian'].includes(br.kind);
    // gęstsze próbkowanie, żeby rampy były gładkie
    const samples: { x: number; z: number; s: number }[] = [];
    for (let i = 0; i < P.length - 1; i++) {
      const n = Math.max(1, Math.ceil((cum[i + 1] - cum[i]) / 12));
      for (let k = 0; k < n; k++) { const t = k / n; samples.push({ x: P[i][0] + (P[i + 1][0] - P[i][0]) * t, z: P[i][1] + (P[i + 1][1] - P[i][1]) * t, s: cum[i] + (cum[i + 1] - cum[i]) * t }); }
    }
    samples.push({ x: P[P.length - 1][0], z: P[P.length - 1][1], s: L });
    let nextPillar = ramp * 0.6;
    for (let i = 0; i < samples.length - 1; i++) {
      const a = samples[i], c = samples[i + 1];
      const ya = yAt(a.s), yc = yAt(c.s);
      const dx = c.x - a.x, dz = c.z - a.z, hl = Math.hypot(dx, dz); if (hl < 0.2) continue;
      const len = Math.hypot(hl, yc - ya), rotY = Math.atan2(-dz, dx), rotZ = Math.atan2(yc - ya, hl);
      const mid = { x: (a.x + c.x) / 2, y: (ya + yc) / 2, z: (a.z + c.z) / 2 };
      const nx = -dz / hl, nz = dx / hl;
      const off = (o: number, dy = 0) => ({ x: mid.x + nx * o, y: mid.y + dy, z: mid.z + nz * o });
      const th = foot ? 0.5 : 1.3;
      b.add('deck', off(0, -th / 2), rotY, { x: len + 0.3, y: th, z: W }, undefined, 0, rotZ);
      if (rail) {
        b.add('ballast', off(0, 0.2), rotY, { x: len + 0.3, y: 0.4, z: W * 0.7 }, undefined, 0, rotZ);
        for (const o of [-W / 2 + 0.2, W / 2 - 0.2]) {           // kratownica: pas górny + dolny
          b.add('truss', off(o, 4.2), rotY, { x: len + 0.3, y: 0.5, z: 0.45 }, undefined, 0, rotZ);
          b.add('truss', off(o, 0.4), rotY, { x: len + 0.3, y: 0.8, z: 0.45 }, undefined, 0, rotZ);
        }
      } else {
        if (!foot) b.add('asphalt', off(0, 0.03), rotY, { x: len + 0.3, y: 0.06, z: W - 1.6 }, undefined, 0, rotZ);
        for (const o of [-W / 2 + 0.1, W / 2 - 0.1]) b.add('rail', off(o, 0.6), rotY, { x: len + 0.3, y: 0.08, z: 0.08 }, undefined, 0, rotZ);
        for (const o of [-W / 2 + 0.1, W / 2 - 0.1]) b.add('rail', off(o, 0.3), rotY, { x: len + 0.3, y: 0.5, z: 0.05 }, 0x6f757a, 0, rotZ);
      }
      // filary i słupki kratownicy
      while (nextPillar < c.s && nextPillar < L - ramp * 0.6) {
        const t = (nextPillar - a.s) / Math.max(0.01, c.s - a.s);
        const x = a.x + dx * t, z = a.z + dz * t, y = yAt(nextPillar);
        if (y - Math.max(heightAt(x, z), -3) > 2.5) {
          const bot = -4, top = y - (foot ? 0.5 : 1.3);
          const pr = foot ? 0.35 : rail ? 1.1 : 0.9;
          const offs = W > 9 ? [-W * 0.3, W * 0.3] : [0];
          for (const o of offs) b.add('pillar', { x: x + nx * o, y: (top + bot) / 2, z: z + nz * o }, 0, { x: pr, y: top - bot, z: pr });
          if (rail) for (const o of [-W / 2 + 0.2, W / 2 - 0.2]) b.add('truss', { x: x + nx * o, y: y + 2.3, z: z + nz * o }, rotY, { x: 0.35, y: 3.8, z: 0.4 });
        }
        nextPillar += foot ? 18 : rail ? 22 : 32;
      }
      if (rail) { // ukośne krzyżulce co segment
        for (const o of [-W / 2 + 0.2, W / 2 - 0.2]) b.add('truss', off(o, 2.3), rotY, { x: Math.hypot(len, 3.8) * 0.98, y: 0.25, z: 0.3 }, undefined, 0, rotZ + Math.atan2(3.8, len) * (i % 2 ? 1 : -1));
      }
      segs++;
    }
  }
  const g = b.build(); g.name = 'mosty';
  console.info('mosty:', list.length, 'segmentów', segs);
  return g;
}
