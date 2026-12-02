import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { addBox } from '../sail/colliders';

// Statki handlowe i pasażerskie (masowiec, tankowiec, barka, statek pasażerski) — ustawione wg ortofoto GUGiK.
// Jedna geometria na typ (długość wzorcowa, kolory wierzchołków), statki = InstancedMesh skalowany do długości z ships.json.
// Układ modelu: dziób w stronę -z, rufa +z, y = 0 to linia wodna.

function col(g: THREE.BufferGeometry, c: number) {
  const cc = new THREE.Color(c), n = g.getAttribute('position').count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([cc.r, cc.g, cc.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3)); if (g.getAttribute('uv')) g.deleteAttribute('uv'); return g;
}
function box(w: number, h: number, d: number, x: number, y: number, z: number, c: number) {
  return col(new THREE.BoxGeometry(w, h, d).toNonIndexed().translate(x, y, z), c);
}
function cyl(r0: number, r1: number, h: number, x: number, y: number, z: number, c: number, seg = 12) {
  return col(new THREE.CylinderGeometry(r0, r1, h, seg).toNonIndexed().translate(x, y, z), c);
}
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
function bar(a: THREE.Vector3, b: THREE.Vector3, w: number, c: number, h = w) {
  const d = b.clone().sub(a), L = d.length();
  const g = new THREE.BoxGeometry(w, h, L).toNonIndexed();
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 0, 1), d.normalize()));
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return col(g, c);
}

/**
 * Kadłub z przekrojów (loft): pawęż na rufie, równoległa część środkowa, zaostrzony dziób z wznosem pokładu.
 * Kolory: burta powyżej linii wodnej, farba podwodna poniżej (ostra granica), opcjonalny pas, pokład.
 */
