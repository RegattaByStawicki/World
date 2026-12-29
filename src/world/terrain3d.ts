import * as THREE from 'three';
import { dataUrl } from '../core/loader';
import { freeAfterUpload } from '../core/free';
import { QUALITY } from '../core/geo';
import { Trees } from './forest';

// Mapa 3D „piksel po pikselu”: siatka terenu z NMPT (GUGiK, 1 m — dachy, korony drzew, nabrzeża, hałdy)
// z ortofoto 0.25 m. Drzewo czwórkowe kafelków (L0 = 256 m co 1 m … L4 = 4096 m co 16 m), doczytywanych
// wokół kamery. Strome ściany (budynki) dostają w shaderze elewację z oknami zamiast rozciągniętego dachu z ortofoto.
// Dane: scripts/prep3d.py → public/data/t3d/.

interface Index { tile: number; n: number; levels: number; minLevel?: number; waterLevel: number; tiles: Record<string, [number, number][]>; water: [number, number][]; anchors: any; coarse?: string[] }
interface Node {
  l: number; i: number; j: number; key: string;
  state: 'idle' | 'loading' | 'ready' | 'failed';
  mesh?: THREE.Mesh; heights?: Float32Array; used: number; prio: number; trees?: Trees[]; ix?: THREE.BufferAttribute[]
}

const SPLIT = QUALITY.mobile ? 1.1 : 1.7;
const DARK = new THREE.Color(0.17, 0.27, 0.075);
// styl malarski: zdjęcie lekko rozmyte (mipmapa), pastelowe kolory, zieleń w stronę miękkiej oliwkowej/turkusowej
const STYLE_MAP = `
  vec4 sampledDiffuseColor = texture2D(map, vMapUv);
  diffuseColor *= sampledDiffuseColor;
`;
const MAX_LOADS = 6;

/** Opcje osadzenia (beta REGATTY): seabed = płaskie dno zamiast płycizn z danych (np. -20). */
export const MAP_OPT: { seabed: number | null; cut: number } = { seabed: null, cut: -0.35 };
function decodeHeights(buf: ArrayBuffer, n: number): Float32Array {
  const d = new Int16Array(buf, 0, n * n);
  const out = new Float32Array(n * n);
  for (let r = 0; r < n; r++) {
    let acc = 0;
    for (let c = 0; c < n; c++) { acc += d[r * n + c]; out[r * n + c] = acc / 100; }
  }
  if (MAP_OPT.seabed != null) for (let i = 0; i < out.length; i++) if (out[i] < MAP_OPT.cut) out[i] = MAP_OPT.seabed;
  return out;
}
async function inflate(buf: ArrayBuffer): Promise<ArrayBuffer> {
  const ds = new DecompressionStream('deflate');
  const s = new Blob([buf]).stream().pipeThrough(ds);
  return await new Response(s).arrayBuffer();
}

