import * as THREE from 'three';
import { Geo, addGeom } from './hero';

// Wały Chrobrego — detale tarasów (scripts/prep_waly.py → public/data/waly.json): balustrady z tralkami nad murami
// tarasu i bastionów, latarnie, szerokie schody z górnej promenady, dwie wieże oświetleniowe przy Odrze, fontanna.

interface WalyData {
  rails: [number, number, number][][];
  stairs: { a: [number, number]; b: [number, number]; dir: [number, number]; run: number; top: number; bot: number; n: number };
  towers: [number, number, number][];
  fountain: { lobes: [number, number, number][]; y: number; wall: [number, number][]; jets: [number, number][]; dirU: [number, number] };
}

const C = {
  stone: new THREE.Color(0xd8d0bf), bal: new THREE.Color(0xe4ddcc), granite: new THREE.Color(0x8e8b85), iron: new THREE.Color(0x26292b),
  copper: new THREE.Color(0x5f8a7a), lamp: new THREE.Color(0xfff1cf), gold: new THREE.Color(0xb39550),
};

function place(G: Geo, g: THREE.BufferGeometry, x: number, y: number, z: number, rotY: number, c: THREE.Color) {
  g.rotateY(rotY); g.translate(x, y, z); addGeom(G, g, c);
}

/** Tralka (profil toczony). */
function baluster(): THREE.BufferGeometry {
  const pts = [[0.07, 0], [0.07, 0.06], [0.05, 0.1], [0.09, 0.28], [0.1, 0.38], [0.06, 0.55], [0.045, 0.62], [0.065, 0.66], [0.065, 0.7]];
  return new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), 8);
}

/** Latarnia uliczna: żeliwny słup z kloszem. */
function lampPost(G: Geo, glow: Geo, x: number, y: number, z: number) {
  const post = new THREE.LatheGeometry([[0.2, 0], [0.2, 0.5], [0.12, 0.6], [0.08, 0.9], [0.06, 3.2], [0.09, 3.3], [0.05, 3.45]].map(([r, h]) => new THREE.Vector2(r, h)), 8);
  place(G, post, x, y, z, 0, C.iron);
  place(G, new THREE.CylinderGeometry(0.2, 0.12, 0.08, 8), x, y + 3.5, z, 0, C.iron);
  place(glow, new THREE.SphereGeometry(0.22, 10, 8), x, y + 3.75, z, 0, C.lamp);
  place(G, new THREE.ConeGeometry(0.16, 0.2, 8), x, y + 4.05, z, 0, C.iron);
}

/** Balustrada wzdłuż łamanej (y = poziom tarasu). */
function balustrade(G: Geo, glow: Geo, pts: [number, number, number][]) {
  const bal = baluster();
  let acc = 0, nextLamp = 6;
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, z0, y0] = pts[i], [x1, z1, y1] = pts[i + 1];
    const L = Math.hypot(x1 - x0, z1 - z0); if (L < 0.05) continue;
    const tx = (x1 - x0) / L, tz = (z1 - z0) / L, rot = Math.atan2(-tz, tx);
    const O: [number, number] = [x0, z0], T: [number, number] = [tx, tz], N: [number, number] = [-tz, tx];
    const y = Math.min(y0, y1);
    // cokół i poręcz (lekko nachodzą na siebie na załamaniach)
    G.box(O, T, N, -0.05, L + 0.05, y - 0.3, y + 0.16, -0.17, 0.17, C.stone, true);
    G.box(O, T, N, -0.05, L + 0.05, y + 0.86, y + 1.0, -0.19, 0.19, C.stone, true);
    G.box(O, T, N, -0.05, L + 0.05, y + 1.0, y + 1.06, -0.14, 0.14, C.stone, true);
    for (let s = 0.12; s < L; s += 0.24) {
      const g = bal.clone(); place(G, g, x0 + tx * s, y + 0.16, z0 + tz * s, rot, C.bal);
    }
    // słupki co ~3 m, latarnie co ~14 m
    for (let s = 0; s < L; s += 0.25) {
      const a = acc + s;
      if (Math.floor(a / 3) !== Math.floor((a - 0.25) / 3)) G.box(O, T, N, s - 0.2, s + 0.2, y - 0.3, y + 1.1, -0.21, 0.21, C.stone, true);
      if (a >= nextLamp) { lampPost(G, glow, x0 + tx * s - N[0] * 0.5, y, z0 + tz * s - N[1] * 0.5); nextLamp += 14; }
    }
    acc += L;
  }
}

