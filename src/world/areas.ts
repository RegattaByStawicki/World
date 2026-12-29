import * as THREE from 'three';
import { dataUrl, fetchWithProgress, loadGray, loadImage } from '../core/loader';
import { QUALITY, type Layer } from '../core/geo';
import { buildTerrain, sampleHeight, type HeightField } from './terrain';
import { buildTrees } from './trees';
import { buildOsmPort, pointInPoly } from '../scenes/osmPort';
import { WALY_OVERRIDES, insideWaly } from '../scenes/waly';
import { withColliderTag, clearColliders } from '../sail/colliders';

// Obszary portów ładowane na żądanie (gdy kamera się zbliża) i zwalniane, gdy są daleko.

export interface AreaMeta extends Layer { name: string; title: string; tiles: number; motorShare?: number }
interface Loaded { trees?: ReturnType<typeof buildTrees>; meta: AreaMeta; field: HeightField; group: THREE.Group; restore: (() => void)[]; used: number }

export class AreaManager {
  private loaded = new Map<string, Loaded>();
  private loading = new Map<string, Promise<void>>();
  private toast: HTMLElement;
  private maxLoaded = QUALITY.mobile ? 2 : 4;

  constructor(
    private scene: THREE.Scene,
    private areas: AreaMeta[],
    private ctx: { rng: () => number; uTime: { value: number }; aniso: number; tex: (img: ImageBitmap | HTMLImageElement) => THREE.Texture; heightAt: (x: number, z: number) => number },
    private punch: (e: Layer['extent']) => (() => void)[],
    private onZone: (name: string, loaded: boolean) => void = () => {},
    private covers: (x: number, z: number) => boolean = () => false,
  ) {
    this.toast = document.createElement('div'); this.toast.className = 'toast'; this.toast.hidden = true;
    document.getElementById('hud')!.appendChild(this.toast);
  }

  heightAt(x: number, z: number): number | null {
    if (this.covers(x, z)) return null;
    for (const a of this.loaded.values()) { const h = sampleHeight(a.field, x, z); if (h !== null) return h; }
    return null;
  }

  find(x: number, z: number, margin = 0) {
    const c = (a: AreaMeta) => Math.hypot((a.extent.x0 + a.extent.x1) / 2 - x, (a.extent.z0 + a.extent.z1) / 2 - z);
    return this.areas.filter((a) => x > a.extent.x0 - margin && x < a.extent.x1 + margin && z > a.extent.z0 - margin && z < a.extent.z1 + margin)
      .sort((a, b) => c(a) - c(b))[0];
  }

  /** Wywoływane co klatkę: wczytuje obszar, nad którym (lub blisko którego) jest kamera. */
  update(target: THREE.Vector3, camY: number) {
    if (camY > 2500) return;
    const a = this.find(target.x, target.z, 700);
    if (a) { this.ensure(a.name); const l = this.loaded.get(a.name); if (l) l.used = performance.now(); }
  }

  ensure(name: string): Promise<void> {
    if (this.loaded.has(name)) return Promise.resolve();
    if (this.loading.has(name)) return this.loading.get(name)!;
    const meta = this.areas.find((a) => a.name === name); if (!meta) return Promise.resolve();
    const p = this.load(meta).finally(() => this.loading.delete(name));
    this.loading.set(name, p); return p;
  }

  private show(text: string | null) { this.toast.hidden = !text; if (text) this.toast.textContent = text; }

