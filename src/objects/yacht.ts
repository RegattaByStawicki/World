import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Proceduralny jacht żaglowy (kadłub z wręg, pokład, nadbudówka, maszt, bom, pokrowiec, zrolowany fok).
// Lokalnie: dziób w stronę -z, linia wody y=0.

function setColor(g: THREE.BufferGeometry, c: THREE.ColorRepresentation) {
  const col = new THREE.Color(c), n = g.getAttribute('position').count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([col.r, col.g, col.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}

export interface HullDims { L: number; B: number; free: number; draft: number }

/** Kadłub z wręg: zwraca geometrię z kolorami (antyfouling / pas / burta). */
export function hullGeometry({ L, B, free, draft }: HullDims, NS = 22, NM = 9) {
  const pos: number[] = [], col: number[] = [];
  const cAnti = new THREE.Color(0x5a1f22), cStripe = new THREE.Color(0x1e3550), cSide = new THREE.Color(0xffffff);
  const ring: THREE.Vector3[][] = [];
  for (let i = 0; i <= NS; i++) {
    const t = i / NS; // 0 rufa, 1 dziób
    const z = L / 2 - t * L;
    const half = (B / 2) * (t < 0.4 ? 0.84 + 0.16 * Math.sin((t / 0.4) * Math.PI / 2) : Math.pow(Math.cos(((t - 0.4) / 0.6) * Math.PI / 2), 0.85));
    const sheer = free * (0.92 + 0.22 * t * t);
    const keel = -0.45 * draft * Math.pow(Math.sin(Math.PI * Math.min(1, t * 1.05 + 0.02)), 0.5);
    const pts: THREE.Vector3[] = [];
    for (let k = -NM; k <= NM; k++) {
      const a = (Math.abs(k) / NM) * Math.PI / 2;
      const x = Math.sign(k) * half * Math.pow(Math.cos(a), 0.55) * (t > 0.985 ? 0.02 : 1);
      const y = sheer - (sheer - keel) * Math.pow(Math.sin(a), 1.4);
      pts.push(new THREE.Vector3(x, y, z));
    }
    ring.push(pts);
  }
  void cStripe;
  const tmpC = new THREE.Color();
  const colorAt = (y: number) => tmpC.copy(cSide).lerp(cAnti, THREE.MathUtils.smoothstep(-y, -0.06, 0.02));
  const tri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => {
    pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    for (const p of [a, b, c]) { const cc = colorAt(p.y); col.push(cc.r, cc.g, cc.b); }
  };
  for (let i = 0; i < NS; i++) for (let k = 0; k < 2 * NM; k++) {
    const a = ring[i][k], b = ring[i][k + 1], c = ring[i + 1][k], d = ring[i + 1][k + 1];
    tri(a, c, b); tri(b, c, d);
  }
  // pawęż (rufa)
  const r0 = ring[0]; const ctr = new THREE.Vector3(0, (r0[0].y + r0[NM].y) / 2, r0[0].z);
  for (let k = 0; k < 2 * NM; k++) tri(ctr, r0[k + 1], r0[k]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  // pokład: płaski wielokąt po linii burt
  const deck: number[] = [];
  for (let i = 0; i < NS; i++) {
    const a = ring[i][0], b = ring[i][2 * NM], c = ring[i + 1][0], d = ring[i + 1][2 * NM];
    deck.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z, b.x, b.y, b.z, d.x, d.y, d.z, c.x, c.y, c.z);
  }
  const dg = new THREE.BufferGeometry(); dg.setAttribute('position', new THREE.Float32BufferAttribute(deck, 3));
  dg.computeVertexNormals();
  // normalne pokładu do góry
  const n = dg.getAttribute('normal'); for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0);
  return { hull: g, deck: dg, sheerAt: (t: number) => free * (0.92 + 0.22 * t * t) };
}

export interface YachtTemplate { L: number; hull: THREE.BufferGeometry; details: THREE.BufferGeometry; mastTop: THREE.Vector3; bow: THREE.Vector3; stern: THREE.Vector3; beam: number; sail?: boolean }

/** lo: wersja na odległość (mniej wręg i boków, bez kosza dziobowego). */
export function yachtTemplate(L: number, coverColor = 0x1f3f66, lo = false): YachtTemplate {
  const B = L * 0.33, free = 0.55 + L * 0.045, draft = 0.9 + L * 0.06;
  const { hull, deck, sheerAt } = hullGeometry({ L, B, free, draft }, lo ? 9 : 22, lo ? 3 : 9), K = lo ? 3 : 6;
  const parts: THREE.BufferGeometry[] = [];
  setColor(deck, 0xe9e6de); parts.push(deck);
  // nadbudówka
  const cabL = L * 0.36, cabW = B * 0.62, cabH = 0.42 + L * 0.02;
  const cab = new THREE.BoxGeometry(cabW, cabH, cabL).toNonIndexed();
  cab.translate(0, sheerAt(0.5) + cabH / 2 - 0.02, -L * 0.02);
  setColor(cab, 0xf4f4f2); parts.push(cab);
  const win = new THREE.BoxGeometry(cabW + 0.02, cabH * 0.28, cabL * 0.7).toNonIndexed();
  win.translate(0, sheerAt(0.5) + cabH * 0.55, -L * 0.02); setColor(win, 0x1a2228); parts.push(win);
  // kokpit (ciemniejszy prostokąt)
  const ck = new THREE.BoxGeometry(B * 0.6, 0.04, L * 0.22).toNonIndexed(); ck.translate(0, sheerAt(0.1) + 0.01, L * 0.3); setColor(ck, 0xb9a58a); parts.push(ck);
  // kil + ster
  const keel = new THREE.BoxGeometry(0.12, draft * 0.75, L * 0.16).toNonIndexed(); keel.translate(0, -draft * 0.5, -L * 0.03); setColor(keel, 0x2a2a2a); parts.push(keel);
  const rud = new THREE.BoxGeometry(0.06, draft * 0.6, L * 0.07).toNonIndexed(); rud.translate(0, -draft * 0.35, L * 0.4); setColor(rud, 0x2a2a2a); parts.push(rud);
  // maszt + bom + pokrowiec grota
  const mastH = L * 1.32 + 1.2, mastZ = -L * 0.12, deckY = sheerAt(0.55);
  const mast = new THREE.CylinderGeometry(0.06, 0.08, mastH, K).toNonIndexed(); mast.translate(0, deckY + mastH / 2, mastZ); setColor(mast, 0xc9ccd0); parts.push(mast);
  const boomL = L * 0.42, boomY = deckY + cabH + 0.75;
  const boom = new THREE.CylinderGeometry(0.05, 0.05, boomL, K).toNonIndexed(); boom.rotateX(Math.PI / 2); boom.translate(0, boomY, mastZ + boomL / 2); setColor(boom, 0xc9ccd0); parts.push(boom);
  const cover = new THREE.CylinderGeometry(0.16, 0.13, boomL * 0.95, K + 1).toNonIndexed(); cover.rotateX(Math.PI / 2); cover.translate(0, boomY + 0.17, mastZ + boomL / 2); setColor(cover, coverColor); parts.push(cover);
  // relingi (kosz dziobowy) — uproszczony łuk
  if (!lo) { const pul = new THREE.TorusGeometry(B * 0.22, 0.02, 4, 10, Math.PI).toNonIndexed(); pul.rotateX(-Math.PI / 2); pul.translate(0, sheerAt(0.95) + 0.6, -L * 0.42); setColor(pul, 0xd6d9dc); parts.push(pul); }
  // zrolowany fok na sztagu
  const bow = new THREE.Vector3(0, sheerAt(1) + 0.1, -L * 0.49), mastTop = new THREE.Vector3(0, deckY + mastH * 0.97, mastZ);
  const stay = mastTop.clone().sub(bow); const sl = stay.length();
  const jib = new THREE.CylinderGeometry(0.05, 0.11, sl * 0.92, K).toNonIndexed();
  jib.translate(0, sl * 0.46, 0);
  jib.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), stay.clone().normalize()));
  jib.translate(bow.x, bow.y, bow.z); setColor(jib, 0xeeeeea); parts.push(jib);
  const details = mergeGeometries(parts.map((p) => { p.deleteAttribute('uv'); return p; }))!;
  return { L, hull, details, mastTop, bow, stern: new THREE.Vector3(0, sheerAt(0) + 0.6, L * 0.5), beam: B, sail: true };
}