/** Wieża oświetleniowa („latarnia morska”) przy Odrze. */
function lightTower(G: Geo, glow: Geo, metal: Geo, x: number, y: number, z: number) {
  const prof = [[2.5, -1.5], [2.5, 0.6], [2.25, 0.8], [2.25, 1.6], [1.95, 1.9], [1.85, 4], [1.7, 9.5], [1.62, 12.0]];
  place(G, new THREE.LatheGeometry(prof.map(([r, h]) => new THREE.Vector2(r, h)), 24), x, y, z, 0, C.stone);
  for (const h of [4.2, 8.0]) place(G, new THREE.CylinderGeometry(1.92 - h * 0.02, 1.95 - h * 0.02, 0.3, 24), x, y + h, z, 0, C.stone);
  // galeria: gzyms, posadzka, balustrada
  place(G, new THREE.LatheGeometry([[1.62, 12.0], [2.3, 12.35], [2.35, 12.6], [1.5, 12.6]].map(([r, h]) => new THREE.Vector2(r, h)), 24), x, y, z, 0, C.stone);
  for (let a = 0; a < 28; a++) {
    const t = (a / 28) * Math.PI * 2;
    place(metal, new THREE.CylinderGeometry(0.025, 0.025, 0.95, 4), x + Math.cos(t) * 2.2, y + 13.07, z + Math.sin(t) * 2.2, 0, C.iron);
  }
  place(metal, new THREE.TorusGeometry(2.2, 0.04, 4, 32).rotateX(Math.PI / 2), x, y + 13.55, z, 0, C.iron);
  // latarnia: szkło (świeci), słupki, kopułka z miedzi, kula
  place(glow, new THREE.CylinderGeometry(1.05, 1.05, 2.0, 16, 1, true), x, y + 13.6, z, 0, C.lamp);
  for (let a = 0; a < 8; a++) {
    const t = (a / 8) * Math.PI * 2;
    place(metal, new THREE.BoxGeometry(0.12, 2.0, 0.12), x + Math.cos(t) * 1.08, y + 13.6, z + Math.sin(t) * 1.08, -t, C.iron);
  }
  place(metal, new THREE.LatheGeometry([[1.35, 0], [1.35, 0.15], [1.1, 0.3], [0.8, 0.8], [0.35, 1.2], [0.08, 1.45], [0, 1.5]].map(([r, h]) => new THREE.Vector2(r, h)), 16), x, y + 14.6, z, 0, C.copper);
  place(metal, new THREE.SphereGeometry(0.18, 8, 6), x, y + 16.25, z, 0, C.gold);
  // drzwi i okienka
  for (const [a, h, w, hh] of [[0, 0.6, 1.0, 2.2], [Math.PI, 5.5, 0.5, 1.2], [Math.PI * 0.5, 7.8, 0.45, 1.0]] as [number, number, number, number][]) {
    const r = 1.86 - h * 0.017;
    place(G, new THREE.BoxGeometry(0.12, hh, w), x + Math.cos(a) * r, y + h + hh / 2, z + Math.sin(a) * r, -a, C.iron);
  }
}

