import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Override } from './osmPort';

// Wały Chrobrego (tarasy, fontanna, pawilony), napis „AKADEMIA MORSKA”, Most Długi (zwodzony, dwie białe
// wieżyczki) i kratownicowe mosty kolejowe na Odrze. Położenia odczytane z ortofoto GUGiK (metry lokalne).

// gmachy nad tarasami: czerwone dachy mansardowe (obrysy z OSM, obszar „srodmiescie”)
export const WALY_OVERRIDES: Override[] = [
  { at: [-4609, -3858], name: 'Urząd Wojewódzki', wall: '#d8c8a8', roofColour: '#a9503a', height: 19, roof: 'mansard' },
  { at: [-4636, -3891], name: 'Urząd Wojewódzki (skrzydło)', wall: '#d8c8a8', roofColour: '#a9503a', height: 17, roof: 'mansard' },
  { at: [-4685, -3736], name: 'Muzeum Narodowe', wall: '#d6c9ae', roofColour: '#a24c37', height: 17, roof: 'mansard' },
  { at: [-4738, -3634], name: 'Akademia Morska', wall: '#efe9de', roofColour: '#b4503a', height: 16, roof: 'mansard' },
];

function col(g: THREE.BufferGeometry, c: number) {
  const cc = new THREE.Color(c), n = g.getAttribute('position').count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([cc.r, cc.g, cc.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3)); if (g.getAttribute('uv')) g.deleteAttribute('uv'); return g;
}
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
function bar(a: THREE.Vector3, b: THREE.Vector3, w: number, h: number, c: number) {
  const d = b.clone().sub(a), L = d.length();
  const g = new THREE.BoxGeometry(w, h, L).toNonIndexed();
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 0, 1), d.normalize()));
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return col(g, c);
}

/** Układ lokalny: u wzdłuż nabrzeża, v w stronę rzeki. */
function frame(o: [number, number], vDir: [number, number]) {
  const [vx, vz] = vDir; const L = Math.hypot(vx, vz); const v = [vx / L, vz / L]; const u = [v[1], -v[0]];
  const P = (uu: number, vv: number, y: number) => V(o[0] + u[0] * uu + v[0] * vv, y, o[1] + u[1] * uu + v[1] * vv);
  const rot = Math.atan2(u[0], u[1]);   // obrót bryły, której lokalne z = u
  return { P, rot, u, v };
}
function boxAt(F: ReturnType<typeof frame>, u0: number, u1: number, v0: number, v1: number, y0: number, y1: number, c: number) {
  const g = new THREE.BoxGeometry(v1 - v0, y1 - y0, u1 - u0).toNonIndexed();
  // lokalne x = v, z = u
  const m = new THREE.Matrix4().makeBasis(V(F.v[0], 0, F.v[1]), V(0, 1, 0), V(F.u[0], 0, F.u[1]));
  g.applyMatrix4(m);
  const c0 = F.P((u0 + u1) / 2, (v0 + v1) / 2, (y0 + y1) / 2);
  g.translate(c0.x, c0.y, c0.z);
  return col(g, c);
}

const STONE = 0xcfc2a5, STONE2 = 0xb9ab8e, GRASS = 0x6b8a45, PATH = 0xd8cfbb, WHITE = 0xf1ede4, COPPER = 0x5f9483, DARKW = 0x2f3a40;

function balustrade(out: THREE.BufferGeometry[], a: THREE.Vector3, b: THREE.Vector3) {
  out.push(bar(V(a.x, a.y + 1.0, a.z), V(b.x, b.y + 1.0, b.z), 0.28, 0.16, WHITE));
  out.push(bar(V(a.x, a.y + 0.08, a.z), V(b.x, b.y + 0.08, b.z), 0.32, 0.16, WHITE));
  const L = a.distanceTo(b), n = Math.max(1, Math.floor(L / 0.55));
  for (let i = 0; i <= n; i++) {
    const p = a.clone().lerp(b, i / n);
    out.push(col(new THREE.CylinderGeometry(0.07, 0.09, 0.85, 5).toNonIndexed().translate(p.x, p.y + 0.55, p.z), WHITE));
  }
}