function hull(o: { L: number; B: number; fb: number; T: number; top: number; bottom: number; deck: number; stripe?: number; bowStart?: number; sheer?: number; transom?: number }) {
  const { L, B, fb, T } = o;
  const bowStart = o.bowStart ?? 0.72, sheer = o.sheer ?? fb * 0.35, transom = o.transom ?? 0.86;
  const N = 28;
  const half = (t: number) => {                          // t = 0 rufa … 1 dziób
    if (t < 0.06) return (B / 2) * (transom + (1 - transom) * Math.sqrt(t / 0.06));
    if (t > bowStart) { const k = (t - bowStart) / (1 - bowStart); return (B / 2) * Math.max(0.02, Math.sqrt(1 - k * k * k)); }
    return B / 2;
  };
  const deckY = (t: number) => fb + sheer * Math.pow(Math.max(0, (t - 0.65) / 0.35), 2);
  // profil przekroju (prawa burta): [szerokość jako ułamek, wysokość]
  const prof = (t: number): [number, number, number][] => {
    const w = half(t), keelW = t > bowStart ? 0.15 : t < 0.06 ? 0.55 : 0.82, dy = deckY(t);
    const bottom = t > 0.9 ? -T * (1 - (t - 0.9) * 4) : -T;   // dziób wyżej (stewa)
    // od góry do dołu; kolor odcinka = kolor jego górnego punktu
    const P: [number, number, number][] = [[w, dy, o.top]];
    if (o.stripe !== undefined && dy > 1.6) P.push([w, 1.3, o.stripe], [w, 0.55, o.top]);
    P.push([w, 0.42, o.bottom], [w * 0.97, bottom * 0.55, o.bottom], [w * keelW, bottom, o.bottom], [0, bottom, o.bottom]);
    return P;
  };
  const pos: number[] = [], cols: number[] = [];
  const cc = new THREE.Color();
  const push = (x: number, y: number, z: number, c: number) => { pos.push(x, y, z); cc.setHex(c); cols.push(cc.r, cc.g, cc.b); };
  const zAt = (t: number) => L / 2 - t * L;
  for (let i = 0; i < N; i++) {
    const t0 = i / N, t1 = (i + 1) / N, P0 = prof(t0), P1 = prof(t1), z0 = zAt(t0), z1 = zAt(t1);
    for (const side of [1, -1]) for (let k = 0; k < P0.length - 1; k++) {
      const a = P0[k], b = P0[k + 1], c = P1[k], d = P1[k + 1];
      const tri = (p: [number, number, number], pz: number, q: [number, number, number], qz: number, r: [number, number, number], rz: number) => {
        // kolor odcinka = kolor jego górnego punktu (ostre pasy)
        const cTop = a[2];
        if (side > 0) { push(p[0], p[1], pz, cTop); push(q[0], q[1], qz, cTop); push(r[0], r[1], rz, cTop); }
        else { push(-p[0], p[1], pz, cTop); push(-r[0], r[1], rz, cTop); push(-q[0], q[1], qz, cTop); }
      };
      tri(a, z0, b, z0, c, z1); tri(b, z0, d, z1, c, z1);
    }
    // pokład
    const w0 = half(t0), w1 = half(t1), y0 = deckY(t0), y1 = deckY(t1);
    push(-w0, y0, z0, o.deck); push(w0, y0, z0, o.deck); push(w1, y1, z1, o.deck);
    push(-w0, y0, z0, o.deck); push(w1, y1, z1, o.deck); push(-w1, y1, z1, o.deck);
  }
  // pawęż
  const P = prof(0), zt = L / 2;
  for (let k = 0; k < P.length - 1; k++) {
    const a = P[k], b = P[k + 1];
    push(-a[0], a[1], zt, a[2]); push(a[0], a[1], zt, a[2]); push(b[0], b[1], zt, a[2]);
    push(-a[0], a[1], zt, a[2]); push(b[0], b[1], zt, a[2]); push(-b[0], b[1], zt, a[2]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  g.computeVertexNormals();
  return { g, half, deckY, zAt };
}

const WHITE = 0xf3f2ee, WIN = 0x1f2a33, GREY = 0x8d9296, DARK = 0x2b2d2f, ORANGE = 0xe8702a;

/** Nadbudówka rufowa: piętra z pasami okien, mostek ze skrzydłami, maszt. */
function superstructure(parts: THREE.BufferGeometry[], z: number, y0: number, B: number, depth: number, floors: number, fh = 2.8) {
  for (let f = 0; f < floors; f++) {
    const w = B * (0.86 - f * 0.03), d = depth * (1 - f * 0.06), y = y0 + f * fh;
    parts.push(box(w, fh, d, 0, y + fh / 2, z, WHITE));
    parts.push(box(w + 0.06, 0.7, d * 0.92, 0, y + fh * 0.6, z, WIN));
    parts.push(box(w * 0.9, 0.7, d + 0.06, 0, y + fh * 0.6, z, WIN));
  }
  const yb = y0 + floors * fh;
  parts.push(box(B * 0.8, fh, depth * 0.55, 0, yb + fh / 2, z - depth * 0.15, WHITE));                // sterówka
  parts.push(box(B * 0.82, 1.1, depth * 0.56, 0, yb + fh * 0.62, z - depth * 0.15, WIN));
  parts.push(box(B * 1.04, 0.35, 3, 0, yb + 0.2, z - depth * 0.38, WHITE));                         // skrzydła mostka
  parts.push(box(B * 0.84, 0.25, depth * 0.6, 0, yb + fh + 0.12, z - depth * 0.15, GREY));
  parts.push(cyl(0.18, 0.22, 6, 0, yb + fh + 3, z - depth * 0.1, WHITE, 6));                         // maszt
  parts.push(box(2.6, 0.15, 0.15, 0, yb + fh + 4.5, z - depth * 0.1, WHITE));
  // łodzie ratunkowe
  for (const s of [-1, 1]) parts.push(box(2.2, 2, 7, s * (B * 0.43 + 1.1), y0 + fh * 1.5, z + depth * 0.1, ORANGE));
  return yb + fh;
}
function funnel(parts: THREE.BufferGeometry[], z: number, y0: number, h: number, w: number, body: number, band: number) {
  const g = new THREE.CylinderGeometry(w * 0.5, w * 0.55, h, 12).toNonIndexed(); g.scale(1, 1, 1.5); g.translate(0, y0 + h / 2, z);
  parts.push(col(g, body));
  const b2 = new THREE.CylinderGeometry(w * 0.51, w * 0.52, h * 0.22, 12).toNonIndexed(); b2.scale(1, 1, 1.5); b2.translate(0, y0 + h * 0.62, z);
  parts.push(col(b2, band));
  const t = new THREE.CylinderGeometry(w * 0.52, w * 0.52, h * 0.1, 12).toNonIndexed(); t.scale(1, 1, 1.5); t.translate(0, y0 + h * 0.95, z);
  parts.push(col(t, DARK));
}
function railing(parts: THREE.BufferGeometry[], pts: THREE.Vector3[], c = WHITE, h = 1.1) {
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    parts.push(bar(V(a.x, a.y + h, a.z), V(b.x, b.y + h, b.z), 0.08, c));
    parts.push(bar(V(a.x, a.y + h * 0.5, a.z), V(b.x, b.y + h * 0.5, b.z), 0.05, c));
    const n = Math.max(1, Math.round(a.distanceTo(b) / 1.6));
    for (let k = 0; k <= n; k++) { const p = a.clone().lerp(b, k / n); parts.push(box(0.06, h, 0.06, p.x, p.y + h / 2, p.z, c)); }
  }
}

export type ShipKind = 'cargo' | 'tanker' | 'barge' | 'passenger';
export const REF_LEN: Record<ShipKind, number> = { tanker: 120, cargo: 110, barge: 70, passenger: 55 };

export function shipGeometry(kind: ShipKind) {
  const parts: THREE.BufferGeometry[] = [];
  const L = REF_LEN[kind];
  if (kind === 'tanker') {
    const B = 19, fb = 4.2;
    const h = hull({ L, B, fb, T: 6.5, top: 0xb3322e, bottom: 0x4a1d20, deck: 0xa5362c, stripe: 0xf2f2ee, bowStart: 0.74 });
    parts.push(h.g);
    // podniesiony pokład dziobowy (bak) z masztem
    parts.push(box(B * 0.7, 2.2, 10, 0, fb + 1.1 + 0.4, h.zAt(0.93), 0xb3322e));
    parts.push(cyl(0.25, 0.3, 9, 0, fb + 6, h.zAt(0.9), 0xf2f2ee, 6));
    // rurociągi wzdłuż pokładu + podesty
    const zA = h.zAt(0.88), zB = h.zAt(0.2);
    for (const x of [-2.4, -1.2, 0, 1.2, 2.4]) parts.push(bar(V(x, fb + 0.6, zA), V(x, fb + 0.6, zB), 0.45, x === 0 ? 0xd8d4cc : 0xc9c3b6));
    parts.push(bar(V(0, fb + 2.4, zA), V(0, fb + 2.4, zB), 1.3, 0x6f7377, 0.15));              // pomost na rurach
    for (let z = zA; z < zB; z += 6) { parts.push(box(0.2, 1.8, 0.2, 0, fb + 1.4, z, 0x6f7377)); parts.push(box(1.3, 0.12, 0.12, 0, fb + 2.4, z, 0x6f7377)); }
    // manifold na śródokręciu: rury poprzeczne, zawory, żurawik do węży
    const zm = h.zAt(0.5);
    for (let k = -2; k <= 2; k++) {
      parts.push(bar(V(-B / 2 + 1, fb + 1.0, zm + k * 1.6), V(B / 2 - 1, fb + 1.0, zm + k * 1.6), 0.5, 0xd8d4cc));
      for (const s of [-1, 1]) { parts.push(cyl(0.45, 0.45, 0.25, s * (B / 2 - 1.2), fb + 1.0, zm + k * 1.6, 0x2c5f8f, 8)); parts.push(box(0.3, 1.2, 0.3, s * (B / 2 - 2.5), fb + 1.6, zm + k * 1.6, 0xd9a521)); }
    }
    for (const s of [-1, 1]) {
      parts.push(cyl(0.35, 0.4, 7, s * 4, fb + 3.5, zm - 6, 0xe0dcd2, 8));
      parts.push(bar(V(s * 4, fb + 7, zm - 6), V(s * (B / 2 - 0.5), fb + 5.5, zm - 2), 0.3, 0xe0dcd2));
    }
    // zbiorniki/wentylacja
    for (let t = 0.3; t < 0.85; t += 0.11) for (const s of [-1, 1]) parts.push(cyl(0.3, 0.3, 1.6, s * 5.5, fb + 0.8, h.zAt(t), 0xe0dcd2, 6));
    // nadbudówka rufowa + komin z pasem
    const zs = h.zAt(0.11);
    const top = superstructure(parts, zs, fb, B, 13, 4);
    funnel(parts, zs + 7.5, fb + 6, top - fb - 3.5, 4.2, 0x2b2b2b, 0xd23a2a);
  } else if (kind === 'cargo') {
    const B = 17, fb = 4.6;
    const h = hull({ L, B, fb, T: 6, top: 0x2b3f57, bottom: 0x5a1f22, deck: 0x7b2d26, stripe: 0xf2f2ee, bowStart: 0.76 });
    parts.push(h.g);
    parts.push(box(B * 0.75, 2.4, 9, 0, fb + 1.2 + 0.4, h.zAt(0.94), 0x2b3f57));
    parts.push(cyl(0.25, 0.3, 8, 0, fb + 6, h.zAt(0.92), 0xf2f2ee, 6));
    // pokrywy luków ładowni (z żebrowaniem) i zrębnice
    const n = 5, z0 = h.zAt(0.86), z1 = h.zAt(0.22), step = (z1 - z0) / n;
    for (let i = 0; i < n; i++) {
      const zc = z0 + (i + 0.5) * step, len = step - 4.5;
      parts.push(box(B * 0.78, 1.6, len, 0, fb + 0.8, zc, 0x3f4448));                    // zrębnica
      parts.push(box(B * 0.74, 0.7, len - 0.8, 0, fb + 1.95, zc, i % 2 ? 0x2f6a3a : 0x3b7a48)); // pokrywa
      for (let k = -2; k <= 2; k++) parts.push(box(B * 0.74, 0.25, 0.3, 0, fb + 2.4, zc + k * len / 5, 0x2a5a32));
      parts.push(box(0.2, 0.3, len - 0.8, 0, fb + 2.45, zc, 0x2a5a32));
    }
    // żurawie pokładowe między lukami: kolumna, kabina, wysięgnik
    for (let i = 1; i < n; i++) {
      const zc = z0 + i * step, s = i % 2 ? 1 : -1;
      parts.push(cyl(1.1, 1.3, 8, s * 2.5, fb + 4, zc, 0xd8b23a));
      parts.push(box(2.6, 2.4, 2.8, s * 2.5, fb + 9.2, zc, 0xd8b23a));
      parts.push(box(2.65, 0.8, 1.2, s * 2.5, fb + 9.6, zc - 1, WIN));
      parts.push(bar(V(s * 2.5, fb + 8.6, zc), V(-s * 4, fb + 20, zc + (i % 2 ? 16 : -16)), 0.7, 0xd8b23a));
      parts.push(bar(V(-s * 4, fb + 20, zc + (i % 2 ? 16 : -16)), V(-s * 4, fb + 9, zc + (i % 2 ? 16 : -16)), 0.08, DARK));
    }
    const zs = h.zAt(0.1);
    const top = superstructure(parts, zs, fb, B, 12, 4);
    funnel(parts, zs + 7, fb + 6, top - fb - 3.5, 3.6, 0xf2f2ee, 0x2c5f8f);
  } else if (kind === 'barge') {
    const B = 11, fb = 1.4;
    const h = hull({ L, B, fb, T: 2.2, top: 0x26292c, bottom: 0x5a2a24, deck: 0x4a4d50, bowStart: 0.9, sheer: 0.4, transom: 0.95 });
    parts.push(h.g);
    // ładownia: zrębnica + ładunek (piasek/kruszywo)
    const zA = h.zAt(0.86), zB = h.zAt(0.18), len = zB - zA;
    for (const s of [-1, 1]) parts.push(box(0.4, 1.4, len, s * (B / 2 - 0.9), fb + 0.7, zA + len / 2, 0x3a3d40));
    parts.push(box(B - 1.8, 0.4, 0.4, 0, fb + 1.2, zA, 0x3a3d40)); parts.push(box(B - 1.8, 0.4, 0.4, 0, fb + 1.2, zB, 0x3a3d40));
    const heap = new THREE.CylinderGeometry(0.5, 1, 1, 4, 1).toNonIndexed(); heap.rotateY(Math.PI / 4); heap.scale((B - 2.6) / 1.414, 2.2, len / 1.414 * 0.96);
    heap.translate(0, fb + 1.1, zA + len / 2); parts.push(col(heap, 0xb9a27a));
    // sterówka na rufie (podnoszona), maszt, reling
    const zs = h.zAt(0.07);
    parts.push(box(B * 0.8, 2.4, 6, 0, fb + 1.2, zs, 0xe9e6df));
    parts.push(box(0.9, 3, 0.9, 0, fb + 3.9, zs, 0x5a5f63));
    parts.push(box(4.2, 2.3, 3.4, 0, fb + 6.5, zs, WHITE));
    parts.push(box(4.25, 1, 3.45, 0, fb + 6.9, zs, WIN));
    parts.push(box(4.6, 0.2, 3.8, 0, fb + 7.75, zs, 0x3d6e9e));
    parts.push(cyl(0.12, 0.12, 4, 1.2, fb + 9.5, zs + 1, WHITE, 6));
    railing(parts, [V(-B / 2 + 0.3, fb, h.zAt(0.12)), V(-B / 2 + 0.3, fb, h.zAt(0.0)), V(B / 2 - 0.3, fb, h.zAt(0.0)), V(B / 2 - 0.3, fb, h.zAt(0.12))], 0xd9d4c8, 0.9);
  } else {
    // statek pasażerski (jak przy Wałach): biały, 3 pokłady, pasy okien, otwarty pokład z relingiem, mostek
    const B = 9.5, fb = 1.9;
    const h = hull({ L, B, fb, T: 1.6, top: WHITE, bottom: 0x1f3550, deck: 0xb8a68a, stripe: 0x1f5a8a, bowStart: 0.72, sheer: 0.6, transom: 0.8 });
    parts.push(h.g);
    const fh = 2.5, zMid = h.zAt(0.45);
    const decks = [{ len: L * 0.74, w: B * 0.94, off: 0.02 }, { len: L * 0.6, w: B * 0.9, off: 0.05 }, { len: L * 0.3, w: B * 0.84, off: -0.12 }];
    decks.forEach((d, k) => {
      const y = fb + k * fh, z = zMid + d.off * L;
      parts.push(box(d.w, fh, d.len, 0, y + fh / 2, z, WHITE));
      parts.push(box(d.w + 0.05, 1.1, d.len * 0.94, 0, y + fh * 0.58, z, WIN));               // pas okien (burty)
      parts.push(box(d.w * 0.86, 1.1, d.len + 0.05, 0, y + fh * 0.58, z, WIN));               // przód/tył
      for (let i = -Math.floor(d.len / 4); i <= Math.floor(d.len / 4); i++) for (const s of [-1, 1])  // słupki między oknami
        parts.push(box(0.12, 1.12, 0.25, s * (d.w / 2 + 0.03), y + fh * 0.58, z + i * 2, WHITE));
      parts.push(box(d.w + 0.2, 0.18, d.len + 0.2, 0, y + fh, z, 0xdedbd2));                  // gzyms pokładu
    });
    // otwarty pokład górny (na dachu 2. pokładu) z relingiem i ławkami
    const yTop = fb + 2 * fh, d1 = decks[1], zt = zMid + d1.off * L;
    const xs = d1.w / 2 - 0.15, za = zt - d1.len / 2 + 0.15, zb = zt + d1.len / 2 - 0.15;
    railing(parts, [V(-xs, yTop, za), V(xs, yTop, za), V(xs, yTop, zb), V(-xs, yTop, zb), V(-xs, yTop, za)], 0xdfe3e6, 1.05);
    for (let z = za + 3; z < zb - 2; z += 3) for (const s of [-1, 1]) if (Math.abs(z - (zMid - 0.12 * L)) > L * 0.17) parts.push(box(0.6, 0.45, 2, s * (xs - 1.4), yTop + 0.23, z, 0x2f6db5));
    // mostek (sterówka) z przodu najwyższego pokładu + maszt, mały komin
    const d2 = decks[2], z2 = zMid + d2.off * L, y2 = fb + 3 * fh;
    parts.push(box(B * 0.6, 2.2, 4, 0, y2 + 1.1, z2 - d2.len / 2 + 2, WHITE));
    parts.push(box(B * 0.62, 1, 4.05, 0, y2 + 1.4, z2 - d2.len / 2 + 2, WIN));
    parts.push(cyl(0.12, 0.15, 5, 0, y2 + 4.6, z2 - d2.len / 2 + 2, WHITE, 6));
    parts.push(box(1.6, 0.12, 0.12, 0, y2 + 5.6, z2 - d2.len / 2 + 2, WHITE));
    funnel(parts, z2 + d2.len / 2 - 2.5, y2, 2.6, 1.8, 0x1f5a8a, WHITE);
    // reling na dziobie i rufie głównego pokładu
    railing(parts, [V(-h.half(0.86) + 0.2, h.deckY(0.86), h.zAt(0.86)), V(0, h.deckY(0.99), h.zAt(0.99)), V(h.half(0.86) - 0.2, h.deckY(0.86), h.zAt(0.86))], 0xdfe3e6, 1);
    railing(parts, [V(-B / 2 + 0.25, fb, h.zAt(0.12)), V(-B / 2 + 0.25, fb, h.zAt(0.005)), V(B / 2 - 0.25, fb, h.zAt(0.005)), V(B / 2 - 0.25, fb, h.zAt(0.12))], 0xdfe3e6, 1);
    // koła ratunkowe na burtach
    for (const s of [-1, 1]) for (const t of [0.3, 0.6]) parts.push(col(new THREE.TorusGeometry(0.35, 0.1, 6, 12).toNonIndexed().rotateY(Math.PI / 2).translate(s * (B * 0.47 + 0.1), fb + 1.2, h.zAt(t)), ORANGE));
  }
  return mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)))!;
}