const VERT = /* glsl */`
  attribute vec4 aWall;
  varying vec3 vWPos; varying vec3 vWNorm; varying vec4 vWall;
`;
const FRAG = /* glsl */`
  varying vec3 vWPos; varying vec3 vWNorm; varying vec4 vWall;
  float h21(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
`;
const WALL = /* glsl */`
  {
    vec3 c = diffuseColor.rgb;
    float steep = 1.0 - smoothstep(0.35, 0.7, vWNorm.y);
    float bld = smoothstep(0.3, 0.7, vWall.z) * smoothstep(2.0, 4.0, vWall.x);
    float veg = smoothstep(0.3, 0.7, vWall.w);
    if (steep > 0.01 && bld > 0.01) {
      // facade: per-building colour (30 m cell), windows on a world-aligned grid (DSM walls are stepped)
      bool ax = abs(vWNorm.x) > abs(vWNorm.z);
      float u = ax ? vWPos.z : vWPos.x;
      float yb = vWPos.y - vWall.y;
      float hb = h21(floor(vWPos.xz / 30.0));
      vec3 plaster = hb < 0.2 ? vec3(0.36, 0.17, 0.11) : hb < 0.45 ? vec3(0.55, 0.52, 0.47) : hb < 0.7 ? vec3(0.62, 0.6, 0.55) : vec3(0.5, 0.45, 0.36);
      float lum = dot(c, vec3(0.3, 0.59, 0.11));
      plaster = mix(plaster, vec3(0.78, 0.79, 0.8), smoothstep(0.28, 0.5, lum));   // bright roof -> modern white block
      vec3 fac = mix(plaster, c, 0.1);
      float fl = fract(yb / 3.2), cl = fract(u / 3.0);
      float win = step(0.36, fl) * step(fl, 0.8) * step(0.3, cl) * step(cl, 0.72) * step(2.6, yb) * step(yb, vWall.x - 0.9);
      float lit = h21(floor(vec2(u / 3.0, yb / 3.2)) + floor(vWPos.xz / 30.0));
      fac = mix(fac, mix(vec3(0.05, 0.065, 0.08), vec3(0.16, 0.18, 0.2), lit), win * 0.9);
      fac *= 0.92 + 0.08 * smoothstep(0.0, 0.12, fl);
      diffuseColor.rgb = mix(c, fac, steep * bld);
    }
    // foliage sides: darker, broken up
    if (veg > 0.01) {
      float nz = h21(floor(vWPos.xz * 1.7) + floor(vWPos.y * 1.7));
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * (0.65 + 0.5 * nz), veg * (0.4 + 0.6 * steep));
    }
    diffuseColor.rgb *= 1.0 - 0.15 * steep * (1.0 - bld) * (1.0 - veg);
    // strome nie-budynki (mury oporowe, nabrzeza, skarpy): ciosy kamienne
    float wallStone = steep * (1.0 - bld) * (1.0 - veg) * smoothstep(1.5, 3.0, vWall.x);
    if (wallStone > 0.01) {
      bool ax2 = abs(vWNorm.x) > abs(vWNorm.z);
      float u2 = ax2 ? vWPos.z : vWPos.x;
      float row = floor(vWPos.y / 0.6);
      float bx = fract((u2 + mod(row, 2.0) * 0.7) / 1.4), by = fract(vWPos.y / 0.6);
      float jn = max(1.0 - smoothstep(0.0, 0.05, by), 1.0 - smoothstep(0.0, 0.03, min(bx, 1.0 - bx)));
      vec3 st = mix(vec3(0.52, 0.5, 0.46), diffuseColor.rgb, 0.35) * (0.85 + 0.2 * h21(vec2(floor((u2 + mod(row, 2.0) * 0.7) / 1.4), row)));
      diffuseColor.rgb = mix(diffuseColor.rgb, st * (1.0 - 0.4 * jn), wallStone);
    }
  }`;