/** Pawilon (wieżyczka) na dolnym tarasie: ośmioboczny, jasny, z miedzianą kopułą i latarnią. */
function pavilion(out: THREE.BufferGeometry[], p: THREE.Vector3) {
  out.push(col(new THREE.CylinderGeometry(5.2, 5.6, 1.2, 8).toNonIndexed().translate(p.x, p.y + 0.6, p.z), STONE2));
  out.push(col(new THREE.CylinderGeometry(4.4, 4.6, 7, 8).toNonIndexed().translate(p.x, p.y + 4.7, p.z), WHITE));
  for (let k = 0; k < 8; k++) {   // okna/otwory
    const a = (k + 0.5) / 8 * Math.PI * 2;
    out.push(col(new THREE.BoxGeometry(1.4, 3.6, 0.3).toNonIndexed().rotateY(-a + Math.PI / 2).translate(p.x + Math.cos(a) * 4.35, p.y + 4.6, p.z + Math.sin(a) * 4.35), DARKW));
  }
  out.push(col(new THREE.CylinderGeometry(4.9, 4.9, 0.6, 8).toNonIndexed().translate(p.x, p.y + 8.5, p.z), WHITE));
  out.push(col(new THREE.SphereGeometry(4.6, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2).toNonIndexed().translate(p.x, p.y + 8.7, p.z), COPPER));
  out.push(col(new THREE.CylinderGeometry(0.8, 0.9, 2.2, 8).toNonIndexed().translate(p.x, p.y + 14.1, p.z), WHITE));
  out.push(col(new THREE.ConeGeometry(1.0, 2.4, 8).toNonIndexed().translate(p.x, p.y + 16.4, p.z), COPPER));
}