  private async load(meta: AreaMeta) {
    const base = `areas/${meta.name}/`;
    const T = meta.tiles; const fr = new Array(T * T + 2).fill(0);
    const prog = () => this.show(`Wczytywanie: ${meta.title} ${Math.round((fr.reduce((s, v) => s + v, 0) / fr.length) * 100)}%`);
    prog();
    // ile obszaru pokrywa mapa 3D — wtedy teren, drzewa i budynki są z NMPT (ortofoto obszaru niepotrzebne)
    let cov = 0; for (let a = 0; a < 10; a++) for (let c = 0; c < 10; c++) if (this.covers(meta.extent.x0 + (a + 0.5) * (meta.extent.x1 - meta.extent.x0) / 10, meta.extent.z0 + (c + 0.5) * (meta.extent.z1 - meta.extent.z0) / 10)) cov++;
    const in3d = cov > 50;
    const urls: string[] = []; if (!in3d) for (let j = 0; j < T; j++) for (let i = 0; i < T; i++) urls.push(`${base}ortho_${i}_${j}.jpg`);
    try {
      const [h, data, ...imgs] = await Promise.all([
        loadGray(dataUrl(base + 'height.png'), (f) => { fr[0] = f; prog(); }),
        fetchWithProgress(dataUrl(base + 'osm.json'), 'json', (f) => { fr[1] = f; prog(); }),
        ...urls.map((u, k) => loadImage(dataUrl(u), (f) => { fr[k + 2] = f; prog(); }, QUALITY.mobile ? 1024 : 0)),
      ]);
      this.show(`Budowanie: ${meta.title}…`);
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      const field: HeightField = { ...(h as any), layer: meta };
      const group = new THREE.Group(); group.name = 'area:' + meta.name;
      const gw = field.w, gh = field.h;
      for (let j = 0; j < T && !in3d; j++) for (let i = 0; i < T; i++) {
        const range = { i0: Math.floor(i * (gw - 1) / T), i1: Math.floor((i + 1) * (gw - 1) / T), j0: Math.floor(j * (gh - 1) / T), j1: Math.floor((j + 1) * (gh - 1) / T) };
        group.add(buildTerrain(field, this.ctx.tex(imgs[j * T + i] as any), [], range));
      }
      const restore = in3d ? [] : this.punch(meta.extent);
      const entry: Loaded = { meta, field, group, restore, used: performance.now() };
      this.loaded.set(meta.name, entry);  // od teraz heightAt widzi ten obszar
      const port = withColliderTag('area:' + meta.name, () => buildOsmPort(data as any, { uTime: this.ctx.uTime, aniso: this.ctx.aniso, rng: this.ctx.rng, heightAt: this.ctx.heightAt, motorShare: meta.motorShare, noBuildingsAt: this.covers }, undefined, WALY_OVERRIDES));
      group.add(port.group);
      const blds: [number, number][][] = (data as any).buildings.map((b: any) => b.outer);
      const tr = ((data as any).trees as [number, number, number][]).filter(([x, z]) => this.ctx.heightAt(x, z) > 0.3 && !insideWaly(x, z) && !blds.some((pg) => pointInPoly(x, z, pg)))
        .slice(0, QUALITY.mobile ? 1200 : 3000);
      const tr2 = tr.filter(([x, z]) => !this.covers(x, z));
      if (tr2.length) entry.trees = buildTrees(tr2, (x, z) => Math.max(this.ctx.heightAt(x, z), 0.5), this.ctx.rng);
      this.scene.add(group);
      this.onZone(meta.name, true);
      console.info(`obszar ${meta.name}:`, port.piers, 'odcinków pomostów,', port.yachts, 'jachtów,', port.buildings, 'budynków');
      this.evict(meta.name);
    } finally { this.show(null); }
  }

  /** Zwalnia najdawniej używane obszary ponad limit (pamięć GPU na telefonie). */
  private evict(keep: string) {
    while (this.loaded.size > this.maxLoaded) {
      const old = [...this.loaded.values()].filter((l) => l.meta.name !== keep).sort((a, b) => a.used - b.used)[0];
      if (!old) break;
      this.scene.remove(old.group); old.trees?.forEach((t) => t.dispose());
      old.group.traverse((o: any) => {
        for (const f of o.userData?.free ?? []) f();
        o.geometry?.dispose?.();
        for (const m of [].concat(o.material ?? [])) { (m as any).map?.dispose?.(); (m as any).dispose?.(); }
      });
      old.restore.forEach((f) => f());
      clearColliders('area:' + old.meta.name);
      this.onZone(old.meta.name, false);
      this.loaded.delete(old.meta.name);
    }
  }
}

/** Obniża teren (lub kilka) pod wodę w danym prostokącie; zwraca funkcję przywracającą. */
export function punchHole(mesh: THREE.Mesh, e: Layer['extent']): () => void {
  const pos = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
  const saved: [number, number][] = [];
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    if (x > e.x0 + 2 && x < e.x1 - 2 && z > e.z0 + 2 && z < e.z1 - 2) { saved.push([i, pos.getY(i)]); pos.setY(i, -6); }
  }
  if (saved.length) pos.needsUpdate = true;
  return () => { for (const [i, y] of saved) pos.setY(i, y); if (saved.length) pos.needsUpdate = true; };
}