/** Bujanie się na wodzie w shaderze (faza zależna od pozycji instancji). */
export function addBobbing(mat: THREE.Material, uniforms: { uTime: { value: number } }, amp = 0.035) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uniforms.uTime;
    sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
        vec2 ip = instanceMatrix[3].xz;
        float ph = dot(ip, vec2(0.37, 0.61));
        transformed.y += ${amp.toFixed(3)} * sin(uTime * 1.3 + ph);
        float roll = 0.012 * sin(uTime * 0.9 + ph * 1.7);
        transformed.y += transformed.x * roll;
      #endif`);
  };
}

// ---------------- motorówki ----------------

/** Motorówka kabinowa (cruiser); flybridge dla największych. Brak masztu i olinowania. */
export function motorTemplate(L: number, opts: { fly?: boolean; accent?: number } = {}): YachtTemplate {
  const B = L * 0.34, free = 0.6 + L * 0.05, draft = 0.55 + L * 0.02;
  const { hull, deck, sheerAt } = hullGeometry({ L, B, free, draft });
  const parts: THREE.BufferGeometry[] = [];
  setColor(deck, 0xe9e6de); parts.push(deck);
  const cabL = L * 0.42, cabW = B * 0.78, cabH = 0.85 + L * 0.03, cabZ = -L * 0.06, deckY = sheerAt(0.5);
  const cab = new THREE.BoxGeometry(cabW, cabH, cabL).toNonIndexed(); cab.translate(0, deckY + cabH / 2, cabZ); setColor(cab, 0xf6f6f4); parts.push(cab);
  // przednia szyba (pochylona) + pas okien bocznych
  const ws = new THREE.BoxGeometry(cabW * 0.96, cabH * 0.55, 0.08).toNonIndexed(); ws.rotateX(-0.55); ws.translate(0, deckY + cabH * 0.72, cabZ - cabL / 2 - 0.12); setColor(ws, 0x1b2630); parts.push(ws);
  const win = new THREE.BoxGeometry(cabW + 0.02, cabH * 0.3, cabL * 0.75).toNonIndexed(); win.translate(0, deckY + cabH * 0.62, cabZ); setColor(win, 0x1b2630); parts.push(win);
  const stripe = new THREE.BoxGeometry(cabW + 0.03, 0.08, cabL * 0.9).toNonIndexed(); stripe.translate(0, deckY + cabH * 0.25, cabZ); setColor(stripe, opts.accent ?? 0x1f3f66); parts.push(stripe);
  // kokpit rufowy + platforma kąpielowa
  const ck = new THREE.BoxGeometry(B * 0.7, 0.04, L * 0.26).toNonIndexed(); ck.translate(0, sheerAt(0.1) + 0.01, L * 0.3); setColor(ck, 0xb9a58a); parts.push(ck);
  const plat = new THREE.BoxGeometry(B * 0.8, 0.08, 0.6).toNonIndexed(); plat.translate(0, 0.25, L / 2 + 0.25); setColor(plat, 0xb9a58a); parts.push(plat);
  if (opts.fly) {
    const fly = new THREE.BoxGeometry(cabW * 0.85, 0.12, cabL * 0.7).toNonIndexed(); fly.translate(0, deckY + cabH + 0.9, cabZ + cabL * 0.05); setColor(fly, 0xf2f2f0); parts.push(fly);
    const bimini = new THREE.BoxGeometry(cabW * 0.8, 0.05, cabL * 0.5).toNonIndexed(); bimini.translate(0, deckY + cabH + 2.0, cabZ + cabL * 0.1); setColor(bimini, 0x2b3c4c); parts.push(bimini);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const p = new THREE.CylinderGeometry(0.02, 0.02, 1.1, 4).toNonIndexed(); p.translate(sx * cabW * 0.38, deckY + cabH + 1.45, cabZ + cabL * 0.1 + sz * cabL * 0.24); setColor(p, 0xcfd3d6); parts.push(p); }
  }
  // reling dziobowy, maszt sygnałowy
  const pul = new THREE.TorusGeometry(B * 0.25, 0.02, 4, 10, Math.PI).toNonIndexed(); pul.rotateX(-Math.PI / 2); pul.translate(0, sheerAt(0.95) + 0.5, -L * 0.4); setColor(pul, 0xd6d9dc); parts.push(pul);
  const ant = new THREE.CylinderGeometry(0.02, 0.03, 1.0, 4).toNonIndexed(); ant.translate(0, deckY + cabH + (opts.fly ? 2.5 : 0.5), cabZ + cabL * 0.2); setColor(ant, 0xcfd3d6); parts.push(ant);
  const rud = new THREE.BoxGeometry(0.06, draft * 0.6, L * 0.06).toNonIndexed(); rud.translate(0, -draft * 0.3, L * 0.42); setColor(rud, 0x2a2a2a); parts.push(rud);
  const details = mergeGeometries(parts.map((p) => { p.deleteAttribute('uv'); return p; }))!;
  return { L, hull, details, mastTop: new THREE.Vector3(), bow: new THREE.Vector3(0, sheerAt(1), -L / 2), stern: new THREE.Vector3(0, sheerAt(0), L / 2), beam: B, sail: false } as YachtTemplate;
}