/** Tarasy Wałów Chrobrego: górny taras z półkolistym placem i fontanną, schody, dolny taras z dwoma pawilonami. */
function terraces() {
  const out: THREE.BufferGeometry[] = [];
  const F = frame([-4621, -3697], [0.916, 0.4]);
  const G = 0.9, TOP = G + 6, LOW = G + 1.8;
  // górny taras (mur oporowy + trawniki + ścieżka), szeroki pas przed gmachami
  out.push(boxAt(F, -70, 70, -34, 0, G - 0.5, TOP, STONE));
  out.push(boxAt(F, -68, -8, -32, -4, TOP, TOP + 0.08, GRASS));
  out.push(boxAt(F, 8, 68, -32, -4, TOP, TOP + 0.08, GRASS));
  out.push(boxAt(F, -8, 8, -34, 0, TOP, TOP + 0.06, PATH));
  // półkolisty plac z fontanną (wysunięty w stronę rzeki)
  const R = 22, seg = 24;
  for (let i = 0; i < seg; i++) {
    const a0 = -Math.PI / 2 + (i / seg) * Math.PI, a1 = -Math.PI / 2 + ((i + 1) / seg) * Math.PI;
    const p0 = F.P(Math.sin(a0) * R, Math.cos(a0) * R, 0), p1 = F.P(Math.sin(a1) * R, Math.cos(a1) * R, 0), c = F.P(0, 0, 0);
    const sh = new THREE.Shape([new THREE.Vector2(c.x, -c.z), new THREE.Vector2(p0.x, -p0.z), new THREE.Vector2(p1.x, -p1.z)]);
    const g = new THREE.ExtrudeGeometry(sh, { depth: TOP - G + 0.5, bevelEnabled: false }).toNonIndexed();
    g.rotateX(-Math.PI / 2); g.translate(0, G - 0.5, 0);
    out.push(col(g, STONE));
    balustrade(out, V(p0.x, TOP, p0.z), V(p1.x, TOP, p1.z));
  }
  const top = F.P(0, 0, TOP + 0.05);
  for (let i = 0; i < seg; i++) {     // nawierzchnia placu (jasny kamień)
    const a0 = -Math.PI / 2 + (i / seg) * Math.PI, a1 = -Math.PI / 2 + ((i + 1) / seg) * Math.PI;
    const p0 = F.P(Math.sin(a0) * (R - 0.6), Math.cos(a0) * (R - 0.6), TOP + 0.06), p1 = F.P(Math.sin(a1) * (R - 0.6), Math.cos(a1) * (R - 0.6), TOP + 0.06);
    const g = new THREE.BufferGeometry().setFromPoints([top, p1, p0]); g.computeVertexNormals(); out.push(col(g, PATH));
  }
  // nasypy z trawą: za tarasem (w stronę gmachów) i po bokach — taras „wyrasta” ze skarpy, a nie stoi jak skrzynia
  const slope = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3) => {
    const g = new THREE.BufferGeometry().setFromPoints([a, b, c, a, c, d]); g.computeVertexNormals(); out.push(col(g, GRASS));
    const g2 = new THREE.BufferGeometry().setFromPoints([a, c, b, a, d, c]); g2.computeVertexNormals(); out.push(col(g2, GRASS));
  };
  slope(F.P(-70, -34, TOP), F.P(70, -34, TOP), F.P(85, -52, G - 0.2), F.P(-85, -52, G - 0.2));
  for (const sg of [-1, 1]) slope(F.P(sg * 70, -34, TOP), F.P(sg * 70, 0, TOP), F.P(sg * 86, 6, G - 0.2), F.P(sg * 85, -52, G - 0.2));
  // fontanna: niecka, woda, kolumna z rzeźbą
  out.push(col(new THREE.CylinderGeometry(7, 7.3, 0.9, 28).toNonIndexed().translate(top.x, top.y + 0.45, top.z), STONE2));
  out.push(col(new THREE.CylinderGeometry(6.4, 6.4, 0.95, 28).toNonIndexed().translate(top.x, top.y + 0.48, top.z), 0x4d7f8a));
  out.push(col(new THREE.CylinderGeometry(0.9, 1.3, 3.2, 10).toNonIndexed().translate(top.x, top.y + 2.1, top.z), STONE2));
  out.push(col(new THREE.SphereGeometry(1.0, 10, 8).toNonIndexed().translate(top.x, top.y + 4.1, top.z), 0x4f6f62));
  // balustrada wzdłuż frontu górnego tarasu (po obu stronach placu)
  for (const s of [-1, 1]) balustrade(out, F.P(s * R, 0, TOP), F.P(s * 70, 0, TOP));
  // schody z placu w dół — po obu stronach, wzdłuż nabrzeża
  const steps = 14;
  for (const s of [-1, 1]) for (let k = 0; k < steps; k++) {
    const y = TOP - (TOP - LOW) * (k + 1) / steps;
    const uu = s * (R + 1 + k * 1.6);
    out.push(boxAt(F, Math.min(uu, uu + s * 1.6), Math.max(uu, uu + s * 1.6), 0, 6, G - 0.5, y, STONE2));
  }
  // dolny taras z pawilonami przy ulicy
  out.push(boxAt(F, -46, 46, 6, 52, G - 0.5, LOW, STONE2));
  out.push(boxAt(F, -40, 40, 8, 44, LOW, LOW + 0.08, GRASS));
  out.push(boxAt(F, -6, 6, 6, 52, LOW, LOW + 0.06, PATH));
  balustrade(out, F.P(-46, 52, LOW), F.P(-10, 52, LOW));
  balustrade(out, F.P(10, 52, LOW), F.P(46, 52, LOW));
  for (const s of [-1, 1]) pavilion(out, F.P(s * 26, 47, LOW));
  // latarnie
  for (let k = -3; k <= 3; k++) if (k) {
    const p = F.P(k * 12, 50, LOW);
    out.push(col(new THREE.CylinderGeometry(0.08, 0.12, 4.2, 6).toNonIndexed().translate(p.x, p.y + 2.1, p.z), 0x2c3136));
    out.push(col(new THREE.SphereGeometry(0.3, 8, 6).toNonIndexed().translate(p.x, p.y + 4.4, p.z), 0xfff1cf));
  }
  return mergeGeometries(out)!;
}

