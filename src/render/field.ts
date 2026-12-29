import * as THREE from 'three';

// Pola instancji z poziomami szczegółowości. Zamiast jednego InstancedMesh na cały obszar (GPU liczyło wszystkie obiekty,
// także te za plecami i kilometr dalej) instancje są podzielone na komórki; do bufora GPU trafiają tylko komórki widoczne,
// w wersji zależnej od odległości. Jeden draw call na poziom niezależnie od liczby komórek.

export interface Lod { geo: THREE.BufferGeometry; mat: THREE.Material; to: number; stride?: number; shadow?: boolean; mirror?: boolean }
export interface Source { visible: boolean; cells: Cell[] }
interface Cell { x: number; y: number; z: number; r: number; m: Float32Array; c: Float32Array | null; n: number; thin?: { m: Float32Array; c: Float32Array | null; n: number } }

const FIELDS = new Set<LodField>();
export const fieldRoot = new THREE.Group(); fieldRoot.name = 'pola';

export class LodField {
  private src = new Set<Source>();
  private mesh: THREE.InstancedMesh[] = [];
  drawn = 0; total = 0;
  constructor(readonly name: string, private lods: Lod[], private cell = 96, private receive = true) { FIELDS.add(this); lods.forEach((_, i) => this.alloc(i, 128)); }

  private alloc(i: number, cap: number) {
    const old = this.mesh[i], L = this.lods[i]; if (old) { fieldRoot.remove(old); old.dispose(); }
    const im = new THREE.InstancedMesh(L.geo, L.mat, cap); im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3);
    im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); im.instanceColor.setUsage(THREE.DynamicDrawUsage);
    im.name = `${this.name}#${i}`; im.frustumCulled = false; im.castShadow = !!L.shadow; im.receiveShadow = this.receive; im.count = 0; im.visible = false; if (L.mirror) im.layers.enable(1);
    this.mesh[i] = im; fieldRoot.add(im); return im;
  }
  /** Dodaje instancje (macierze 16 i kolory 3 liczby na sztukę); zwraca uchwyt do ukrycia lub usunięcia. */
  add(M: Float32Array, C: Float32Array | null): Source {
    const n = M.length / 16, by = new Map<string, number[]>(); this.total += n;
    for (let i = 0; i < n; i++) { const k = `${Math.floor(M[i * 16 + 12] / this.cell)}_${Math.floor(M[i * 16 + 14] / this.cell)}`; let l = by.get(k); if (!l) by.set(k, (l = [])); l.push(i); }
    const cells: Cell[] = [];
    for (const l of by.values()) {
      const m = new Float32Array(l.length * 16), c = C ? new Float32Array(l.length * 3) : null; let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9, y0 = 1e9, y1 = -1e9;
      l.forEach((i, k) => { m.set(M.subarray(i * 16, i * 16 + 16), k * 16); if (c) c.set(C!.subarray(i * 3, i * 3 + 3), k * 3); const x = M[i * 16 + 12], y = M[i * 16 + 13], z = M[i * 16 + 14]; x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); y0 = Math.min(y0, y); y1 = Math.max(y1, y); });
      // rzadsza wersja (deski pomostu): co s-ta sztuka, s razy szersza w osi x — z daleka wygląda tak samo
      let thin: Cell['thin']; const st = this.lods.find((q) => q.stride)?.stride;
      if (st) { const id: number[] = []; for (let k = 0; k < l.length; k += st) id.push(Math.min(l.length - 1, k + (st >> 1))); thin = { m: new Float32Array(id.length * 16), c: c ? new Float32Array(id.length * 3) : null, n: id.length };
        id.forEach((k, q) => { thin!.m.set(m.subarray(k * 16, k * 16 + 16), q * 16); for (let e = 0; e < 3; e++) thin!.m[q * 16 + e] *= st; if (c) thin!.c!.set(c.subarray(k * 3, k * 3 + 3), q * 3); }); }
      cells.push({ thin, x: (x0 + x1) / 2, y: (y0 + y1) / 2 + 5, z: (z0 + z1) / 2, r: Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2 + 12, m, c, n: l.length });
    }
    const s: Source = { visible: true, cells }; this.src.add(s); dirty = true; return s;
  }
  remove(s: Source) { if (this.src.delete(s)) { for (const c of s.cells) this.total -= c.n; dirty = true; } }
  refresh(p: THREE.Vector3, fr: THREE.Frustum, near: number, k: number) {
    const L = this.lods, pick: Cell[][] = L.map(() => []), cnt = L.map(() => 0), sp = new THREE.Sphere();
    for (const s of this.src) if (s.visible) for (const c of s.cells) {
      const d = Math.max(0, Math.hypot(c.x - p.x, c.z - p.z, Math.max(0, p.y - 30)) - c.r * 0.6);
      let l = 0; while (l < L.length && d > L[l].to * k) l++; if (l === L.length) continue;
      if (d > near) { sp.center.set(c.x, c.y, c.z); sp.radius = c.r; if (!fr.intersectsSphere(sp)) continue; }
      pick[l].push(c); cnt[l] += L[l].stride && c.thin ? c.thin.n : c.n;
    }
    this.drawn = 0;
    L.forEach((lod, i) => {
      let im = this.mesh[i]; if (cnt[i] > im.instanceMatrix.count) im = this.alloc(i, Math.ceil(cnt[i] * 1.4));
      const A = im.instanceMatrix.array as Float32Array, B = im.instanceColor!.array as Float32Array; let o = 0;
      for (const cc of pick[i]) { const c = lod.stride && cc.thin ? cc.thin : cc; A.set(c.m, o * 16); if (c.c) B.set(c.c, o * 3); else B.fill(1, o * 3, (o + c.n) * 3); o += c.n; }
      im.count = o; im.visible = o > 0; this.drawn += o;
      for (const a of [im.instanceMatrix, im.instanceColor!]) { a.clearUpdateRanges(); a.addUpdateRange(0, o * a.itemSize); a.needsUpdate = o > 0; }
    });
  }
}