export interface ShipSpec { kind: ShipKind; a: [number, number]; b: [number, number] }   // a = rufa, b = dziób

export function buildShips(list: ShipSpec[], uTime: { value: number }) {
  const g = new THREE.Group(); g.name = 'statki';
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.1, side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uTime;
    sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
        float ph = instanceMatrix[3].x * 0.1 + instanceMatrix[3].z * 0.07;
      #else
        float ph = modelMatrix[3].x * 0.1;
      #endif
      transformed.y += 0.05 * sin(uTime * 0.6 + ph);`);
  };
  const byKind = new Map<ShipKind, ShipSpec[]>();
  for (const s of list) { if (!byKind.has(s.kind)) byKind.set(s.kind, []); byKind.get(s.kind)!.push(s); }
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = V(0, 1, 0);
  for (const [kind, ships] of byKind) {
    const geo = shipGeometry(kind);
    const inst = new THREE.InstancedMesh(geo, mat, ships.length);
    ships.forEach((s, i) => {
      const L = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]);
      const k = L / REF_LEN[kind];
      // proporcje kadłuba zostają, ale nadbudówki nie rosną ponad miarę: wysokość skalowana łagodniej
      const ky = Math.sqrt(k);
      q.setFromAxisAngle(up, Math.atan2(-(s.b[0] - s.a[0]), -(s.b[1] - s.a[1])));
      m.compose(V((s.a[0] + s.b[0]) / 2, 0, (s.a[1] + s.b[1]) / 2), q, V(k, ky, k));
      inst.setMatrixAt(i, m);
      const BEAM: Record<ShipKind, number> = { tanker: 19, cargo: 17, barge: 11, passenger: 9.5 };
      addBox({ cx: (s.a[0] + s.b[0]) / 2, cz: (s.a[1] + s.b[1]) / 2, fx: (s.b[0] - s.a[0]) / L, fz: (s.b[1] - s.a[1]) / L, hl: L / 2, hw: BEAM[kind] * k / 2 });
    });
    inst.castShadow = inst.receiveShadow = true;
    inst.computeBoundingSphere();
    inst.name = 'statki:' + kind;
    g.add(inst);
  }
  return g;
}

// Statki z filmu przelotu, ustawione wg ortofotomapy (metry lokalne). Te same dane czyta scripts/prep_area.py (woda pod kadłubami).
import shipsData from '../data/ships.json';
export const SHIPS = shipsData as ShipSpec[];
