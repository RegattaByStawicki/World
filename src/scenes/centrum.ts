import * as THREE from 'three';
import { Batcher } from '../objects/batch';
import { registerPierParts, buildPier, buildQuay, type Berth, type PierSpec } from '../objects/pier';
import { yachtTemplate, addBobbing, type YachtTemplate } from '../objects/yacht';
import { buildBuilding, type BuildingSpec } from '../objects/building';
import { registerLife, addPerson, flagpole } from '../objects/life';

// Wizytówka: Centrum Żeglarskie (ul. Przestrzenna 19/21, Szczecin-Dąbie) — odrysowane ręcznie z ortofotomapy GUGiK.
// Współrzędne w metrach względem origin świata (x=wschód, z=południe).

export interface SceneCtx { uTime: { value: number }; aniso: number; rng: () => number; heightAt: (x: number, z: number) => number }
export interface Rect { x: number; z: number; w: number; d: number; rot: number }

const LAND = 0.9;

export const PIERS: (PierSpec & { name: string })[] = [
  // Centrum Żeglarskie
  { name: 'CZ pomost A', a: [-36.5, -165.4], b: [100.4, -135.4], width: 2.4, type: 'floating', slots: { left: true, right: true } },
  { name: 'CZ pomost B', a: [-51.4, -120.2], b: [85.8, -91.9], width: 2.4, type: 'floating', slots: { left: true, right: true } },
  { name: 'CZ pomost główny', a: [30.6, -31.0], b: [50.5, -146.6], width: 2.2, type: 'fixed', slots: { left: true, right: true, skipStart: 6 } },
  { name: 'CZ pomost zachodni', a: [-31.4, -48.5], b: [-28.7, -93.4], width: 2.0, type: 'fixed', slots: { left: true, right: true, spacing: 3.0, skipStart: 4 } },
  { name: 'CZ główka zachodnia', a: [-36.0, -94.4], b: [-21.4, -94.4], width: 2.0, type: 'fixed', pedestals: false },
  { name: 'CZ pomost wschodni', a: [104.1, -25.0], b: [104.1, -66.3], width: 2.4, type: 'fixed', slots: { left: true, right: true, skipStart: 4 } },
  { name: 'CZ główka wschodnia', a: [96.6, -67.6], b: [136.7, -67.6], width: 3.0, type: 'fixed', slots: { right: true, spacing: 3.6 } },
  { name: 'CZ ostroga 1', a: [55.4, -26.0], b: [55.4, -38.3], width: 1.5, type: 'fixed', pedestals: false, slots: { left: true, right: true, spacing: 2.8, skipStart: 1 } },
  { name: 'CZ ostroga 2', a: [63.7, -25.2], b: [63.7, -38.3], width: 1.5, type: 'fixed', pedestals: false, slots: { left: true, right: true, spacing: 2.8, skipStart: 1 } },
  // basen zachodni Centrum Żeglarskiego (wg obrysu OSM) — odrysowany orientacyjnie
  { name: 'CZ basen zachodni 1', a: [-233.5, -208.3], b: [-59.0, -171.8], width: 2.4, type: 'floating', slots: { left: true, right: true } },
  { name: 'CZ basen zachodni 2', a: [-238.5, -168.0], b: [-95.0, -145.9], width: 2.4, type: 'floating', slots: { left: true, right: true } },
  { name: 'CZ basen zachodni główny', a: [-246.8, -136.0], b: [-233.5, -208.3], width: 2.2, type: 'fixed', slots: { left: true, right: true, skipStart: 3 } },
];

// nabrzeże (z przerwą na slip x≈33..47)
const QUAY_A: [number, number][] = [[-128, -112], [-125, -108], [-100, -92], [-80, -80], [-60, -69], [-40, -57], [-20, -43], [0, -35], [20, -31], [33, -29.9]];
const QUAY_B: [number, number][] = [[47, -28.6], [55, -28], [64, -26], [100, -24], [118, -26], [200, -33], [282, -40]];

