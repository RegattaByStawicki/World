import * as THREE from 'three';
import { dataUrl, fetchWithProgress } from '../core/loader';
import { QUALITY } from '../core/geo';

// Miasto 3D z OSM: kafelki 1 km wczytywane wokół kamery. Ściany z oknami (tekstura w skali metrycznej,
// barwiona kolorem wierzchołków), dachy płaskie lub czterospadowe. Budynki z obszarów szczegółowych
// są w osobnych siatkach, które chowamy, gdy dany obszar ma własne modele.

interface B { p: [number, number][]; h: number; t: number; r: number; z: string | null; c?: string; rc?: string }

const WALLS: number[][] = [
  [0xe6dfd0, 0xd8cdb8, 0xefe9de, 0xcdbfa6],            // 0 inne
  [0xece4d4, 0xe3d6bf, 0xf1ece2, 0xd6c3a5, 0xc9b292], // 1 domy
  [0xe6e3dc, 0xd8d4cb, 0xcfd6da, 0xe9dfcf, 0xd2c6b4], // 2 bloki
  [0xb9bcbd, 0xa9aeb2, 0xc7c9c8, 0x9fa6aa],            // 3 przemysł
  [0xdcd8d0, 0xcfd2d4, 0xe8e6e0],                      // 4 handel/biura
  [0xb8b2a6, 0xa8a196, 0xc4beb2],                      // 5 garaże
  [0x9b5a43, 0xa8634a, 0x8e523d],                      // 6 kościoły (cegła)
  [0xb77656, 0xc9a47e, 0xd8cfc0, 0xa9654c],            // 7 publiczne
];
const ROOF_P = [0x9a4a35, 0x8a3f2e, 0xa65439, 0x5a5e63, 0x7a3c2e, 0x6b4a3a];
const ROOF_F = [0x6f7378, 0x8a8d90, 0x5d6166, 0x9a9da0];

let facadeTex: THREE.CanvasTexture | null = null;
function facade() {
  if (facadeTex) return facadeTex;
  const c = document.createElement('canvas'); c.width = 64; c.height = 64; const g = c.getContext('2d')!;
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, 64, 64);
  g.fillStyle = '#3a4650'; g.fillRect(18, 16, 28, 30);          // okno
  g.fillStyle = '#e8e8e8'; g.fillRect(31, 16, 2, 30); g.fillRect(18, 27, 28, 2);
  g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(14, 47, 36, 3);   // parapet
  facadeTex = new THREE.CanvasTexture(c); facadeTex.colorSpace = THREE.SRGBColorSpace;
  facadeTex.wrapS = facadeTex.wrapT = THREE.RepeatWrapping; facadeTex.anisotropy = 4;
  facadeTex.minFilter = THREE.LinearMipmapLinearFilter;
  return facadeTex;
}

function hash(n: number) { n = Math.sin(n * 127.1 + 311.7) * 43758.5453; return n - Math.floor(n); }

