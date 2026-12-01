import * as THREE from 'three';
import { Batcher } from '../objects/batch';

// Struktury z OSM (man_made=crane/silo/storage_tank/chimney/tower) jako modele:
// dźwig portalowy (jak na nabrzeżach portu i stoczni), zbiorniki, silosy, kominy.

export interface Structure { k: string; at: [number, number]; o?: [number, number][]; h?: number; n?: string }

const CRANE_COL = [0x3f9a5a, 0x2e8b57, 0xd8b23a, 0xe0b52a, 0x5f8f6a, 0xcfcab9];

export function buildStructures(list: Structure[], heightAt: (x: number, z: number) => number, rng: () => number) {
  const b = new Batcher();
  const box = new THREE.BoxGeometry(1, 1, 1), cyl = new THREE.CylinderGeometry(1, 1, 1, 20);
  const paint = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, metalness: 0.3 });
  b.register('steel', box, paint);
  b.register('tank', cyl, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.45, metalness: 0.2 }));
  b.register('tankTop', new THREE.SphereGeometry(1, 20, 6, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 }));
  b.register('brick', box, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 }));
  b.register('chimney', new THREE.CylinderGeometry(0.6, 1, 1, 14), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 }));
  const waterDir = (x: number, z: number): number => {
    let best = 0, bd = 1e9;
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      for (let r = 8; r <= 60; r += 8) if (heightAt(x + Math.cos(a) * r, z + Math.sin(a) * r) < -0.5) { if (r < bd) { bd = r; best = a; } break; }
    }
    return best;
  };
  const counts: Record<string, number> = {};
  for (const s of list) {
    const [x, z] = s.at; const g = Math.max(0.6, heightAt(x, z));
    counts[s.k] = (counts[s.k] ?? 0) + 1;
    if (s.k === 'crane') {
      // dźwig portalowy: portal na 4 nogach, kabina, wysięgnik skierowany nad wodę
      const a = waterDir(x, z), c = CRANE_COL[Math.floor(rng() * CRANE_COL.length)];
      const ca = Math.cos(a), sa = Math.sin(a);
      for (const [lx, lz] of [[-4, -4], [4, -4], [-4, 4], [4, 4]]) b.add('steel', { x: x + lx, y: g + 4, z: z + lz }, 0, { x: 0.6, y: 8, z: 0.6 }, c);
      b.add('steel', { x, y: g + 8.3, z }, 0, { x: 9, y: 0.8, z: 9 }, c);
      b.add('steel', { x, y: g + 11, z }, -a, { x: 3, y: 5, z: 2.6 }, c);                         // wieża
      b.add('steel', { x: x - ca * 1.5, y: g + 13.8, z: z - sa * 1.5 }, -a, { x: 4.2, y: 2.6, z: 3 }, 0xe8e6e0); // kabina/maszynownia
      const L = 30, tilt = 0.5;
      b.add('steel', { x: x + ca * (L / 2) * Math.cos(tilt), y: g + 14 + (L / 2) * Math.sin(tilt), z: z + sa * (L / 2) * Math.cos(tilt) }, -a, { x: L, y: 0.9, z: 0.9 }, c, 0, tilt);
      b.add('steel', { x: x + ca * L * Math.cos(tilt) + ca * 2, y: g + 14 + L * Math.sin(tilt) - 1, z: z + sa * L * Math.cos(tilt) + sa * 2 }, -a, { x: 5, y: 0.6, z: 0.6 }, c);
      b.add('steel', { x: x - ca * 4, y: g + 16, z: z - sa * 4 }, -a, { x: 3, y: 2, z: 2 }, 0x50565a);  // przeciwwaga
    } else if (s.k === 'storage_tank') {
      let r = 10; if (s.o && s.o.length > 3) { let m = 0; for (const [px, pz] of s.o) m = Math.max(m, Math.hypot(px - x, pz - z)); r = Math.max(3, Math.min(m, 30)); }
      const h = s.h ?? Math.min(18, r * 1.1);
      b.add('tank', { x, y: g + h / 2, z }, 0, { x: r, y: h, z: r }, rng() < 0.85 ? 0xf2f2ef : 0xc9b58a);
      b.add('tankTop', { x, y: g + h, z }, 0, { x: r, y: r * 0.12, z: r }, 0xe8e8e4);
    } else if (s.k === 'silo') {
      let r = 4; if (s.o && s.o.length > 3) { let m = 0; for (const [px, pz] of s.o) m = Math.max(m, Math.hypot(px - x, pz - z)); r = Math.max(2, Math.min(m, 14)); }
      const h = s.h ?? 26;
      b.add('tank', { x, y: g + h / 2, z }, 0, { x: r, y: h, z: r }, 0xd8d6d0);
      b.add('tankTop', { x, y: g + h, z }, 0, { x: r, y: r * 0.4, z: r }, 0xbfbdb6);
    } else if (s.k === 'chimney') {
      const h = s.h ?? 60;
      b.add('chimney', { x, y: g + h / 2, z }, 0, { x: 2, y: h, z: 2 }, 0xa65d44);
      for (const f of [0.92, 0.8]) b.add('chimney', { x, y: g + h * f, z }, 0, { x: 1.5 + (1 - f) * 2, y: h * 0.04, z: 1.5 + (1 - f) * 2 }, 0xf2f2f2);
    }
  }
  const grp = b.build(); grp.name = 'struktury';
  console.info('struktury:', counts);
  return grp;
}
