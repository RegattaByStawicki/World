import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Batcher } from './batch';

// Dźwigi portowe i stoczniowe: dźwig portalowy (port), żuraw stoczniowy, suwnica bramowa (Wulkan),
// suwnica kontenerowa STS, koparka przeładunkowa. Każdy typ = dwie wspólne geometrie (część malowana
// barwiona kolorem instancji + część stała z kolorami wierzchołków) → InstancedMesh przez Batcher.
// Lokalny układ modelu: +x = kierunek wysięgnika (nad wodę), y = góra; suwnica: belka wzdłuż z.

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const Z = V(0, 0, 1);

function paint(g: THREE.BufferGeometry, c: number) {
  const cc = new THREE.Color(c), n = g.getAttribute('position').count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([cc.r, cc.g, cc.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g.deleteAttribute('uv'); return g;
}
/** Belka (pręt kratownicy) między punktami a i b, przekrój w×h. */
function bar(a: THREE.Vector3, b: THREE.Vector3, w: number, h = w, c = 0xffffff) {
  const d = b.clone().sub(a), L = d.length();
  const g = new THREE.BoxGeometry(w, h, L).toNonIndexed();
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(Z, d.normalize()));
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return paint(g, c);
}
function box(w: number, h: number, d: number, x: number, y: number, z: number, c: number) {
  return paint(new THREE.BoxGeometry(w, h, d).toNonIndexed().translate(x, y, z), c);
}
function cyl(r: number, h: number, x: number, y: number, z: number, c: number, seg = 14) {
  return paint(new THREE.CylinderGeometry(r, r, h, seg).toNonIndexed().translate(x, y, z), c);
}

/** Kratownica przestrzenna (wysięgnik): 4 pasy + krzyżulce, przekrój zwęża się ku końcowi. */
function truss(p0: THREE.Vector3, p1: THREE.Vector3, w0: number, w1: number, h0: number, h1: number, chord: number, step: number, out: THREE.BufferGeometry[]) {
  const dir = p1.clone().sub(p0); const L = dir.length(); dir.normalize();
  const side = new THREE.Vector3(0, 1, 0).cross(dir); if (side.lengthSq() < 1e-6) side.set(0, 0, 1); side.normalize();
  const up = dir.clone().cross(side).normalize();
  const n = Math.max(2, Math.round(L / step));
  const corner = (t: number, sx: number, sy: number) => {
    const w = w0 + (w1 - w0) * t, h = h0 + (h1 - h0) * t;
    return p0.clone().addScaledVector(dir, L * t).addScaledVector(side, sx * w / 2).addScaledVector(up, sy * h / 2);
  };
  const C: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (const [sx, sy] of C) out.push(bar(corner(0, sx, sy), corner(1, sx, sy), chord));
  const d = chord * 0.55;
  for (let i = 0; i < n; i++) {
    const t0 = i / n, t1 = (i + 1) / n;
    for (let k = 0; k < 4; k++) {
      const [ax, ay] = C[k], [bx, by] = C[(k + 1) % 4];
      // zygzak na każdej ścianie (naprzemiennie)
      if (i % 2 === 0) out.push(bar(corner(t0, ax, ay), corner(t1, bx, by), d));
      else out.push(bar(corner(t0, bx, by), corner(t1, ax, ay), d));
    }
    if (i % 2 === 0) for (let k = 0; k < 4; k++) { const [ax, ay] = C[k], [bx, by] = C[(k + 1) % 4]; out.push(bar(corner(t1, ax, ay), corner(t1, bx, by), d)); }
  }
}

const WHITE = 0xffffff;      // część malowana (kolor instancji)
const HOUSE = 0xe9e6de, ROOF = 0x8b9095, DARK = 0x3d4246, GLASS = 0x26323b, ROPE = 0x2a2a2a;

/** Dźwig portalowy z wysięgnikiem żurawiowym (dziobek, cięgna, przeciwwaga) — jak na nabrzeżach portu Szczecin. */
function portalCrane(o: { gauge: number; legH: number; jibL: number; jibAng: number; tower: number; chord: number }) {
  const P: THREE.BufferGeometry[] = [], F: THREE.BufferGeometry[] = [];
  const g = o.gauge / 2, top = g * 0.72, H = o.legH;
  // portal: 4 nogi pochylone do środka, rygle u góry, stężenia na ścianach
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) P.push(bar(V(sx * g, 0, sz * g), V(sx * top, H, sz * top), o.chord * 1.4));
  for (const s of [-1, 1]) {
    P.push(bar(V(-top, H, s * top), V(top, H, s * top), o.chord * 1.5, o.chord * 2.2));
    P.push(bar(V(s * top, H, -top), V(s * top, H, top), o.chord * 1.5, o.chord * 2.2));
    P.push(bar(V(-g * 0.92, H * 0.08, s * g * 0.92), V(top, H * 0.9, s * top), o.chord * 0.8));   // stężenie
    P.push(bar(V(s * g * 0.92, H * 0.08, -g * 0.92), V(s * top, H * 0.9, top), o.chord * 0.8));
  }
  // wózki jezdne na szynach
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) F.push(box(1.6, 0.9, 2.6, sx * g, 0.45, sz * g, DARK));
  // obrotnica, maszynownia, kabina operatora
  F.push(cyl(top * 0.9, 0.8, 0, H + 0.4, 0, DARK, 18));
  const hy = H + 0.8;
  F.push(box(o.tower * 0.42, o.tower * 0.24, o.tower * 0.3, -o.tower * 0.12, hy + o.tower * 0.12, 0, HOUSE));
  F.push(box(o.tower * 0.44, 0.35, o.tower * 0.32, -o.tower * 0.12, hy + o.tower * 0.24 + 0.17, 0, ROOF));
  F.push(box(2.2, 2.4, 2.2, o.tower * 0.13, hy + 1.6, o.tower * 0.1, HOUSE));
  F.push(box(2.25, 0.9, 2.25, o.tower * 0.13, hy + 1.9, o.tower * 0.1, GLASS));
  // kozioł (A-rama) nad maszynownią
  const ax = 0.0, aTop = V(ax, hy + o.tower, 0);
  for (const s of [-1, 1]) {
    P.push(bar(V(o.tower * 0.12, hy + o.tower * 0.24, s * o.tower * 0.13), aTop, o.chord * 1.1));
    P.push(bar(V(-o.tower * 0.3, hy + o.tower * 0.24, s * o.tower * 0.13), aTop, o.chord * 1.1));
  }
  // wysięgnik kratowy
  const piv = V(o.tower * 0.15, hy + o.tower * 0.3, 0);
  const tip = piv.clone().add(V(Math.cos(o.jibAng) * o.jibL, Math.sin(o.jibAng) * o.jibL, 0));
  truss(piv, tip, o.chord * 5, o.chord * 2.2, o.chord * 4, o.chord * 2, o.chord, o.jibL / 9, P);
  // dziobek (krótka belka na końcu wysięgnika, pochylona w dół — żuraw o poziomym ruchu ładunku)
  const beak = tip.clone().add(V(o.jibL * 0.18, -o.jibL * 0.06, 0));
  const beakBack = tip.clone().add(V(-o.jibL * 0.12, o.jibL * 0.035, 0));
  P.push(bar(beakBack, beak, o.chord * 1.6, o.chord * 2.4));
  // cięgno od kozła do tyłu dziobka i ramię przeciwwagi
  F.push(bar(aTop, beakBack, o.chord * 0.6, o.chord * 0.6, DARK));
  const cw = V(-o.tower * 0.55, hy + o.tower * 0.62, 0);
  P.push(bar(aTop, cw, o.chord * 1.2));
  P.push(bar(V(-o.tower * 0.3, hy + o.tower * 0.24, 0), cw, o.chord * 0.9));
  F.push(box(o.tower * 0.22, o.tower * 0.16, o.tower * 0.2, cw.x, cw.y - o.tower * 0.06, 0, DARK));
  // lina z hakiem
  const hookY = Math.max(H * 0.6, beak.y - o.jibL * 0.6);
  F.push(bar(beak, V(beak.x, hookY, 0), 0.12, 0.12, ROPE));
  F.push(box(0.8, 1.0, 0.8, beak.x, hookY - 0.5, 0, 0xd9a521));
  return { paint: mergeGeometries(P)!, fixed: mergeGeometries(F)! };
}