/** Napis z białych liter stojących na kalenicy (canvas → alfa), widoczny od strony rzeki. */
function roofSign(text: string, a: [number, number], b: [number, number], y: number, height: number, inset: number) {
  const c = document.createElement('canvas'); c.width = 2048; c.height = 192; const g = c.getContext('2d')!;
  g.clearRect(0, 0, c.width, c.height);
  g.font = 'bold 160px Arial, Helvetica, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineWidth = 14; g.strokeStyle = '#9a9c9e'; g.strokeText(text, 1024, 100);
  g.fillStyle = '#ffffff'; g.fillText(text, 1024, 100);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const w = Math.min(L * 0.9, height * 2048 / 192 * 0.95);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, height), new THREE.MeshStandardMaterial({ map: tex, transparent: true, alphaTest: 0.3, side: THREE.DoubleSide, roughness: 0.4 }));
  const dx = (b[0] - a[0]) / L, dz = (b[1] - a[1]) / L;
  const nx = dz, nz = -dx;    // normalna na zewnątrz (dla podanej kolejności a→b)
  mesh.position.set((a[0] + b[0]) / 2 - nx * inset, y + height / 2, (a[1] + b[1]) / 2 - nz * inset);
  mesh.rotation.y = Math.atan2(nx, nz);
  mesh.castShadow = true;
  // wsporniki pod literami
  const sup: THREE.BufferGeometry[] = [];
  for (let k = -3; k <= 3; k++) {
    const t = k / 7 * w;
    const p = V(mesh.position.x + dx * t, y, mesh.position.z + dz * t);
    sup.push(bar(V(p.x, y - 0.6, p.z), V(p.x, y + 0.2, p.z), 0.12, 0.12, 0x7d8185));
  }
  const g2 = new THREE.Group(); g2.add(mesh);
  const sm = new THREE.Mesh(mergeGeometries(sup)!, new THREE.MeshStandardMaterial({ vertexColors: true })); g2.add(sm);
  return g2;
}

// ---- Most Długi: oś (z ortofoto) od przyczółka zachodniego do wschodniego ----
export const MOST_DLUGI = { a: [-5016, -2885] as [number, number], b: [-4923, -2816] as [number, number], width: 20, deck: 3.4 };
export const RAIL_BRIDGES: [number, number][][] = [
  [[-5352, -2623], [-5290, -2610], [-5240, -2598], [-5195, -2582]],   // most kolejowy przy Dworcu Głównym (łuk)
  [[-4973, -2350], [-4895, -2259]],                                   // most kolejowy na Łasztownię
];

