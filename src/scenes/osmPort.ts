import * as THREE from 'three';
import { Batcher } from '../objects/batch';
import { registerPierParts, buildPier, type Berth } from '../objects/pier';
import { placeYachts, type Seg } from '../objects/fleet';
import { addSegs } from '../sail/colliders';
import { buildBuilding, facadeTexture, roofTexture, type Facade } from '../objects/building';

// Porty z danych OSM: pomosty (deski na palach / pływakach), jachty przy pomostach, budynki z prawdziwych obrysów.

export interface OsmPier { pts: [number, number][]; floating: boolean; width?: number; name?: string; spacing?: number }
export interface OsmBuilding { outer: [number, number][]; levels?: number; height?: number; type: string; roof?: string; colour?: string; roofColour?: string }
export interface PortCtx { uTime: { value: number }; aniso: number; rng: () => number; heightAt: (x: number, z: number) => number; motorShare?: number; noBuildingsAt?: (x: number, z: number) => boolean }

const WALL: Record<string, string> = { residential: '#e8e1d2', apartments: '#e6ddcc', house: '#ece4d4', detached: '#ece4d4', service: '#cfcac0', retail: '#dcd6cc',
  industrial: '#b9bcbd', manufacture: '#b5b8b9', warehouse: '#babdbe', garage: '#c9c4ba', garages: '#c9c4ba', boathouse: '#b49a7a', yes: '#d8d2c6' };
const ROOF_PITCHED = ['#7a4636', '#4a4f55', '#8a4a35', '#5a5e63'];

export function pointInPoly(x: number, z: number, poly: [number, number][]) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i], [xj, zj] = poly[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi || 1e-9) + xi) inside = !inside;
  }
  return inside;
}
function polyArea(p: [number, number][]) { let a = 0; for (let i = 0, j = p.length - 1; i < p.length; j = i++) a += (p[j][0] + p[i][0]) * (p[j][1] - p[i][1]); return Math.abs(a / 2); }

/** Najmniejszy prostokąt obejmujący (po kierunkach krawędzi). */
function obb(p: [number, number][]) {
  let best = { area: Infinity, cx: 0, cz: 0, w: 0, d: 0, rot: 0 };
  for (let i = 0; i < p.length - 1; i++) {
    const ang = Math.atan2(p[i + 1][1] - p[i][1], p[i + 1][0] - p[i][0]);
    const c = Math.cos(ang), s = Math.sin(ang);
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const [x, z] of p) { const u = x * c + z * s, v = -x * s + z * c; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
    const area = (u1 - u0) * (v1 - v0);
    if (area < best.area) {
      const uc = (u0 + u1) / 2, vc = (v0 + v1) / 2;
      best = { area, cx: uc * c - vc * s, cz: uc * s + vc * c, w: u1 - u0, d: v1 - v0, rot: -ang };
    }
  }
  return best;
}

function extruded(b: OsmBuilding, H: number, wall: string, facade: Facade, aniso: number) {
  const pts = b.outer.slice(0, b.outer.length > 1 && b.outer[0][0] === b.outer[b.outer.length - 1][0] && b.outer[0][1] === b.outer[b.outer.length - 1][1] ? -1 : undefined);
  const pos: number[] = [], uv: number[] = [];
  let run = 0;
  for (let i = 0; i < pts.length; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[(i + 1) % pts.length];
    const L = Math.hypot(bx - ax, bz - az);
    const y0 = 0.9, y1 = 0.9 + H;
    pos.push(ax, y0, az, bx, y0, bz, bx, y1, bz, ax, y0, az, bx, y1, bz, ax, y1, az);
    const u0 = run / 3.2, u1 = (run + L) / 3.2, v1 = H / 3;
    uv.push(u0, 0, u1, 0, u1, v1, u0, 0, u1, v1, u0, v1);
    run += L;
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.computeVertexNormals();
  const walls = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: facadeTexture(wall, facade, aniso), roughness: 0.9, side: THREE.DoubleSide }));
  const rg = b.roof === 'mansard' ? mansardRoof(pts, 0.9 + H, 4.2, 4.5) : (() => {
    const shape = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z)));
    const g2 = new THREE.ShapeGeometry(shape); g2.rotateX(-Math.PI / 2); g2.translate(0, 0.9 + H, 0); return g2;
  })();
  const roof = new THREE.Mesh(rg, b.roof === 'mansard'
    ? new THREE.MeshStandardMaterial({ map: roofTexture(b.roofColour ?? '#a9533c', true, aniso), roughness: 0.85, side: THREE.DoubleSide })
    : new THREE.MeshStandardMaterial({ color: b.roofColour ?? '#6f7378', roughness: 0.9, side: THREE.DoubleSide }));
  walls.castShadow = roof.castShadow = true; walls.receiveShadow = roof.receiveShadow = true;
  const grp = new THREE.Group(); grp.add(walls, roof); return grp;
}