export function markFields() { dirty = true; }
let dirty = true, stamp = 0; const lp = new THREE.Vector3(1e9, 0, 0), ld = new THREE.Vector3(), dir = new THREE.Vector3(), wide = new THREE.PerspectiveCamera(), fru = new THREE.Frustum(), pm = new THREE.Matrix4();
/** Co klatkę; bufory zmieniają się dopiero, gdy kamera przesunie się lub obróci (stożek widzenia ma zapas). near = promień cieni. */
export function updateFields(cam: THREE.PerspectiveCamera, near: number, quality = 1) {
  cam.getWorldDirection(dir); const now = performance.now();
  if (!(dirty && now - stamp > 250) && cam.position.distanceTo(lp) < 5 + Math.max(0, cam.position.y - 30) * 0.1 && dir.dot(ld) > 0.9945) return;
  dirty = false; stamp = now; lp.copy(cam.position); ld.copy(dir);
  wide.fov = Math.min(120, cam.fov + 16); wide.aspect = cam.aspect * 1.12; wide.near = 0.1; wide.far = cam.far; wide.position.copy(cam.position); wide.quaternion.copy(cam.quaternion); wide.updateProjectionMatrix(); wide.updateMatrixWorld();
  fru.setFromProjectionMatrix(pm.multiplyMatrices(wide.projectionMatrix, wide.matrixWorldInverse));
  for (const f of FIELDS) f.refresh(cam.position, fru, near, quality);
}
export function fieldStats() { let drawn = 0, total = 0; for (const f of FIELDS) { drawn += f.drawn; total += f.total; } return { drawn, total }; }

const single = new Map<string, LodField>();
/** Zamienia zwykły InstancedMesh na pole z odcięciem odległości (klucz = wspólna geometria i materiał wszystkich bloków). */
export function toField(key: string, im: THREE.InstancedMesh, to: number, o: { shadow?: boolean; mirror?: boolean; cell?: number; lo?: THREE.BufferGeometry; stride?: number } = {}) {
  let f = single.get(key); if (!f) single.set(key, (f = new LodField(key, [{ geo: im.geometry, mat: im.material as THREE.Material, to: o.stride ? 40 : o.lo ? 75 : to, shadow: o.shadow, mirror: o.mirror }, ...(o.lo ? [{ geo: o.lo, mat: im.material as THREE.Material, to, mirror: o.mirror }] : []), ...(o.stride ? [{ geo: im.geometry, mat: im.material as THREE.Material, to, stride: o.stride, shadow: true }] : [])], o.cell ?? 64)));
  im.updateMatrix(); const M = (im.instanceMatrix.array as Float32Array).slice(0, im.count * 16), C = im.instanceColor ? (im.instanceColor.array as Float32Array).slice(0, im.count * 3) : null;
  const s = f.add(M, C); im.removeFromParent(); im.dispose(); const fld = f; return () => fld.remove(s);
}
