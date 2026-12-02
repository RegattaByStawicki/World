import * as THREE from 'three';

// Budynki-bohaterowie: szczegółowe modele gmachów nad Odrą (Urząd Wojewódzki, Muzeum Narodowe, Politechnika Morska).
// Kształt z danych (scripts/prep_hero.py): obrys OSM wyprostowany do osi budynku, dach z NMPT 0,5 m (połacie,
// lukarny, kominy), wysokość ścian z dachu, wieże z profilem hełmu z NMPT. Detale proceduralnie: cokół z boniowaniem,
// gzymsy, pilastry, okna z ramami, parapetami i naczółkami, szkło z odbiciem nieba, dachówka w shaderze.

interface Wall { a: [number, number]; b: [number, number]; in: boolean; top: number[]; base: number[]; occ: string }
interface Tower { u0: number; u1: number; v0: number; v1: number; base: number; shaft: number; tip: number; prof: [number, number][] }
interface Style { wall: string; plinth: string; trim: string; roof: string; helmet: string; floors: number; bay: number }
export interface HeroB {
  id: string; name: string; style: Style; cx: number; cz: number; th: number; k: number; u0: number; v0: number; nu: number; nv: number;
  roof: string; rings: [number, number][][]; walls: Wall[]; towers: Tower[]; roofmed: number;
}

type V3 = [number, number, number];

/** Zbieracz geometrii: pozycje, normalne, kolory (+ opcjonalny atrybut fasady). */
export class Geo {
  pos: number[] = []; nor: number[] = []; col: number[] = []; fac: number[] = []; idx: number[] = [];
  constructor(private withFac = false) {}
  vert(p: V3, n: V3, c: THREE.Color, f: [number, number] = [0, 0]) {
    this.pos.push(p[0], p[1], p[2]); this.nor.push(n[0], n[1], n[2]); this.col.push(c.r, c.g, c.b);
    if (this.withFac) this.fac.push(f[0], f[1]);
    return this.pos.length / 3 - 1;
  }
  /** Czworokąt a-b-c-d z normalną n (kolejność wierzchołków poprawiana, by trójkąty patrzyły w stronę n). */
  quad(a: V3, b: V3, c: V3, d: V3, n: V3, col: THREE.Color, fa?: [number, number][]) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    const flip = cx * n[0] + cy * n[1] + cz * n[2] < 0;
    const i0 = this.vert(a, n, col, fa?.[0]), i1 = this.vert(b, n, col, fa?.[1]), i2 = this.vert(c, n, col, fa?.[2]), i3 = this.vert(d, n, col, fa?.[3]);
    if (flip) this.idx.push(i0, i2, i1, i0, i3, i2); else this.idx.push(i0, i1, i2, i0, i2, i3);
  }
  /** Prostopadłościan w układzie ściany: O + T·s + N·d, wysokość y. Bez tylnej ściany (d0 leży w murze). */
  box(O: [number, number], T: [number, number], N: [number, number], s0: number, s1: number, y0: number, y1: number, d0: number, d1: number, c: THREE.Color, back = false) {
    const P = (s: number, y: number, d: number): V3 => [O[0] + T[0] * s + N[0] * d, y, O[1] + T[1] * s + N[1] * d];
    const n3 = (x: number, z: number): V3 => [x, 0, z];
    this.quad(P(s0, y0, d1), P(s1, y0, d1), P(s1, y1, d1), P(s0, y1, d1), n3(N[0], N[1]), c);                 // przód
    this.quad(P(s1, y0, d0), P(s1, y0, d1), P(s1, y1, d1), P(s1, y1, d0), n3(T[0], T[1]), c);                 // koniec
    this.quad(P(s0, y0, d1), P(s0, y0, d0), P(s0, y1, d0), P(s0, y1, d1), n3(-T[0], -T[1]), c);               // początek
    this.quad(P(s0, y1, d1), P(s1, y1, d1), P(s1, y1, d0), P(s0, y1, d0), [0, 1, 0], c);                      // góra
    this.quad(P(s0, y0, d0), P(s1, y0, d0), P(s1, y0, d1), P(s0, y0, d1), [0, -1, 0], c);                     // spód
    if (back) this.quad(P(s1, y0, d0), P(s0, y0, d0), P(s0, y1, d0), P(s1, y1, d0), n3(-N[0], -N[1]), c);
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    if (this.withFac) g.setAttribute('aFac', new THREE.Float32BufferAttribute(this.fac, 2));
    g.setIndex(this.pos.length / 3 > 65000 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    g.computeBoundingSphere();
    return g;
  }
}