/** Dach mansardowy/czterospadowy wzdłuż dowolnego obrysu: połać od krawędzi do obrysu wsuniętego o d, na wysokości +h, płaski szczyt. */
export function mansardRoof(pts: [number, number][], y: number, d: number, h: number) {
  let P = pts.slice();
  let s2 = 0; for (let i = 0; i < P.length; i++) { const a = P[i], c = P[(i + 1) % P.length]; s2 += a[0] * c[1] - c[0] * a[1]; }
  if (s2 < 0) P = P.reverse();            // jednakowa orientacja (w układzie x,z)
  const n = P.length, inner: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const p0 = P[(i - 1 + n) % n], p1 = P[i], p2 = P[(i + 1) % n];
    const e1 = [p1[0] - p0[0], p1[1] - p0[1]], e2 = [p2[0] - p1[0], p2[1] - p1[1]];
    const l1 = Math.hypot(e1[0], e1[1]) || 1, l2 = Math.hypot(e2[0], e2[1]) || 1;
    // normalne do wnętrza (dla orientacji dodatniej: (-dz, dx))
    const n1 = [-e1[1] / l1, e1[0] / l1], n2 = [-e2[1] / l2, e2[0] / l2];
    let bx = n1[0] + n2[0], bz = n1[1] + n2[1]; const bl = Math.hypot(bx, bz) || 1; bx /= bl; bz /= bl;
    const cos = Math.max(0.35, bx * n1[0] + bz * n1[1]);
    const m = Math.min(d / cos, d * 2);
    inner.push([p1[0] + bx * m, p1[1] + bz * m]);
  }
  const pos: number[] = [], uv: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = P[i], c = P[(i + 1) % n], ai = inner[i], ci = inner[(i + 1) % n];
    const L = Math.hypot(c[0] - a[0], c[1] - a[1]) / 3;
    pos.push(a[0], y, a[1], c[0], y, c[1], ci[0], y + h, ci[1], a[0], y, a[1], ci[0], y + h, ci[1], ai[0], y + h, ai[1]);
    uv.push(0, 0, L, 0, L, 2, 0, 0, L, 2, 0, 2);
  }
  let tris: number[][] = [];
  try { tris = THREE.ShapeUtils.triangulateShape(inner.map(([x, z]) => new THREE.Vector2(x, z)), []); } catch { tris = []; }
  for (const t of tris) for (const k of t) { pos.push(inner[k][0], y + h, inner[k][1]); uv.push(inner[k][0] / 3, inner[k][1] / 3); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

export interface Override { at: [number, number]; name: string; wall?: string; roofColour?: string; height?: number; roof?: string }
export function buildOsmPort(data: { piers: OsmPier[]; buildings: OsmBuilding[]; quay?: [number, number, number][] }, ctx: PortCtx, skip?: (x: number, z: number) => boolean, overrides: Override[] = [], replaced: [number, number][] = []) {
  const { rng, heightAt, uTime, aniso } = ctx;
  const root = new THREE.Group();
  const isWater = (x: number, z: number) => heightAt(x, z) < -0.6;
  const b = new Batcher(); registerPierParts(b);
  const berths: Berth[] = [], segs: Seg[] = [];
  for (const p of data.piers) {
    if (skip && p.pts.every(([x, z]) => skip(x, z))) continue;
    const width = p.width ?? (p.floating ? 2.4 : 2.0);
    for (let i = 0; i < p.pts.length - 1; i++) {
      const a = p.pts[i], c = p.pts[i + 1];
      const L = Math.hypot(c[0] - a[0], c[1] - a[1]); if (L < 1) continue;
      // tylko odcinki, które w większości leżą nad wodą
      let wet = 0; for (let k = 0; k <= 10; k++) if (isWater(a[0] + (c[0] - a[0]) * k / 10, a[1] + (c[1] - a[1]) * k / 10)) wet++;
      if (wet < 4) continue;
      segs.push({ a, b: c, width });
      berths.push(...buildPier(b, { a, b: c, width, type: p.floating ? 'floating' : 'fixed', slots: { left: true, right: true, skipStart: 1.5, skipEnd: 1, spacing: p.spacing ?? undefined } }, rng));
    }
  }
  root.add(b.build());
  for (const [x, z, heading] of data.quay ?? []) berths.push({ x, z, heading, maxLen: 11 });
  addSegs(segs);
  const fleet = placeYachts(berths, segs, isWater, rng, uTime, 0.62, ctx.motorShare ?? 0.15);
  root.add(fleet.group);

  let nb = 0;
  for (const raw of data.buildings) {
    if (raw.outer.length < 4) continue;
    if (replaced.some(([x, z]) => pointInPoly(x, z, raw.outer))) continue;
    const ov = overrides.find((o) => pointInPoly(o.at[0], o.at[1], raw.outer));
    const bd: OsmBuilding = ov ? { ...raw, colour: ov.wall ?? raw.colour, roofColour: ov.roofColour ?? raw.roofColour, height: ov.height ?? raw.height, roof: ov.roof ?? raw.roof } : raw;
    if (skip && skip(bd.outer[0][0], bd.outer[0][1])) continue;
    if (ctx.noBuildingsAt?.(bd.outer[0][0], bd.outer[0][1])) continue;
    const area = polyArea(bd.outer); if (area < 8) continue;
    const levels = Math.max(1, Math.round(bd.levels || (['service', 'garage', 'garages', 'shed', 'boathouse'].includes(bd.type) ? 1 : 2)));
    const H = bd.height ?? Math.max(2.6, levels * 3 + 0.3);
    const wall = bd.colour ?? WALL[bd.type] ?? WALL.yes;
    const facade: Facade = ['industrial', 'manufacture', 'warehouse', 'service', 'garage', 'garages'].includes(bd.type) ? 'hall' : levels >= 3 || ['retail', 'commercial', 'office'].includes(bd.type) ? 'office' : 'house';
    const o = obb(bd.outer);
    const rectish = area / o.area > 0.86;
    if (rectish && o.w > 2 && o.d > 2 && bd.roof !== 'mansard') {
      const pitched = bd.roof ? !['flat'].includes(bd.roof) : area < 420 && levels <= 3 && !['industrial', 'warehouse', 'manufacture', 'retail'].includes(bd.type);
      root.add(buildBuilding({ x: o.cx, z: o.cz, w: o.w, d: o.d, rot: o.rot, floors: levels, floorH: H / levels, roof: pitched ? (bd.roof === 'hipped' ? 'hip' : 'gable') : 'flat',
        roofH: pitched ? Math.min(o.w, o.d) * 0.35 : 0, wall, roofColor: bd.roofColour ?? (pitched ? ROOF_PITCHED[Math.floor(rng() * ROOF_PITCHED.length)] : '#6f7378'), tiles: pitched, facade }, aniso));
    } else root.add(extruded(bd, H, wall, facade, aniso));
    nb++;
  }
  return { group: root, yachts: fleet.count, piers: segs.length, buildings: nb };
}