/** Suwnica bramowa stoczniowa: dwie nogi (A) na torach, dwie belki skrzynkowe, wózek. Belka wzdłuż z, długość = span. */
function gantryCrane(span: number, H: number) {
  const P: THREE.BufferGeometry[] = [], F: THREE.BufferGeometry[] = [];
  const half = span / 2, ext = 9, gh = 5.5, gw = 2.6, gx = 2.6;
  for (const s of [-1, 1]) {
    const z = s * half;
    // noga: dwie skrzynkowe kolumny w kształcie A + rygiel + belka progowa na wózkach
    P.push(bar(V(-8, 2.2, z), V(-gx, H, z), 2.2, 2.6));
    P.push(bar(V(8, 2.2, z), V(gx, H, z), 2.2, 2.6));
    P.push(bar(V(-6, H * 0.45, z), V(6, H * 0.45, z), 1.2, 1.6));
    P.push(box(18, 2.2, 3.2, 0, 1.1, z, WHITE));
    for (const x of [-7, -3, 3, 7]) F.push(box(2.4, 1.1, 3.4, x, 0.5, z, DARK));
  }
  // dwie belki główne + pomost
  for (const sx of [-1, 1]) P.push(box(gw, gh, span + ext * 2, sx * gx, H + gh / 2, 0, WHITE));
  P.push(box(gx * 2 + gw, 0.5, span + ext * 2, 0, H + gh + 0.25, 0, WHITE));
  // poręcze na belkach
  for (const sx of [-1, 1]) F.push(box(0.1, 1.1, span + ext * 2, sx * (gx + gw / 2), H + gh + 1.0, 0, 0xd0cec6));
  // wózek z wciągarkami i kabiną
  const tz = -half * 0.25;
  P.push(box(gx * 2 + gw + 2, 4.5, 12, 0, H + gh + 2.75, tz, WHITE));
  F.push(box(gx * 2 + gw + 2.1, 0.5, 12.1, 0, H + gh + 5.2, tz, ROOF));
  F.push(box(3, 3, 3, gx + 2.5, H - 1.5, tz + 4, HOUSE));
  F.push(box(3.05, 1.2, 3.05, gx + 2.5, H - 1.2, tz + 4, GLASS));
  for (const sx of [-1.2, 1.2]) F.push(bar(V(sx, H, tz), V(sx, H * 0.35, tz), 0.15, 0.15, ROPE));
  F.push(box(5, 1.2, 2, 0, H * 0.35 - 0.6, tz, 0x50565a));
  return { paint: mergeGeometries(P)!, fixed: mergeGeometries(F)! };
}