function buildTile(list: B[], ox: number, oz: number, heightAt: (x: number, z: number) => number, wallMat: THREE.Material, roofMat: THREE.Material) {
  const byZone = new Map<string, { wp: number[]; wu: number[]; wc: number[]; rp: number[]; rc: number[] }>();
  const col = new THREE.Color();
  list.forEach((b, bi) => {
    const zk = b.z ?? '';
    if (!byZone.has(zk)) byZone.set(zk, { wp: [], wu: [], wc: [], rp: [], rc: [] });
    const G = byZone.get(zk)!;
    let pts = b.p.map(([x, z]) => [x + ox, z + oz] as [number, number]);
    // orientacja CCW (dla normalnych na zewnątrz)
    let s = 0; for (let i = 0; i < pts.length; i++) { const a = pts[i], c = pts[(i + 1) % pts.length]; s += (c[0] - a[0]) * (c[1] + a[1]); }
    if (s < 0) pts = pts.reverse();
    let cx = 0, cz = 0; for (const [x, z] of pts) { cx += x; cz += z; } cx /= pts.length; cz /= pts.length;
    const y0 = Math.max(0.6, heightAt(cx, cz)) - 0.4, y1 = y0 + b.h + 0.4;
    const r = hash(cx * 0.37 + cz * 1.31 + bi);
    const pal = WALLS[b.t] ?? WALLS[0];
    col.set(b.c && /^#?[0-9a-f]{6}$/i.test(b.c) ? (b.c.startsWith('#') ? b.c : '#' + b.c) : pal[Math.floor(r * pal.length)]);
    const floorH = b.t === 3 ? 5 : 3;
    let run = 0;
    for (let i = 0; i < pts.length; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[(i + 1) % pts.length];
      const L = Math.hypot(bx - ax, bz - az); if (L < 0.05) continue;
      G.wp.push(ax, y0, az, bx, y1, bz, bx, y0, bz, ax, y0, az, ax, y1, az, bx, y1, bz);
      const u0 = run / 3.2, u1 = (run + L) / 3.2, v0 = 0, v1 = (y1 - y0) / floorH;
      G.wu.push(u0, v0, u1, v1, u1, v0, u0, v0, u0, v1, u1, v1);
      for (let k = 0; k < 6; k++) G.wc.push(col.r, col.g, col.b);
      run += L;
    }
    // dach
    const rcol = new THREE.Color(b.rc && /^#?[0-9a-f]{6}$/i.test(b.rc) ? (b.rc.startsWith('#') ? b.rc : '#' + b.rc) : (b.r ? ROOF_P : ROOF_F)[Math.floor(hash(r * 91.7) * (b.r ? ROOF_P : ROOF_F).length)]);
    if (b.r) {
      // czterospadowy (piramida do środka) — wysokość zależna od wielkości
      let span = 0; for (const [x, z] of pts) span = Math.max(span, Math.hypot(x - cx, z - cz));
      const rh = Math.min(5, span * 0.55);
      for (let i = 0; i < pts.length; i++) {
        const [ax, az] = pts[i], [bx, bz] = pts[(i + 1) % pts.length];
        G.rp.push(ax, y1, az, cx, y1 + rh, cz, bx, y1, bz);
        const sh = 0.82 + 0.18 * hash(i + bi);
        for (let k = 0; k < 3; k++) G.rc.push(rcol.r * sh, rcol.g * sh, rcol.b * sh);
      }
    } else {
      const contour = pts.map(([x, z]) => new THREE.Vector2(x, z));
      let tris: number[][] = [];
      try { tris = THREE.ShapeUtils.triangulateShape(contour, []); } catch { tris = []; }
      for (const t of tris) {
        for (const k of [t[0], t[2], t[1]]) { G.rp.push(pts[k][0], y1, pts[k][1]); G.rc.push(rcol.r, rcol.g, rcol.b); }
      }
      // attyka
      for (let i = 0; i < pts.length; i++) {
        const [ax, az] = pts[i], [bx, bz] = pts[(i + 1) % pts.length];
        G.wp.push(ax, y1, az, bx, y1 + 0.6, bz, bx, y1, bz, ax, y1, az, ax, y1 + 0.6, az, bx, y1 + 0.6, bz);
        for (let k = 0; k < 6; k++) { G.wu.push(0.02, 0.02); G.wc.push(col.r * 0.85, col.g * 0.85, col.b * 0.85); }
      }
    }
  });
  const out = new Map<string, THREE.Group>();
  for (const [zk, G] of byZone) {
    const grp = new THREE.Group();
    const wg = new THREE.BufferGeometry();
    wg.setAttribute('position', new THREE.Float32BufferAttribute(G.wp, 3));
    wg.setAttribute('uv', new THREE.Float32BufferAttribute(G.wu, 2));
    wg.setAttribute('color', new THREE.Float32BufferAttribute(G.wc, 3));
    wg.computeVertexNormals();
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.Float32BufferAttribute(G.rp, 3));
    rg.setAttribute('color', new THREE.Float32BufferAttribute(G.rc, 3));
    rg.computeVertexNormals();
    const wm = new THREE.Mesh(wg, wallMat), rm = new THREE.Mesh(rg, roofMat);
    wm.castShadow = rm.castShadow = true; wm.receiveShadow = rm.receiveShadow = true;
    grp.add(wm, rm); out.set(zk, grp);
  }
  return out;
}

export class City {
  private loaded = new Map<string, { group: THREE.Group; zones: Map<string, THREE.Group> }>();
  private pending = new Set<string>();
  private hidden = new Set<string>();
  private wallMat = new THREE.MeshStandardMaterial({ map: facade(), vertexColors: true, roughness: 0.9 });
  private roofMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide });
  private index = new Map<string, number>();
  private last = 0;
  constructor(private scene: THREE.Scene, private tile: number, tiles: [number, number, number][], private heightAt: (x: number, z: number) => number, private skip: (x: number, z: number) => boolean = () => false) {
    for (const [i, j, n] of tiles) this.index.set(`${i}_${j}`, n);
  }

  setZoneHidden(zone: string, hide: boolean) {
    if (hide) this.hidden.add(zone); else this.hidden.delete(zone);
    for (const t of this.loaded.values()) { const g = t.zones.get(zone); if (g) g.visible = !hide; }
  }

  update(target: THREE.Vector3, camY: number) {
    const now = performance.now(); if (now - this.last < 400) return; this.last = now;
    const R = (QUALITY.mobile ? 1500 : 2600) + Math.min(camY, 3000) * 0.8;
    const ci = Math.floor(target.x / this.tile), cj = Math.floor(target.z / this.tile), n = Math.ceil(R / this.tile);
    const want: [string, number][] = [];
    for (let j = cj - n; j <= cj + n; j++) for (let i = ci - n; i <= ci + n; i++) {
      const k = `${i}_${j}`; if (!this.index.has(k)) continue;
      const d = Math.hypot((i + 0.5) * this.tile - target.x, (j + 0.5) * this.tile - target.z);
      if (d < R) want.push([k, d]);
    }
    want.sort((a, b) => a[1] - b[1]);
    let started = 0;
    for (const [k] of want) if (!this.loaded.has(k) && !this.pending.has(k) && this.pending.size < 3 && started++ < 2) this.load(k);
    // zwalnianie dalekich
    for (const [k, t] of this.loaded) {
      const [i, j] = k.split('_').map(Number);
      const d = Math.hypot((i + 0.5) * this.tile - target.x, (j + 0.5) * this.tile - target.z);
      if (d > R + 1500) { this.scene.remove(t.group); t.group.traverse((o: any) => o.geometry?.dispose?.()); this.loaded.delete(k); }
    }
  }

  private async load(k: string) {
    this.pending.add(k);
    try {
      const list: B[] = await fetchWithProgress(dataUrl(`city/t_${k}.json`), 'json', () => {});
      const [i, j] = k.split('_').map(Number);
      const ox = i * this.tile, oz = j * this.tile;
      const zones = buildTile(list.filter((b: any) => !this.skip(b.p[0][0] + ox, b.p[0][1] + oz)), ox, oz, this.heightAt, this.wallMat, this.roofMat);
      const group = new THREE.Group(); group.name = 'city:' + k;
      for (const [z, g] of zones) { if (z && this.hidden.has(z)) g.visible = false; group.add(g); }
      this.scene.add(group); this.loaded.set(k, { group, zones });
    } catch (e) { console.warn('city', k, e); } finally { this.pending.delete(k); }
  }
}
