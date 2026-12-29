import * as THREE from 'three';
import { Batcher } from './batch';
import { yachtTemplate, motorTemplate, skiffTemplate, addBobbing, type YachtTemplate } from './yacht';
import type { Berth } from './pier';
import { addBox } from '../sail/colliders';

// Rozstawianie jachtów na miejscach postojowych: tylko na wodzie, bez kolizji z pomostami i innymi jachtami.

export interface Seg { a: [number, number]; b: [number, number]; width: number }

export function segDist(px: number, pz: number, a: [number, number], b: [number, number]) {
  const dx = b[0] - a[0], dz = b[1] - a[1]; const t = Math.max(0, Math.min(1, ((px - a[0]) * dx + (pz - a[1]) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(px - (a[0] + dx * t), pz - (a[1] + dz * t));
}

let templates: YachtTemplate[] | null = null;
export function yachtTemplates() { return (templates ??= [7.2, 8.6, 10, 11.6].map((L, i) => yachtTemplate(L, [0x1f3f66, 0x23476e, 0x5b6670, 0x183152][i]))); }
let lows: YachtTemplate[] | null = null;
const yachtLows = () => (lows ??= [7.2, 8.6, 10, 11.6].map((L, i) => yachtTemplate(L, [0x1f3f66, 0x23476e, 0x5b6670, 0x183152][i], true)));
let motors: YachtTemplate[] | null = null;
/** 0-2: motorówki kabinowe 6.5 / 8.5 / 10.5 m (ostatnia z flybridge), 3-4: łodzie otwarte 4.6 / 5.4 m. */
export function motorTemplates() {
  return (motors ??= [motorTemplate(6.5, { accent: 0x1f3f66 }), motorTemplate(8.5, { accent: 0x7a1f24 }), motorTemplate(10.5, { fly: true, accent: 0x1f3f66 }), skiffTemplate(4.6, false), skiffTemplate(5.4, true)]);
}
const MOTOR_HULLS = [0xffffff, 0xffffff, 0xf4efe2, 0xffffff, 0xd9dde0, 0x2a4a6a, 0x8a2a2a];
const HULLS = [0xffffff, 0xffffff, 0xffffff, 0xffffff, 0xf4efe2, 0xffffff, 0x1f3550, 0xffffff, 0x2f4a3a, 0xffffff, 0xc9d6df];

export function placeYachts(berths: Berth[], segs: Seg[], isWater: (x: number, z: number) => boolean, rng: () => number, uTime: { value: number }, occupancy = 0.66, motorShare = 0.15) {
  templates = yachtTemplates();
  const hullMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, side: THREE.DoubleSide });
  const detMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, side: THREE.DoubleSide });
  addBobbing(hullMat, { uTime }); addBobbing(detMat, { uTime });
  const yb = new Batcher();
  const all = [...templates, ...motorTemplates()];
  all.forEach((t, i) => { const lo = yachtLows()[i]; yb.register('hull' + i, t.hull, hullMat, true, lo?.hull); yb.register('det' + i, t.details, detMat, true, lo?.details); });
  const placed: { x: number; z: number; pts: [number, number][]; beam: number }[] = [];
  const rig: number[] = [];
  const pierHit = (x: number, z: number, clr: number) => segs.some((p) => segDist(x, z, p.a, p.b) < p.width / 2 + clr);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
  let count = 0;
  for (const bt of berths) {
    if (rng() > occupancy) continue;
    let ti: number;
    if (rng() < motorShare) {
      // motorówki: w portach rybackich / kanałach przewaga małych łodzi
      const r = rng(); ti = 4 + (r < 0.3 ? 3 : r < 0.5 ? 4 : r < 0.75 ? 0 : r < 0.92 ? 1 : 2);
    } else ti = Math.min(3, Math.floor(Math.pow(rng(), 1.3) * 4));
    if (bt.maxLen < all[ti].L) ti = 1;
    const t = all[ti];
    const fx = -Math.sin(bt.heading), fz = -Math.cos(bt.heading);
    const cx = bt.x - fx * (t.L / 2 + 0.2), cz = bt.z - fz * (t.L / 2 + 0.2);
    const sxn = -fz, szn = fx;
    let ok = true;
    for (const [k, lat] of [[-0.48, 0], [-0.25, 0], [0, 0], [0.25, 0], [0.46, 0], [0, 0.45], [0, -0.45], [-0.3, 0.42], [-0.3, -0.42]]) {
      const sx = cx + fx * t.L * k + sxn * t.beam * lat, sz = cz + fz * t.L * k + szn * t.beam * lat;
      if (!isWater(sx, sz) || pierHit(sx, sz, 0.25)) { ok = false; break; }
    }
    if (!ok) continue;
    const pts: [number, number][] = [-0.45, -0.22, 0, 0.22, 0.45].map((k) => [cx + fx * t.L * k, cz + fz * t.L * k]);
    if (placed.some((p) => Math.hypot(p.x - cx, p.z - cz) < 16 && p.pts.some(([ax, az]) => pts.some(([bx, bz]) => Math.hypot(ax - bx, az - bz) < (p.beam + t.beam) * 0.5)))) continue;
    placed.push({ x: cx, z: cz, pts, beam: t.beam });
    addBox({ cx, cz, fx, fz, hl: t.L / 2, hw: t.beam / 2 });
    q.setFromAxisAngle(up, bt.heading + (rng() - 0.5) * 0.06); m.compose(new THREE.Vector3(cx, 0, cz), q, one);
    yb.addMatrix('hull' + ti, m, (t.sail === false ? MOTOR_HULLS : HULLS)[Math.floor(rng() * (t.sail === false ? MOTOR_HULLS : HULLS).length)]);
    yb.addMatrix('det' + ti, m);
    if (t.sail === false) { count++; continue; }
    const P = (v: THREE.Vector3) => v.clone().applyMatrix4(m);
    const top = P(t.mastTop), bow = P(t.bow), st = P(t.stern);
    const sh1 = P(new THREE.Vector3(t.beam * 0.46, t.bow.y - 0.2, t.mastTop.z + 0.4)), sh2 = P(new THREE.Vector3(-t.beam * 0.46, t.bow.y - 0.2, t.mastTop.z + 0.4));
    for (const e of [bow, st, sh1, sh2]) rig.push(top.x, top.y, top.z, e.x, e.y, e.z);
    count++;
  }
  const g = yb.build();
  const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.Float32BufferAttribute(rig, 3));
  g.add(new THREE.LineSegments(rg, new THREE.LineBasicMaterial({ color: 0x9aa3aa, transparent: true, opacity: 0.75 })));
  return { group: g, count };
}
