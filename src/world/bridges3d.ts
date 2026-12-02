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

export function buildBridges3D(list: Bridge3D[]) {
  const parts: THREE.BufferGeometry[] = [];
  let nb = 0;
  for (const b of list) {
    const P = b.p; if (P.length < 2) continue;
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