export const BUILDINGS: BuildingSpec[] = [
  // Hala / hangar sprzętu (turkusowy dach)
  { x: 31.8, z: 37.2, w: 35.8, d: 44.4, floors: 2, floorH: 3.2, roof: 'gable', roofH: 4.2, ridgeAlongX: false, wall: '#d6d1c4', roofColor: '#4fa39a', facade: 'hall' },
  // zabudowa Centrum (ciemne dachy czterospadowe)
  { x: -41, z: -22, w: 14, d: 20, floors: 2, roof: 'hip', roofH: 4, wall: '#ebe6da', roofColor: '#464a4f', tiles: true },
  { x: -18, z: -18, w: 14, d: 19, floors: 2, roof: 'hip', roofH: 4, wall: '#ebe6da', roofColor: '#464a4f', tiles: true },
  { x: -62, z: -38, w: 10, d: 10, floors: 1, roof: 'hip', roofH: 3, wall: '#e3dccd', roofColor: '#4c5055', tiles: true },
  // szklarnia / hangar szklany wsch. (osobno) + białe hale
  { x: 74.6, z: 76.5, w: 16, d: 32, floors: 1, floorH: 4, roof: 'flat', wall: '#ecebe6', roofColor: '#c9ccce', facade: 'hall' },
  { x: 79.0, z: 128.4, w: 17.5, d: 33, floors: 1, floorH: 4, roof: 'flat', wall: '#ecebe6', roofColor: '#c9ccce', facade: 'hall' },
  { x: 253, z: 20, w: 19, d: 17, floors: 2, roof: 'flat', wall: '#d9dcd6', roofColor: '#8f959a', facade: 'office' },
  // zachód: budynki z czerwonymi dachami
  { x: -132, z: -81.8, w: 36, d: 22, rot: -0.5, floors: 3, roof: 'gable', roofH: 6, wall: '#efe6d6', roofColor: '#a8432f', tiles: true },
  { x: -133.6, z: -26.7, w: 16.6, d: 22, floors: 3, roof: 'hip', roofH: 5, wall: '#f0e7d3', roofColor: '#b04a35', tiles: true },
  { x: -188, z: -56, w: 16, d: 33, floors: 3, roof: 'hip', roofH: 5, wall: '#eee5d2', roofColor: '#ad4632', tiles: true },
  { x: -245, z: -65, w: 14, d: 28, floors: 3, roof: 'hip', roofH: 5, wall: '#efe7d8', roofColor: '#b24d36', tiles: true },
  { x: -158, z: 53, w: 16, d: 33, floors: 3, roof: 'hip', roofH: 5, wall: '#efe7d8', roofColor: '#a9442f', tiles: true },
  { x: -178, z: -106.5, w: 27, d: 17, floors: 1, floorH: 3.5, roof: 'flat', wall: '#d5d6d2', roofColor: '#6b7075', facade: 'office' },
];

// domki kempingowe (PTTK, na wschód od Centrum)
const CABINS: [number, number][] = [
  [163, -9], [182, -9], [201, -9], [219, -9], [238, -9], [159, 30], [203, 30], [236, 30],
  [161, 78], [192, 78], [214, 78], [230, 78], [167, 108], [192, 108], [214, 108], [233, 108],
  [140, 126], [170, 126], [210, 126], [240, 126], [264, 126],
];

export function footprints(): Rect[] {
  const r: Rect[] = BUILDINGS.map((b) => ({ x: b.x, z: b.z, w: b.w + 5, d: b.d + 5, rot: b.rot ?? 0 }));
  CABINS.forEach(([x, z]) => r.push({ x, z, w: 10, d: 9, rot: 0 }));
  r.push({ x: 84, z: 34.2, w: 32, d: 42, rot: 0 });       // szklany hangar
  r.push({ x: 28, z: -19, w: 56, d: 36, rot: 0 });        // plac + slip
  return r;
}