/** Suwnica kontenerowa nabrzeżowa (STS): portal, wysięgnik nad wodę, A-rama, maszynownia. */
function stsCrane() {
  const P: THREE.BufferGeometry[] = [], F: THREE.BufferGeometry[] = [];
  const gx = 13, gz = 8, H = 34, by = 38;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) P.push(bar(V(sx * gx, 0.8, sz * gz), V(sx * gx, by, sz * gz), 1.6, 1.6));
  for (const sz of [-1, 1]) { P.push(bar(V(-gx, 12, sz * gz), V(gx, 12, sz * gz), 1.2, 2)); P.push(bar(V(-gx, H, sz * gz), V(gx, H, sz * gz), 1.4, 2.4)); }
  for (const sx of [-1, 1]) P.push(bar(V(sx * gx, H, -gz), V(sx * gx, H, gz), 1.4, 2.4));
  for (const sz of [-1, 1]) P.push(bar(V(-gx, 2, sz * gz), V(gx, 11.5, sz * gz), 0.8));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) F.push(box(2, 1, 4, sx * gx, 0.5, sz * gz, DARK));
  // wysięgnik: dwie belki skrzynkowe od zaplecza nad wodę
  for (const sz of [-1, 1]) P.push(box(66, 2.6, 1.4, 14, by + 1.3, sz * 3.2, WHITE));
  // A-rama i odciągi
  const apex = (sz: number) => V(gx * 0.4, by + 22, sz * 3.2);
  for (const sz of [-1, 1]) {
    P.push(bar(V(gx, by, sz * gz * 0.6), apex(sz), 1.2));
    P.push(bar(V(-gx, by, sz * gz * 0.6), apex(sz), 1.2));
    F.push(bar(apex(sz), V(44, by + 2.6, sz * 3.2), 0.35, 0.35, DARK));
    F.push(bar(apex(sz), V(28, by + 2.6, sz * 3.2), 0.35, 0.35, DARK));
    F.push(bar(apex(sz), V(-17, by + 2.6, sz * 3.2), 0.35, 0.35, DARK));
  }
  P.push(bar(apex(-1), apex(1), 1.2));
  // maszynownia na zapleczu, wózek z kabiną nad wodą, rozpieracz
  F.push(box(9, 4.5, 9, -14, by + 4.9, 0, HOUSE));
  F.push(box(9.2, 0.4, 9.2, -14, by + 7.3, 0, ROOF));
  F.push(box(4, 2, 5, 22, by - 1, 0, 0x5c6266));
  F.push(box(2.6, 2.4, 2.6, 22, by - 3.4, 2.8, HOUSE));
  F.push(box(2.65, 1, 2.65, 22, by - 3.3, 2.8, GLASS));
  for (const sz of [-1, 1]) F.push(bar(V(22, by - 2, sz), V(22, 18, sz), 0.12, 0.12, ROPE));
  F.push(box(2.6, 1, 12.5, 22, 17.5, 0, 0xd9a521));
  return { paint: mergeGeometries(P)!, fixed: mergeGeometries(F)! };
}

