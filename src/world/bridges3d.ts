import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Mosty i estakady w mapie 3D (Trasa Zamkowa, Most Cłowy, kładki, mosty kolejowe…): oś z OSM,
// wysokość pomostu i gruntu z NMPT (scripts/prep3d.py → t3d/bridges.json). Teren pod wysokimi odcinkami
// jest w danych wycięty do gruntu, więc pod estakadą jest pusto, a pomost stoi na filarach.

export interface Bridge3D { k: string; w: number; n?: string | null; p: [number, number, number, number][] }   // x, z, pomost, grunt

function col(g: THREE.BufferGeometry, c: number) {
  const cc = new THREE.Color(c), n = g.getAttribute('position').count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([cc.r, cc.g, cc.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3)); if (g.getAttribute('uv')) g.deleteAttribute('uv'); return g;
}
/** Prostopadłościan od a do b (oś), szerokość w, wysokość h (góra na y). */
function beam(ax: number, ay: number, az: number, bx: number, by: number, bz: number, w: number, h: number, c: number) {
  const d = new THREE.Vector3(bx - ax, by - ay, bz - az), L = d.length();
  if (L < 0.01) return null;
  const g = new THREE.BoxGeometry(w, h, L + 0.05).toNonIndexed();
  // orientacja: oś z wzdłuż odcinka, y w górę (bez skręcania przekroju na spadkach)
  const fwd = d.clone().normalize(), side = new THREE.Vector3(0, 1, 0).cross(fwd).normalize(), up = fwd.clone().cross(side).normalize();
  g.applyMatrix4(new THREE.Matrix4().makeBasis(side, up, fwd));
  g.translate((ax + bx) / 2, (ay + by) / 2 - h / 2, (az + bz) / 2);
  return col(g, c);
}

const CONC = 0xb4b0a6, CONC_D = 0x8f8b82, ASPH = 0x3e4144, BARRIER = 0xd9d6cf, STEEL = 0x5d6a6c, RAIL = 0x9aa0a4, BALLAST = 0x6e6458;

/** Punkt na łamanej w odległości s: [x, z, pomost, grunt, kierunek x, kierunek z]. */
function along(P: Bridge3D['p'], cum: number[], s: number) {
  let i = 1; while (i < P.length - 1 && cum[i] < s) i++;
  const a = P[i - 1], b = P[i], L = cum[i] - cum[i - 1] || 1, t = Math.max(0, Math.min(1, (s - cum[i - 1]) / L));
  const dx = b[0] - a[0], dz = b[1] - a[1], dl = Math.hypot(dx, dz) || 1;
  return [a[0] + dx * t, a[1] + dz * t, a[2] + (b[2] - a[2]) * t, a[3] + (b[3] - a[3]) * t, dx / dl, dz / dl];
}

const WHITE = 0xe8e8e2, LAMP = 0x6b7378, GLASS = 0xfff4d6;

/** Duża estakada drogowa (Trasa Zamkowa itp.): płyta ze wspornikami, skrzynia pod spodem, belki gzymsowe,
 *  bariery betonowe, balustrada stalowa, oznakowanie poziome, latarnie, filary-młoty (oczepy). */