export function insideRect(x: number, z: number, r: Rect) {
  const c = Math.cos(r.rot), s = Math.sin(r.rot);
  const dx = x - r.x, dz = z - r.z;
  const lx = dx * c - dz * s, lz = dx * s + dz * c;
  return Math.abs(lx) <= r.w / 2 && Math.abs(lz) <= r.d / 2;
}

function segDist(px: number, pz: number, a: [number, number], b: [number, number]) {
  const dx = b[0] - a[0], dz = b[1] - a[1]; const t = Math.max(0, Math.min(1, ((px - a[0]) * dx + (pz - a[1]) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(px - (a[0] + dx * t), pz - (a[1] + dz * t));
}

export function buildCentrum(ctx: SceneCtx) {
  const { rng, uTime, aniso, heightAt } = ctx;
  const root = new THREE.Group(); root.name = 'Centrum Żeglarskie';
  const b = new Batcher();
  registerPierParts(b); registerLife(b);

  // --- pomosty ---
  const berths: (Berth & { pier: number })[] = [];
  PIERS.forEach((p, i) => buildPier(b, p, rng).forEach((bt) => berths.push({ ...bt, pier: i })));
  // nabrzeże z polerami
  buildQuay(b, QUAY_A, LAND, rng); buildQuay(b, QUAY_B, LAND, rng);
  // miejsca wzdłuż nabrzeży (dziobem do kei)
  const quayBerths = (pts: [number, number][], spacing: number, from = -1e9, to = 1e9) => {
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[i + 1]; const L = Math.hypot(bx - ax, bz - az);
      const ux = (bx - ax) / L, uz = (bz - az) / L, nx = uz, nz = -ux;
      for (let t = spacing / 2; t < L; t += spacing) {
        const x = ax + ux * t + nx * 1.0, z = az + uz * t + nz * 1.0;
        if (x < from || x > to) continue;
        berths.push({ x, z, heading: Math.atan2(nx, nz), maxLen: 11, pier: -1 });
      }
    }
  };
  quayBerths(QUAY_A, 4.2, -1e9, 14); quayBerths(QUAY_B.slice(3), 4.2, 112);

  // --- jachty ---
  const templates: YachtTemplate[] = [7.2, 8.6, 10, 11.6].map((L, i) => yachtTemplate(L, [0x1f3f66, 0x23476e, 0x5b6670, 0x183152][i]));
  const hullMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.0, side: THREE.DoubleSide });
  const detMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, side: THREE.DoubleSide });
  addBobbing(hullMat, { uTime }); addBobbing(detMat, { uTime });
  const yb = new Batcher();
  templates.forEach((t, i) => { yb.register('hull' + i, t.hull, hullMat); yb.register('det' + i, t.details, detMat); });
  const placed: { x: number; z: number; pts: [number, number][]; beam: number }[] = [];
  const rig: number[] = [];
  const isWater = (x: number, z: number) => heightAt(x, z) < -0.6;
  const pierHit = (x: number, z: number, clr: number) => PIERS.some((p) => segDist(x, z, p.a, p.b) < p.width / 2 + clr);
  const HULLS = [0xffffff, 0xffffff, 0xffffff, 0xffffff, 0xf4efe2, 0xffffff, 0x1f3550, 0xffffff, 0x2f4a3a, 0xffffff, 0xc9d6df];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
  for (const bt of berths) {
    if (rng() > 0.66) continue;                     // wolne miejsca
    let ti = Math.min(3, Math.floor(Math.pow(rng(), 1.3) * 4));
    if (bt.maxLen < templates[ti].L) ti = 1;
    const t = templates[ti];
    const fx = -Math.sin(bt.heading), fz = -Math.cos(bt.heading);   // kierunek dziobu
    const cx = bt.x - fx * (t.L / 2 + 0.2), cz = bt.z - fz * (t.L / 2 + 0.2);
    // kadłub musi być na wodzie, nie na pomoście, i nie nachodzić na inne jachty
    let ok = true;
    const sxn = -fz, szn = fx; // w poprzek kadłuba
    for (const [k, lat] of [[-0.48, 0], [-0.25, 0], [0, 0], [0.25, 0], [0.46, 0], [0, 0.45], [0, -0.45], [-0.3, 0.42], [-0.3, -0.42]]) {
      const sx = cx + fx * t.L * k + sxn * t.beam * lat, sz = cz + fz * t.L * k + szn * t.beam * lat;
      if (!isWater(sx, sz) || pierHit(sx, sz, 0.25)) { ok = false; break; }
    }
    if (!ok) continue;
    const pts: [number, number][] = [-0.45, -0.22, 0, 0.22, 0.45].map((k) => [cx + fx * t.L * k, cz + fz * t.L * k]);
    if (placed.some((p) => Math.hypot(p.x - cx, p.z - cz) < 16 && p.pts.some(([ax, az]) => pts.some(([bx, bz]) => Math.hypot(ax - bx, az - bz) < (p.beam + t.beam) * 0.5)))) continue;
    placed.push({ x: cx, z: cz, pts, beam: t.beam });
    const head = bt.heading + (rng() - 0.5) * 0.06;
    q.setFromAxisAngle(up, head); m.compose(new THREE.Vector3(cx, 0, cz), q, one);
    yb.addMatrix('hull' + ti, m, HULLS[Math.floor(rng() * HULLS.length)]);
    yb.addMatrix('det' + ti, m);
    // olinowanie stałe: sztag, achtersztag, dwie wanty
    const P = (v: THREE.Vector3) => v.clone().applyMatrix4(m);
    const top = P(t.mastTop), bow = P(t.bow), st = P(t.stern);
    const sh1 = P(new THREE.Vector3(t.beam * 0.46, t.bow.y - 0.2, t.mastTop.z + 0.4)), sh2 = P(new THREE.Vector3(-t.beam * 0.46, t.bow.y - 0.2, t.mastTop.z + 0.4));
    for (const e of [bow, st, sh1, sh2]) rig.push(top.x, top.y, top.z, e.x, e.y, e.z);
  }
  root.add(yb.build());
  const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.Float32BufferAttribute(rig, 3));
  root.add(new THREE.LineSegments(rg, new THREE.LineBasicMaterial({ color: 0x9aa3aa, transparent: true, opacity: 0.75 })));

  // --- duży drewniany żaglowiec przy główce wschodniej ---
  const big = yachtTemplate(21, 0xe8e2d0);
  const bigHull = new THREE.Mesh(big.hull, new THREE.MeshStandardMaterial({ vertexColors: true, color: 0x7a5232, roughness: 0.6, side: THREE.DoubleSide }));
  const bigDet = new THREE.Mesh(big.details, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, side: THREE.DoubleSide }));
  const bigBoat = new THREE.Group(); bigBoat.add(bigHull, bigDet);
  const mast2 = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.14, 18, 8), new THREE.MeshStandardMaterial({ color: 0x8a6a48, roughness: 0.7 }));
  mast2.position.set(0, 10, 4.5); bigBoat.add(mast2);
  bigBoat.position.set(116, 0, -72.2); bigBoat.rotation.y = Math.PI / 2; bigHull.castShadow = bigDet.castShadow = true;
  root.add(bigBoat);

  // --- slip ---
  const slip = new THREE.Mesh(new THREE.BoxGeometry(12, 0.4, 16), new THREE.MeshStandardMaterial({ color: 0xa9a49a, roughness: 0.95 }));
  const slipAngle = Math.atan2(LAND + 1.6, 16);
  slip.rotation.x = -slipAngle; slip.position.set(40, (LAND - 1.6) / 2 - 0.15, -29.5 - 7.8);
  slip.receiveShadow = true; root.add(slip);
  // łódka na przyczepie na slipie
  b.add('trolley', { x: 40, y: 0.05, z: -33 }, 0, { x: 1.3, y: 0.6, z: 3 });

  // --- budynki ---
  for (const s of BUILDINGS) root.add(buildBuilding(s, aniso));
  for (const [x, z] of CABINS) root.add(buildBuilding({ x, z, w: 6, d: 4.8, floors: 1, floorH: 2.7, roof: 'gable', roofH: 2.0, ridgeAlongX: true, wall: '#8a6747', roofColor: '#4d3426', facade: 'cabin' }, aniso));
  // szklany hangar
  const glass = new THREE.Mesh(new THREE.BoxGeometry(28, 5.5, 38), new THREE.MeshPhysicalMaterial({ color: 0xcfe3ea, transparent: true, opacity: 0.35, roughness: 0.1, metalness: 0, depthWrite: false }));
  glass.position.set(84, LAND + 2.75, 34.2); root.add(glass);
  const frame = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(28, 5.5, 38, 7, 2, 10)), new THREE.LineBasicMaterial({ color: 0x6c7378 }));
  frame.position.copy(glass.position); root.add(frame);

  // --- maszty flagowe (Polska + flaga klubowa) ---
  root.add(flagpole(10, LAND, -26.5, 10, ['#ffffff', '#dc143c'], uTime));
  root.add(flagpole(16, LAND, -26.5, 8, ['#16407a', '#ffffff', '#16407a'], uTime));

  // --- plac: Optimisty na wózkach, kajaki, ławki ---
  const OPTI = [0xffffff, 0xffffff, 0xf2d13a, 0xd9473c, 0x2f6db5, 0xffffff];
  for (let row = 0; row < 2; row++) for (let i = 0; i < 14; i++) {
    const x = 20 + i * 1.65, z = -15 + row * 4.2;
    b.add('trolley', { x, y: LAND + 0.25, z }, 0, { x: 1, y: 1, z: 1 });
    b.add('opti', { x, y: LAND + 0.5, z }, 0, { x: 1, y: 1, z: 1 }, OPTI[Math.floor(rng() * OPTI.length)]);
  }
  for (let lv = 0; lv < 3; lv++) {
    b.add('rack', { x: 6, y: LAND + 0.4 + lv * 0.5, z: -10 }, 0, { x: 0.1, y: 1.6, z: 4.6 });
    for (let k = 0; k < 4; k++) b.add('kayak', { x: 5.5 + (k % 2) * 0.9, y: LAND + 0.45 + lv * 0.5, z: -10 }, 0, { x: 1, y: 1, z: 1 }, [0xd9473c, 0xf2b33d, 0x2f9bd1, 0x3a8f5a][(k + lv) % 4]);
  }
  for (const [x, z, r] of [[4, -28, 0.3], [24, -27.5, 0], [-6, -35, 0.42], [-30, -50, 0.48]] as const) b.add('bench', { x, y: LAND + 0.22, z }, r);
  // latarnie wzdłuż nabrzeża
  for (const pts of [QUAY_A, QUAY_B]) for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1]; const L = Math.hypot(bx - ax, bz - az);
    for (let t = 10; t < L; t += 22) {
      const x = ax + (bx - ax) * t / L, z = az + (bz - az) * t / L + 2.2;
      b.add('lamp_post', { x, y: LAND + 2, z }, 0, { x: 1, y: 4, z: 1 }); b.add('lamp_head', { x, y: LAND + 4.1, z });
    }
  }

  // --- ludzie ---
  for (let i = 0; i < 12; i++) addPerson(b, 21 + rng() * 22, LAND, -18 + rng() * 9, rng() * 6.28, rng, { kid: true, vest: rng() < 0.8 });
  for (let i = 0; i < 4; i++) addPerson(b, 18 + rng() * 26, LAND, -21 + rng() * 6, rng() * 6.28, rng);
  for (const [x, z] of [[12, -24], [13.5, -23.4], [33, -28], [8, -12], [-8, -33], [26, 10], [27.5, 10.6]] as const) addPerson(b, x, LAND, z, rng() * 6.28, rng);
  // na pomostach
  const onPier = (pi: number, t: number, off: number) => { const p = PIERS[pi]; const x = p.a[0] + (p.b[0] - p.a[0]) * t, z = p.a[1] + (p.b[1] - p.a[1]) * t; return [x + off, z] as const; };
  for (const [pi, t] of [[2, 0.2], [2, 0.55], [0, 0.4], [1, 0.62], [1, 0.7], [5, 0.5], [6, 0.3], [3, 0.6]] as const) {
    const [x, z] = onPier(pi, t, (rng() - 0.5) * 0.6);
    const deck = PIERS[pi].type === 'floating' ? 0.45 : 0.95;
    addPerson(b, x, deck, z, rng() * 6.28, rng);
  }
  root.add(b.build());

  // --- spacerowicze (animowani) i Optimisty pod żaglami ---
  const walkers = makeWalkers(rng);
  root.add(walkers.group);
  const fleet = makeOptiFleet(rng);
  root.add(fleet.group);

  return {
    group: root,
    update(t: number) { walkers.update(t); fleet.update(t); },
  };
}