function mostDlugi() {
  const out: THREE.BufferGeometry[] = [];
  const { a, b, width: W, deck: D } = MOST_DLUGI;
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  // układ mostu: s wzdłuż osi, n w poprzek
  const ex = (b[0] - a[0]) / L, ez = (b[1] - a[1]) / L, nx = -ez, nz = ex;
  const P = (s: number, n: number, y: number) => V(a[0] + ex * s + nx * n, y, a[1] + ez * s + nz * n);
  const seg = (s0: number, s1: number, n0: number, n1: number, y0: number, y1: number, c: number) => {
    const g = new THREE.BoxGeometry(s1 - s0, y1 - y0, n1 - n0).toNonIndexed();
    g.applyMatrix4(new THREE.Matrix4().makeBasis(V(ex, 0, ez), V(0, 1, 0), V(nx, 0, nz)));
    const c0 = P((s0 + s1) / 2, (n0 + n1) / 2, (y0 + y1) / 2); g.translate(c0.x, c0.y, c0.z);
    out.push(col(g, c));
  };
  const GIRDER = 0x8c4636, CONC = 0xa8a398, ASPH = 0x3c3f42;
  const ramp = 14, y0 = 1.0;
  const yAt = (s: number) => y0 + (D - y0) * Math.min(1, s / ramp, (L - s) / ramp);
  const piers = [0.2, 0.39, 0.61, 0.8].map((t) => t * L);
  // pomost: segmenty po 4 m (rampy na końcach)
  for (let s = 0; s < L; s += 4) {
    const s1 = Math.min(L, s + 4), ya = yAt((s + s1) / 2);
    const bascule = s >= piers[1] + 1 && s1 <= piers[2] - 1;
    seg(s, s1, -W / 2, W / 2, ya - 1.1, ya, bascule ? GIRDER : CONC);
    seg(s, s1, -W / 2 + 3, W / 2 - 3, ya, ya + 0.05, ASPH);
    for (const n of [-W / 2 + 1.5, W / 2 - 1.5]) seg(s, s1, n - 1.4, n + 1.4, ya, ya + 0.18, 0xb9b4aa);  // chodniki
    // dźwigary boczne (czerwonobrązowe, jak na ortofoto)
    for (const n of [-W / 2 - 0.3, W / 2 + 0.3]) seg(s, s1, n - 0.35, n + 0.35, ya - 1.9, ya + 0.3, GIRDER);
    // balustrady
    for (const n of [-W / 2, W / 2]) seg(s, s1, n - 0.08, n + 0.08, ya + 1.05, ya + 1.15, 0x2f3336);
  }
  for (let s = 0; s < L; s += 2) for (const n of [-W / 2, W / 2]) seg(s, s + 0.1, n - 0.05, n + 0.05, yAt(s), yAt(s) + 1.1, 0x2f3336);
  // szczelina zwodu (ciemna linia na środku przęsła)
  const mid = (piers[1] + piers[2]) / 2;
  seg(mid - 0.15, mid + 0.15, -W / 2 - 0.5, W / 2 + 0.5, D - 1.95, D + 0.07, 0x1d1f21);
  // filary (opływowe) w wodzie
  for (const s of piers) {
    seg(s - 2.2, s + 2.2, -W / 2 - 2, W / 2 + 2, -3, yAt(s) - 1.1, CONC);
    for (const sg of [-1, 1]) {   // opływowe zakończenia filara (półwalce)
      const top = yAt(s) - 1.1, hh = top + 3;
      const g = new THREE.CylinderGeometry(2.2, 2.2, hh, 12, 1, false, 0, Math.PI).toNonIndexed();
      g.rotateY(Math.atan2(ex, ez) + (sg > 0 ? Math.PI : 0));
      const p = P(s, sg * (W / 2 + 2), -3 + hh / 2); g.translate(p.x, p.y, p.z); out.push(col(g, CONC));
    }
  }
  // dwie białe wieżyczki na filarach środkowych (po stronie północnej / dolnej wody)
  for (const s of [piers[1], piers[2]]) {
    const n = -(W / 2 + 3.2), y = yAt(s);
    seg(s - 2.6, s + 2.6, n - 2.6, n + 2.6, y - 1.1, y, CONC);
    seg(s - 2.1, s + 2.1, n - 2.1, n + 2.1, y, y + 8.5, WHITE);
    seg(s - 2.15, s + 2.15, n - 2.15, n + 2.15, y + 5.6, y + 7.0, DARKW);   // pas okien sterowni
    seg(s - 2.5, s + 2.5, n - 2.5, n + 2.5, y + 8.5, y + 9.0, WHITE);
    const roof = new THREE.ConeGeometry(3.4, 3.2, 4).toNonIndexed();
    roof.rotateY(Math.PI / 4 + Math.atan2(ex, ez));
    const rp = P(s, n, y + 10.6); roof.translate(rp.x, rp.y, rp.z); out.push(col(roof, 0x4f5a58));
    const tip = P(s, n, y + 12.6); out.push(col(new THREE.SphereGeometry(0.25, 8, 6).toNonIndexed().translate(tip.x, tip.y, tip.z), 0xd8b04a));
  }
  // latarnie na moście
  for (let s = 10; s < L - 5; s += 18) for (const n of [-W / 2 + 0.4, W / 2 - 0.4]) {
    const p = P(s, n, yAt(s)); out.push(col(new THREE.CylinderGeometry(0.08, 0.1, 6, 6).toNonIndexed().translate(p.x, p.y + 3, p.z), 0x2f3336));
    out.push(col(new THREE.SphereGeometry(0.28, 8, 6).toNonIndexed().translate(p.x, p.y + 6.1, p.z), 0xfff1cf));
  }
  return mergeGeometries(out)!;
}