/** Fontanna: trzy płaty misy przy murze tarasu, woda, strumienie z muru. */
function fountain(G: Geo, water: Geo, spray: Geo, f: WalyData['fountain']) {
  const [ux, uz] = f.dirU, y = f.y;
  for (const [cx, cz, r] of f.lobes) {
    // tylko część od strony placu (+u): łuk -105°..105°
    const a0 = -1.83, a1 = 1.83, n = 28;
    const base = Math.atan2(uz, ux);
    let prev: [number, number] | null = null;
    const ring: [number, number][] = [];
    for (let i = 0; i <= n; i++) {
      const a = base + a0 + ((a1 - a0) * i) / n;
      const p: [number, number] = [cx + Math.cos(a) * r, cz + Math.sin(a) * r];
      ring.push(p);
      if (prev) {
        const L = Math.hypot(p[0] - prev[0], p[1] - prev[1]), T: [number, number] = [(p[0] - prev[0]) / L, (p[1] - prev[1]) / L], N: [number, number] = [T[1], -T[0]];
        G.box(prev, T, N, -0.06, L + 0.06, y - 0.4, y + 0.55, -0.3, 0.3, C.granite, true);
        G.box(prev, T, N, -0.06, L + 0.06, y + 0.55, y + 0.65, -0.38, 0.38, C.stone, true);
      }
      prev = p;
    }
    // lustro wody: wachlarz trójkątów od środka
    const c3: [number, number, number] = [cx, y + 0.35, cz];
    for (let i = 0; i < ring.length - 1; i++) {
      water.quad(c3, [ring[i][0], y + 0.35, ring[i][1]], [ring[i + 1][0], y + 0.35, ring[i + 1][1]], c3, [0, 1, 0], C.stone);
    }
  }
  // mur tarasu za fontanną: maszkarony (rzygacze) i strumienie wody (łuki)
  for (const [jx, jz] of f.jets) {
    place(G, new THREE.SphereGeometry(0.35, 8, 6).scale(1, 1.2, 1), jx + ux * 0.15, y + 2.4, jz + uz * 0.15, 0, C.stone);
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 12; i++) { const t = i / 12; pts.push(new THREE.Vector3(jx + ux * (0.3 + t * 3.2), y + 2.3 + t * 0.9 - t * t * 2.85, jz + uz * (0.3 + t * 3.2))); }
    addGeom(spray, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, 0.07, 6, false), C.lamp);
  }
}

/** Schody z górnej promenady na taras z fontanną. */
function stairs(G: Geo, s: WalyData['stairs']) {
  const [ax, az] = s.a, [bx, bz] = s.b, L = Math.hypot(bx - ax, bz - az);
  const T: [number, number] = [(bx - ax) / L, (bz - az) / L], N: [number, number] = [s.dir[0], s.dir[1]];
  const tread = s.run / s.n, rise = (s.top - s.bot) / s.n;
  for (let i = 0; i < s.n; i++) {
    const y1 = s.top - (i + 1) * rise + 0.02;
    G.box([ax, az], T, N, 0, L, s.bot - 0.6, y1, i * tread - 0.02, (i + 1) * tread + 0.04, i % 2 ? C.granite : C.granite.clone().multiplyScalar(1.05), true);
  }
  // policzki schodów z cokołem
  for (const at of [0, L]) G.box([ax, az], T, N, at - 0.6, at + 0.6, s.bot - 0.5, s.top + 0.9, -0.3, s.run + 0.3, C.stone, true);
}

export function buildWalyDetail(d: WalyData, env: THREE.Texture | null) {
  const G = new Geo(), glow = new Geo(), metal = new Geo(), water = new Geo(), spray = new Geo();
  for (const r of d.rails) if (r.length >= 4) balustrade(G, glow, r);
  stairs(G, d.stairs);
  // latarnie na skraju górnej promenady, po obu stronach schodów i co 15 m
  {
    const [ax, az] = d.stairs.a, [bx, bz] = d.stairs.b, L = Math.hypot(bx - ax, bz - az);
    for (let s = 0; s <= L + 0.1; s += L / 6) lampPost(G, glow, ax + ((bx - ax) * s) / L - d.stairs.dir[0] * 1.5, d.stairs.top, az + ((bz - az) * s) / L - d.stairs.dir[1] * 1.5);
  }
  for (const [x, z, y] of d.towers) lightTower(G, glow, metal, x, Math.max(y, d.fountain.y), z);
  fountain(G, water, spray, d.fountain);
  const grp = new THREE.Group(); grp.name = 'waly-detale';
  const add = (geo: Geo, m: THREE.Material, shadow = true) => {
    if (!geo.pos.length) return;
    const mesh = new THREE.Mesh(geo.build(), m); mesh.castShadow = shadow; mesh.receiveShadow = true; grp.add(mesh);
  };
  add(G, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }));
  add(metal, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.4 }));
  add(glow, new THREE.MeshStandardMaterial({ vertexColors: true, emissive: 0xffe6b0, emissiveIntensity: 0.35, roughness: 0.3, side: THREE.DoubleSide }), false);
  add(water, new THREE.MeshStandardMaterial({ color: 0x2f5560, roughness: 0.05, metalness: 0.6, envMap: env, envMapIntensity: 1.0, side: THREE.DoubleSide }), false);
  add(spray, new THREE.MeshStandardMaterial({ color: 0xe8f4f8, roughness: 0.2, transparent: true, opacity: 0.55, depthWrite: false }), false);
  return grp;
}