function pip(r: [number, number][], u: number, v: number) {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [a, b] = r[i], [cc, d] = r[j];
    if ((b > v) !== (d > v) && u < a + ((v - b) * (cc - a)) / (d - b)) c = !c;
  }
  return c;
}

async function inflate(b64: string): Promise<ArrayBuffer> {
  const bin = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));
  const s = new Blob([bin]).stream().pipeThrough(new DecompressionStream('deflate'));
  return await new Response(s).arrayBuffer();
}

// --- materiały ---
const WALL_V = /* glsl */`
  attribute vec2 aFac;
  varying vec2 vFac; varying vec3 vHW;
`;
const WALL_F = /* glsl */`
  varying vec2 vFac; varying vec3 vHW;
  float hh(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hh(i), hh(i + vec2(1, 0)), f.x), mix(hh(i + vec2(0, 1)), hh(i + vec2(1, 1)), f.x), f.y); }
`;
const WALL_C = /* glsl */`
  {
    float s = vFac.x, y = vHW.y;
    vec3 c = diffuseColor.rgb;
    // tynk/piaskowiec: drobny szum + plamy
    float n = vn(vec2(s, y) * 1.7) * 0.6 + vn(vec2(s, y) * 6.0) * 0.4;
    c *= 0.93 + 0.12 * n;
    float stain = smoothstep(0.55, 0.9, vn(vec2(s * 0.25, y * 0.12)));
    c *= 1.0 - 0.08 * stain;
    if (y < vFac.y) {
      // cokol: boniowanie (bloki 1.2 x 0.55 m, przesuniete co drugi rzad)
      float r = floor(y / 0.55);
      float bx = fract((s + mod(r, 2.0) * 0.6) / 1.2), by = fract(y / 0.55);
      float j = max(1.0 - smoothstep(0.0, 0.035, by), 1.0 - smoothstep(0.0, 0.025, min(bx, 1.0 - bx)));
      c *= 0.88 + 0.12 * hh(vec2(floor((s + mod(r, 2.0) * 0.6) / 1.2), r));
      c *= 1.0 - 0.45 * j;
    } else {
      // delikatne fugi ciosow na calej scianie
      float by = fract((y - vFac.y) / 0.42);
      c *= 1.0 - 0.08 * (1.0 - smoothstep(0.0, 0.03, by));
    }
    // brud przy ziemi
    c *= mix(0.78, 1.0, smoothstep(0.0, 2.5, y - vFac.y + 4.0));
    diffuseColor.rgb = c;
  }
`;
const ROOF_V = /* glsl */`
  attribute vec3 aSN;
  varying vec3 vSN; varying vec3 vRW;
`;
const ROOF_F = /* glsl */`
  varying vec3 vSN; varying vec3 vRW;
  float rh(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
`;
const ROOF_C = /* glsl */`
  {
    vec3 sn = normalize(vSN);
    float sl = sqrt(max(0.0, 1.0 - sn.y * sn.y));
    if (sl > 0.18) {
      vec2 d = normalize(sn.xz);
      float row = vRW.y / (0.3 * sl);
      float ri = floor(row);
      float col = dot(vRW.xz, vec2(-d.y, d.x)) / 0.24 + mod(ri, 2.0) * 0.5;
      float fr = fract(row), fc = fract(col);
      float lip = 1.0 - smoothstep(0.0, 0.18, fr);            // cien pod krawedzia dachowki
      float gap = 1.0 - smoothstep(0.0, 0.07, min(fc, 1.0 - fc));
      float var = rh(vec2(floor(col), ri));
      diffuseColor.rgb *= (0.86 + 0.24 * var) * (1.0 - 0.35 * lip) * (1.0 - 0.25 * gap);
    } else {
      diffuseColor.rgb *= 0.92 + 0.1 * rh(floor(vRW.xz * 2.0));
    }
  }
`;

function makeMaterials(env: THREE.Texture | null) {
  const wall = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 });
  wall.onBeforeCompile = (sh) => {
    sh.vertexShader = WALL_V + sh.vertexShader.replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n vFac = aFac; vHW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = WALL_F + sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n' + WALL_C);
  };
  wall.customProgramCacheKey = () => 'hero-wall';
  const roof = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0, side: THREE.DoubleSide });
  roof.onBeforeCompile = (sh) => {
    sh.vertexShader = ROOF_V + sh.vertexShader.replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n vSN = aSN; vRW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = ROOF_F + sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n' + ROOF_C);
  };
  roof.customProgramCacheKey = () => 'hero-roof';
  const trim = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x24323b, roughness: 0.06, metalness: 0.85, envMap: env, envMapIntensity: 0.9 });
  const metal = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.35, flatShading: true, side: THREE.DoubleSide });
  return { wall, roof, trim, glass, metal };
}