/** Kratownicowy most kolejowy (Warren z pionami) wzdłuż łamanej; pomost z torowiskiem, filary. */
function railTruss(pts: [number, number][]) {
  const out: THREE.BufferGeometry[] = [];
  const W = 7.5, H = 8, D = 5.2, C = 0x58686a;
  const cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
    const L = Math.hypot(bx - ax, bz - az), ex = (bx - ax) / L, ez = (bz - az) / L, nx = -ez, nz = ex;
    const P = (s: number, n: number, y: number) => V(ax + ex * s + nx * n, y, az + ez * s + nz * n);
    // pomost i torowisko
    out.push(bar(P(0, 0, D - 0.6), P(L, 0, D - 0.6), W, 1.2, 0x6f6a62));
    out.push(bar(P(0, 0, D + 0.15), P(L, 0, D + 0.15), W * 0.55, 0.3, 0x6b5d4f));
    for (const n of [-0.75, 0.75]) out.push(bar(P(0, n, D + 0.4), P(L, n, D + 0.4), 0.12, 0.18, 0x9aa0a4));
    const panels = Math.max(2, Math.round(L / 7));
    for (const n of [-W / 2, W / 2]) {
      out.push(bar(P(0, n, D), P(L, n, D), 0.5, 0.8, C));          // pas dolny
      out.push(bar(P(0, n, D + H), P(L, n, D + H), 0.5, 0.6, C));  // pas górny
      for (let k = 0; k <= panels; k++) {
        const s = (k / panels) * L;
        out.push(bar(P(s, n, D), P(s, n, D + H), 0.4, 0.4, C));    // słupki
        if (k < panels) {
          const s1 = ((k + 1) / panels) * L;
          if (k % 2 === 0) out.push(bar(P(s, n, D), P(s1, n, D + H), 0.35, 0.35, C));
          else out.push(bar(P(s, n, D + H), P(s1, n, D), 0.35, 0.35, C));
        }
      }
    }
    // stężenia górne (poprzeczki + krzyże)
    for (let k = 0; k <= panels; k++) {
      const s = (k / panels) * L;
      out.push(bar(P(s, -W / 2, D + H), P(s, W / 2, D + H), 0.3, 0.3, C));
      if (k < panels && k % 2 === 0) out.push(bar(P(s, -W / 2, D + H), P(((k + 1) / panels) * L, W / 2, D + H), 0.2, 0.2, C));
    }
    // filar na początku odcinka i na końcu ostatniego
    for (const s of i === pts.length - 2 ? [0, L] : [0]) {
      const p = P(s, 0, 0);
      out.push(col(new THREE.BoxGeometry(5, D + 3.5, W + 3).toNonIndexed().rotateY(Math.atan2(ex, ez) + Math.PI / 2).translate(p.x, (D - 0.6) / 2 - 1.95, p.z), 0x9a968d));
    }
  }
  return mergeGeometries(out)!;
}

/** Obszar tarasów (bez drzew z ortofoto na murach i placu). */
export function insideWaly(x: number, z: number) {
  const dx = x + 4621, dz = z + 3697, vx = 0.916, vz = 0.4;
  const v = dx * vx + dz * vz, u = dx * vz - dz * vx;
  return Math.abs(u) < 88 && v > -54 && v < 56;
}

export function buildWaly(aniso: number, opts: { terraces?: boolean; amRoof?: number | null } = {}) {
  const g = new THREE.Group(); g.name = 'waly';
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.05 });
  const steel = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.35 });
  for (const [geo, m] of [...(opts.terraces !== false ? [[terraces(), mat]] : []), [mostDlugi(), mat], ...RAIL_BRIDGES.map((p) => [railTruss(p), steel])] as [THREE.BufferGeometry, THREE.Material][]) {
    const mesh = new THREE.Mesh(geo, m); mesh.castShadow = mesh.receiveShadow = true; g.add(mesh);
  }
  // „AKADEMIA MORSKA” na wschodnim skrzydle (krawędź obrysu z OSM od strony rzeki), na szczycie dachu mansardowego
  g.add(roofSign('AKADEMIA MORSKA', [-4731, -3620.1], [-4744.7, -3582.8], opts.amRoof != null ? opts.amRoof - 1.2 : 0.9 + 16 + 4.5, 3.2, 4.6));
  void aniso;
  return g;
}

/** Odcinki mostów z OSM, które zastępujemy ręcznymi modelami (żeby się nie dublowały). */
export function replacedByManualBridge(pts: [number, number][]) {
  const segs: [number, number][][] = [[MOST_DLUGI.a, MOST_DLUGI.b], ...RAIL_BRIDGES];
  const near = (x: number, z: number) => segs.some((P) => P.slice(1).some((q, i) => {
    const p = P[i]; const dx = q[0] - p[0], dz = q[1] - p[1]; const L2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - p[0]) * dx + (z - p[1]) * dz) / L2));
    return Math.hypot(p[0] + dx * t - x, p[1] + dz * t - z) < 25;
  }));
  const m = pts[Math.floor(pts.length / 2)];
  return near(m[0], m[1]) && near(pts[0][0], pts[0][1]) || near(m[0], m[1]) && near(pts[pts.length - 1][0], pts[pts.length - 1][1]);
}