function majorBridge(b: Bridge3D, parts: THREE.BufferGeometry[]) {
  const P = b.p, W = b.w;
  const up = (i: number) => P[i][2] - Math.max(P[i][3], 0) > 1.2;
  const cum = [0]; for (let i = 1; i < P.length; i++) cum.push(cum[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
  const push = (g: THREE.BufferGeometry | null) => { if (g) parts.push(g); };
  const gd = W >= 12 ? 2.3 : 1.7;              // wysokość skrzyni
  const lanes = Math.max(1, Math.round((W - 2.6) / 3.5)), lw = (W - 2.6) / lanes;
  let any = false;
  for (let i = 0; i < P.length - 1; i++) {
    if (!up(i) && !up(i + 1)) continue;
    any = true;
    const [ax, az, ay] = P[i], [bx, bz, by] = P[i + 1];
    const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz) || 1, nx = -dz / L, nz = dx / L;
    const off = (o: number, dy: number, w: number, h: number, c: number) => push(beam(ax + nx * o, ay + dy, az + nz * o, bx + nx * o, by + dy, bz + nz * o, w, h, c));
    off(0, -0.04, W, 0.32, CONC);                                   // płyta
    off(0, -0.36, W * 0.56, gd, CONC_D);                            // skrzynia
    for (const sgn of [-1, 1]) off(sgn * W * 0.37, -0.36, W * 0.2, 0.45, CONC);   // skosy wsporników (uproszczone)
    off(0, 0.02, W - 1.6, 0.08, ASPH);                              // asfalt
    for (const sgn of [-1, 1]) {
      off(sgn * (W / 2 - 0.22), 0.3, 0.44, 0.95, 0xc9c5bc);         // belka gzymsowa (kapinos)
      off(sgn * (W / 2 - 0.95), 0.86, 0.5, 0.82, BARRIER);          // bariera betonowa
      off(sgn * (W / 2 - 0.08), 1.32, 0.07, 0.07, STEEL);           // poręcz
      off(sgn * (W / 2 - 0.08), 0.98, 0.05, 0.05, STEEL);           // przeciągi
    }
  }
  if (!any) return false;
  const total = cum[cum.length - 1];
  const isUp = (s: number) => { const p = along(P, cum, s); return p[2] - Math.max(p[3], 0) > 1.2; };
  // słupki balustrady co 2 m
  for (let s = 1; s < total; s += 2) {
    if (!isUp(s)) continue;
    const [x, z, y, , tx, tz] = along(P, cum, s);
    for (const sgn of [-1, 1]) {
      const g = new THREE.BoxGeometry(0.07, 1.05, 0.07).toNonIndexed().translate(x - tz * sgn * (W / 2 - 0.08), y + 0.82, z + tx * sgn * (W / 2 - 0.08)); push(col(g, STEEL));
    }
  }
  // oznakowanie: linie krawędziowe ciągłe, między pasami przerywane 3/6 m
  for (let s = 0; s < total - 3; s += 3) {
    if (!isUp(s)) continue;
    const p0 = along(P, cum, s), p1 = along(P, cum, s + 3);
    const line = (o: number) => push(beam(p0[0] - p0[5] * o, p0[2] + 0.075, p0[1] + p0[4] * o, p1[0] - p1[5] * o, p1[2] + 0.075, p1[1] + p1[4] * o, 0.15, 0.02, WHITE));
    for (const sgn of [-1, 1]) line(sgn * (W / 2 - 1.15));
    if (Math.floor(s / 3) % 3 === 0) for (let k = 1; k < lanes; k++) line(-W / 2 + 1.3 + k * lw);
  }
  // latarnie co ~34 m, naprzemiennie po obu stronach
  let side = 1;
  for (let s = 17; s < total; s += 34) {
    if (!isUp(s)) continue;
    const [x, z, y, , tx, tz] = along(P, cum, s);
    side = -side;
    const px = x - tz * side * (W / 2 - 0.95), pz = z + tx * side * (W / 2 - 0.95);
    push(col(new THREE.CylinderGeometry(0.09, 0.14, 10, 8).toNonIndexed().translate(px, y + 1.2 + 5, pz), LAMP));
    const ex = px + tz * side * 2.2, ez = pz - tx * side * 2.2;
    push(beam(px, y + 11.1, pz, ex, y + 11.25, ez, 0.08, 0.08, LAMP));
    push(beam(ex + tz * side * 0.3, y + 11.2, ez - tx * side * 0.3, ex - tz * side * 0.4, y + 11.2, ez + tx * side * 0.4, 0.32, 0.14, LAMP));
    push(beam(ex + tz * side * 0.25, y + 11.04, ez - tx * side * 0.25, ex - tz * side * 0.35, y + 11.04, ez + tx * side * 0.35, 0.24, 0.04, GLASS));
  }
  // filary-młoty co ~32 m (nad wodą co ~45 m)
  let acc = 16;
  for (let i = 1; i < P.length; i++) {
    acc += cum[i] - cum[i - 1];
    const [x, z, y, g] = P[i];
    const wet = g < -0.1, span = wet ? 45 : 32;
    if (acc < span || y - Math.max(g, 0) < 3) continue;
    acc = 0;
    const [, , , , tx, tz] = along(P, cum, cum[i]);
    const bottom = wet ? -3 : g - 0.5, capTop = y - 0.36 - gd, capH = 1.8, top = capTop - capH;
    const H = top - bottom; if (H < 0.5) continue;
    const rot = Math.atan2(tx, tz);
    const colG = new THREE.CylinderGeometry(1, 1, H, 16).toNonIndexed();
    colG.scale(W >= 12 ? 1.6 : 1.2, 1, W >= 12 ? 0.9 : 0.75); colG.rotateY(rot + Math.PI / 2); colG.translate(x, bottom + H / 2, z);
    push(col(colG, CONC_D));
    // oczep: szeroki u góry, zwężony u dołu (dwie bryły)
    push(beam(x - tz * W * 0.36, capTop, z + tx * W * 0.36, x + tz * W * 0.36, capTop, z - tx * W * 0.36, 2.2, capH * 0.55, CONC));
    push(beam(x - tz * W * 0.22, capTop - capH * 0.55, z + tx * W * 0.22, x + tz * W * 0.22, capTop - capH * 0.55, z - tx * W * 0.22, 2.0, capH * 0.45, CONC));
    // łożyska
    for (const o of [-W * 0.18, W * 0.18]) push(col(new THREE.BoxGeometry(0.8, 0.25, 0.8).toNonIndexed().translate(x - tz * o, capTop + 0.12, z + tx * o), 0x3a3d40));
  }
  return true;
}

export function buildBridges3D(list: Bridge3D[]) {
  const parts: THREE.BufferGeometry[] = [];
  let nb = 0;
  for (const b of list) {
    const P = b.p; if (P.length < 2) continue;
    if (b.k !== 'rail' && b.w >= 8 && !['footway', 'cycleway', 'path', 'pedestrian', 'construction'].includes(b.k)) {
      if (majorBridge(b, parts)) nb++;
      continue;
    }
    const road = b.k !== 'rail', foot = ['footway', 'cycleway', 'path', 'pedestrian'].includes(b.k);
    const W = Math.max(2.4, b.w), thick = foot ? 0.6 : b.k === 'rail' ? 1.6 : 1.4;
    // rysujemy odcinki wyniesione nad grunt/wodę (na nasypie NMPT ma już drogę)
    const up = (i: number) => P[i][2] - Math.max(P[i][3], 0) > 1.2;
    let any = false;
    for (let i = 0; i < P.length - 1; i++) {
      if (!up(i) && !up(i + 1)) continue;
      any = true;
      const [ax, az, ay] = P[i], [bx, bz, by] = P[i + 1];
      const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz) || 1, nx = -dz / L, nz = dx / L;
      const push = (g: THREE.BufferGeometry | null) => { if (g) parts.push(g); };
      push(beam(ax, ay - 0.06, az, bx, by - 0.06, bz, W, thick, CONC));                         // płyta
      push(beam(ax, ay, az, bx, by, bz, W - (foot ? 0.4 : 1.2), 0.08, road ? (foot ? 0x8d8478 : ASPH) : BALLAST)); // nawierzchnia
      for (const s of [-1, 1]) {
        const ox = nx * s * (W / 2 - 0.25), oz = nz * s * (W / 2 - 0.25);
        if (foot) push(beam(ax + ox, ay + 1.05, az + oz, bx + ox, by + 1.05, bz + oz, 0.06, 0.06, STEEL));
        else push(beam(ax + ox, ay + 0.85, az + oz, bx + ox, by + 0.85, bz + oz, 0.4, 0.85, BARRIER));   // bariera betonowa
        push(beam(ax + nx * s * W / 2, ay - 0.1, az + nz * s * W / 2, bx + nx * s * W / 2, by - 0.1, bz + nz * s * W / 2, 0.25, thick + 0.25, CONC_D)); // gzyms
      }
      if (b.k === 'rail') for (const s of [-0.75, 0.75]) push(beam(ax + nx * s, ay + 0.25, az + nz * s, bx + nx * s, by + 0.25, bz + nz * s, 0.12, 0.17, RAIL));
    }
    if (!any) continue;
    nb++;
    // filary: co ~24 m (nad wodą co ~36 m), para słupów pod szerokim pomostem
    let acc = 12;
    for (let i = 1; i < P.length; i++) {
      const [ax, az] = P[i - 1], [bx, bz] = P[i];
      acc += Math.hypot(bx - ax, bz - az);
      const [x, z, y, g] = P[i];
      const wet = g < -0.1, span = wet ? 36 : 24;
      if (acc < span || y - Math.max(g, 0) < 2.5) continue;
      acc = 0;
      const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz) || 1, nx = -dz / L, nz = dx / L;
      const bottom = wet ? -3 : g - 0.5, top = y - thick;
      const H = top - bottom; if (H < 1) continue;
      const cols = W > 9 ? [-W / 4, W / 4] : [0];
      for (const o of cols) {
        const g2 = new THREE.CylinderGeometry(W > 9 ? 0.9 : 0.6, W > 9 ? 1.0 : 0.7, H, 12).toNonIndexed();
        g2.translate(x + nx * o, bottom + H / 2, z + nz * o); parts.push(col(g2, CONC_D));
      }
      // oczep (belka poprzeczna pod płytą)
      const cap = beam(x - nx * W * 0.45, top, z - nz * W * 0.45, x + nx * W * 0.45, top, z + nz * W * 0.45, 1.6, 1.0, CONC_D);
      if (cap) parts.push(cap);
    }
  }
  const grp = new THREE.Group(); grp.name = 'mosty3d';
  if (parts.length) {
    // łączymy w paczki (limit wierzchołków na bufor nie jest problemem, ale mniejsze paczki lepiej się odcinają)
    for (let i = 0; i < parts.length; i += 4000) {
      const g = mergeGeometries(parts.slice(i, i + 4000))!; g.computeBoundingSphere();
      const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.05 }));
      m.castShadow = m.receiveShadow = true; grp.add(m);
    }
  }
  console.info('mosty 3D:', nb);
  return grp;
}
