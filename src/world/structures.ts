import * as THREE from 'three';
import { Batcher } from '../objects/batch';
import { registerCranes, addCrane, nearManualCrane } from '../objects/cranes';

// Struktury z OSM (man_made=crane/silo/storage_tank/chimney/tower) jako modele:
// dźwig portalowy (jak na nabrzeżach portu i stoczni), zbiorniki, silosy, kominy.

export interface Structure { k: string; at: [number, number]; o?: [number, number][]; h?: number; n?: string }

const CRANE_COL = [0x3f9a5a, 0x2e8b57, 0xd8b23a, 0xe0b52a, 0x5f8f6a, 0xcfcab9];

export function buildStructures(list: Structure[], heightAt: (x: number, z: number) => number, rng: () => number, inMap3d: (x: number, z: number) => boolean = () => false, ground?: (x: number, z: number) => number | null) {
  const b = new Batcher();
  const box = new THREE.BoxGeometry(1, 1, 1), cyl = new THREE.CylinderGeometry(1, 1, 1, 20);
  const paint = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, metalness: 0.3 });
  b.register('steel', box, paint);
  b.register('tank', cyl, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.45, metalness: 0.2 }));
  b.register('tankTop', new THREE.SphereGeometry(1, 20, 6, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 }));
  b.register('brick', box, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 }));
  registerCranes(b);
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
    const [x, z] = s.at;
    if (s.k !== 'crane' && inMap3d(x, z)) continue;
    const g = ground?.(x, z) ?? Math.max(0.6, heightAt(x, z));
    counts[s.k] = (counts[s.k] ?? 0) + 1;
    if (s.k === 'crane') {
      // dźwig portalowy (wspólny model z src/objects/cranes.ts), wysięgnik nad wodę; pomijamy te, które stoją już ręcznie
      if (nearManualCrane(x, z)) continue;
      const a = waterDir(x, z), c = CRANE_COL[Math.floor(rng() * CRANE_COL.length)];
      addCrane(b, 'portal', x, g, z, Math.cos(a), Math.sin(a), c);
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