/** Koparka przeładunkowa (przeładowarka z chwytakiem): podstawa, nadwozie, wysięgnik i ramię, kabina na kolumnie. */
function handler() {
  const P: THREE.BufferGeometry[] = [], F: THREE.BufferGeometry[] = [];
  F.push(box(5.5, 1.4, 5, 0, 0.7, 0, DARK));                     // podwozie
  for (const sz of [-1, 1]) F.push(box(6, 1.2, 1.2, 0, 0.6, sz * 2.3, 0x2b2b2b));
  F.push(cyl(1.4, 0.8, 0, 1.8, 0, DARK));
  P.push(box(5.4, 2.6, 3.4, -0.9, 3.4, 0, WHITE));              // nadwozie
  F.push(box(1.6, 2.2, 3.3, -3.4, 3.2, 0, 0x4a4f52));            // przeciwwaga
  P.push(bar(V(0.3, 4.5, -0.5), V(0.3, 7.5, -0.9), 0.6));       // kolumna kabiny
  F.push(box(2, 2.1, 1.8, 0.6, 8.6, -0.9, 0xd9d6cf));
  F.push(box(2.05, 1, 1.85, 0.6, 8.9, -0.9, GLASS));
  for (const sz of [-0.45, 0.45]) {
    P.push(bar(V(1.2, 4.2, sz + 0.6), V(9, 13.5, sz + 0.6), 0.7, 1.1));      // wysięgnik
    P.push(bar(V(9, 13.5, sz + 0.6), V(14, 4.5, sz + 0.6), 0.55, 0.8));      // ramię
  }
  F.push(bar(V(2.5, 4.8, 0.6), V(6.5, 10.6, 0.6), 0.3, 0.3, 0x9aa0a4));      // siłowniki
  F.push(box(1.6, 1.8, 1.6, 14, 3.2, 0.6, 0x4a4f52));                         // chwytak
  return { paint: mergeGeometries(P)!, fixed: mergeGeometries(F)! };
}