// trasa spacerowa po nabrzeżu i pomoście głównym
function makeWalkers(rng: () => number) {
  const group = new THREE.Group();
  const path: [number, number, number][] = [[-110, -93.5, LAND], [-60, -64, LAND], [-20, -38, LAND], [20, -26, LAND], [30.4, -28, LAND], [31.2, -34, 0.95], [48.2, -133, 0.95]];
  const segs: { a: [number, number, number]; b: [number, number, number]; len: number }[] = [];
  let total = 0;
  for (let i = 0; i < path.length - 1; i++) { const a = path[i], b = path[i + 1]; const len = Math.hypot(b[0] - a[0], b[1] - a[1]); segs.push({ a, b, len }); total += len; }
  const ppl: { obj: THREE.Group; off: number; speed: number; side: number }[] = [];
  const geoBody = new THREE.CapsuleGeometry(0.2, 0.85, 3, 8).translate(0, 0.62, 0);
  const geoHead = new THREE.SphereGeometry(0.12, 10, 8).translate(0, 1.6, 0);
  for (let i = 0; i < 7; i++) {
    const o = new THREE.Group();
    const body = new THREE.Mesh(geoBody, new THREE.MeshStandardMaterial({ color: [0xd9473c, 0x2f6db5, 0xf2f2f2, 0x3a8f5a, 0xf0b23c, 0x1f3f66, 0x7c4da8][i], roughness: 0.8 }));
    body.scale.set(1, 1.08, 0.85);
    const head = new THREE.Mesh(geoHead, new THREE.MeshStandardMaterial({ color: [0xf1c9a5, 0xe0ac86, 0xc68b5f][i % 3], roughness: 0.7 }));
    body.castShadow = true; o.add(body, head); group.add(o);
    ppl.push({ obj: o, off: rng() * total, speed: 1.1 + rng() * 0.4, side: rng() < 0.5 ? 1 : -1 });
  }
  return {
    group,
    update(t: number) {
      for (const p of ppl) {
        // tam i z powrotem
        let d = (p.off + t * p.speed) % (2 * total); const back = d > total; if (back) d = 2 * total - d;
        for (const s of segs) {
          if (d <= s.len) {
            const k = d / s.len; const x = s.a[0] + (s.b[0] - s.a[0]) * k, z = s.a[1] + (s.b[1] - s.a[1]) * k, y = s.a[2] + (s.b[2] - s.a[2]) * k;
            const dx = (s.b[0] - s.a[0]) * (back ? -1 : 1), dz = (s.b[1] - s.a[1]) * (back ? -1 : 1);
            const nx = -dz / s.len, nz = dx / s.len;
            p.obj.position.set(x + nx * 0.5 * p.side, y + Math.abs(Math.sin(t * 7 * p.speed)) * 0.04, z + nz * 0.5 * p.side);
            p.obj.rotation.y = Math.atan2(-dx, -dz) + Math.PI;
            break;
          }
          d -= s.len;
        }
      }
    },
  };
}

