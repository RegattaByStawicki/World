// Rejestr przeszkód dla sterowanego jachtu: odcinki pomostów i prostokąty (jachty przy pomostach, statki).
// Obszary ładowane na żądanie rejestrują swoje przeszkody pod własnym znacznikiem i usuwają je przy zwolnieniu.

export interface SegC { a: [number, number]; b: [number, number]; width: number }
/** Prostokąt: środek, kierunek osi długiej (fx,fz), połowa długości i szerokości. */
export interface BoxC { cx: number; cz: number; fx: number; fz: number; hl: number; hw: number }

const segs = new Map<string, SegC[]>();
const boxes = new Map<string, BoxC[]>();
let tag = 'static';

export function withColliderTag<T>(t: string, fn: () => T): T {
  const prev = tag; tag = t;
  try { return fn(); } finally { tag = prev; }
}
export function addSegs(list: SegC[]) { if (!segs.has(tag)) segs.set(tag, []); segs.get(tag)!.push(...list); }
export function addBox(b: BoxC) { if (!boxes.has(tag)) boxes.set(tag, []); boxes.get(tag)!.push(b); }
export function clearColliders(t: string) { segs.delete(t); boxes.delete(t); }

/** Wysokość pokładu pomostu w punkcie (dla chodzenia), albo null, gdy to nie pomost. */
export function pierDeckAt(x: number, z: number): number | null {
  for (const list of segs.values()) for (const s of list) {
    const dx = s.b[0] - s.a[0], dz = s.b[1] - s.a[1], L2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - s.a[0]) * dx + (z - s.a[1]) * dz) / L2));
    if (Math.hypot(s.a[0] + dx * t - x, s.a[1] + dz * t - z) < s.width / 2 + 0.1) return 0.7;
  }
  return null;
}

/** Najbliższa przeszkoda dla punktu (x,z) z promieniem r: zwraca wektor wypchnięcia (nx,nz) i głębokość, albo null. */
export function hitObstacle(x: number, z: number, r: number): { nx: number; nz: number; depth: number } | null {
  let best: { nx: number; nz: number; depth: number } | null = null;
  for (const list of segs.values()) for (const s of list) {
    const dx = s.b[0] - s.a[0], dz = s.b[1] - s.a[1], L2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - s.a[0]) * dx + (z - s.a[1]) * dz) / L2));
    const px = s.a[0] + dx * t, pz = s.a[1] + dz * t;
    const d = Math.hypot(x - px, z - pz), lim = s.width / 2 + r;
    if (d < lim && (!best || lim - d > best.depth)) {
      const l = Math.sqrt(L2);   // punkt dokładnie na osi pomostu: wypchnij prostopadle (bez zerowej normalnej)
      best = d > 1e-4 ? { nx: (x - px) / d, nz: (z - pz) / d, depth: lim - d } : { nx: -dz / l, nz: dx / l, depth: lim };
    }
  }
  for (const list of boxes.values()) for (const b of list) {
    const rx = x - b.cx, rz = z - b.cz;
    if (Math.abs(rx) > b.hl + b.hw + r + 2 && Math.abs(rz) > b.hl + b.hw + r + 2) continue;
    const u = rx * b.fx + rz * b.fz, v = -rx * b.fz + rz * b.fx;      // współrzędne w układzie prostokąta
    const cu = Math.max(-b.hl, Math.min(b.hl, u)), cv = Math.max(-b.hw, Math.min(b.hw, v));
    const du = u - cu, dv = v - cv, d = Math.hypot(du, dv);
    if (d < r) {
      let nu = du, nv = dv, depth = r - d;
      if (d < 1e-4) {   // środek w prostokącie: wypchnij przez najbliższy bok
        const pu = b.hl - Math.abs(u), pv = b.hw - Math.abs(v);
        if (pu < pv) { nu = Math.sign(u) || 1; nv = 0; depth = pu + r; } else { nu = 0; nv = Math.sign(v) || 1; depth = pv + r; }
      } else { nu /= d; nv /= d; }
      const nx = nu * b.fx - nv * b.fz, nz = nu * b.fz + nv * b.fx;
      if (!best || depth > best.depth) best = { nx, nz, depth };
    }
  }
  return best;
}