let shared: Record<string, { paint: THREE.BufferGeometry; fixed: THREE.BufferGeometry }> | null = null;
function models() {
  if (!shared) shared = {
    portal: portalCrane({ gauge: 10.5, legH: 9.5, jibL: 31, jibAng: 0.66, tower: 11, chord: 0.42 }),
    yard: portalCrane({ gauge: 13, legH: 13, jibL: 46, jibAng: 0.92, tower: 14, chord: 0.55 }),
    sts: stsCrane(),
    handler: handler(),
  };
  return shared;
}

const KINDS = ['portal', 'yard', 'sts', 'handler'] as const;
export type CraneKind = typeof KINDS[number];

/** Rejestruje geometrie dźwigów w Batcherze (klucze crane_<typ>_p / crane_<typ>_f). */
export function registerCranes(b: Batcher) {
  const m = models();
  const pm = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.35 });
  const fm = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.2 });
  for (const k of KINDS) { b.register(`crane_${k}_p`, m[k].paint, pm); b.register(`crane_${k}_f`, m[k].fixed, fm); }
}
/** Dodaje dźwig: (x,y,z) podstawa, (dx,dz) kierunek wysięgnika w świecie, color = kolor malowania. */
export function addCrane(b: Batcher, kind: CraneKind, x: number, y: number, z: number, dx: number, dz: number, color: number, scale = 1) {
  const rot = Math.atan2(-dz, dx);
  const s = { x: scale, y: scale, z: scale };
  b.add(`crane_${kind}_p`, { x, y, z }, rot, s, color);
  b.add(`crane_${kind}_f`, { x, y, z }, rot, s, 0xffffff);
}