// szkolenie: Optimisty krążące po basenie + motorówka trenera
function makeOptiFleet(rng: () => number) {
  const group = new THREE.Group();
  const hullG = new THREE.BoxGeometry(1.1, 0.35, 2.3).translate(0, 0.12, 0);
  const sailShape = new THREE.Shape(); sailShape.moveTo(0, 0); sailShape.lineTo(0, 4.6); sailShape.lineTo(-1.6, 4.0); sailShape.lineTo(-2.2, 0.3); sailShape.lineTo(0, 0);
  const sailG = new THREE.ShapeGeometry(sailShape);
  const sailM = new THREE.MeshStandardMaterial({ color: 0xf7f7f2, side: THREE.DoubleSide, roughness: 0.7 });
  const boats: { g: THREE.Group; r: number; w: number; ph: number; cx: number; cz: number }[] = [];
  for (let i = 0; i < 7; i++) {
    const g = new THREE.Group();
    const h = new THREE.Mesh(hullG, new THREE.MeshStandardMaterial({ color: [0xffffff, 0xf2d13a, 0xffffff, 0xd9473c, 0x2f6db5, 0xffffff, 0xffffff][i], roughness: 0.5 }));
    const sail = new THREE.Mesh(sailG, sailM); sail.position.set(0, 0.35, -0.5); sail.rotation.y = Math.PI / 2 + 0.5;
    const kid = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.4, 2, 6), new THREE.MeshStandardMaterial({ color: 0xff6a00 })); kid.position.set(0.35, 0.55, 0.6);
    h.castShadow = sail.castShadow = true;
    g.add(h, sail, kid); group.add(g);
    boats.push({ g, r: 26 + rng() * 22, w: 0.045 + rng() * 0.02, ph: rng() * 6.28, cx: 175 + rng() * 25, cz: -125 + rng() * 15 });
  }
  const rib = new THREE.Group();
  const ribHull = new THREE.Mesh(new THREE.CapsuleGeometry(0.75, 3.8, 3, 10).rotateX(Math.PI / 2).scale(1.0, 0.45, 1), new THREE.MeshStandardMaterial({ color: 0x3b3f44, roughness: 0.7 }));
  const console_ = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.9, 0.6), new THREE.MeshStandardMaterial({ color: 0xf2f2f2 }));
  console_.position.set(0, 0.5, 0.4); ribHull.castShadow = true; rib.add(ribHull, console_); group.add(rib);
  return {
    group,
    update(t: number) {
      for (const b of boats) {
        const a = b.ph + t * b.w;
        const x = b.cx + Math.cos(a) * b.r, z = b.cz + Math.sin(a) * b.r * 0.6;
        b.g.position.set(x, 0.02 * Math.sin(t * 2 + b.ph), z);
        const dx = -Math.sin(a) * b.r, dz = Math.cos(a) * b.r * 0.6;
        b.g.rotation.y = Math.atan2(-dx, -dz);
        b.g.rotation.z = 0.12 + 0.03 * Math.sin(t * 1.7 + b.ph);
      }
      const a = t * 0.05;
      rib.position.set(185 + Math.cos(a) * 34, 0.05, -118 + Math.sin(a) * 20);
      rib.rotation.y = Math.atan2(Math.sin(a) * 34, -Math.cos(a) * 20);
    },
  };
}