// --- budowa jednego budynku ---
async function buildOne(B: HeroB, M: ReturnType<typeof makeMaterials>) {
  const cs = Math.cos(B.th), sn = Math.sin(B.th);
  const W = (u: number, v: number): [number, number] => [B.cx + u * cs - v * sn, B.cz + u * sn + v * cs];
  const D = (du: number, dv: number): [number, number] => [du * cs - dv * sn, du * sn + dv * cs];
  const S = B.style;
  const cWall = new THREE.Color(S.wall), cPlinth = new THREE.Color(S.plinth), cTrim = new THREE.Color(S.trim), cRoof = new THREE.Color(S.roof), cHelm = new THREE.Color(S.helmet);
  const cFlat = new THREE.Color(0x7d7b76), cFrame = new THREE.Color(0xe9e4d8);
  const inB = (u: number, v: number) => pip(B.rings[0], u, v) && !B.rings.slice(1).some((r) => pip(r, u, v));
  const inTower = (u: number, v: number, m = 0) => B.towers.some((t) => u >= t.u0 - m && u <= t.u1 + m && v >= t.v0 - m && v <= t.v1 + m);
  const walls = new Geo(true), trim = new Geo(), glass = new Geo(), metal = new Geo();

  // ===== ściany + detale =====
  for (const w of B.walls) {
    const du = w.b[0] - w.a[0], dv = w.b[1] - w.a[1], L = Math.hypot(du, dv);
    if (L < 0.3) continue;
    const tu = du / L, tv = dv / L;
    let nu = -tv, nv = tu;                                  // do środka
    const mu = (w.a[0] + w.b[0]) / 2, mv = (w.a[1] + w.b[1]) / 2;
    if (!inB(mu + nu * 0.4, mv + nv * 0.4)) { nu = -nu; nv = -nv; }
    const O = W(w.a[0], w.a[1]), T = D(tu, tv), N = D(-nu, -nv);   // N: na zewnątrz
    const ns = w.top.length;
    const top = w.top.map((x) => x / 100), base = w.base.map((x) => x / 100);
    const sAt = (i: number) => (L * i) / (ns - 1);
    const at = (arr: number[], s: number) => { const f = Math.max(0, Math.min(ns - 1, (s / L) * (ns - 1))), i = Math.min(ns - 2, Math.floor(f)), r = f - i; return arr[i] * (1 - r) + arr[i + 1] * r; };
    // poziomy: odniesienie = najwyższy grunt przy ścianie, okap = 25. percentyl góry
    const sorted = [...top].sort((a, b) => a - b);
    const eave = sorted[Math.floor(sorted.length * 0.25)];
    const datum = Math.max(...base.filter((_, i) => w.occ[i] !== '1').concat([Math.min(...base)]));
    const avail = eave - datum;
    const nf = Math.max(1, Math.min(6, Math.round(avail / 4.4)));
    const gf = nf > 1 ? (avail / nf) * 1.12 : avail;
    const fh = nf > 1 ? (avail - gf) / (nf - 1) : 0;
    const plinthTop = datum + Math.min(gf, 4.6);
    // ściana: pas czworokątów
    for (let i = 0; i < ns - 1; i++) {
      const s0 = sAt(i), s1 = sAt(i + 1);
      const p0 = W(w.a[0] + tu * s0, w.a[1] + tv * s0), p1 = W(w.a[0] + tu * s1, w.a[1] + tv * s1);
      const b0 = base[i] - 2, b1 = base[i + 1] - 2;
      walls.quad([p0[0], b0, p0[1]], [p1[0], b1, p1[1]], [p1[0], top[i + 1], p1[1]], [p0[0], top[i], p0[1]], [N[0], 0, N[1]], w.in ? cWall.clone().multiplyScalar(0.94) : cWall,
        [[s0, plinthTop], [s1, plinthTop], [s1, plinthTop], [s0, plinthTop]]);
    }
    if (avail < 2.5) continue;
    // odcinki, gdzie ściana sięga danej wysokości (i nie jest zasłonięta sąsiadem)
    const runs = (y: number, needOpen = true) => {
      const out: [number, number][] = []; let st = -1;
      for (let i = 0; i < ns; i++) {
        const ok = top[i] >= y - 0.05 && (!needOpen || w.occ[i] !== '1');
        if (ok && st < 0) st = i;
        if ((!ok || i === ns - 1) && st >= 0) { const en = ok ? i : i - 1; if (en > st) out.push([sAt(st), sAt(en)]); st = -1; }
      }
      return out;
    };
    const k = w.in ? 0.6 : 1;
    // cokół: gzyms nad boniowaniem
    for (const [s0, s1] of runs(plinthTop + 0.4)) trim.box(O, T, N, s0, s1, plinthTop - 0.1, plinthTop + 0.28, 0, 0.16 * k, cPlinth);
    // gzymsy międzykondygnacyjne
    for (let f = 1; f < nf - 0; f++) {
      const y = datum + gf + (f - 1) * fh;
      if (f === 1) continue;            // nad parterem jest gzyms cokołu
      for (const [s0, s1] of runs(y + 0.4)) trim.box(O, T, N, s0, s1, y - 0.12, y + 0.1, 0, 0.09 * k, cTrim);
    }
    // gzyms wieńczący (trzy uskoki)
    for (const [s0, s1] of runs(eave - 0.05, false)) {
      const e0 = s0 > 0.01 ? 0 : -0.55 * k, e1 = s1 < L - 0.01 ? 0 : 0.55 * k;     // na narożach wysunięty
      trim.box(O, T, N, s0, s1, eave - 1.05, eave - 0.7, 0, 0.14 * k, cTrim);
      trim.box(O, T, N, s0 + e0 * 0.5, s1 + e1 * 0.5, eave - 0.7, eave - 0.35, 0, 0.32 * k, cTrim);
      trim.box(O, T, N, s0 + e0, s1 + e1, eave - 0.35, eave - 0.08, 0, 0.55 * k, cTrim);
    }
    // pilastry na narożach (tylko zewnętrzne ściany)
    if (!w.in && L > 5) {
      for (const [s0, s1] of [[0, 0.75], [L - 0.75, L]] as [number, number][]) {
        const sm = (s0 + s1) / 2, ii = Math.round((sm / L) * (ns - 1));
        if (w.occ[ii] === '1' || at(top, sm) < eave - 0.5) continue;
        trim.box(O, T, N, s0, s1, at(base, sm) - 1, eave - 1.05, 0, 0.12, cPlinth.clone().lerp(cWall, 0.55));
      }
    }
    // okna: osie co ~bay m, marginesy 1.6 m
    const margin = 1.7, use = L - 2 * margin;
    if (use < 0) continue;
    const nb = Math.max(1, Math.floor(use / S.bay) + 1);
    for (let bI = 0; bI < nb; bI++) {
      const s = nb === 1 ? L / 2 : margin + (use * bI) / (nb - 1);
      const ii = Math.round((s / L) * (ns - 1));
      if (w.occ[ii] === '1') continue;
      const pu = w.a[0] + tu * s + nu * 0.9, pv = w.a[1] + tv * s + nv * 0.9;
      if (inTower(pu, pv, 0.6)) continue;
      const tp = at(top, s), bs = at(base, s);
      for (let f = 0; f < nf; f++) {
        const fy0 = f === 0 ? datum : datum + gf + (f - 1) * fh, fH = f === 0 ? gf : fh;
        const wh = f === 0 ? Math.min(fH * 0.5, 2.4) : Math.min(fH * 0.6, f === 1 ? 2.9 : 2.5);
        const y0 = fy0 + (f === 0 ? Math.max(1.3, fH * 0.38) : fH * 0.22), y1 = y0 + wh;
        if (y1 + 1.0 > tp || y0 < bs + 0.5) continue;
        const ww = Math.min(1.45, S.bay * 0.4) * (w.in ? 0.9 : 1), h0 = s - ww / 2, h1 = s + ww / 2;
        const fr = 0.11;
        // szkło (lekko w murze — wnęka) i ościeże
        glass.quad(P3(O, T, N, h0, y0, 0.02), P3(O, T, N, h1, y0, 0.02), P3(O, T, N, h1, y1, 0.02), P3(O, T, N, h0, y1, 0.02), [N[0], 0, N[1]], cFrame);
        // rama
        trim.box(O, T, N, h0 - fr, h0, y0, y1, 0, 0.1, cFrame);
        trim.box(O, T, N, h1, h1 + fr, y0, y1, 0, 0.1, cFrame);
        trim.box(O, T, N, h0, h1, y1, y1 + fr, 0, 0.1, cFrame);
        trim.box(O, T, N, h0, h1, y0 - fr, y0, 0, 0.1, cFrame);
        // szprosy: pionowy + ślemię
        trim.box(O, T, N, s - 0.035, s + 0.035, y0, y1, 0.01, 0.07, cFrame);
        trim.box(O, T, N, h0, h1, y0 + wh * 0.68, y0 + wh * 0.68 + 0.07, 0.01, 0.07, cFrame);
        // obramienie kamienne, parapet, naczółek
        trim.box(O, T, N, h0 - 0.32, h0 - fr, y0 - 0.05, y1 + 0.1, 0, 0.07 * k, cTrim);
        trim.box(O, T, N, h1 + fr, h1 + 0.32, y0 - 0.05, y1 + 0.1, 0, 0.07 * k, cTrim);
        trim.box(O, T, N, h0 - 0.45, h1 + 0.45, y0 - 0.26, y0 - 0.1, 0, 0.24 * k, cTrim);
        if (f === 1 && !w.in) {
          // piano nobile: naczółek z gzymsem i „trójkątem”
          trim.box(O, T, N, h0 - 0.5, h1 + 0.5, y1 + 0.12, y1 + 0.42, 0, 0.22, cTrim);
          trim.box(O, T, N, h0 - 0.2, h1 + 0.2, y1 + 0.42, y1 + 0.62, 0, 0.16, cTrim);
          trim.box(O, T, N, h0 + 0.25, h1 - 0.25, y1 + 0.62, y1 + 0.8, 0, 0.12, cTrim);
        } else {
          trim.box(O, T, N, h0 - 0.4, h1 + 0.4, y1 + 0.12, y1 + 0.34, 0, 0.14 * k, cTrim);
        }
        if (f === 0 && !w.in) trim.box(O, T, N, s - 0.22, s + 0.22, y1 + 0.02, y1 + 0.5, 0, 0.12, cTrim);    // zwornik
      }
    }
  }

  // ===== dach (siatka z NMPT) =====
  const raw = new Int16Array(await inflate(B.roof));
  const nu = B.nu, nvv = B.nv, K = B.k;
  const H = new Float32Array(nu * nvv);
  for (let i = 0; i < raw.length; i++) H[i] = raw[i] === -32768 ? NaN : raw[i] / 100;
  // wygładzone wysokości do normalnych (szum NMPT) i do wzoru dachówek
  const Hs = new Float32Array(nu * nvv);
  for (let r = 0; r < nvv; r++) for (let c = 0; c < nu; c++) {
    let s = 0, n = 0;
    for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) {
      const rr = r + dr, cc = c + dc; if (rr < 0 || cc < 0 || rr >= nvv || cc >= nu) continue;
      const v = H[rr * nu + cc]; if (v === v) { s += v; n++; }
    }
    Hs[r * nu + c] = n ? s / n : NaN;
  }
  const vid = new Int32Array(nu * nvv).fill(-1);
  const rp: number[] = [], rn: number[] = [], rc: number[] = [], rs: number[] = [], ri: number[] = [];
  const col = new THREE.Color();
  for (let r = 0; r < nvv; r++) for (let c = 0; c < nu; c++) {
    const h = H[r * nu + c]; if (h !== h) continue;
    const u = B.u0 + (c + 0.5) * K, v = B.v0 + (r + 0.5) * K, [x, z] = W(u, v);
    const g = (rr: number, cc: number) => { const q = Hs[Math.max(0, Math.min(nvv - 1, rr)) * nu + Math.max(0, Math.min(nu - 1, cc))]; return q === q ? q : Hs[r * nu + c]; };
    const gu = (g(r, c + 1) - g(r, c - 1)) / (2 * K), gv = (g(r + 1, c) - g(r - 1, c)) / (2 * K);
    // normalna w układzie świata
    const [gx, gz] = [gu * cs - gv * sn, gu * sn + gv * cs];
    const il = 1 / Math.hypot(gx, 1, gz);
    vid[r * nu + c] = rp.length / 3;
    rp.push(x, h, z); rn.push(-gx * il, il, -gz * il); rs.push(-gx * il, il, -gz * il);
    const flat = il > 0.985;
    col.copy(flat ? cFlat : cRoof);
    const nz = Math.sin(x * 0.37 + z * 0.21) * 0.5 + Math.sin(x * 0.11 - z * 0.29) * 0.5;
    col.multiplyScalar(0.92 + 0.08 * nz);
    rc.push(col.r, col.g, col.b);
  }
  for (let r = 0; r < nvv - 1; r++) for (let c = 0; c < nu - 1; c++) {
    const a = vid[r * nu + c], b = vid[r * nu + c + 1], d = vid[(r + 1) * nu + c], e = vid[(r + 1) * nu + c + 1];
    if (a < 0 || b < 0 || d < 0 || e < 0) continue;
    const ha = rp[a * 3 + 1], hb = rp[b * 3 + 1], hd = rp[d * 3 + 1], he = rp[e * 3 + 1];
    // trójkąty skierowane w górę (układ obrócony może odwracać kolejność)
    const tri = (p: number, q: number, s: number) => {
      const ux = rp[q * 3] - rp[p * 3], uy = rp[q * 3 + 1] - rp[p * 3 + 1], uz = rp[q * 3 + 2] - rp[p * 3 + 2];
      const vx = rp[s * 3] - rp[p * 3], vy = rp[s * 3 + 1] - rp[p * 3 + 1], vz = rp[s * 3 + 2] - rp[p * 3 + 2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const nl = Math.hypot(nx, ny, nz) || 1;
      if (Math.abs(ny) / nl < 0.2) {
        // prawie pionowy uskok między poziomami dachu → ściana (tynk), nie dachówka
        if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
        const hl = Math.hypot(nx, nz) || 1, n3: V3 = [nx / hl, 0, nz / hl];
        const P = (i: number): V3 => [rp[i * 3], rp[i * 3 + 1], rp[i * 3 + 2]];
        const fa = (i: number): [number, number] => [(rp[i * 3] * n3[2] - rp[i * 3 + 2] * n3[0]), -999];
        const i0 = walls.vert(P(p), n3, cWall, fa(p)), i1 = walls.vert(P(q), n3, cWall, fa(q)), i2 = walls.vert(P(s), n3, cWall, fa(s));
        // przód w stronę normalnej
        const cx2 = (P(q)[1] - P(p)[1]) * (P(s)[2] - P(p)[2]) - (P(q)[2] - P(p)[2]) * (P(s)[1] - P(p)[1]);
        const cz2 = (P(q)[0] - P(p)[0]) * (P(s)[1] - P(p)[1]) - (P(q)[1] - P(p)[1]) * (P(s)[0] - P(p)[0]);
        if (cx2 * n3[0] + cz2 * n3[2] >= 0) walls.idx.push(i0, i1, i2); else walls.idx.push(i0, i2, i1);
        return;
      }
      if (ny > 0) ri.push(p, q, s); else ri.push(p, s, q);
    };
    if (Math.abs(ha - he) < Math.abs(hb - hd)) { tri(a, d, e); tri(a, e, b); } else { tri(a, d, b); tri(b, d, e); }
  }
  const rg = new THREE.BufferGeometry();
  rg.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3));
  rg.setAttribute('normal', new THREE.Float32BufferAttribute(rn, 3));
  rg.setAttribute('color', new THREE.Float32BufferAttribute(rc, 3));
  rg.setAttribute('aSN', new THREE.Float32BufferAttribute(rs, 3));
  rg.setIndex(new THREE.Uint32BufferAttribute(ri, 1));
  rg.computeBoundingSphere();

  // ===== wieże =====
  for (const t of B.towers) {
    const e = 0.3;
    const u0 = t.u0 - e, u1 = t.u1 + e, v0 = t.v0 - e, v1 = t.v1 + e;
    const cu = (u0 + u1) / 2, cv = (v0 + v1) / 2, hu = (u1 - u0) / 2, hv = (v1 - v0) / 2;
    const sides: [number, number, number, number][] = [[u0, v0, u1, v0], [u1, v0, u1, v1], [u1, v1, u0, v1], [u0, v1, u0, v0]];
    const base = t.base - 2, sh = t.shaft;
    for (const [au, av, bu, bv] of sides) {
      const L = Math.hypot(bu - au, bv - av), tu = (bu - au) / L, tv = (bv - av) / L;
      // na zewnątrz: od środka wieży
      let nu2 = tv, nv2 = -tu;
      if (((au + bu) / 2 - cu) * nu2 + ((av + bv) / 2 - cv) * nv2 < 0) { nu2 = -nu2; nv2 = -nv2; }
      const O = W(au, av), T = D(tu, tv), N = D(nu2, nv2);
      const pl = t.base + 4.6;
      walls.quad(P3(O, T, N, 0, base, 0), P3(O, T, N, L, base, 0), P3(O, T, N, L, sh, 0), P3(O, T, N, 0, sh, 0), [N[0], 0, N[1]], cWall,
        [[0, pl], [L, pl], [L, pl], [0, pl]]);
      // naroża (lizeny), gzymsy co ~7 m, gzyms wieńczący z galerią
      trim.box(O, T, N, -0.15, 0.85, base, sh - 1.2, 0, 0.18, cPlinth.clone().lerp(cWall, 0.5));
      trim.box(O, T, N, L - 0.85, L + 0.15, base, sh - 1.2, 0, 0.18, cPlinth.clone().lerp(cWall, 0.5));
      for (let y = t.base + 7; y < sh - 4; y += 7.5) trim.box(O, T, N, -0.2, L + 0.2, y - 0.15, y + 0.15, 0, 0.2, cTrim);
      trim.box(O, T, N, -0.5, L + 0.5, sh - 1.2, sh - 0.6, 0, 0.35, cTrim);
      trim.box(O, T, N, -0.8, L + 0.8, sh - 0.6, sh - 0.25, 0, 0.7, cTrim);
      // balustrada galerii
      for (let s = -0.6; s <= L + 0.6; s += 0.45) trim.box(O, T, N, s - 0.07, s + 0.07, sh - 0.25, sh + 0.75, 0.5, 0.64, cTrim);
      trim.box(O, T, N, -0.8, L + 0.8, sh + 0.75, sh + 0.92, 0.42, 0.72, cTrim);
      // okna wieży: dwa w osi na kondygnację, ponad dachem budynku
      for (let y = B.roofmed + 2.5; y + 3.2 < sh - 2; y += 7.5) {
        for (const s of L > 9 ? [L * 0.33, L * 0.67] : [L / 2]) {
          const h0 = s - 0.55, h1 = s + 0.55, y0 = y, y1 = y + 3.0;
          glass.quad(P3(O, T, N, h0, y0, 0.02), P3(O, T, N, h1, y0, 0.02), P3(O, T, N, h1, y1, 0.02), P3(O, T, N, h0, y1, 0.02), [N[0], 0, N[1]], cFrame);
          trim.box(O, T, N, h0 - 0.12, h0, y0, y1, 0, 0.1, cFrame); trim.box(O, T, N, h1, h1 + 0.12, y0, y1, 0, 0.1, cFrame);
          trim.box(O, T, N, h0 - 0.35, h1 + 0.35, y0 - 0.25, y0 - 0.08, 0, 0.22, cTrim);
          trim.box(O, T, N, h0 - 0.3, h1 + 0.3, y1, y1 + 0.35, 0, 0.16, cTrim);
          trim.box(O, T, N, s - 0.035, s + 0.035, y0, y1, 0.01, 0.07, cFrame);
        }
      }
    }
    // hełm: dzwon o przekroju wieży wg profilu NMPT, ośmioboczna latarnia z oknami, smukła iglica, kula i chorągiewka
    const prof = t.prof.map(([y, s]) => [y, Math.min(1, s)] as [number, number]);
    for (let i = 1; i < prof.length; i++) prof[i][1] = Math.min(prof[i][1], prof[i - 1][1]);
    const H = t.tip - sh;
    const bell: [number, number][] = [[sh + 0.3, 0.98], [sh + 0.9, 0.98]];
    for (const [y, s] of prof) if (y > sh + 1.2 && s >= 0.5 && y < sh + H * 0.45) bell.push([y, Math.max(0.5, s * 0.98)]);
    if (bell.length < 4) bell.push([sh + H * 0.12, 0.85], [sh + H * 0.22, 0.62]);
    const yb = bell[bell.length - 1][0];
    const bellTop: [number, number] = [yb + 0.6, 0.42];
    bell.push(bellTop);
    const [tx, tz] = W(cu, cv), rot = -B.th;
    const lathe = (pts: [number, number][], seg: number, sx: number, sz: number, phi: number, color: THREE.Color) => {
      const g = new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg, phi);
      g.scale(sx, 1, sz); g.rotateY(rot); g.translate(tx, 0, tz);
      addGeom(metal, g, color);
    };
    // dzwon: przekrój prostokątny (4 boki), promień = połowa przekątnej
    lathe(bell.map(([y, s]) => [s * Math.SQRT2, y] as [number, number]), 4, hu, hv, Math.PI / 4, cHelm);
    const rl = 0.42 * Math.min(hu, hv);
    const yl0 = bellTop[0], yl1 = yl0 + Math.max(2.6, H * 0.12);
    // latarnia: słupki + okna (ciemne) + gzyms
    lathe([[rl, yl0], [rl, yl1]], 8, 1, 1, Math.PI / 8, cTrim);
    {
      const g = new THREE.CylinderGeometry(rl * 1.01, rl * 1.01, (yl1 - yl0) * 0.62, 8, 1, true, Math.PI / 8).translate(0, (yl0 + yl1) / 2, 0);
      g.rotateY(rot); g.translate(tx, 0, tz); addGeom(metal, g, new THREE.Color(0x1b2228));
    }
    lathe([[rl * 1.25, yl1], [rl * 1.25, yl1 + 0.35], [rl * 0.95, yl1 + 0.6]], 8, 1, 1, Math.PI / 8, cTrim);
    // iglica: wklęsły profil do szczytu
    const ys0 = yl1 + 0.6, ys1 = Math.max(ys0 + 2, t.tip - 1.4);
    const sp: [number, number][] = [];
    for (let i = 0; i <= 10; i++) { const q = i / 10; sp.push([Math.max(0.04, rl * 0.95 * Math.pow(1 - q, 1.7)), ys0 + (ys1 - ys0) * q]); }
    lathe(sp, 8, 1, 1, Math.PI / 8, cHelm);
    // kula, maszt, chorągiewka
    const gold = new THREE.Color(0xb39550);
    addGeom(metal, new THREE.SphereGeometry(0.32, 10, 8).translate(tx, ys1 + 0.25, tz), gold);
    addGeom(metal, new THREE.CylinderGeometry(0.04, 0.05, Math.max(0.6, t.tip - ys1), 6).translate(tx, ys1 + Math.max(0.6, t.tip - ys1) / 2, tz), gold);
    addGeom(metal, new THREE.BoxGeometry(0.9, 0.45, 0.03).translate(0.45, 0, 0).rotateY(rot + 0.6).translate(tx, t.tip - 0.4, tz), gold);
  }

  const g = new THREE.Group(); g.name = 'hero:' + B.id;
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, shadow = true) => {
    if (!geo.getAttribute('position')?.count) return;
    const mesh = new THREE.Mesh(geo, m); mesh.castShadow = shadow; mesh.receiveShadow = true; g.add(mesh);
  };
  add(walls.build(), M.wall); add(trim.build(), M.trim); add(glass.build(), M.glass, false); add(rg, M.roof); add(metal.build(), M.metal);
  return g;
}