/** Napis na belce suwnicy (tekstura z canvasa, obie strony). */
function signTexture(text: string) {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 64; const g = c.getContext('2d')!;
  g.fillStyle = '#e2b52c'; g.fillRect(0, 0, 1024, 64);
  g.fillStyle = '#1d3f7a'; g.font = 'bold 50px Arial, Helvetica, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 512, 35);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

// ---- dźwigi ustawione wg ortofoto GUGiK (metry lokalne; dx,dz = kierunek wysięgnika nad wodę) ----
const GREEN = 0x3f9a5a, GREEN2 = 0x2f8250, YELLOW = 0xe3b42a, YELLOW2 = 0xd9a82a, STS_BLUE = 0x3f7fb8, RED = 0xc23a2c;
interface CraneSpec { k: CraneKind; at: [number, number]; d: [number, number]; c: number; s?: number }
export const HARBOR_CRANES: CraneSpec[] = [
  // Port — nabrzeże zachodnie pirsu (przy masowcu i składowisku drewna), wysięgniki nad Odrę
  { k: 'portal', at: [-3630, -4213], d: [-0.985, -0.17], c: GREEN },
  { k: 'portal', at: [-3649, -4115], d: [-0.985, -0.17], c: GREEN2 },
  { k: 'portal', at: [-3672, -4037], d: [-0.985, -0.17], c: YELLOW },
  { k: 'portal', at: [-3692, -3851], d: [-0.985, -0.17], c: YELLOW2 },
  { k: 'portal', at: [-3711, -3738], d: [-0.985, -0.17], c: YELLOW },
  // Port — nabrzeże wschodnie pirsu
  { k: 'portal', at: [-3416, -4062], d: [0.985, 0.17], c: GREEN },
  { k: 'portal', at: [-3412, -3988], d: [0.985, 0.17], c: GREEN2 },
  // przy suchym doku na północnym zachodzie obszaru portu
  { k: 'portal', at: [-3863, -4342], d: [0.6, 0.8], c: YELLOW },
  // terminal kontenerowy (suwnice STS), wysięgniki nad basen
  { k: 'sts', at: [-3248, -3751], d: [-0.97, -0.24], c: STS_BLUE },
  { k: 'sts', at: [-3301, -3580], d: [-0.97, -0.24], c: STS_BLUE },
  { k: 'sts', at: [-3312, -3530], d: [-0.97, -0.24], c: STS_BLUE },
  // czerwone koparki przeładunkowe (drewno / drobnica)
  { k: 'handler', at: [-3666, -4006], d: [-0.985, -0.17], c: RED },
  { k: 'handler', at: [-3659, -3958], d: [-0.9, 0.3], c: RED },
  { k: 'handler', at: [-3700, -3800], d: [-0.985, -0.17], c: RED },
  // Stocznia Wulkan — żurawie przy nabrzeżu wyposażeniowym (przy tankowcu) i na cyplu
  { k: 'yard', at: [-3466, -5484], d: [0.97, 0.26], c: YELLOW },
  { k: 'yard', at: [-3474, -5448], d: [0.97, 0.26], c: YELLOW2 },
  { k: 'yard', at: [-3380, -5682], d: [0.9, 0.43], c: YELLOW },
  { k: 'yard', at: [-3394, -5718], d: [0.75, 0.66], c: YELLOW2 },
  { k: 'yard', at: [-3428, -5606], d: [0.95, 0.3], c: YELLOW },
  // przy pochylniach (z cieni na ortofoto)
  { k: 'yard', at: [-3700, -5768], d: [0.93, -0.36], c: YELLOW },
  { k: 'yard', at: [-3572, -5040], d: [0.95, -0.3], c: YELLOW2 },
];
// suwnice bramowe: nogi A i B (oś belki), wysokość do spodu belki
export const GANTRIES: { a: [number, number]; b: [number, number]; h: number; text?: string }[] = [
  { a: [-3664, -5746], b: [-3633, -5664], h: 52, text: 'STOCZNIA SZCZECIN' },
  { a: [-3639, -5119], b: [-3579, -5026], h: 46 },
];

export function buildHarborCranes(groundAt: (x: number, z: number) => number = () => 1.0) {
  const b = new Batcher(); registerCranes(b);
  for (const c of HARBOR_CRANES) {
    const L = Math.hypot(c.d[0], c.d[1]);
    addCrane(b, c.k, c.at[0], groundAt(c.at[0], c.at[1]), c.at[1], c.d[0] / L, c.d[1] / L, c.c, c.s ?? 1);
  }
  const g = b.build(); g.name = 'dzwigi';
  const pm = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.35, color: YELLOW });
  const fm = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.2 });
  for (const s of GANTRIES) {
    const span = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]);
    const m = gantryCrane(span, s.h);
    const grp = new THREE.Group();
    const mp = new THREE.Mesh(m.paint, pm), mf = new THREE.Mesh(m.fixed, fm);
    for (const o of [mp, mf]) { o.castShadow = o.receiveShadow = true; grp.add(o); }
    if (s.text) {
      const tex = signTexture(s.text);
      const sm = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6, metalness: 0.2 });
      const len = Math.min(span * 0.8, 70);
      for (const sx of [-1, 1]) {
        const pl = new THREE.Mesh(new THREE.PlaneGeometry(len, len / 16), sm);
        pl.position.set(sx * (2.6 + 1.31 + 0.02), s.h + 2.75, 0); pl.rotation.y = sx * Math.PI / 2;
        grp.add(pl);
      }
    }
    grp.position.set((s.a[0] + s.b[0]) / 2, groundAt((s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2), (s.a[1] + s.b[1]) / 2);
    grp.rotation.y = Math.atan2(s.b[0] - s.a[0], s.b[1] - s.a[1]);
    g.add(grp);
  }
  return g;
}

/** Czy w pobliżu jest już ręcznie ustawiony dźwig (żeby nie dublować dźwigów z OSM). */
export function nearManualCrane(x: number, z: number, r = 30) {
  return HARBOR_CRANES.some((c) => Math.hypot(c.at[0] - x, c.at[1] - z) < r) ||
    GANTRIES.some((s) => Math.hypot((s.a[0] + s.b[0]) / 2 - x, (s.a[1] + s.b[1]) / 2 - z) < 60);
}