/** Otwarta łódź wędkarska / motorówka bez kabiny: ławki, konsola sterowa, silnik za burtą. */
export function skiffTemplate(L: number, console_ = true): YachtTemplate {
  const B = L * 0.38, free = 0.45 + L * 0.03, draft = 0.3;
  const { hull, sheerAt } = hullGeometry({ L, B, free, draft });
  const parts: THREE.BufferGeometry[] = [];
  const floor = new THREE.BoxGeometry(B * 0.72, 0.04, L * 0.82).toNonIndexed(); floor.translate(0, 0.12, L * 0.02); setColor(floor, 0x8c8f88); parts.push(floor);
  for (const z of [-0.18, 0.12, 0.36]) { const th = new THREE.BoxGeometry(B * 0.78, 0.05, 0.28).toNonIndexed(); th.translate(0, sheerAt(0.5) - 0.18, z * L); setColor(th, 0xa2835f); parts.push(th); }
  if (console_) { const c = new THREE.BoxGeometry(0.55, 0.75, 0.5).toNonIndexed(); c.translate(B * 0.12, 0.5, 0.0); setColor(c, 0xf2f2f0); parts.push(c); }
  const eng = new THREE.BoxGeometry(0.38, 0.7, 0.45).toNonIndexed(); eng.translate(0, sheerAt(0) + 0.15, L / 2 + 0.18); setColor(eng, [0x1d1f22, 0xc8c9c6][Math.floor(L * 10) % 2]); parts.push(eng);
  const leg = new THREE.BoxGeometry(0.1, 0.7, 0.14).toNonIndexed(); leg.translate(0, -0.15, L / 2 + 0.22); setColor(leg, 0x1d1f22); parts.push(leg);
  const details = mergeGeometries(parts.map((p) => { p.deleteAttribute('uv'); return p; }))!;
  return { L, hull, details, mastTop: new THREE.Vector3(), bow: new THREE.Vector3(0, sheerAt(1), -L / 2), stern: new THREE.Vector3(0, sheerAt(0), L / 2), beam: B, sail: false } as YachtTemplate;
}