export function addGeom(G: Geo, g: THREE.BufferGeometry, color: THREE.Color) {
  const ng = g.index ? g : g;
  if (!ng.getAttribute('normal')) ng.computeVertexNormals();
  const p = ng.getAttribute('position'), n = ng.getAttribute('normal'), ix = ng.getIndex();
  const off = G.pos.length / 3;
  for (let i = 0; i < p.count; i++) G.vert([p.getX(i), p.getY(i), p.getZ(i)], [n.getX(i), n.getY(i), n.getZ(i)], color);
  if (ix) for (let i = 0; i < ix.count; i++) G.idx.push(off + ix.getX(i));
  else for (let i = 0; i < p.count; i++) G.idx.push(off + i);
}

function P3(O: [number, number], T: [number, number], N: [number, number], s: number, y: number, d: number): V3 {
  return [O[0] + T[0] * s + N[0] * d, y, O[1] + T[1] * s + N[1] * d];
}

export interface Heroes { group: THREE.Group; inside: (x: number, z: number) => number | null }

/** Wczytuje i buduje wszystkie budynki-bohaterów. `inside(x, z)` zwraca wysokość dachu nad obrysem (dla postaci) albo null. */
export async function buildHeroes(data: { buildings: HeroB[] }, env: THREE.Texture | null): Promise<Heroes> {
  const M = makeMaterials(env);
  const group = new THREE.Group(); group.name = 'bohaterowie';
  for (const B of data.buildings) {
    try { group.add(await buildOne(B, M)); } catch (e) { console.warn('bohater', B.id, e); }
  }
  const tests = data.buildings.map((B) => {
    const cs = Math.cos(B.th), sn = Math.sin(B.th);
    const r0 = B.rings[0];
    let mu0 = Infinity, mu1 = -Infinity, mv0 = Infinity, mv1 = -Infinity;
    for (const [u, v] of r0) { mu0 = Math.min(mu0, u); mu1 = Math.max(mu1, u); mv0 = Math.min(mv0, v); mv1 = Math.max(mv1, v); }
    return (x: number, z: number) => {
      const u = (x - B.cx) * cs + (z - B.cz) * sn, v = -(x - B.cx) * sn + (z - B.cz) * cs;
      if (u < mu0 || u > mu1 || v < mv0 || v > mv1) return null;
      return pip(r0, u, v) && !B.rings.slice(1).some((r) => pip(r, u, v)) ? B.roofmed : null;
    };
  });
  return { group, inside: (x, z) => { for (const t of tests) { const h = t(x, z); if (h != null) return h; } return null; } };
}