// poza buildMesh: inaczej domknięcie materiału trzymałoby w pamięci wszystkie tablice kafelka
function drop(this: THREE.BufferAttribute) { (this as any).array = null; }
function tileMat(tex: THREE.Texture) {
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.93, metalness: 0, side: THREE.FrontSide });
    mat.onBeforeCompile = (sh) => {
      sh.vertexShader = VERT + sh.vertexShader.replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
        vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz; vWNorm = normalize(mat3(modelMatrix) * objectNormal); vWall = aWall;`);
      sh.fragmentShader = FRAG + sh.fragmentShader.replace('#include <map_fragment>', STYLE_MAP + WALL);
    };
    mat.customProgramCacheKey = () => 'teren3d';
    return mat;
}

export class Terrain3D {
  ready = false;
  index!: Index;
  readonly group = new THREE.Group();
  private nodes = new Map<string, Node>();
  private data = new Map<number, Set<string>>();
  private minL = 0;
  /** Prostokąty [x0, z0, x1, z1] zastąpione „kwadratami” (block.ts): teren i drzewa NMPT tam nie są rysowane. */
  holes: [number, number, number, number][] = [];
  private inHole(x: number, z: number) { for (const h of this.holes) if (x > h[0] && x < h[2] && z > h[1] && z < h[3]) return true; return false; }
  private water0 = new Set<string>();
  private coarse = new Set<string>();      // kafelki bez dzieci w tej wersji danych (paczka): zostają na swoim poziomie
  private loads = 0;
  private last = 0;

  constructor(scene: THREE.Scene, private aniso: number) { this.group.name = 'teren3d'; scene.add(this.group); }

  async init(onProgress: (f: number) => void) {
    const r = await fetch(dataUrl('t3d/index.json'));
    if (!r.ok) throw new Error('brak t3d/index.json');
    this.index = await r.json();
    this.minL = this.index.minLevel ?? 0;
    for (let l = this.minL; l < this.index.levels; l++) this.data.set(l, new Set((this.index.tiles[l] ?? []).map(([i, j]) => `${i}_${j}`)));
    for (const [i, j] of this.index.water) this.water0.add(`${i}_${j}`);
    this.coarse = new Set(this.index.coarse ?? []);
    // najgrubsze poziomy wczytujemy od razu: zawsze jest co narysować i skąd wziąć wysokość
    const pre: Node[] = [];
    for (const l of [this.index.levels - 1, this.index.levels - 2]) for (const k of this.data.get(l)!) { const [i, j] = k.split('_').map(Number); pre.push(this.node(l, i, j)); }
    let done = 0;
    await Promise.all(pre.map((n) => this.load(n).then(() => onProgress(++done / pre.length))));
    this.ready = true;
  }

  size(l: number) { return this.index.tile * Math.pow(2, l); }

  /** Czy punkt leży w obszarze mapy 3D (kafelek z lądem albo sama woda). */
  covers(x: number, z: number) {
    if (!this.ready) return false;
    const k = `${Math.floor(x / this.index.tile)}_${Math.floor(z / this.index.tile)}`;
    return this.data.get(0)!.has(k) || this.water0.has(k);
  }

  /** Wysokość (m, y gry) z najdokładniejszego wczytanego poziomu; null poza obszarem. */
  heightAt(x: number, z: number): number | null {
    if (!this.ready) return null;
    const T = this.index.tile;
    const k0 = `${Math.floor(x / T)}_${Math.floor(z / T)}`;
    if (!this.data.get(0)!.has(k0)) return this.water0.has(k0) ? -2.2 : null;
    for (let l = this.minL; l < this.index.levels; l++) {
      const s = this.size(l), i = Math.floor(x / s), j = Math.floor(z / s);
      const n = this.nodes.get(`${l}/${i}_${j}`);
      if (n?.state === 'ready' && n.heights) {
        const N = this.index.n, step = s / (N - 1);
        const u = (x - i * s) / step, v = (z - j * s) / step;
        const c = Math.min(N - 2, Math.floor(u)), r = Math.min(N - 2, Math.floor(v)), fu = u - c, fv = v - r;
        const H = n.heights;
        const a = H[r * N + c], b = H[r * N + c + 1], d = H[(r + 1) * N + c], e = H[(r + 1) * N + c + 1];
        return (a * (1 - fu) + b * fu) * (1 - fv) + (d * (1 - fu) + e * fu) * fv;
      }
    }
    return null;
  }

  private node(l: number, i: number, j: number) {
    const key = `${l}/${i}_${j}`;
    let n = this.nodes.get(key);
    if (!n) { n = { l, i, j, key, state: 'idle', used: 0, prio: 0 }; this.nodes.set(key, n); }
    return n;
  }

  private children(n: Node) {
    const out: Node[] = [];
    if (n.l <= this.minL || this.coarse.has(n.key)) return out;
    const d = this.data.get(n.l - 1)!;
    for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      const i = n.i * 2 + a, j = n.j * 2 + b;
      if (d.has(`${i}_${j}`)) out.push(this.node(n.l - 1, i, j));
    }
    return out;
  }

  /** Kolejność wczytywania: najpierw poziomy zgrubne (żeby szybko było co pokazać), w poziomie — najbliższe. */
  private prio(n: Node, d: number) { return d / (SPLIT * this.size(n.l)) - n.l * 0.5; }

  private dist(n: Node, p: THREE.Vector3) {
    const s = this.size(n.l), x0 = n.i * s, z0 = n.j * s;
    const dx = Math.max(x0 - p.x, 0, p.x - (x0 + s)), dz = Math.max(z0 - p.z, 0, p.z - (z0 + s));
    const dy = Math.max(0, p.y - 40);
    return Math.hypot(dx, dz, dy);
  }

  /** Wybór kafelków do narysowania (co ~120 ms) + kolejka wczytywania. */
  update(cam: THREE.Camera) {
    if (!this.ready) return;
    const now = performance.now();
    if (now - this.last < 120) return; this.last = now;
    const p = cam.position;
    const vis = new Set<Node>();
    const want: Node[] = [];
    const prefetch = (n: Node) => {
      n.used = now;
      const d = this.dist(n, p);
      const ch = n.l > this.minL && d < SPLIT * this.size(n.l) ? this.children(n) : [];
      const leaf = !ch.length;
      if (n.state === 'idle') { n.prio = this.prio(n, d) - (leaf ? 0 : 0.2); want.push(n); }   // od zgrubnych do szczegółowych, bliższe najpierw
      for (const c of ch) prefetch(c);
    };
    const visit = (n: Node) => {
      n.used = now;
      const d = this.dist(n, p);
      const ch = n.l > this.minL && d < SPLIT * this.size(n.l) ? this.children(n) : [];
      if (ch.length) {
        if (ch.every((c) => c.state === 'ready' || c.state === 'failed')) { for (const c of ch) visit(c); return; }
        // z wyprzedzeniem: od razu kafelki docelowej szczegółowości (bez czekania na pośrednie poziomy)
        for (const c of ch) prefetch(c);
      }
      if (n.state === 'ready') vis.add(n);
      else if (n.state === 'idle') { n.prio = this.prio(n, d); want.push(n); }
    };
    const top = this.index.levels - 1;
    for (const k of this.data.get(top)!) { const [i, j] = k.split('_').map(Number); visit(this.node(top, i, j)); }
    for (const n of this.nodes.values()) if (n.mesh) { const v = vis.has(n); n.mesh.visible = v; for (const t of n.trees ?? []) t.show(v); if (v) this.detail(n, p); }
    // kolejka: najbliższe najpierw
    want.sort((a, b) => a.prio - b.prio);
    for (const n of want) { if (this.loads >= MAX_LOADS) break; this.load(n); }
    // zwalnianie dawno nieużywanych szczegółowych kafelków
    let ready = 0; for (const n of this.nodes.values()) if (n.state === 'ready') ready++;
    if (ready > (QUALITY.mobile ? 60 : 120)) {
      for (const n of this.nodes.values()) {
        if (n.l < this.index.levels - 2 && n.state === 'ready' && now - n.used > 8000) this.unload(n);
      }
    }
  }

  /** Zmiana wycięć (blok doczytany/ukryty): kafelki nachodzące na prostokąt są przebudowywane. */
  setHole(r: [number, number, number, number], on: boolean) {
    const k = this.holes.findIndex((h) => h[0] === r[0] && h[1] === r[1] && h[2] === r[2] && h[3] === r[3]);
    if (on && k < 0) this.holes.push(r); else if (!on && k >= 0) this.holes.splice(k, 1); else return;
    for (const n of this.nodes.values()) {
      if (n.state !== 'ready') continue;
      const s = this.index.tile * 2 ** n.l, x0 = n.i * s, z0 = n.j * s;
      if (x0 < r[2] && x0 + s > r[0] && z0 < r[3] && z0 + s > r[1]) this.unload(n);
    }
  }

  /** Gęstość siatki kafelka i rzucanie cienia wg odległości. */
  private detail(n: Node, p: THREE.Vector3) {
    const d = this.dist(n, p) / Math.pow(2, Math.max(0, n.l)), k = d < (QUALITY.mobile ? 25 : 70) ? 0 : d < (QUALITY.mobile ? 120 : 260) ? 1 : 2, m = n.mesh!;
    m.castShadow = n.l <= 0 && d < 110; if (n.ix && m.geometry.index !== n.ix[k]) m.geometry.setIndex(n.ix[k]);
  }

  private unload(n: Node) {
    if (n.mesh) {
      this.group.remove(n.mesh); n.mesh.geometry.dispose();
      for (const t of n.trees ?? []) t.dispose(); n.trees = undefined;
      const m = n.mesh.material as THREE.MeshStandardMaterial; m.map?.dispose(); m.dispose();
    }
    n.mesh = undefined; n.heights = undefined; n.state = 'idle';
  }

  private async load(n: Node) {
    if (n.state !== 'idle') return;
    n.state = 'loading'; this.loads++;
    try {
      const base = dataUrl(`t3d/L${n.l}/${n.i}_${n.j}`);
      const [hb, ib] = await Promise.all([
        fetch(base + '.bin').then((r) => { if (!r.ok) throw new Error(r.statusText); return r.arrayBuffer(); }),
        fetch(base + '.jpg').then((r) => { if (!r.ok) throw new Error(r.statusText); return r.blob(); }),
      ]);
      const N = this.index.n;
      const dv = new DataView(hb), la = dv.getUint32(0, true), lb = dv.getUint32(4 + la, true);
      const [hraw, craw, traw] = await Promise.all([inflate(hb.slice(4, 4 + la)), inflate(hb.slice(8 + la, 8 + la + lb)), inflate(hb.slice(8 + la + lb))]);
      const H = decodeHeights(hraw, N), C = new Uint8Array(craw);
      const bmp = await (QUALITY.mobile ? createImageBitmap(ib, { resizeWidth: 512, resizeHeight: 512, resizeQuality: 'medium' }) : createImageBitmap(ib));   // telefon: 4× mniej pamięci tekstur
      const tex = new THREE.Texture(bmp as any);
      tex.colorSpace = THREE.SRGBColorSpace; tex.flipY = false; tex.anisotropy = this.aniso;
      tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.needsUpdate = true;
      n.heights = H;
      n.mesh = this.buildMesh(n, H, C, tex);
      const trees = traw.byteLength >= 10 ? this.buildTrees(n, H, new Uint8Array(traw)) : [];
      n.trees = trees; for (const t of trees) t.show(false);
      this.group.add(n.mesh);
      n.state = 'ready';
    } catch (e) {
      console.warn('teren3d', n.key, e); n.state = 'failed';
    } finally { this.loads--; }
  }

  /** Drzewa z NMPT (korony): modele liściaste/iglaste, wysokość i szerokość z danych, kolor z ortofoto. */
  private buildTrees(n: Node, H: Float32Array, rec: Uint8Array) {
    const N = this.index.n, s = this.size(n.l), step = s / (N - 1), x0 = n.i * s, z0 = n.j * s, unit = Math.pow(2, n.l) / 100;
    const cnt = Math.floor(rec.length / 10);
    const by: number[][] = [[], []];
    for (let k = 0; k < cnt; k++) by[rec[k * 10 + 6] ? 1 : 0].push(k);
    const dv = new DataView(rec.buffer, rec.byteOffset, rec.byteLength);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), col = new THREE.Color();
    const out: Trees[] = [];
    // fałszywe „drzewa” (jasne dachy, namioty, kontenery, krawędzie murów): korona musi być ciemna albo zielona
    for (const list of by) for (let i = list.length - 1; i >= 0; i--) {
      const o = list[i] * 10, r = rec[o + 7], g = rec[o + 8], b = rec[o + 9];
      const lum = 0.3 * r + 0.59 * g + 0.11 * b, exg = 2 * g - r - b;
      if (lum > 150 || (lum > 105 && exg < 14) || (this.holes.length && this.inHole(x0 + dv.getUint16(o, true) * unit, z0 + dv.getUint16(o + 2, true) * unit))) list.splice(i, 1);
    }
    by.forEach((list, t) => {
      if (!list.length) return;
      const M = new Float32Array(list.length * 16), C = new Float32Array(list.length * 3);
      list.forEach((k, i) => {
        const o = k * 10, lx = dv.getUint16(o, true) * unit, lz = dv.getUint16(o + 2, true) * unit;
        const h = rec[o + 4] / 4, r = rec[o + 5] / 10;
        const c = Math.min(N - 1, Math.round(lx / step)), rr = Math.min(N - 1, Math.round(lz / step));
        const w = 2.1 * r; q.setFromAxisAngle(up, (k * 2.399) % (Math.PI * 2));
        m.compose(p.set(x0 + lx, H[rr * N + c] - 0.15, z0 + lz), q, sc.set(w, h, w)).toArray(M, i * 16);
        // kolor korony z ortofoto (sRGB → liniowy), rozjaśniony: na zdjęciu korona jest w cieniu własnym
        col.setRGB(rec[o + 7] / 255, rec[o + 8] / 255, rec[o + 9] / 255, THREE.SRGBColorSpace); const lum = 0.3 * col.r + 0.59 * col.g + 0.11 * col.b;
        col.multiplyScalar(Math.min(4, 0.2 / Math.max(0.02, lum))).lerp(DARK, 0.35).toArray(C, i * 3);
      });
      out.push(new Trees(t, M, C));
    });
    return out;
  }

  private buildMesh(n: Node, H: Float32Array, C: Uint8Array, tex: THREE.Texture) {
    const N = this.index.n, s = this.size(n.l), step = s / (N - 1), x0 = n.i * s, z0 = n.j * s;
    const V = N * N, SK = 4 * (N - 1);
    const pos = new Float32Array((V + SK) * 3), nor = new Float32Array((V + SK) * 3), uv = new Float32Array((V + SK) * 2), wall = new Float32Array((V + SK) * 4);
    const at = (r: number, c: number) => H[Math.max(0, Math.min(N - 1, r)) * N + Math.max(0, Math.min(N - 1, c))];
    // lokalne minimum (5×5) → podstawa i wysokość „ściany” (do elewacji z oknami)
    const rowMin = new Float32Array(V), locMin = new Float32Array(V);
    const R = n.l < 0 ? 5 : n.l === 0 ? 3 : 1;
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) { let m = 1e9; for (let k = -R; k <= R; k++) m = Math.min(m, at(r, c + k)); rowMin[r * N + c] = m; }
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) { let m = 1e9; for (let k = -R; k <= R; k++) m = Math.min(m, rowMin[Math.max(0, Math.min(N - 1, r + k)) * N + c]); locMin[r * N + c] = m; }
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
      const k = r * N + c, h = H[k];
      pos[k * 3] = x0 + c * step; pos[k * 3 + 1] = h; pos[k * 3 + 2] = z0 + r * step;
      const gx = (at(r, c + 1) - at(r, c - 1)) / (2 * step), gz = (at(r + 1, c) - at(r - 1, c)) / (2 * step);
      const il = 1 / Math.hypot(gx, 1, gz);
      nor[k * 3] = -gx * il; nor[k * 3 + 1] = il; nor[k * 3 + 2] = -gz * il;
      uv[k * 2] = (c + 0.5 * 0) / (N - 1); uv[k * 2 + 1] = r / (N - 1);
      // maksimum w okolicy ≈ wysokość dachu; relief = dach − podstawa
      let mx = h; for (const [dr, dc] of [[0, R], [0, -R], [R, 0], [-R, 0]]) mx = Math.max(mx, at(r + dr, c + dc));
      const cl = C[k];
      wall[k * 4] = mx - locMin[k]; wall[k * 4 + 1] = locMin[k]; wall[k * 4 + 2] = cl === 1 ? 1 : 0; wall[k * 4 + 3] = cl === 2 ? 1 : 0;
    }
    // fartuchy (skirts) wzdłuż krawędzi — zakrywają szczeliny między poziomami szczegółowości
    const edge: number[] = [];
    for (let c = 0; c < N - 1; c++) edge.push(c);                        // północ
    for (let r = 0; r < N - 1; r++) edge.push(r * N + N - 1);            // wschód
    for (let c = N - 1; c > 0; c--) edge.push((N - 1) * N + c);          // południe
    for (let r = N - 1; r > 0; r--) edge.push(r * N);                    // zachód
    edge.forEach((src, e) => {
      const k = V + e;
      pos[k * 3] = pos[src * 3]; pos[k * 3 + 1] = pos[src * 3 + 1] - Math.max(12, 4 * (1 + n.l)); pos[k * 3 + 2] = pos[src * 3 + 2];
      nor.set(nor.subarray(src * 3, src * 3 + 3), k * 3); uv.set(uv.subarray(src * 2, src * 2 + 2), k * 2); wall.set(wall.subarray(src * 4, src * 4 + 4), k * 4);
    });
    const idx: number[] = [];
    const low = (k: number) => H[k] < -1, out = (k: number) => H[k] < -40;
    for (let r = 0; r < N - 1; r++) for (let c = 0; c < N - 1; c++) {
      const a = r * N + c, b = a + 1, d = a + N, e = d + 1;
      if ((low(a) && low(b) && low(d) && low(e)) || out(a) || out(b) || out(d) || out(e)) continue;
      if (this.holes.length && this.inHole(x0 + (c + 0.5) * step, z0 + (r + 0.5) * step)) continue;
      // przekątna wzdłuż mniejszej różnicy wysokości (ostrzejsze krawędzie dachów)
      if (Math.abs(H[a] - H[e]) < Math.abs(H[b] - H[d])) idx.push(a, d, e, a, e, b); else idx.push(a, d, b, b, d, e);
    }
    const flat = idx.length, E = edge.length;
    for (let e = 0; e < E; e++) {
      const s0 = edge[e], s1 = edge[(e + 1) % E], k0 = V + e, k1 = V + (e + 1) % E;
      if (out(s0) || out(s1) || (low(s0) && low(s1))) continue;
      if (this.holes.length && this.inHole((pos[s0 * 3] + pos[s1 * 3]) / 2, (pos[s0 * 3 + 2] + pos[s1 * 3 + 2]) / 2)) continue;
      idx.push(s0, k0, s1, s1, k0, k1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    // zwarte formaty: 28 zamiast 48 bajtów na wierzchołek (pamięć i przepustowość GPU telefonu)
    const VN = V + SK, nb = new Int8Array(VN * 4), ub = new Uint16Array(VN * 2), wb = new Uint16Array(VN * 4);
    for (let k = 0; k < VN; k++) for (let e = 0; e < 3; e++) nb[k * 4 + e] = Math.round(nor[k * 3 + e] * 127);
    for (let k = 0; k < ub.length; k++) ub[k] = Math.round(uv[k] * 65535);
    for (let k = 0; k < wb.length; k++) wb[k] = THREE.DataUtils.toHalfFloat(wall[k]);
    g.setAttribute('normal', new THREE.BufferAttribute(nb, 4, true));
    g.setAttribute('uv', new THREE.BufferAttribute(ub, 2, true));
    g.setAttribute('aWall', new THREE.Float16BufferAttribute(wb, 4));
    g.setIndex(new THREE.Uint32BufferAttribute(idx, 1));
    g.computeBoundingSphere();
    const mat = tileMat(tex);
    const m = new THREE.Mesh(g, mat);
    // rzadsza siatka (co 2. i co 4. punkt) na tych samych wierzchołkach: dla kafelków dalej od kamery
    const thin = (q: number) => {
      const o: number[] = [];
      for (let r = 0; r < N - 1; r += q) for (let c = 0; c < N - 1; c += q) {
        const a = r * N + c, b = a + q, d = a + q * N, e = d + q; if ((low(a) && low(b) && low(d) && low(e)) || out(a) || out(b) || out(d) || out(e)) continue;
        if (this.holes.length && this.inHole(x0 + (c + q / 2) * step, z0 + (r + q / 2) * step)) continue; o.push(a, d, b, b, d, e);
      }
      return new THREE.Uint32BufferAttribute([...o, ...idx.slice(flat)], 1);
    };
    n.ix = [g.index!, thin(2), thin(4)];
    m.receiveShadow = true;
    m.name = 'teren3d:' + n.key;
    for (const a of n.ix) a.onUpload(drop);
    freeAfterUpload(m, ['index']);
    return m;
  }
}

/** Obniża stary teren pod nową mapą 3D; ukrywa siatkę, jeśli prawie cała jest pod nią. */
export function punchCovered(mesh: THREE.Mesh, covers: (x: number, z: number) => boolean) {
  const pos = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
  let n = 0;
  for (let i = 0; i < pos.count; i++) if (covers(pos.getX(i), pos.getZ(i))) { pos.setY(i, -8); n++; }
  if (n) { pos.needsUpdate = true; mesh.geometry.computeBoundingSphere(); }
  if (n > pos.count * 0.97) mesh.visible = false;
  return n;
}
