import * as THREE from 'three';
import { Geo } from '../scenes/hero';
import { CROWD_SPOTS } from '../objects/humans';
import { freeAfterUpload } from '../core/free';
import { QUALITY } from '../core/geo';
import { Trees, setTreeSpec } from './forest';
import { toField } from '../render/field';
import { splitCells } from '../render/cells';
import { MAP_OPT } from './terrain3d';

// „Kwadraty” zrobione od zera w stylu gry (scripts/prep_block.py → public/data/blocks/<nazwa>/):
// czysty grunt z NMT z materiałami proceduralnymi zabarwionymi ortofoto, budynki jako modele z parametrycznymi
// dachami (płaskie, dwuspadowe, czterospadowe, łukowe, wielospadowe po obrysie), okna, balkony, bramy,
// drzewa z liści na kartach (alfa), drogi z oznakowaniem i latarniami, nabrzeża z murem i polerami.

export interface BlockMeta {
  name: string; squares: string[]; bounds: [number, number, number, number]; groundStep: number; gn: number; matStep: number;
  buildings: Bld[]; roads: { k: string; w: number; n: string; lanes: number; pts: [number, number][] }[];
  quays: [number, number, number][][]; trees: string; ntrees: number; photo?: { chunk: number; n: number };
  cars?: number[][]; boats?: number[][];
}
interface Bld {
  c: [number, number]; th: number; ring: [number, number][]; g: number; eave: number;
  roof: { type: 'flat' | 'gable' | 'hip' | 'arch' | 'hipcx'; ridge?: 'u' | 'v'; h?: number };
  roofC: string; wall: string; kind: 'res' | 'ind' | 'small'; fl: number; type: string; atl?: number[]; gates?: number;
}
type V3 = [number, number, number];

async function inflateBuf(buf: ArrayBuffer) {
  const s = new Blob([buf]).stream().pipeThrough(new DecompressionStream('deflate'));
  return await new Response(s).arrayBuffer();
}
async function inflate64(b64: string) { return inflateBuf(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)).buffer); }

// ===================== grunt =====================
const NOISE = /* glsl */`
  float bh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float bn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(bh(i), bh(i + vec2(1, 0)), f.x), mix(bh(i + vec2(0, 1)), bh(i + vec2(1, 1)), f.x), f.y); }
  float fbm(vec2 p){ return 0.5 * bn(p) + 0.25 * bn(p * 2.03) + 0.125 * bn(p * 4.01) + 0.125 * bn(p * 8.3); }
`;
// kolory bazowe materiałów (liniowe) — do nich odnosi się zabarwienie z ortofoto
const GROUND_F = /* glsl */`
  uniform sampler2D tMat; uniform sampler2D tTint; uniform vec4 uB; uniform float uMatN; uniform sampler2D tPhoto; uniform vec3 uC;
  varying vec3 vGW;
  ${NOISE}
  vec3 baseOf(float id){
    if (id < 0.5) return vec3(0.2, 0.33, 0.08);
    if (id < 1.5) return vec3(0.27, 0.32, 0.12);
    if (id < 2.5) return vec3(0.055, 0.056, 0.06);
    if (id < 3.5) return vec3(0.26, 0.24, 0.22);
    if (id < 4.5) return vec3(0.52, 0.44, 0.3);
    if (id < 5.5) return vec3(0.25, 0.19, 0.12);
    if (id < 6.5) return vec3(0.1, 0.09, 0.05);
    if (id < 7.5) return vec3(0.14, 0.13, 0.08);
    if (id < 8.5) return vec3(0.33, 0.32, 0.3);
    return vec3(0.12, 0.17, 0.07);
  }
  vec3 matCol(float id, vec2 p){
    vec3 b = baseOf(id);
    float n1 = fbm(p * 0.35), n2 = bn(p * 6.0), n3 = bh(floor(p * 18.0));
    if (id < 0.5) {            // trawa: kepki i zdzbla
      return b * (0.72 + 0.5 * n1) * (0.85 + 0.3 * n2) * (0.9 + 0.2 * n3);
    } else if (id < 1.5) {     // laka: wyzsza, suche plamy
      vec3 dry = vec3(0.36, 0.33, 0.17);
      return mix(b, dry, smoothstep(0.45, 0.8, n1)) * (0.8 + 0.35 * n2);
    } else if (id < 2.5) {     // asfalt: kruszywo, laty
      float ptch = smoothstep(0.6, 0.62, fbm(p * 0.08));
      return b * (0.85 + 0.3 * n3) * (1.0 - 0.18 * ptch) * (0.92 + 0.16 * n1);
    } else if (id < 3.5) {     // kostka 0.2 x 0.1 m w jodelke uproszczona (rzedy przesuniete)
      vec2 q = p / vec2(0.2, 0.1); float r = floor(q.y); q.x += mod(r, 2.0) * 0.5;
      vec2 f = fract(q); float j = 1.0 - smoothstep(0.0, 0.06, min(min(f.x, 1.0 - f.x) * 2.0, min(f.y, 1.0 - f.y)));
      return b * (0.88 + 0.22 * bh(floor(q))) * (1.0 - 0.45 * j) * (0.9 + 0.2 * n1);
    } else if (id < 4.5) {     // piasek: zmarszczki
      return b * (0.9 + 0.12 * sin(p.x * 2.1 + n1 * 6.0) * n2 + 0.1 * n1);
    } else if (id < 5.5) {     // ziemia / szuter
      return b * (0.75 + 0.45 * n1) * (0.85 + 0.3 * n3);
    } else if (id < 6.5) {     // sciolka
      return mix(b, vec3(0.2, 0.13, 0.06), n2 * 0.6) * (0.7 + 0.6 * n1);
    } else if (id < 7.5) {     // dno
      return b * (0.8 + 0.4 * n1);
    } else if (id < 8.5) {     // beton: plyty 3 x 3 m
      vec2 f = fract(p / 3.0); float j = 1.0 - smoothstep(0.0, 0.01, min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y)));
      return b * (0.85 + 0.25 * n1) * (0.95 + 0.1 * n3) * (1.0 - 0.4 * j);
    }
    return mix(b, vec3(0.08, 0.1, 0.06), n2 * 0.5) * (0.8 + 0.4 * n1);
  }
  float matAt(vec2 t){ return floor(texture2D(tMat, (t + 0.5) / uMatN).r * 255.0 + 0.5); }
`;
// strefa „GTA” (docs/centrum-gta.md): materiały kafelkowe zamiast zdjęcia
const GTA_F = /* glsl */`
  uniform sampler2D tG; uniform highp sampler2DArray tL; uniform vec4 uZ; uniform float uGs; uniform vec2 uGn;
  float gcls(vec2 i){ i = clamp(i, vec2(0.0), uGn - 1.0); return floor(texture2D(tG, (i + 0.5) / uGn).r * 255.0 + 0.5); }
  vec3 glayer(float k, vec2 p){
    float L = min(k, 5.0);
    float t = L < 0.5 ? 6.0 : (abs(L - 2.0) < 0.5 ? 2.0 : 4.0);
    vec3 a = texture(tL, vec3(p / t, L)).rgb;
    vec3 b = texture(tL, vec3(mat2(0.8, -0.6, 0.6, 0.8) * p / (t * 2.73), L)).rgb;
    return mix(a, b, 0.35 + 0.3 * smoothstep(0.3, 0.7, bn(p * 0.06)));
  }
`;
const GTA_C = /* glsl */`
  {
    vec2 zp = vGW.xz;
    float w = clamp(min(min(zp.x - uZ.x, uZ.z - zp.x), min(zp.y - uZ.y, uZ.w - zp.y)) / 10.0, 0.0, 1.0);
    if (w > 0.0) {
      vec2 t = (zp - uZ.xy) / uGs - 0.5;
      t += (vec2(bn(zp * 1.1), bn(zp * 1.1 + 5.3)) - 0.5) * 1.4;
      vec2 i = floor(t), f = fract(t);
      float a = gcls(i), b = gcls(i + vec2(1, 0)), c = gcls(i + vec2(0, 1)), d = gcls(i + vec2(1, 1));
      vec3 ca = a > 200.0 ? gPh : glayer(a, zp), cb = b > 200.0 ? gPh : glayer(b, zp);
      vec3 cc = c > 200.0 ? gPh : glayer(c, zp), cd = d > 200.0 ? gPh : glayer(d, zp);
      vec3 g = mix(mix(ca, cb, f.x), mix(cc, cd, f.x), f.y);
      g *= 0.9 + 0.2 * bn(zp * 0.025);
      gPh = mix(gPh, g, w);
      diffuseColor.rgb = gPh * 0.8;
    }
  }
`;
const PHOTO_C = /* glsl */`
  vec3 gPh = vec3(0.0);
  {
    vec2 p = vGW.xz;
    vec2 t = (p - uB.xy) / uB.z * uMatN - 0.5;
    vec2 i = floor(t + 0.5);
    float id = matAt(i);
    vec3 det = matCol(id, p) / max(baseOf(id), vec3(0.01));
    float dl = dot(det, vec3(0.333));
    vec3 ph = texture2D(tPhoto, (p - uC.xy) / uC.z).rgb;
    // zdjecie 1:1 + drobny detal materialu (z bliska), slabnacy z odlegloscia
    float fade = 1.0 - smoothstep(30.0, 140.0, length(vGW - cameraPosition));
    gPh = ph * mix(1.0, clamp(dl, 0.6, 1.45), 0.55 * fade);
    diffuseColor.rgb = gPh * 0.8;
  }
`;
const GROUND_C = /* glsl */`
  {
    vec2 p = vGW.xz;
    vec2 t = (p - uB.xy) / uB.z * uMatN - 0.5;
    t += (vec2(bn(p * 1.3), bn(p * 1.3 + 7.1)) - 0.5) * 0.9;    // poszarpane granice materialow
    vec2 i = floor(t), f = fract(t);
    float a = matAt(i), b = matAt(i + vec2(1, 0)), c = matAt(i + vec2(0, 1)), d = matAt(i + vec2(1, 1));
    vec3 col = mix(mix(matCol(a, p), matCol(b, p), f.x), mix(matCol(c, p), matCol(d, p), f.x), f.y);
    vec3 base = mix(mix(baseOf(a), baseOf(b), f.x), mix(baseOf(c), baseOf(d), f.x), f.y);
    vec3 tint = texture2D(tTint, (p - uB.xy) / uB.z).rgb;
    vec3 ratio = clamp(tint / max(base * 1.25, vec3(0.02)), vec3(0.55), vec3(1.7));
    col *= mix(vec3(1.0), ratio, 0.5);
    diffuseColor.rgb = col;
  }
`;

// ===================== budynki =====================
const BWALL_V = /* glsl */`
  attribute vec3 aF;
  varying vec3 vF; varying vec3 vBW;
`;
const BWALL_F = /* glsl */`
  varying vec3 vF; varying vec3 vBW;
  ${NOISE}
`;
const BWALL_C = /* glsl */`
  {
    float s = vF.x, k = vF.y, y = vBW.y - vF.z;
    vec3 c = diffuseColor.rgb;
    if (k < 0.5) {            // tynk
      c *= 0.92 + 0.12 * fbm(vec2(s, y) * 1.5);
      c *= 1.0 - 0.1 * smoothstep(0.6, 0.9, bn(vec2(s * 0.3, y * 0.15)));
    } else if (k < 1.5) {     // blacha trapezowa: pionowe przetloczenia co 0.25 m
      float r = fract(s / 0.25);
      c *= 0.86 + 0.14 * smoothstep(0.1, 0.25, r) * (1.0 - smoothstep(0.6, 0.75, r));
      c *= 0.95 + 0.08 * bn(vec2(s * 0.5, y * 2.0));
    } else {                  // cegla 0.25 x 0.065
      vec2 q = vec2(s, y) / vec2(0.25, 0.075); q.x += mod(floor(q.y), 2.0) * 0.5;
      vec2 f = fract(q); float j = 1.0 - smoothstep(0.0, 0.08, min(min(f.x, 1.0 - f.x) * 3.0, min(f.y, 1.0 - f.y)));
      c *= (0.82 + 0.3 * bh(floor(q))) * (1.0 - 0.3 * j);
    }
    c *= 1.0 - 0.09 * smoothstep(0.5, 0.85, bn(vec2(s * 2.3, y * 0.07)));   // zacieki deszczu
    c *= mix(0.72, 1.0, smoothstep(0.0, 1.1, y)) * mix(0.96, 1.0, smoothstep(0.0, 0.35, bn(vec2(s * 0.8, 3.0))));   // brud i rozbryzgi przy ziemi
    diffuseColor.rgb = c;
  }
`;
const BROOF_V = /* glsl */`
  attribute float aRk; attribute vec2 aRuv;
  varying float vRk; varying vec3 vRW; varying vec3 vRN; varying vec2 vRuv;
`;
const BROOF_F = /* glsl */`
  uniform sampler2D tRoof;
  varying float vRk; varying vec3 vRW; varying vec3 vRN; varying vec2 vRuv;
  ${NOISE}
`;
const BROOF_C = /* glsl */`
  {
    vec3 n = normalize(vRN); float sl = sqrt(max(0.0, 1.0 - n.y * n.y));
    vec3 c = diffuseColor.rgb;
    float photo = step(0.0, vRuv.x);
    if (photo > 0.5) c = texture2D(tRoof, vRuv).rgb;
    if (vRk < 0.5) {          // dachowka / blachodachowka
      vec2 d = normalize(n.xz + vec2(1e-4));
      float row = vRW.y / (0.33 * max(sl, 0.2)), col = dot(vRW.xz, vec2(-d.y, d.x)) / 0.3 + mod(floor(row), 2.0) * 0.5;
      float lip = 1.0 - smoothstep(0.0, 0.2, fract(row));
      c *= mix((0.88 + 0.2 * bh(vec2(floor(col), floor(row)))) * (1.0 - 0.3 * lip), 1.0 - 0.18 * lip, photo);
    } else if (vRk < 1.5) {   // blacha na rabek: pasy wzdluz spadku
      vec2 d = normalize(n.xz + vec2(1e-4));
      float a = fract(dot(vRW.xz, vec2(-d.y, d.x)) / 0.5);
      c *= mix(0.9 + 0.12 * smoothstep(0.0, 0.08, a) * (1.0 - smoothstep(0.08, 0.16, a)), 0.96 + 0.06 * smoothstep(0.0, 0.08, a), photo);
    } else {                  // papa / zwir na plaskim
      c *= mix(0.82 + 0.3 * fbm(vRW.xz * 0.6) * (0.9 + 0.2 * bh(floor(vRW.xz * 6.0))), 0.95 + 0.1 * bh(floor(vRW.xz * 10.0)), photo);
    }
    diffuseColor.rgb = c;
  }
`;

function pip(r: [number, number][], u: number, v: number) {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [a, b] = r[i], [cc, d] = r[j];
    if ((b > v) !== (d > v) && u < a + ((v - b) * (cc - a)) / (d - b)) c = !c;
  }
  return c;
}
function edgeDist(r: [number, number][], u: number, v: number) {
  let m = Infinity;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [ax, az] = r[j], [bx, bz] = r[i], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((u - ax) * dx + (v - az) * dz) / L2));
    m = Math.min(m, Math.hypot(u - ax - dx * t, v - az - dz * t));
  }
  return m;
}
const col = (h: string) => new THREE.Color(h);
const hash = (a: number, b: number) => { const s = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return s - Math.floor(s); };

class BGeo extends Geo {
  rk: number[] = []; ruv: number[] = [];
  uvFn: ((x: number, z: number) => [number, number]) | null = null;
  roofTri(a: V3, b: V3, c: V3, k: number, colr: THREE.Color) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    let order = [a, b, c];
    if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; order = [a, c, b]; }
    for (const p of order) { this.vert(p, [nx, ny, nz], colr); this.rk.push(k); this.ruv.push(...(this.uvFn ? this.uvFn(p[0], p[2]) : [-1, -1])); this.idx.push(this.pos.length / 3 - 1); }
  }
  roofQuad(a: V3, b: V3, c: V3, d: V3, k: number, colr: THREE.Color) { this.roofTri(a, b, c, k, colr); this.roofTri(a, c, d, k, colr); }
  buildRoof() { const g = this.build(); g.setAttribute('aRk', new THREE.Float32BufferAttribute(this.rk, 1)); g.setAttribute('aRuv', new THREE.Float32BufferAttribute(this.ruv, 2)); return g; }
}
class WGeo extends Geo {
  f: number[] = [];
  wallQuad(a: V3, b: V3, c: V3, d: V3, n: V3, colr: THREE.Color, s0: number, s1: number, kind: number, base: number) {
    const st = this.pos.length / 3;
    this.quad(a, b, c, d, n, colr);
    this.f.push(s0, kind, base, s1, kind, base, s1, kind, base, s0, kind, base);
    void st;
  }
  wallTri(a: V3, b: V3, c: V3, n: V3, colr: THREE.Color, sa: number, sb: number, sc: number, kind: number, base: number) {
    const i0 = this.vert(a, n, colr), i1 = this.vert(b, n, colr), i2 = this.vert(c, n, colr);
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const cx = uy * vz - uz * vy, cz = ux * vy - uy * vx;
    if (cx * n[0] + cz * n[2] < 0) this.idx.push(i0, i2, i1); else this.idx.push(i0, i1, i2);
    this.f.push(sa, kind, base, sb, kind, base, sc, kind, base);
  }
  buildWall() { const g = this.build(); g.setAttribute('aF', new THREE.Float32BufferAttribute(this.f, 3)); return g; }
}

// znane budynki (kolory ścian i charakter wg opisu z przelotu i dawnych ręcznych modeli): punkt wewnątrz obrysu
const KNOWN: { at: [number, number]; wall: string; kind: Bld['kind']; fl?: number; name: string; roof?: Bld['roof']; roofC?: string; gates?: number }[] = [
  { at: [31.8, 37.2], wall: '#e4dfc8', kind: 'ind', fl: 2, name: 'Hala KS TSUNAMI', roof: { type: 'gable', ridge: 'v', h: 4.2 }, roofC: '#5aa39a', gates: 2 },
  { at: [53.35, 40.75], wall: '#3c5ea6', kind: 'ind', name: 'zielona hala łukowa (niebieskie szczyty)', roofC: '#6b6d43' },
  { at: [-41, -22], wall: '#ebe6da', kind: 'res', fl: 2, name: 'Centrum Żeglarskie' },
  { at: [-18, -18], wall: '#ebe6da', kind: 'res', fl: 2, name: 'Centrum Żeglarskie' },
  { at: [-62, -38], wall: '#e3dccd', kind: 'small', fl: 1, name: 'Centrum — bosmanat' },
  { at: [74.6, 76.5], wall: '#ecebe6', kind: 'ind', name: 'hala biała' },
  { at: [79, 128.4], wall: '#ecebe6', kind: 'ind', name: 'hala biała' },
  { at: [253, 20], wall: '#d9dcd6', kind: 'res', fl: 2, name: 'biuro' },
  { at: [-132, -81.8], wall: '#efe6d6', kind: 'res', fl: 3, name: 'Nad Wodą' },
  { at: [-133.6, -26.7], wall: '#f0e7d3', kind: 'res', fl: 3, name: 'apartamenty' },
  { at: [-188, -56], wall: '#eee5d2', kind: 'res', fl: 3, name: 'apartamenty' },
  { at: [-245, -65], wall: '#efe7d8', kind: 'res', fl: 3, name: 'apartamenty' },
  { at: [-158, 53], wall: '#efe7d8', kind: 'res', fl: 3, name: 'apartamenty' },
  { at: [-178, -106.5], wall: '#d5d6d2', kind: 'res', fl: 1, name: 'pawilon' },
  { at: [-450, 17], wall: '#a7abae', kind: 'ind', name: 'Hangar Przestrzenna 11' },
  { at: [-485, 25], wall: '#c9ccce', kind: 'ind', name: 'Hangar (biuro)' },
  { at: [345, 16], wall: '#c9ced3', kind: 'ind', name: 'niebieska hala' },
  { at: [373, 16], wall: '#cfd3d6', kind: 'ind', name: 'jasna hala' },
  { at: [-630, -339], wall: '#eef0f0', kind: 'ind', name: 'Hala YKP' },
  { at: [54, 37], wall: '#b9b2a6', kind: 'ind', name: 'długi budynek przy TSUNAMI' },
];
function applyKnown(list: Bld[]) {
  for (const k of KNOWN) for (const B of list) {
    const cs = Math.cos(B.th), sn = Math.sin(B.th), u = (k.at[0] - B.c[0]) * cs + (k.at[1] - B.c[1]) * sn, v = -(k.at[0] - B.c[0]) * sn + (k.at[1] - B.c[1]) * cs;
    if (!pip(B.ring, u, v)) continue;
    B.wall = k.wall; B.kind = k.kind; if (k.fl) B.fl = k.fl; if (k.roof) B.roof = k.roof; if (k.gates) B.gates = k.gates; if (k.roofC) { B.roofC = k.roofC; delete (B as { atl?: unknown }).atl; }
  }
}

function buildBuildings(list: Bld[], env: THREE.Texture | null, roofTex: THREE.Texture | null, mode: 'all' | 'shell' | 'detail' = 'all') {
  applyKnown(list);
  // tryb 'shell' liczy tylko ściany i dachy, 'detail' tylko detale — reszta trafia do atrapy (bez pamięci)
  const NOOP = new Proxy({}, { get: (_t, k) => (k === 'pos' ? [] : () => NOOP), set: () => true }) as never;
  const walls: WGeo = mode === 'detail' ? NOOP : new WGeo(), roofs: BGeo = mode === 'detail' ? NOOP : new BGeo();
  const trim: Geo = mode === 'shell' ? NOOP : new Geo(), glass: Geo = mode === 'shell' ? NOOP : new Geo(), dark: Geo = mode === 'shell' ? NOOP : new Geo();
  const cFrame = col('#f2f2ee'), cTrimDark = col('#5a5f63'), cDoor = col('#3b4146'), cGlassRail = col('#9fb3bd'), cSlab = col('#d9d6cf'), cGutter = col('#8a8f93');
  for (const [bi, B] of list.entries()) {
    const cs = Math.cos(B.th), sn = Math.sin(B.th);
    const W = (u: number, v: number): [number, number] => [B.c[0] + u * cs - v * sn, B.c[1] + u * sn + v * cs];
    const D = (du: number, dv: number): [number, number] => [du * cs - dv * sn, du * sn + dv * cs];
    const ring = B.ring;
    let U0 = Infinity, U1 = -Infinity, V0 = Infinity, V1 = -Infinity;
    for (const [u, v] of ring) { U0 = Math.min(U0, u); U1 = Math.max(U1, u); V0 = Math.min(V0, v); V1 = Math.max(V1, v); }
    const g = B.g, E = g + B.eave, R = B.roof, H = R.h ?? 0;
    const wallC = col(B.wall), roofC = col(B.roofC).multiplyScalar(1.05);
    const at = B.atl;
    roofs.uvFn = at ? (x, z) => [at[0] + ((x - at[4]) / at[6]) * at[2], at[1] + ((z - at[5]) / at[7]) * at[3]] : null;
    const kind = B.kind === 'ind' ? 1 : (B.kind === 'small' && hash(bi, 3) < 0.35) ? 2 : 0;
    const flat = R.type === 'flat';
    const rect = R.type === 'gable' || R.type === 'hip' || R.type === 'arch';
    const ridgeU = R.ridge === 'u';
    // wysokość dachu nad punktem (dla szczytów ścian)
    const roofAt = (u: number, v: number): number => {
      if (flat) return E;
      if (R.type === 'hipcx') return E + Math.min(H, edgeDist(ring, u, v) * (H / Math.max(1, Math.min(U1 - U0, V1 - V0) / 2)));
      const halfW = ridgeU ? (V1 - V0) / 2 : (U1 - U0) / 2, cw = ridgeU ? v - (V0 + V1) / 2 : u - (U0 + U1) / 2;
      if (R.type === 'arch') return E + H * Math.sqrt(Math.max(0, 1 - (cw / halfW) ** 2));
      let h = E + H * (1 - Math.abs(cw) / halfW);
      if (R.type === 'hip') {
        const halfL = ridgeU ? (U1 - U0) / 2 : (V1 - V0) / 2, cl = ridgeU ? u - (U0 + U1) / 2 : v - (V0 + V1) / 2;
        h = Math.min(h, E + H * ((halfL - Math.abs(cl)) / halfW));
      }
      return h;
    };
    // ===== ściany =====
    let sAcc = 0;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length];
      const du = b[0] - a[0], dv = b[1] - a[1], L = Math.hypot(du, dv); if (L < 0.2) continue;
      const tu = du / L, tv = dv / L; let nu = tv, nv = -tu;            // na zewnątrz
      if (pip(ring, (a[0] + b[0]) / 2 + nu * 0.3, (a[1] + b[1]) / 2 + nv * 0.3)) { nu = -nu; nv = -nv; }
      const [nx, nz] = D(nu, nv), N3: V3 = [nx, 0, nz];
      const O = W(a[0], a[1]), T = D(tu, tv), Nw: [number, number] = [nx, nz];
      const P = (s: number, y: number, d = 0): V3 => [O[0] + T[0] * s + Nw[0] * d, y, O[1] + T[1] * s + Nw[1] * d];
      // ściana do okapu
      walls.wallQuad(P(0, g - 1.5), P(L, g - 1.5), P(L, E), P(0, E), N3, wallC, sAcc, sAcc + L, kind, g);
      // szczyt: część ściany powyżej okapu pod dachem (dla ścian szczytowych)
      if (!flat) {
        const n = Math.max(2, Math.ceil(L / 0.5));
        for (let k = 0; k < n; k++) {
          const s0 = (L * k) / n, s1 = (L * (k + 1)) / n;
          const h0 = roofAt(a[0] + tu * s0 - nu * 0.01, a[1] + tv * s0 - nv * 0.01), h1 = roofAt(a[0] + tu * s1 - nu * 0.01, a[1] + tv * s1 - nv * 0.01);
          if (h0 - E < 0.03 && h1 - E < 0.03) continue;
          walls.wallQuad(P(s0, E), P(s1, E), P(s1, h1), P(s0, h0), N3, wallC, sAcc + s0, sAcc + s1, kind, g);
        }
      }
      // attyka (płaski dach)
      if (flat) {
        trim.box(O, T, Nw, -0.05, L + 0.05, E, E + 0.75, -0.25, 0.08, wallC.clone().multiplyScalar(0.97));
        trim.box(O, T, Nw, -0.1, L + 0.1, E + 0.75, E + 0.85, -0.3, 0.12, kind === 1 ? cGutter : cSlab);
      } else {
        trim.box(O, T, Nw, -0.05, L + 0.05, E - 0.18, E, 0, 0.14, cGutter);     // rynna/listwa okapu
        if (kind !== 1) {
          trim.box(O, T, Nw, -0.08, L + 0.08, E - 0.42, E - 0.18, 0, 0.26, cSlab);   // gzyms podokapowy
          trim.box(O, T, Nw, -0.06, L + 0.06, E - 0.55, E - 0.42, 0, 0.12, cSlab);
        }
      }
      // gzymsy międzypiętrowe
      if (kind === 0 && B.fl >= 2) for (let f = 1; f < B.fl; f++) {
        const yy = g + ((E - g) / B.fl) * f;
        trim.box(O, T, Nw, -0.04, L + 0.04, yy - 0.12, yy + 0.04, 0, 0.07, cSlab);
      }
      // cokół
      trim.box(O, T, Nw, -0.02, L + 0.02, g - 0.5, g + 0.45, 0, 0.05, kind === 1 ? col('#6d7174') : col('#8b8580'));
      // rura spustowa na początku ściany (narożnik) i co ~14 m na długich ścianach
      if (!flat || B.kind === 'res') for (let sp = 0.25; sp < L - 0.2; sp += Math.max(14, L / Math.max(1, Math.round(L / 14)))) {
        trim.box(O, T, Nw, sp - 0.05, sp + 0.05, g, E - 0.1, 0.06, 0.16, cGutter);
        if (sp > 0.3) break;
      }
      // ===== okna / bramy =====
      const fl = Math.max(1, B.fl), fh = (E - g) / fl;
      if (B.kind === 'ind') {
        // pas okien pod okapem + brama segmentowa na dłuższych ścianach
        if (L > 6) {
          const yb = E - Math.min(1.6, fh * 0.3) - 0.6;
          for (let s = 1.2; s < L - 2.2; s += 3.2) {
            glass.box(O, T, Nw, s, s + 2.4, yb, yb + Math.min(1.2, fh * 0.22), 0, 0.03, cFrame);
            trim.box(O, T, Nw, s - 0.06, s + 2.46, yb - 0.08, yb, 0, 0.08, cFrame);
          }
          const ng = B.gates ? (L > 14 ? B.gates : 0) : (L > 14 && hash(bi, i) < 0.6 ? 1 : 0);
          for (let gi = 0; gi < ng; gi++) {
            const dw = Math.min(4.5, L * 0.22), s0 = (L * (gi + 1)) / (ng + 1) - dw / 2, dh = Math.min(4.2, (E - g) * 0.7);
            dark.box(O, T, Nw, s0, s0 + dw, g, g + dh, 0, 0.06, col('#b9bfc3'));
            for (let y = g + 0.5; y < g + dh; y += 0.55) trim.box(O, T, Nw, s0, s0 + dw, y, y + 0.04, 0.06, 0.09, col('#8e959a'));
            trim.box(O, T, Nw, s0 - 0.15, s0 + dw + 0.15, g + dh, g + dh + 0.25, 0, 0.15, cGutter);
          }
          if (hash(bi, i + 9) < 0.5) {      // drzwi
            const s0 = Math.min(L - 1.6, 1.5);
            dark.box(O, T, Nw, s0, s0 + 1.0, g, g + 2.1, 0, 0.05, cDoor);
          }
        }
      } else {
        const bay = B.kind === 'res' ? 3.1 : 2.8, margin = 1.0, use = L - 2 * margin;
        if (use > 0.6) {
          const nb = Math.max(1, Math.floor(use / bay) + 1);
          const balc = B.kind === 'res' && fl >= 3 && L > 8;
          for (let k = 0; k < nb; k++) {
            const s = nb === 1 ? L / 2 : margin + (use * k) / (nb - 1);
            for (let f = 0; f < fl; f++) {
              const y0 = g + f * fh + (f === 0 ? 0.95 : 0.9), wh = Math.min(1.55, fh * 0.52), ww = B.kind === 'res' ? 1.3 : 1.0;
              if (y0 + wh > E - 0.3) continue;
              const door = f === 0 && k === Math.floor(nb / 2) && i === 0;
              if (door) {
                dark.box(O, T, Nw, s - 0.6, s + 0.6, g, g + 2.2, 0, 0.04, cDoor);
                glass.box(O, T, Nw, s - 0.45, s + 0.45, g + 1.05, g + 2.05, 0.04, 0.06, cFrame);       // przeszklenie drzwi
                trim.box(O, T, Nw, s - 0.72, s - 0.6, g, g + 2.32, 0, 0.1, cFrame);                     // ościeżnica
                trim.box(O, T, Nw, s + 0.6, s + 0.72, g, g + 2.32, 0, 0.1, cFrame);
                trim.box(O, T, Nw, s - 0.72, s + 0.72, g + 2.2, g + 2.32, 0, 0.1, cFrame);
                trim.box(O, T, Nw, s - 1.0, s + 1.0, g + 2.45, g + 2.58, 0, 1.1, cSlab);               // daszek
                trim.box(O, T, Nw, s - 1.0, s + 1.0, g + 2.58, g + 2.62, 0.05, 1.1, cGutter);
                trim.box(O, T, Nw, s - 1.1, s + 1.1, g - 0.3, g + 0.15, 0, 1.0, col('#9a968e'));        // stopień
                continue;
                continue;
              }
              glass.box(O, T, Nw, s - ww / 2, s + ww / 2, y0, y0 + wh, 0, 0.02, cFrame);
              trim.box(O, T, Nw, s - ww / 2 - 0.07, s - ww / 2, y0, y0 + wh, 0, 0.07, cFrame);
              trim.box(O, T, Nw, s + ww / 2, s + ww / 2 + 0.07, y0, y0 + wh, 0, 0.07, cFrame);
              trim.box(O, T, Nw, s - ww / 2, s + ww / 2, y0 + wh, y0 + wh + 0.07, 0, 0.07, cFrame);
              trim.box(O, T, Nw, s - 0.03, s + 0.03, y0, y0 + wh, 0.01, 0.05, cFrame);
              trim.box(O, T, Nw, s - ww / 2 - 0.12, s + ww / 2 + 0.12, y0 - 0.08, y0, 0, 0.14, cSlab);   // parapet
              trim.box(O, T, Nw, s - ww / 2 - 0.1, s + ww / 2 + 0.1, y0 + wh + 0.07, y0 + wh + 0.2, 0, 0.05, cSlab);   // nadproże
              if (balc && f > 0 && k % 2 === 0 && i % 2 === 0) {
                const by = g + f * fh;
                trim.box(O, T, Nw, s - 1.6, s + 1.6, by - 0.18, by, 0, 1.3, cSlab);
                glass.box(O, T, Nw, s - 1.55, s + 1.55, by, by + 1.0, 1.22, 1.27, cGlassRail);
                trim.box(O, T, Nw, s - 1.6, s + 1.6, by + 1.0, by + 1.06, 1.2, 1.3, cTrimDark);
              }
            }
          }
        }
      }
      sAcc += L;
    }
    // ===== dach =====
    const k = kind === 1 ? 1 : (flat ? 2 : 0);
    const OV = flat ? 0 : 0.45;
    const Y = (u: number, v: number) => roofAt(u, v);
    const V = (u: number, v: number, y: number): V3 => { const [x, z] = W(u, v); return [x, y, z]; };
    if (flat) {
      // płaszczyzna (trójkąty wachlarza po obrysie wypukłym? — siatka 1 m w obrysie)
      const st = Math.max(1.0, Math.sqrt((U1 - U0) * (V1 - V0)) / 10);   // siatka adaptacyjna (pamięć)
      for (let u = U0; u < U1 - 1e-3; u += st) for (let v = V0; v < V1 - 1e-3; v += st) {
        const u1 = Math.min(U1, u + st), v1 = Math.min(V1, v + st);
        if (!pip(ring, (u + u1) / 2, (v + v1) / 2)) continue;
        roofs.roofQuad(V(u, v, E + 0.05), V(u1, v, E + 0.05), V(u1, v1, E + 0.05), V(u, v1, E + 0.05), 2, roofC);
      }
      // urządzenia na dachu: klimatyzatory, wywietrzniki, wyłaz
      const area = (U1 - U0) * (V1 - V0);
      for (let q = 0; q < Math.min(8, area / 120); q++) {
        const u = U0 + 1.5 + hash(bi, q) * (U1 - U0 - 3), v = V0 + 1.5 + hash(q, bi) * (V1 - V0 - 3);
        if (!pip(ring, u, v)) continue;
        const s = 0.8 + hash(bi + q, 5) * 1.4;
        trim.box(W(u, v), D(1, 0), D(0, 1), -s / 2, s / 2, E, E + 0.6 + hash(q, 7) * 0.8, -s * 0.35, s * 0.35, col('#a9adb0'), true);
      }
    } else if (rect) {
      const u0 = U0 - (ridgeU ? OV : OV), u1 = U1 + OV, v0 = V0 - OV, v1 = V1 + OV;
      const drop = OV * (H / Math.max(1, (ridgeU ? V1 - V0 : U1 - U0) / 2));
      if (R.type === 'arch') {
        const n = 14;
        for (let s = 0; s < n; s++) {
          const a0 = -1 + (2 * s) / n, a1 = -1 + (2 * (s + 1)) / n;
          if (ridgeU) {
            const vA = (V0 + V1) / 2 + a0 * ((V1 - V0) / 2 + OV), vB = (V0 + V1) / 2 + a1 * ((V1 - V0) / 2 + OV);
            const yA = E + H * Math.sqrt(Math.max(0, 1 - a0 * a0)) - (Math.abs(a0) > 0.99 ? drop : 0), yB = E + H * Math.sqrt(Math.max(0, 1 - a1 * a1)) - (Math.abs(a1) > 0.99 ? drop : 0);
            roofs.roofQuad(V(u0, vA, yA), V(u1, vA, yA), V(u1, vB, yB), V(u0, vB, yB), 1, roofC);
          } else {
            const uA = (U0 + U1) / 2 + a0 * ((U1 - U0) / 2 + OV), uB = (U0 + U1) / 2 + a1 * ((U1 - U0) / 2 + OV);
            const yA = E + H * Math.sqrt(Math.max(0, 1 - a0 * a0)) - (Math.abs(a0) > 0.99 ? drop : 0), yB = E + H * Math.sqrt(Math.max(0, 1 - a1 * a1)) - (Math.abs(a1) > 0.99 ? drop : 0);
            roofs.roofQuad(V(uA, v0, yA), V(uA, v1, yA), V(uB, v1, yB), V(uB, v0, yB), 1, roofC);
          }
        }
      } else {
        const top = E + H, eav = E - drop;
        if (ridgeU) {
          const vm = (V0 + V1) / 2;
          let ua = u0, ub = u1;
          if (R.type === 'hip') { const hw = (V1 - V0) / 2; ua = Math.min(vm, U0 + hw); ub = Math.max(ua, U1 - hw); }
          if (R.type === 'gable') {
            roofs.roofQuad(V(u0, v0, eav), V(u1, v0, eav), V(u1, vm, top), V(u0, vm, top), k, roofC);
            roofs.roofQuad(V(u0, v1, eav), V(u1, v1, eav), V(u1, vm, top), V(u0, vm, top), k, roofC);
          } else {
            roofs.roofQuad(V(u0, v0, eav), V(u1, v0, eav), V(ub, vm, top), V(ua, vm, top), k, roofC);
            roofs.roofQuad(V(u0, v1, eav), V(u1, v1, eav), V(ub, vm, top), V(ua, vm, top), k, roofC);
            roofs.roofTri(V(u0, v0, eav), V(u0, v1, eav), V(ua, vm, top), k, roofC);
            roofs.roofTri(V(u1, v0, eav), V(u1, v1, eav), V(ub, vm, top), k, roofC);
          }
          trim.box(W(u0, vm), D(1, 0), D(0, 1), 0, u1 - u0, top - 0.05, top + 0.12, -0.12, 0.12, roofC.clone().multiplyScalar(0.8), true);
        } else {
          const um = (U0 + U1) / 2;
          let va = v0, vb = v1;
          if (R.type === 'hip') { const hw = (U1 - U0) / 2; va = Math.min(um, V0 + hw); vb = Math.max(va, V1 - hw); }
          if (R.type === 'gable') {
            roofs.roofQuad(V(u0, v0, eav), V(u0, v1, eav), V(um, v1, top), V(um, v0, top), k, roofC);
            roofs.roofQuad(V(u1, v0, eav), V(u1, v1, eav), V(um, v1, top), V(um, v0, top), k, roofC);
          } else {
            roofs.roofQuad(V(u0, v0, eav), V(u0, v1, eav), V(um, vb, top), V(um, va, top), k, roofC);
            roofs.roofQuad(V(u1, v0, eav), V(u1, v1, eav), V(um, vb, top), V(um, va, top), k, roofC);
            roofs.roofTri(V(u0, v0, eav), V(u1, v0, eav), V(um, va, top), k, roofC);
            roofs.roofTri(V(u0, v1, eav), V(u1, v1, eav), V(um, vb, top), k, roofC);
          }
          trim.box(W(um, v0), D(0, 1), D(1, 0), 0, v1 - v0, top - 0.05, top + 0.12, -0.12, 0.12, roofC.clone().multiplyScalar(0.8), true);
        }
        // kominy na dachach mieszkalnych
        if (B.kind !== 'ind' && (U1 - U0) * (V1 - V0) > 60) {
          for (let q = 0; q < 2; q++) {
            const u = U0 + (U1 - U0) * (0.3 + 0.4 * hash(bi, q)), v = V0 + (V1 - V0) * (0.3 + 0.4 * hash(q, bi));
            const y = Y(u, v);
            trim.box(W(u, v), D(1, 0), D(0, 1), -0.35, 0.35, y - 0.5, y + 1.0, -0.35, 0.35, col('#8d5a45'), true);
            trim.box(W(u, v), D(1, 0), D(0, 1), -0.42, 0.42, y + 1.0, y + 1.12, -0.42, 0.42, cSlab, true);
          }
        }
      }
    } else {
      // dach wielospadowy po obrysie: wysokość = odległość od krawędzi × spadek (płaszczyzny jak szkielet prosty)
      const st = Math.min(2.5, Math.max(0.5, Math.min(U1 - U0, V1 - V0) / 14));
      const hmax = H, slope = H / Math.max(1, Math.min(U1 - U0, V1 - V0) / 2);
      const h = (u: number, v: number) => E + (pip(ring, u, v) ? Math.min(hmax, edgeDist(ring, u, v) * slope) : -Math.min(0.3, edgeDist(ring, u, v) * slope));
      for (let u = U0 - 0.5; u < U1 + 0.5; u += st) for (let v = V0 - 0.5; v < V1 + 0.5; v += st) {
        const uc = u + st / 2, vc = v + st / 2;
        if (!pip(ring, uc, vc) && edgeDist(ring, uc, vc) > 0.45) continue;
        roofs.roofQuad(V(u, v, h(u, v)), V(u + st, v, h(u + st, v)), V(u + st, v + st, h(u + st, v + st)), V(u, v + st, h(u, v + st)), k, roofC);
      }
    }
  }
  const M = {
    wall: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88 }),
    roof: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, side: THREE.DoubleSide }),
    trim: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 }),
    glass: glassMat(env),
    dark: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.2 }),
  };
  M.wall.onBeforeCompile = (sh) => {
    sh.vertexShader = BWALL_V + sh.vertexShader.replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n vF = aF; vBW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = BWALL_F + sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n' + BWALL_C);
  };
  M.wall.customProgramCacheKey = () => 'blok-sciana';
  M.roof.onBeforeCompile = (sh) => {
    sh.uniforms.tRoof = { value: roofTex };
    sh.vertexShader = BROOF_V + sh.vertexShader.replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n vRk = aRk; vRuv = aRuv; vRW = (modelMatrix * vec4(transformed, 1.0)).xyz; vRN = normal;');
    sh.fragmentShader = BROOF_F + sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n' + BROOF_C);
  };
  M.roof.customProgramCacheKey = () => 'blok-dach';
  const g = new THREE.Group(); g.name = 'blok-budynki';
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, sh = true) => { if (!geo.getAttribute('position')?.count) return; const me = new THREE.Mesh(geo, m); me.castShadow = sh; me.receiveShadow = true; g.add(me); };
  if (mode !== 'detail') { add(walls.buildWall(), M.wall); add(roofs.buildRoof(), M.roof); g.children.forEach((o) => o.layers.enable(1)); }
  if (mode !== 'shell') { add(trim.build(), M.trim); add(glass.build(), M.glass, false); add(dark.build(), M.dark); }
  return g;
}

// ===================== drzewa (karty z liśćmi) =====================
/** Korona z kilku „kłębów” (zniekształcone ikosfery) + pień; aLeaf = 1 korona, 0 pień. Jednostkowa wysokość 1. */
function mergeGeos(list: THREE.BufferGeometry[]) {
  let total = 0; for (const g of list) total += g.getAttribute('position').count;
  const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3), lf = new Float32Array(total), uv = new Float32Array(total * 2).fill(0.995);
  let o = 0;
  for (const g of list) {
    const c = g.getAttribute('position').count;
    pos.set(g.getAttribute('position').array as Float32Array, o * 3); nor.set(g.getAttribute('normal').array as Float32Array, o * 3);
    lf.set(g.getAttribute('aLeaf').array as Float32Array, o);
    const gu = g.getAttribute('uv'); if (gu && gu.count === c) uv.set(gu.array as Float32Array, o * 2);
    o += c;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('aLeaf', new THREE.BufferAttribute(lf, 1)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

const TREE_LEAF_F = /* glsl */`
  varying float vLeaf; varying vec3 vTW;
  ${NOISE}
`;
/** Tekstura kępy liści (alfa): liście w odcieniach szarości (kolor nadaje instancja); róg (1,1) pełny — dla pnia. */
let leafTexCache: THREE.Texture | null = null;
function leafTex() {
  if (leafTexCache) return leafTexCache;
  const S = 256, cv = document.createElement('canvas'); cv.width = cv.height = S; const c = cv.getContext('2d')!;
  let sd = 11; const r = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
  c.strokeStyle = 'rgb(90,80,70)'; c.lineWidth = 2;
  for (let k = 0; k < 5; k++) { c.beginPath(); c.moveTo(S / 2, S * 0.95); c.quadraticCurveTo(S * (0.2 + r() * 0.6), S * 0.5, S * (0.1 + r() * 0.8), S * (0.1 + r() * 0.3)); c.stroke(); }
  for (let k = 0; k < 260; k++) {
    const a = r() * 6.283, d = Math.sqrt(r()) * S * 0.42, x = S / 2 + Math.cos(a) * d, y = S * 0.48 + Math.sin(a) * d * 0.95;
    const v = Math.floor(140 + r() * 115), w = 5 + r() * 7;
    c.fillStyle = `rgb(${v},${v},${v})`; c.save(); c.translate(x, y); c.rotate(r() * 6.283);
    c.beginPath(); c.ellipse(0, 0, w, w * 0.45, 0, 0, 6.283); c.fill(); c.restore();
  }
  c.fillStyle = '#fff'; c.fillRect(S - 6, 0, 6, 6);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return (leafTexCache = t);
}
/** Drzewo z kart liści jak w grach: pień + gałęzie + ~40 kart na bryle korony. Skala: wys. 1, szer. 1. */
function cardTreeGeo(conifer: boolean, seed: number, cards0?: number) {
  let s = seed; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const P: number[] = [], N: number[] = [], U: number[] = [], A: number[] = [];
  const parts: THREE.BufferGeometry[] = [];
  const th = conifer ? 0.85 : 0.6;
  const trunk = new THREE.CylinderGeometry(0.018, 0.034, th, 7).translate(0, th / 2, 0).toNonIndexed();
  const tu = trunk.getAttribute('position').count;
  trunk.setAttribute('uv', new THREE.Float32BufferAttribute(new Array(tu * 2).fill(0.995).map((v, i) => (i % 2 ? 0.995 : 0.995)), 2));
  trunk.setAttribute('aLeaf', new THREE.Float32BufferAttribute(new Array(tu).fill(0), 1));
  parts.push(trunk);
  const cy = conifer ? 0.52 : 0.66, ry = conifer ? 0.46 : 0.33, rx = conifer ? 0.3 : 0.45;
  const n = cards0 ?? (conifer ? 46 : 42), big = cards0 ? 1.55 : 1;
  const up = new THREE.Vector3(), a1 = new THREE.Vector3(), a2 = new THREE.Vector3(), nrm = new THREE.Vector3(), ctr = new THREE.Vector3();
  for (let k = 0; k < n; k++) {
    const t = r() * 6.283, u = r() * 2 - 1, rr = 0.55 + 0.45 * Math.cbrt(r());
    const sq = Math.sqrt(1 - u * u);
    let wx = Math.cos(t) * sq, wy = u, wz = Math.sin(t) * sq;
    let px = wx * rx * rr, py = cy + wy * ry * rr, pz = wz * rx * rr;
    if (conifer) { const f = 1 - (py - (cy - ry)) / (2 * ry); px *= f * 1.3; pz *= f * 1.3; }
    ctr.set(px, py, pz);
    nrm.set(wx, wy * 0.7 + 0.25, wz).normalize();
    // karta zwrócona mniej więcej na zewnątrz, z losowym obrotem
    a1.set(-wz, 0, wx).normalize(); if (a1.lengthSq() < 0.1) a1.set(1, 0, 0);
    up.crossVectors(nrm, a1).normalize();
    const rot = (r() - 0.5) * 1.6, cs = Math.cos(rot), sn = Math.sin(rot);
    a2.copy(a1).multiplyScalar(cs).addScaledVector(up, sn); up.multiplyScalar(cs).addScaledVector(a1, -sn); a1.copy(a2);
    const hs = (conifer ? 0.16 : 0.2) * (0.8 + r() * 0.5) * big;
    const c = [[-1, -1, 0, 0], [1, -1, 1, 0], [1, 1, 1, 1], [-1, -1, 0, 0], [1, 1, 1, 1], [-1, 1, 0, 1]];
    for (const [i, j, uu, vv] of c) {
      P.push(px + (a1.x * i + up.x * j) * hs, py + (a1.y * i + up.y * j) * hs, pz + (a1.z * i + up.z * j) * hs);
      N.push(nrm.x, nrm.y, nrm.z); U.push(uu * 0.97, vv * 0.97); A.push(1);
    }
  }
  const cards = new THREE.BufferGeometry();
  cards.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); cards.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  cards.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); cards.setAttribute('aLeaf', new THREE.Float32BufferAttribute(A, 1));
  parts.push(cards);
  return mergeGeos(parts);
}
/** Szyba jak w grze: odbicie nieba zależne od kąta (Fresnel), ciemne wnętrze, losowe firanki/rolety. */
function glassMat(env: THREE.Texture | null) {
  const m = new THREE.MeshStandardMaterial({ color: 0x1b252c, roughness: 0.08, metalness: 0.1, envMap: env, envMapIntensity: 0.6 });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = 'varying vec3 vGW2;\n' + sh.vertexShader.replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n vGW2 = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = 'varying vec3 vGW2;\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      {
        vec3 V = normalize(cameraPosition - vGW2); vec3 Nn = normalize(vNormal);
        float fr = pow(1.0 - abs(dot(normalize((viewMatrix * vec4(V, 0.0)).xyz), Nn)), 3.0);
        vec3 sky = mix(vec3(0.42, 0.55, 0.68), vec3(0.75, 0.82, 0.88), clamp(vGW2.y * 0.05, 0.0, 1.0));
        vec2 cell = floor(vGW2.xz * 0.8 + vGW2.y * 0.37);
        float h = fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453);
        vec3 inside = h < 0.35 ? vec3(0.32, 0.30, 0.27) : (h < 0.5 ? vec3(0.45, 0.42, 0.36) : vec3(0.04, 0.05, 0.06));
        totalEmissiveRadiance += mix(inside * 0.35, sky * 0.55, 0.25 + 0.75 * fr);
      }`);
  };
  m.customProgramCacheKey = () => 'blok-szyba';
  return m;
}
function treeMat() {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: false, roughness: 0.9, map: leafTex(), alphaTest: 0.45, side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = 'attribute float aLeaf;\nvarying float vLeaf; varying vec3 vTW;\n' + sh.vertexShader
      .replace('#include <color_vertex>', '#include <color_vertex>\n vLeaf = aLeaf;\n#ifdef USE_INSTANCING_COLOR\n vColor.xyz = mix(vec3(0.36, 0.28, 0.2), instanceColor.rgb, aLeaf);\n#endif')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n vTW = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = TREE_LEAF_F + sh.fragmentShader
      .replace('#include <color_fragment>', '#include <color_fragment>\n if (vLeaf > 0.5) { float lv = bn(vTW.xz * 2.7 + vTW.y * 1.9) * 0.6 + bn(vTW.xy * 6.0 + vTW.z * 5.0) * 0.4; diffuseColor.rgb *= 0.62 + 0.62 * lv; }')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * 0.34 * vLeaf;');
  };
  mat.customProgramCacheKey = () => 'blok-drzewo-karty';
  return mat;
}
setTreeSpec({ geo: cardTreeGeo, mat: treeMat() });
/** Drzewa bloku trafiają do wspólnego lasu (forest.ts: poziomy szczegółowości, tylko widoczne komórki). */
function buildTreesBlock(data: Float32Array, n: number, heightAt: (x: number, z: number) => number): Trees[] {
  const lists: number[][] = [[], []], out: Trees[] = [];
  for (let i = 0; i < n; i++) lists[data[i * 8 + 4] > 0.5 ? 1 : 0].push(i);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), cl = new THREE.Color(), dk = new THREE.Color(0.17, 0.27, 0.075);
  lists.forEach((list, t) => {
    if (!list.length) return;
    const M = new Float32Array(list.length * 16), C = new Float32Array(list.length * 3);
    list.forEach((i, k) => {
      const x = data[i * 8], z = data[i * 8 + 1], h = Math.max(3, data[i * 8 + 2]), r = Math.max(1.4, data[i * 8 + 3]);
      const y = heightAt(x, z) - 0.1;
      e.set(0, (x * 7.31 + z * 3.17) % (Math.PI * 2), 0); q.setFromEuler(e);
      const wr = t ? Math.max(r * 2.1, h * 0.3) : Math.min(r * 2.2 + 0.6, Math.max(r * 2.0, h * 0.42));
      m4.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(wr, h, wr)).toArray(M, k * 16);
      // kolor z ortofoto (sRGB) → wzmocniony, żeby nie było czarnych drzew
      cl.setRGB(data[i * 8 + 5] / 255, data[i * 8 + 6] / 255, data[i * 8 + 7] / 255, THREE.SRGBColorSpace);
      const lum = 0.3 * cl.r + 0.59 * cl.g + 0.11 * cl.b;
      cl.multiplyScalar(Math.min(4, 0.2 / Math.max(0.02, lum))).lerp(dk, 0.35).toArray(C, k * 3);
    });
    out.push(new Trees(t, M, C));
  });
  return out;
}

// ===================== drogi, nabrzeża =====================
function buildRoads(roads: BlockMeta['roads'], heightAt: (x: number, z: number) => number, photo = false) {
  const G = new Geo(), Lm = new Geo(), lamps = new Geo(), glow = new Geo();
  const asph = col('#2e3033'), white = col('#e6e6df'), curb = col('#a7a49d'), pole = col('#3d4348');
  const major = new Set(['primary', 'primary_link', 'secondary', 'tertiary', 'trunk', 'residential', 'unclassified']);
  for (const r of roads) {
    if (!major.has(r.k) && r.k !== 'service') continue;
    const P = r.pts, W = r.w;
    let acc = 0, lampNext = 15;
    for (let i = 0; i < P.length - 1; i++) {
      const [ax, az] = P[i], [bx, bz] = P[i + 1], L = Math.hypot(bx - ax, bz - az); if (L < 0.3) continue;
      const tx = (bx - ax) / L, tz = (bz - az) / L, nx = -tz, nz = tx;
      const n = Math.max(1, Math.ceil(L / 3));
      for (let k = 0; k < n; k++) {
        const s0 = (L * k) / n, s1 = (L * (k + 1)) / n;
        const p = (s: number, o: number): V3 => { const x = ax + tx * s + nx * o, z = az + tz * s + nz * o; return [x, heightAt(x, z) + 0.05, z]; };
        if (!photo) G.quad(p(s0, -W / 2), p(s1, -W / 2), p(s1, W / 2), p(s0, W / 2), [0, 1, 0], asph);
        if (major.has(r.k) && !photo) {
          for (const o of [-W / 2 + 0.35, W / 2 - 0.35]) {      // linie krawędziowe
            const a = p(s0, o - 0.06), b = p(s1, o - 0.06), c = p(s1, o + 0.06), d = p(s0, o + 0.06);
            Lm.quad([a[0], a[1] + 0.01, a[2]], [b[0], b[1] + 0.01, b[2]], [c[0], c[1] + 0.01, c[2]], [d[0], d[1] + 0.01, d[2]], [0, 1, 0], white);
          }
          if (W >= 6 && Math.floor((acc + s0) / 4) % 2 === 0) {   // oś przerywana
            const a = p(s0, -0.06), b = p(s1, -0.06), c = p(s1, 0.06), d = p(s0, 0.06);
            Lm.quad([a[0], a[1] + 0.01, a[2]], [b[0], b[1] + 0.01, b[2]], [c[0], c[1] + 0.01, c[2]], [d[0], d[1] + 0.01, d[2]], [0, 1, 0], white);
          }
          // krawężniki
          for (const sg of [-1, 1]) {
            const O: [number, number] = [ax + nx * sg * W / 2, az + nz * sg * W / 2], y = heightAt(O[0] + tx * s0, O[1] + tz * s0);
            G.box(O, [tx, tz], [nx * sg, nz * sg], s0, s1, y - 0.1, y + 0.16, 0, 0.18, curb);
          }
        }
      }
      // latarnie co ~30 m na większych drogach
      if (major.has(r.k) && r.k !== 'service') {
        while (lampNext < acc + L) {
          const s = lampNext - acc, sg = Math.floor(lampNext / 30) % 2 ? 1 : -1;
          const x = ax + tx * s + nx * sg * (W / 2 + 0.8), z = az + tz * s + nz * sg * (W / 2 + 0.8), y = heightAt(x, z);
          lamps.box([x, z], [tx, tz], [nx, nz], -0.08, 0.08, y, y + 8, -0.08, 0.08, pole, true);
          lamps.box([x, z], [nx * -sg, nz * -sg], [tx, tz], 0, 1.6, y + 7.9, y + 8.0, -0.05, 0.05, pole, true);
          lamps.box([x + -nx * sg * 1.6, z + -nz * sg * 1.6], [tx, tz], [nx, nz], -0.35, 0.35, y + 7.75, y + 7.95, -0.15, 0.15, pole, true);
          glow.box([x + -nx * sg * 1.6, z + -nz * sg * 1.6], [tx, tz], [nx, nz], -0.3, 0.3, y + 7.72, y + 7.75, -0.12, 0.12, white, true);
          lampNext += 30;
        }
      }
      acc += L;
    }
  }
  const g = new THREE.Group(); g.name = 'blok-drogi';
  const add = (geo: Geo, m: THREE.Material, sh = false) => { if (!geo.pos.length) return; const me = new THREE.Mesh(geo.build(), m); me.receiveShadow = true; me.castShadow = sh; g.add(me); };
  const roadMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  roadMat.onBeforeCompile = (sh) => {
    sh.vertexShader = 'varying vec3 vRdW;\n' + sh.vertexShader.replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n vRdW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = 'varying vec3 vRdW;\n' + NOISE + sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb *= (0.85 + 0.3 * bh(floor(vRdW.xz * 14.0))) * (0.9 + 0.2 * fbm(vRdW.xz * 0.25));');
  };
  roadMat.customProgramCacheKey = () => 'blok-droga';
  add(G, roadMat);
  add(Lm, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
  add(lamps, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.5 }), true);
  add(glow, new THREE.MeshStandardMaterial({ vertexColors: true, emissive: 0xfff2d0, emissiveIntensity: 0.4 }));
  return g;
}

function buildQuays(quays: BlockMeta['quays']) {
  const G = new Geo();
  const conc = col('#9d9a93'), cap = col('#c9c5bc'), boll = col('#2d3236');
  for (const q of quays) {
    for (let i = 0; i < q.length - 1; i++) {
      const [ax, az, ay] = q[i], [bx, bz, by] = q[i + 1], L = Math.hypot(bx - ax, bz - az); if (L < 0.3 || L > 6) continue;
      const tx = (bx - ax) / L, tz = (bz - az) / L, y = Math.max(ay, by);
      G.box([ax, az], [tx, tz], [-tz, tx], -0.1, L + 0.1, -0.9, y - 0.05, -0.4, 0.4, conc, true);
      G.box([ax, az], [tx, tz], [-tz, tx], -0.1, L + 0.1, y - 0.05, y + 0.12, -0.5, 0.5, cap, true);
      if (i % 5 === 0) G.box([ax, az], [tx, tz], [-tz, tx], -0.15, 0.15, y + 0.12, y + 0.55, -0.15, 0.15, boll, true);
    }
  }
  const g = new THREE.Group(); g.name = 'blok-nabrzeza';
  if (G.pos.length) { const me = new THREE.Mesh(G.build(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 })); me.castShadow = true; me.receiveShadow = true; g.add(me); }
  return g;
}

// ===================== napisy na dachach =====================
/** Tarasy drewniane z barierką szklaną przy ścianie zwróconej w kierunku dir. */
const TERRACES: { x: number; z: number; dir: [number, number]; depth: number }[] = [
  { x: -18, z: -18, dir: [0, -1], depth: 3.5 },
  { x: -41, z: -22, dir: [0, -1], depth: 3.0 },
];
function buildTerraces(list: Bld[]) {
  const G = new Geo(), Gg = new Geo(), wood = col('#8b6b4c'), post = col('#cfd2d4');
  for (const S of TERRACES) {
    const B = list.find((b) => { const cs = Math.cos(b.th), sn = Math.sin(b.th); const u = (S.x - b.c[0]) * cs + (S.z - b.c[1]) * sn, v = -(S.x - b.c[0]) * sn + (S.z - b.c[1]) * cs; return pip(b.ring, u, v); });
    if (!B) continue;
    const cs = Math.cos(B.th), sn = Math.sin(B.th), W = ([u, v]: [number, number]) => [B.c[0] + u * cs - v * sn, B.c[1] + u * sn + v * cs];
    let best = -2, A: number[] = [], t: number[] = [], n: number[] = [], L = 0;
    for (let k = 0; k < B.ring.length; k++) {
      const a = W(B.ring[k]), b = W(B.ring[(k + 1) % B.ring.length]), l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < 5) continue;
      const tt = [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; let nn = [tt[1], -tt[0]];
      const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; if ((m[0] - B.c[0]) * nn[0] + (m[1] - B.c[1]) * nn[1] < 0) nn = [-nn[0], -nn[1]];
      const d = nn[0] * S.dir[0] + nn[1] * S.dir[1]; if (d > best) { best = d; A = a; t = tt; n = nn; L = l; }
    }
    if (best < 0.3) continue;
    const O: [number, number] = [A[0], A[1]], T: [number, number] = [t[0], t[1]], N: [number, number] = [n[0], n[1]];
    const y = B.g + 0.45, D = S.depth, s0 = 0.6, s1 = L - 0.6;
    G.box(O, T, N, s0, s1, B.g - 0.2, y, 0, D, wood, true);                                  // pokład
    for (let s = s0; s < s1 - 0.01; s += 0.15) G.box(O, T, N, s, s + 0.012, y - 0.002, y + 0.004, 0, D, col('#5e4632'), true);   // szpary desek
    for (let s = s0; s <= s1 + 0.01; s += Math.max(1.2, (s1 - s0) / Math.round((s1 - s0) / 1.6))) G.box(O, T, N, s - 0.04, s + 0.04, y, y + 1.05, D - 0.1, D - 0.02, post, true);
    G.box(O, T, N, s0, s1, y + 1.0, y + 1.08, D - 0.12, D, post, true);                       // pochwyt
    Gg.box(O, T, N, s0, s1, y + 0.1, y + 0.95, D - 0.07, D - 0.05, col('#9fb3bd'), true);     // szkło
    // boki
    for (const sb of [s0, s1]) G.box(O, T, N, sb - 0.04, sb + 0.04, y + 1.0, y + 1.08, 0, D, post, true);
    for (const sb of [s0, s1]) Gg.box(O, T, N, sb - 0.01, sb + 0.01, y + 0.1, y + 0.95, 0.2, D - 0.1, col('#9fb3bd'), true);
  }
  const g = new THREE.Group(); g.name = 'blok-tarasy';
  if (G.pos.length) { const m = new THREE.Mesh(G.build(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 })); m.castShadow = m.receiveShadow = true; g.add(m); }
  if (Gg.pos.length) g.add(new THREE.Mesh(Gg.build(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.35 })));
  return g;
}
/** Szyldy na ścianach: budynek w punkcie (x, z), ściana zwrócona w kierunku dir. */
const WALL_SIGNS: { x: number; z: number; dir: [number, number]; lines: string[]; bg: string; fg: string; w: number; h: number }[] = [
  { x: 31.8, z: 37.2, dir: [0, -1], lines: ['TSUNAMI'], bg: '#1d4f91', fg: '#ffffff', w: 7, h: 1.6 },
  { x: 31.8, z: 37.2, dir: [-1, 0], lines: ['KLUB SPORTOWY TSUNAMI'], bg: '#1d4f91', fg: '#ffffff', w: 9, h: 1.2 },
  { x: -18, z: -18, dir: [0, -1], lines: ['CENTRUM ŻEGLARSKIE'], bg: '#0f3d6e', fg: '#ffffff', w: 8, h: 1.0 },
  { x: -41, z: -22, dir: [0, -1], lines: ['MARINA · BOSMANAT'], bg: '#0f3d6e', fg: '#ffffff', w: 5, h: 0.7 },
];
function buildWallSigns(list: Bld[]) {
  const g = new THREE.Group(); g.name = 'blok-szyldy';
  for (const S of WALL_SIGNS) {
    const B = list.find((b) => { const cs = Math.cos(b.th), sn = Math.sin(b.th); const u = (S.x - b.c[0]) * cs + (S.z - b.c[1]) * sn, v = -(S.x - b.c[0]) * sn + (S.z - b.c[1]) * cs; return pip(b.ring, u, v); });
    if (!B) continue;
    const cs = Math.cos(B.th), sn = Math.sin(B.th), W = ([u, v]: [number, number]) => [B.c[0] + u * cs - v * sn, B.c[1] + u * sn + v * cs];
    let best = -2, bp: number[] = [], bn = [0, 0], bt = [0, 0], bl = 0;
    for (let k = 0; k < B.ring.length; k++) {
      const a = W(B.ring[k]), b = W(B.ring[(k + 1) % B.ring.length]), L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 4) continue;
      const t = [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; let n = [t[1], -t[0]];
      const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; if ((m[0] - B.c[0]) * n[0] + (m[1] - B.c[1]) * n[1] < 0) n = [-n[0], -n[1]];
      const d = n[0] * S.dir[0] + n[1] * S.dir[1];
      if (d > best) { best = d; bp = m; bn = n; bt = t; bl = L; }
    }
    if (best < 0.3) continue;
    const w = Math.min(S.w, bl * 0.8), h = S.h * (w / S.w), y = B.g + B.eave - h / 2 - 0.5;
    const tex = textTex(S.lines, S.bg, S.fg, w / h);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5, emissive: 0x111111 }));
    const nV = new THREE.Vector3(bn[0], 0, bn[1]), r = new THREE.Vector3(bn[1], 0, -bn[0]);
    m.matrixAutoUpdate = false; m.matrix.makeBasis(r, new THREE.Vector3(0, 1, 0), nV).setPosition(bp[0] + bn[0] * 0.12, y, bp[1] + bn[1] * 0.12);
    // rama szyldu
    const fr = new THREE.Mesh(new THREE.BoxGeometry(w + 0.16, h + 0.16, 0.1), new THREE.MeshStandardMaterial({ color: 0xd8dadc, roughness: 0.4, metalness: 0.6 }));
    fr.matrixAutoUpdate = false; fr.matrix.makeBasis(r, new THREE.Vector3(0, 1, 0), nV).setPosition(bp[0] + bn[0] * 0.06, y, bp[1] + bn[1] * 0.06);
    void bt;
    g.add(fr, m);
  }
  return g;
}
const SIGNS: { x: number; z: number; lines: string[]; bg: string; fg: string }[] = [
  { x: -630, z: -339, lines: ['YACHT KLUB', 'POLSKI SZCZECIN'], bg: '#e6e8ea', fg: '#1f5a3a' },
];
function textTex(lines: string[], bg: string, fg: string, aspect = 2) {
  const H = aspect > 4 ? 256 : 512, Wd = Math.min(2048, Math.round(H * aspect));
  const c = document.createElement('canvas'); c.width = Wd; c.height = H;
  const x = c.getContext('2d')!; x.fillStyle = bg; x.fillRect(0, 0, Wd, H);
  x.fillStyle = fg; x.textAlign = 'center'; x.textBaseline = 'middle';
  const fs = Math.min(H * 0.37 * (lines.length > 1 ? 1 : 1.6), (Wd * 0.88) / Math.max(...lines.map((l) => l.length)) * 1.6);
  x.font = `bold ${fs}px Arial, sans-serif`;
  lines.forEach((l, i) => x.fillText(l, Wd / 2, H / 2 + (i - (lines.length - 1) / 2) * fs * 1.15));
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
function buildSigns(list: Bld[], heightAt: (x: number, z: number) => number) {
  const g = new THREE.Group();
  for (const S of SIGNS) {
    const B = list.find((b) => { const cs = Math.cos(b.th), sn = Math.sin(b.th); const u = (S.x - b.c[0]) * cs + (S.z - b.c[1]) * sn, v = -(S.x - b.c[0]) * sn + (S.z - b.c[1]) * cs; return pip(b.ring, u, v) || Math.hypot(S.x - b.c[0], S.z - b.c[1]) < 9; });
    if (!B || !B.roof.h || B.roof.type === 'flat') continue;
    const cs = Math.cos(B.th), sn = Math.sin(B.th);
    let U0 = Infinity, U1 = -Infinity, V0 = Infinity, V1 = -Infinity;
    for (const [u, v] of B.ring) { U0 = Math.min(U0, u); U1 = Math.max(U1, u); V0 = Math.min(V0, v); V1 = Math.max(V1, v); }
    const ridgeU = B.roof.ridge === 'u';
    const A = ridgeU ? new THREE.Vector3(cs, 0, sn) : new THREE.Vector3(-sn, 0, cs);       // wzdłuż kalenicy
    const across = ridgeU ? new THREE.Vector3(-sn, 0, cs) : new THREE.Vector3(cs, 0, sn);
    const len = ridgeU ? U1 - U0 : V1 - V0, half = ridgeU ? (V1 - V0) / 2 : (U1 - U0) / 2, H = B.roof.h;
    // połać zwrócona w stronę niższego terenu (wody)
    const side = heightAt(B.c[0] + across.x * 25, B.c[1] + across.z * 25) < heightAt(B.c[0] - across.x * 25, B.c[1] - across.z * 25) ? 1 : -1;
    const n = across.clone().multiplyScalar(side * H).add(new THREE.Vector3(0, half, 0)).normalize();
    const down = new THREE.Vector3().crossVectors(n, A).normalize();
    if (down.y > 0) down.negate();
    const slopeLen = Math.hypot(half, H);
    const w = len * 0.82, h = Math.min(slopeLen * 0.72, w / 2);
    const c = new THREE.Vector3(B.c[0], B.g + B.eave + H / 2 + 0.06, B.c[1]).addScaledVector(across, side * half / 2).addScaledVector(n, 0.05);
    const up = down.clone().negate(), right = new THREE.Vector3().crossVectors(up, n).normalize();
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: textTex(S.lines, S.bg, S.fg), roughness: 0.8 }));
    m.matrixAutoUpdate = false;
    m.matrix.makeBasis(right, up, n).setPosition(c);
    m.receiveShadow = true;
    g.add(m);
  }
  return g;
}

// ===================== trawa (kępki przy kamerze) =====================
function grassTex() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 128;
  const x = c.getContext('2d')!; let s = 11; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 260; i++) {
    const bx = 8 + r() * 240, h = 40 + r() * 85, lean = (r() - 0.5) * 30, w = 1.5 + r() * 2.5;
    const g = 170 + r() * 85;
    x.strokeStyle = `rgb(${Math.round(g * 0.9)},${Math.round(g)},${Math.round(g * 0.8)})`; x.lineWidth = w; x.lineCap = 'round';
    x.beginPath(); x.moveTo(bx, 128); x.quadraticCurveTo(bx + lean * 0.3, 128 - h * 0.6, bx + lean, 128 - h); x.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function tuftGeo() {
  const pos: number[] = [], uv: number[] = [], nor: number[] = [], idx: number[] = [];
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI, dx = Math.cos(a) * 0.5, dz = Math.sin(a) * 0.5, b = pos.length / 3;
    pos.push(-dx, 0, -dz, dx, 0, dz, dx, 1, dz, -dx, 1, -dz);
    uv.push(0, 0, 1, 0, 1, 1, 0, 1);
    for (let q = 0; q < 4; q++) nor.push(0, 1, 0);
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx);
  return g;
}

// ===================== łodzie na kozłach, auta =====================
/** Kadłub jednostkowy: długość 1 (oś x, dziób +x), szerokość 1, wysokość 1 (od stępki do pokładu). */
function hullGeo() {
  const sec = (t: number) => { const bow = Math.pow(Math.max(0, (t - 0.55) / 0.45), 1.6); const st = t < 0.06 ? (0.06 - t) * 2 : 0; return Math.max(0.04, 0.5 * (1 - bow) - st); };
  const pos: number[] = [], idx: number[] = [];
  const N = 16, R = [[-1, 0.35], [-0.92, 0.75], [-0.55, 1], [0, 1.05], [0.55, 1], [0.92, 0.75], [1, 0.35]];
  for (let i = 0; i <= N; i++) {
    const t = i / N, x = t - 0.5, hw = sec(t), keel = 0.35 * (1 - Math.pow(Math.abs(t - 0.45) / 0.55, 2));
    for (const [a, y] of R) pos.push(x, Math.max(0, y - (y < 0.5 ? 0 : 0) - (1 - y) * 0) * (1 - keel * 0) * 1 - (y < 0.8 ? keel * (0.8 - y) / 0.45 : 0), a * hw);
  }
  const C = R.length;
  for (let i = 0; i < N; i++) for (let k = 0; k < C - 1; k++) { const a = i * C + k, b = a + C; idx.push(a, b, a + 1, a + 1, b, b + 1); }
  // pokład (wachlarz)
  const base = pos.length / 3;
  for (let i = 0; i <= N; i++) { const t = i / N; pos.push(t - 0.5, 1.02, -sec(t) * 0.98, t - 0.5, 1.02, sec(t) * 0.98); }
  for (let i = 0; i < N; i++) { const a = base + i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}
function buildLandStuff(meta: BlockMeta, heightAt: (x: number, z: number) => number) {
  const g = new THREE.Group(); g.name = 'blok-lodzie-auta';
  const boats = meta.boats ?? [], cars = meta.cars ?? [];
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), cl = new THREE.Color(), v = new THREE.Vector3(), sc = new THREE.Vector3();
  if (boats.length) {
    const hull = new THREE.InstancedMesh(hullGeo(), new THREE.MeshStandardMaterial({ roughness: 0.45 }), boats.length);
    const cab = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), new THREE.MeshStandardMaterial({ roughness: 0.5 }), boats.length);
    const stand = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), new THREE.MeshStandardMaterial({ color: 0x5b6066, roughness: 0.7, metalness: 0.4 }), boats.length * 2);
    const tarp = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.5, 0.5, 1, 12, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateX(Math.PI / 2).rotateY(Math.PI / 2), new THREE.MeshStandardMaterial({ roughness: 0.8, side: THREE.DoubleSide }), boats.length);
    let nt = 0, nc = 0;
    boats.forEach(([x, z, ang, L, W, H, r, gg, b], k) => {
      const y0 = heightAt(x, z), sh = 0.9, hullH = Math.max(0.9, Math.min(2.4, H - sh));
      e.set(0, -ang, 0); q.setFromEuler(e);
      cl.setRGB(r / 255, gg / 255, b / 255, THREE.SRGBColorSpace);
      const lum = 0.3 * cl.r + 0.59 * cl.g + 0.11 * cl.b, blue = b > r + 25 && b > gg;
      const white = lum > 0.45;
      hull.setMatrixAt(k, m4.compose(v.set(x, y0 + sh, z), q, sc.set(L, hullH, W)));
      hull.setColorAt(k, white || blue ? new THREE.Color(0xf1f2f2) : cl.clone().multiplyScalar(1.3));
      // podpory: dwie poprzeczne
      for (const s of [-0.22, 0.22]) {
        const dx = Math.cos(ang) * s * L, dz = Math.sin(ang) * s * L;
        stand.setMatrixAt(k * 2 + (s > 0 ? 1 : 0), m4.compose(v.set(x + dx, y0, z + dz), q, sc.set(0.15, sh + 0.1, W * 0.8)));
      }
      if (blue) {
        tarp.setMatrixAt(nt, m4.compose(v.set(x, y0 + sh + hullH, z), q, sc.set(L * 0.9, Math.min(1.6, W * 0.7), W * 0.95)));
        tarp.setColorAt(nt++, new THREE.Color(0x2f62b8));
      } else if (L > 6.5) {
        cab.setMatrixAt(nc, m4.compose(v.set(x - Math.cos(ang) * L * 0.05, y0 + sh + hullH, z - Math.sin(ang) * L * 0.05), q, sc.set(L * 0.35, 0.55, W * 0.6)));
        cab.setColorAt(nc++, new THREE.Color(0xe6e8e8));
      }
    });
    tarp.count = nt; cab.count = nc;
    for (const im of [hull, cab, stand, tarp]) { im.castShadow = true; im.receiveShadow = true; im.computeBoundingSphere(); g.add(im); }
  }
  if (cars.length) {
    // auto w metrach (dł. 4.5, szer. 1.8, wys. 1.45); instancja skaluje tylko długość
    const body = new THREE.BoxGeometry(4.5, 0.55, 1.78).translate(0, 0.63, 0);
    const bumpF = new THREE.BoxGeometry(0.12, 0.22, 1.7).translate(2.28, 0.45, 0), bumpR = bumpF.clone().translate(-4.56, 0, 0);
    const roof = new THREE.BoxGeometry(2.25, 0.07, 1.5).translate(-0.3, 1.42, 0);
    const pA = new THREE.BoxGeometry(0.1, 0.52, 1.52).translate(0.8, 1.15, 0), pC = new THREE.BoxGeometry(0.1, 0.52, 1.52).translate(-1.4, 1.15, 0);
    const wheels = new THREE.CylinderGeometry(0.33, 0.33, 0.24, 14).rotateX(Math.PI / 2);
    const merge = (gs: THREE.BufferGeometry[]) => { const out = new THREE.BufferGeometry(); const P: number[] = [], Nn: number[] = []; for (const q_ of gs) { const n = q_.toNonIndexed(); n.computeVertexNormals(); P.push(...(n.getAttribute('position').array as Float32Array)); Nn.push(...(n.getAttribute('normal').array as Float32Array)); } out.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); out.setAttribute('normal', new THREE.Float32BufferAttribute(Nn, 3)); return out; };
    const bodyIm = new THREE.InstancedMesh(merge([body, roof, pA, pC]), new THREE.MeshStandardMaterial({ roughness: 0.3, metalness: 0.5, envMapIntensity: 1 }), cars.length);
    const wh = new THREE.InstancedMesh(merge([...[1.45, -1.4].flatMap((x) => [0.78, -0.78].map((z) => wheels.clone().translate(x, 0.33, z) as THREE.BufferGeometry)), bumpF, bumpR]), new THREE.MeshStandardMaterial({ color: 0x1b1d1f, roughness: 0.8 }), cars.length);
    const win = new THREE.InstancedMesh(new THREE.BoxGeometry(2.2, 0.5, 1.54).translate(-0.3, 1.15, 0), new THREE.MeshStandardMaterial({ color: 0x1e2a33, roughness: 0.1, metalness: 0.8 }), cars.length);
    cars.forEach(([x, z, ang, L, r, gg, b], k) => {
      const y0 = heightAt(x, z);
      e.set(0, -ang, 0); q.setFromEuler(e);
      const Lc = Math.min(4.9, Math.max(3.8, L));
      m4.compose(v.set(x, y0, z), q, sc.set(Lc / 4.5, 1, 1));
      bodyIm.setMatrixAt(k, m4); wh.setMatrixAt(k, m4); win.setMatrixAt(k, m4);
      cl.setRGB(r / 255, gg / 255, b / 255, THREE.SRGBColorSpace).multiplyScalar(1.25);
      bodyIm.setColorAt(k, cl);
    });
    for (const im of [bodyIm, wh, win]) { im.castShadow = true; im.receiveShadow = true; im.computeBoundingSphere(); g.add(im); }
  }
  return g;
}

/** Tekstury materiałów GTA — jedna tablica dla wszystkich bloków. */
let gtaLayers: Promise<THREE.DataArrayTexture> | null = null;

// ===================== blok =====================
export class Block {
  group = new THREE.Group();
  meta!: BlockMeta;
  private H!: Float32Array;
  private gn = 0;
  private chunks: { lod: Record<number, THREE.Mesh | undefined>; cx: number; cz: number; i: number; j: number; mat: THREE.MeshStandardMaterial | null; lo: THREE.Texture | null; hi: THREE.Texture | null; hiLoading: boolean; hiFail?: number; tPhoto: { value: THREE.Texture | null } }[] = [];
  private aniso = 8; private url = (f: string) => f; private photo = false;
  /** Wyposażenie Centrum Żeglarskiego (docs/centrum-gta.md, krok 4): latarnie, ławki, kosze na promenadzie,
   *  łodzie na kozłach na placu przy TSUNAMI, krzaki przy budynkach. */
  private addCentrumProps() {
    const cls = this.gtaCls, shore = this.gtaShore; if (!cls || !shore) return;
    const AX0 = -170, AX1 = 70, AZ0 = -100, AZ1 = 120, inA = (x: number, z: number) => x > AX0 && x < AX1 && z > AZ0 && z < AZ1;
    const H = (x: number, z: number) => this.heightAt(x, z) ?? 0;
    const bl = this.meta.buildings.filter((b) => Math.hypot(b.c[0], b.c[1]) < 260);
    const inBld = (x: number, z: number, pad = 1.2) => bl.some((b) => {
      const cs = Math.cos(b.th), sn = Math.sin(b.th), u = (x - b.c[0]) * cs + (z - b.c[1]) * sn, v = -(x - b.c[0]) * sn + (z - b.c[1]) * cs;
      return pip(b.ring, u, v) || pip(b.ring, u + pad, v) || pip(b.ring, u - pad, v) || pip(b.ring, u, v + pad) || pip(b.ring, u, v - pad);
    });
    const paved = (x: number, z: number) => { const c = cls(x, z); return c === 1 || c === 2; };
    const G = new Geo(), Gl = new Geo();
    const cPole = col('#3b4045'), cWood = col('#8b6b4c'), cMetal = col('#555a5f'), cBin = col('#2f5d3a'), cLamp = col('#fff3d6');
    for (const line of shore) {
      let acc = 0;
      for (let k = 1; k < line.length; k++) {
        const [ax, az] = line[k - 1], [bx, bz] = line[k], L = Math.hypot(bx - ax, bz - az); if (!L) continue;
        const tx = (bx - ax) / L, tz = (bz - az) / L;
        const before = acc; acc += L;
        for (const [period, off, kind] of [[18, 0, 0], [18, 9, 1]] as const) {
          const m = Math.floor((acc - off) / period); if (m < 1 || Math.floor((before - off) / period) === m) continue;
          let nx = -tz, nz = tx; if (cls(bx + nx * 3, bz + nz * 3) === 255) { nx = -nx; nz = -nz; }
          const d = kind === 0 ? 2.2 : 3.6, x = bx + nx * d, z = bz + nz * d;
          if (!inA(x, z) || !paved(x, z) || inBld(x, z)) continue;
          // N: w stronę wody; T: wzdłuż brzegu
          const y = H(x, z), O: [number, number] = [x, z], T: [number, number] = [tx, tz], N: [number, number] = [-nx, -nz];
          if (kind === 0) {
            G.box(O, T, N, -0.18, 0.18, y - 0.2, y + 0.35, -0.18, 0.18, cPole, true);
            G.box(O, T, N, -0.06, 0.06, y, y + 4.6, -0.06, 0.06, cPole, true);
            G.box(O, T, N, -0.04, 0.04, y + 4.5, y + 4.6, -0.06, 0.9, cPole, true);
            G.box(O, T, N, -0.2, 0.2, y + 4.38, y + 4.52, 0.65, 1.15, cPole, true);
            Gl.box(O, T, N, -0.17, 0.17, y + 4.34, y + 4.38, 0.68, 1.12, cLamp, true);
          } else {
            for (const sx of [-0.75, 0.75]) G.box(O, T, N, sx - 0.04, sx + 0.04, y, y + 0.45, -0.2, 0.25, cMetal, true);
            for (let j = 0; j < 3; j++) G.box(O, T, N, -0.95, 0.95, y + 0.43, y + 0.47, -0.2 + j * 0.16, -0.08 + j * 0.16, cWood, true);
            for (let j = 0; j < 2; j++) G.box(O, T, N, -0.95, 0.95, y + 0.6 + j * 0.16, y + 0.7 + j * 0.16, -0.27, -0.23, cWood, true);
            for (const sx of [-0.75, 0.75]) G.box(O, T, N, sx - 0.03, sx + 0.03, y + 0.45, y + 0.9, -0.29, -0.23, cMetal, true);
            G.box(O, T, N, 1.35, 1.75, y, y + 0.85, -0.2, 0.2, cBin, true);
            if ((m & 1) === 0) {   // przechodzień przy ławce, patrzy na wodę
              const px = x + T[0] * -1.6 + N[0] * 0.9, pz = z + T[1] * -1.6 + N[1] * 0.9;
              CROWD_SPOTS.push({ x: px, y: H(px, pz), z: pz, rot: Math.atan2(N[0], N[1]), kid: false });
            }
            G.box(O, T, N, 1.32, 1.78, y + 0.85, y + 0.92, -0.23, 0.23, col('#24282b'), true);
          }
        }
      }
    }
    const g = new THREE.Group(); g.name = 'centrum-wyposazenie';
    if (G.pos.length) { const m = new THREE.Mesh(G.build(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.2 })); m.castShadow = m.receiveShadow = true; g.add(m); }
    if (Gl.pos.length) g.add(new THREE.Mesh(Gl.build(), new THREE.MeshStandardMaterial({ vertexColors: true, emissive: 0xffe2a8, emissiveIntensity: 0.6 })));
    this.group.add(g);
    const cars = this.meta.cars ?? [];
    const boats = this.meta.boats ?? (this.meta.boats = []);
    let sd = 5; const r = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
    for (let x = 10; x <= 64; x += 4.2) for (let z = 74; z <= 116; z += 11) {
      const L = 6.5 + r() * 3.5, W = 2.3 + L * 0.08;
      if (!paved(x, z) || !paved(x, z - L / 2) || !paved(x, z + L / 2) || inBld(x, z, 2) || cars.some((c) => Math.hypot(c[0] - x, c[1] - z) < 4)) continue;
      if (r() < 0.15) continue;
      const tarp = r() < 0.3;
      boats.push([x, z, Math.PI / 2 + (r() - 0.5) * 0.06, L, W, 0.9 + 0.28 * L, tarp ? 40 : 235, tarp ? 90 : 236, tarp ? 200 : 236]);
      if (r() < 0.18) { const px = x + 2.1, pz = z + (r() - 0.5) * 3; CROWD_SPOTS.push({ x: px, y: H(px, pz), z: pz, rot: -Math.PI / 2, kid: false }); }
    }
    const bush: number[] = [];
    for (const b of bl) {
      if (!inA(b.c[0], b.c[1])) continue;
      const cs = Math.cos(b.th), sn = Math.sin(b.th);
      for (let k = 0; k < b.ring.length; k++) {
        const [u0, v0] = b.ring[k], [u1, v1] = b.ring[(k + 1) % b.ring.length], L = Math.hypot(u1 - u0, v1 - v0);
        const nu = (v1 - v0) / (L || 1), nv = -(u1 - u0) / (L || 1);
        for (let t = 1.5; t < L - 1; t += 2.6 + r() * 1.5) {
          let u = u0 + (u1 - u0) * (t / L), v = v0 + (v1 - v0) * (t / L);
          const sgn = pip(b.ring, u + nu * 0.5, v + nv * 0.5) ? -1 : 1; u += nu * 1.1 * sgn; v += nv * 1.1 * sgn;
          const x = b.c[0] + u * cs - v * sn, z = b.c[1] + u * sn + v * cs;
          if (cls(x, z) !== 0 || r() < 0.35) continue;
          const gv = 0.8 + r() * 0.4;
          bush.push(x, z, 1.1 + r() * 0.8, 0.6 + r() * 0.4, 0, 55 * gv, 92 * gv, 38 * gv);
        }
      }
    }
    if (bush.length) this.trees.push(...buildTreesBlock(new Float32Array(bush), bush.length / 8, H));
  }
  /** Zwolnienie pamięci (geometrie, tekstury poza wspólną tablicą GTA). Obiekt nie nadaje się potem do ponownego użycia. */
  dispose() {
    for (const t of this.trees) t.dispose(); for (const f of this.fields) f(); this.trees = []; this.fields = [];
    this.group.parent?.remove(this.group);
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      const mats = m.material ? (Array.isArray(m.material) ? m.material : [m.material]) : [];
      for (const mt of mats) mt.dispose();
      if ((m as any).isInstancedMesh) (o as THREE.InstancedMesh).dispose();
    });
    for (const ch of this.chunks) { ch.lo?.dispose(); ch.hi?.dispose(); }
    this.bRoofTex?.dispose();
    this.dCells.clear();
  }
  private dCells = new Map<string, { cx: number; cz: number; list: Bld[]; g: THREE.Group | null }>();
  private bEnv: THREE.Texture | null = null; private bRoofTex: THREE.Texture | null = null;
  /** Detale budynków (okna, drzwi, gzymsy) w promieniu ~420 m; dalej zwalniane — bez tego duże bloki zjadają pamięć. */
  private updateDetail(cam: THREE.Vector3) {
    let built = 0;
    for (const c of this.dCells.values()) {
      const d = Math.hypot(c.cx - cam.x, c.cz - cam.z) - 181;
      if (!c.g && d < 420 && built < 1) {
        c.g = buildBuildings(c.list, this.bEnv, this.bRoofTex, 'detail'); c.g.name = 'blok-detale'; this.group.add(c.g); built++;
      } else if (c.g && d > 650) {
        this.group.remove(c.g); c.g.traverse((o) => { const m = o as THREE.Mesh; if (m.geometry) m.geometry.dispose(); }); c.g = null;
      }
    }
  }
  private trees: Trees[] = []; private fields: (() => void)[] = [];
  private gtaZone: number[] | null = null; private gtaShore: number[][][] | null = null; private gtaCurbs: number[][][] = []; private gtaCls: ((x: number, z: number) => number) | null = null;
  private mat!: THREE.MeshStandardMaterial;
  private ids: Uint8Array | null = null; private idN = 0; private tintPx: Uint8ClampedArray | null = null;
  private grass: THREE.InstancedMesh | null = null; private grassAt = new THREE.Vector2(1e9, 1e9);
  private gTime = { value: 0 };

  get baseUrl() { return this.base; }
  constructor(private base: string) { this.group.name = 'blok'; }

  get bounds() { return this.meta.bounds; }
  covers(x: number, z: number) { const [x0, z0, x1, z1] = this.meta.bounds; return x >= x0 && x <= x1 && z >= z0 && z <= z1; }
  heightAt(x: number, z: number): number | null {
    if (!this.covers(x, z)) return null;
    const [x0, z0] = this.meta.bounds, n = this.gn, s = this.meta.groundStep;
    const c = Math.min(n - 1.001, Math.max(0, (x - x0) / s)), r = Math.min(n - 1.001, Math.max(0, (z - z0) / s));
    const ci = Math.floor(c), ri = Math.floor(r), fc = c - ci, fr = r - ri, H = this.H;
    const h00 = H[ri * n + ci], h01 = H[ri * n + ci + 1], h10 = H[(ri + 1) * n + ci], h11 = H[(ri + 1) * n + ci + 1];
    return (h00 * (1 - fc) + h01 * fc) * (1 - fr) + (h10 * (1 - fc) + h11 * fc) * fr;
  }

  async load(env: THREE.Texture | null, aniso: number) {
    const url = (f: string) => `${this.base}/${f}`;
    this.meta = await (await fetch(url('meta.json'))).json();
    const gb = new Int16Array(await inflateBuf(await (await fetch(url('ground.bin'))).arrayBuffer()));
    this.gn = this.meta.gn; this.H = new Float32Array(gb.length); for (let i = 0; i < gb.length; i++) this.H[i] = gb[i] / 100;
    if (MAP_OPT.seabed != null) for (let i = 0; i < this.H.length; i++) if (this.H[i] < MAP_OPT.cut) this.H[i] = MAP_OPT.seabed;
    const ld = (f: string) => new Promise<THREE.Texture>((res, rej) => new THREE.TextureLoader().load(url(f), res, undefined, rej));
    const [tMat0, tTint] = await Promise.all([ld('mat.png'), ld('tint.jpg')]);
    // mapa materiałów: jeden kanał zamiast RGBA (4× mniej pamięci GPU), kopia w RAM tylko do trawy
    const mi = tMat0.image as HTMLImageElement, MW = mi.width, mb = new Uint8Array(MW * MW);
    { const c = document.createElement('canvas'); c.width = MW; c.height = Math.min(512, MW); const x = c.getContext('2d', { willReadFrequently: true })!;
      for (let y = 0; y < MW; y += c.height) { x.clearRect(0, 0, MW, c.height); x.drawImage(mi, 0, -y); const px = x.getImageData(0, 0, MW, c.height).data; for (let i = 0, e = Math.min(px.length / 4, (MW - y) * MW); i < e; i++) mb[y * MW + i] = px[i * 4]; }
      c.width = c.height = 1; }
    this.idN = QUALITY.mobile ? MW >> 1 : MW;
    if (this.idN === MW) this.ids = mb; else { const q = this.idN; this.ids = new Uint8Array(q * q); for (let r = 0; r < q; r++) for (let c = 0; c < q; c++) this.ids[r * q + c] = mb[r * 2 * MW + c * 2]; }
    const tMat = new THREE.DataTexture(mb, MW, MW, THREE.RedFormat, THREE.UnsignedByteType); tMat.unpackAlignment = 1; tMat.magFilter = tMat.minFilter = THREE.NearestFilter; tMat.colorSpace = THREE.NoColorSpace; tMat.needsUpdate = true;
    if (QUALITY.mobile) tMat.onUpdate = () => { (tMat.image as { data: unknown }).data = null; };
    tTint.flipY = false; tTint.needsUpdate = true;
    tTint.colorSpace = THREE.SRGBColorSpace; tTint.anisotropy = aniso;
    const [x0, z0, x1] = this.meta.bounds, size = x1 - x0;
    this.mat = new THREE.MeshStandardMaterial({ roughness: 0.95 });
    const u = { tMat: { value: tMat }, tTint: { value: tTint }, uB: { value: new THREE.Vector4(x0, z0, size, 0) }, uMatN: { value: size / this.meta.matStep } };
    this.mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, u);
      sh.vertexShader = 'varying vec3 vGW;\n' + sh.vertexShader.replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n vGW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = GROUND_F + sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n' + GROUND_C);
    };
    this.mat.customProgramCacheKey = () => 'blok-grunt';
    // fragmenty gruntu 128 m (blisko co 1 m, daleko co 4 m)
    const C = 128, nc = Math.round(size / C);
    this.aniso = aniso; this.url = url; this.photo = !!this.meta.photo;
    for (let j = 0; j < nc; j++) for (let i = 0; i < nc; i++) this.chunks.push({ lod: {}, cx: x0 + (i + 0.5) * C, cz: z0 + (j + 0.5) * C, i, j, mat: null, lo: null, hi: null, hiLoading: false, tPhoto: { value: null } });
    // strefa „GTA”: własne materiały, bez zdjęcia i bez wygenerowanych budynków/aut/łodzi
    let gtaU: Record<string, { value: unknown }> | null = null;
    const gj = await fetch(url('gta.json')).then((r) => (r.ok ? r.json() : null)).catch(() => null) as { zone: number[]; step: number; shore: number[][][]; curbs?: number[][][]; layers: string[] } | null;
    if (gj) {
      const [zx0, zx1, zz0, zz1] = gj.zone, inZ = (x: number, z: number) => x >= zx0 && x <= zx1 && z >= zz0 && z <= zz1;
      const M = this.meta;
      // budynki zostają — w strefie dachy bez zdjęcia (czysty kolor + faktura), jak w grze
      for (const b of M.buildings) if (inZ(b.c[0], b.c[1])) delete (b as { atl?: unknown }).atl;
      M.quays = M.quays.filter((q) => !q.some((p) => inZ(p[0], p[1])));
      this.gtaZone = gj.zone; this.gtaShore = gj.shore; this.gtaCurbs = gj.curbs ?? [];
      // mapa klas strefy: tylko kanał R (oszczędność pamięci: 1 bajt/piksel)
      const gimg0 = await new Promise<HTMLImageElement>((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = THREE.DefaultLoadingManager.resolveURL(url('gta.png')); });
      const GW = gimg0.width, GH = gimg0.height, gd = new Uint8Array(GW * GH);
      { const c2 = document.createElement('canvas'); c2.width = GW; c2.height = GH; const x2 = c2.getContext('2d', { willReadFrequently: true })!; x2.drawImage(gimg0, 0, 0);
        const rgba = x2.getImageData(0, 0, GW, GH).data; for (let i = 0; i < gd.length; i++) gd[i] = rgba[i * 4]; c2.width = c2.height = 1; }
      const tG = new THREE.DataTexture(gd, GW, GH, THREE.RedFormat, THREE.UnsignedByteType);
      tG.magFilter = tG.minFilter = THREE.NearestFilter; tG.generateMipmaps = false; tG.colorSpace = THREE.NoColorSpace; tG.needsUpdate = true;
      const tL = await (gtaLayers ??= (async () => {
      const imgs = await Promise.all(gj.layers.map((n) => new Promise<HTMLImageElement>((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = THREE.DefaultLoadingManager.resolveURL(url(`../../tex/gta_${n}.jpg`)); })));
      const TS = QUALITY.mobile ? 512 : 1024, cv = document.createElement('canvas'); cv.width = cv.height = TS; const cx = cv.getContext('2d', { willReadFrequently: true })!;
      const data = new Uint8Array(TS * TS * 4 * imgs.length);
      imgs.forEach((im, k) => { cx.drawImage(im, 0, 0, TS, TS); data.set(cx.getImageData(0, 0, TS, TS).data, k * TS * TS * 4); });
      const tL = new THREE.DataArrayTexture(data, TS, TS, imgs.length);
      tL.wrapS = tL.wrapT = THREE.RepeatWrapping; tL.minFilter = THREE.LinearMipmapLinearFilter; tL.magFilter = THREE.LinearFilter;
      tL.generateMipmaps = true; tL.colorSpace = THREE.SRGBColorSpace; tL.anisotropy = aniso; tL.needsUpdate = true;
      tL.onUpdate = () => { (tL.image as { data: unknown }).data = null; };      // po wysłaniu na GPU kopia w RAM niepotrzebna
      return tL;
      })());
      gtaU = { tG: { value: tG }, tL: { value: tL }, uZ: { value: new THREE.Vector4(zx0, zz0, zx1, zz1) }, uGs: { value: gj.step }, uGn: { value: new THREE.Vector2(GW, GH) } };
      this.gtaCls = (x: number, z: number) => { const i = Math.floor((x - zx0) / gj.step), j = Math.floor((z - zz0) / gj.step); if (i < 0 || j < 0 || i >= GW || j >= GH) return 255; return gd[j * GW + i]; };
      // strefa na cały blok: bez zdjęć gruntu (mniej pamięci), materiały GTA na gruncie proceduralnym
      const [bx0, bz0, bx1, bz1] = this.meta.bounds;
      if (zx0 <= bx0 && zx1 >= bx1 && zz0 <= bz0 && zz1 >= bz1) {
        this.photo = false;
        const gU = gtaU;
        this.mat.onBeforeCompile = (sh) => {
          Object.assign(sh.uniforms, u, gU);
          sh.vertexShader = 'varying vec3 vGW;\n' + sh.vertexShader.replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n vGW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
          sh.fragmentShader = GROUND_F + GTA_F + sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n' + GROUND_C + '{ vec3 gPh = diffuseColor.rgb;\n' + GTA_C.replace('diffuseColor.rgb = gPh * 0.8;', 'diffuseColor.rgb = gPh * 0.95;') + '}');
        };
        this.mat.customProgramCacheKey = () => 'blok-grunt-gta';
      }
    }
    if (this.photo) {
      // zdjęcie gruntu: wszystkie fragmenty w niskiej rozdzielczości od razu (0.5 m), wysoka (0.125 m) przy kamerze
      await Promise.all(this.chunks.map(async (ch) => {
        const t = await ld(`lo/${ch.i}_${ch.j}.jpg`); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.flipY = false; t.needsUpdate = true;
        ch.lo = t; ch.tPhoto.value = t;
        const m = new THREE.MeshStandardMaterial({ roughness: 0.95 });
        const uC = { value: new THREE.Vector3(x0 + ch.i * C, z0 + ch.j * C, C) };
        m.onBeforeCompile = (sh) => {
          Object.assign(sh.uniforms, u, { tPhoto: ch.tPhoto, uC });
          sh.vertexShader = 'varying vec3 vGW;\n' + sh.vertexShader.replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n vGW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
          if (gtaU) Object.assign(sh.uniforms, gtaU);
          sh.fragmentShader = GROUND_F + (gtaU ? GTA_F : '') + sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n' + PHOTO_C + (gtaU ? GTA_C : ''))
            .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += gPh * 0.32;');
        };
        m.customProgramCacheKey = () => gtaU ? 'blok-grunt-foto-gta' : 'blok-grunt-foto';
        ch.mat = m;
      }));
    }
    let roofTex: THREE.Texture | null = null;
    if (this.meta.photo && this.photo) { roofTex = await ld('roofs.jpg'); roofTex.colorSpace = THREE.SRGBColorSpace; roofTex.flipY = false; roofTex.anisotropy = aniso; roofTex.needsUpdate = true; }
    // budynki: bryły (ściany, dachy) dla całego bloku; okna, drzwi i detale tylko w komórkach 256 m blisko kamery
    this.group.add(buildBuildings(this.meta.buildings, env, roofTex, 'shell'));
    this.bEnv = env; this.bRoofTex = roofTex;
    for (const b of this.meta.buildings) {
      const k = `${Math.floor(b.c[0] / 256)}_${Math.floor(b.c[1] / 256)}`;
      let c = this.dCells.get(k); if (!c) { c = { cx: (Math.floor(b.c[0] / 256) + 0.5) * 256, cz: (Math.floor(b.c[1] / 256) + 0.5) * 256, list: [], g: null }; this.dCells.set(k, c); }
      c.list.push(b);
    }
    this.group.add(buildSigns(this.meta.buildings, (x, z) => this.heightAt(x, z) ?? 0));
    this.group.add(buildWallSigns(this.meta.buildings));
    this.group.add(buildTerraces(this.meta.buildings));
    const td = new Float32Array(await inflate64(this.meta.trees));
    this.trees.push(...buildTreesBlock(td, this.meta.ntrees, (x, z) => this.heightAt(x, z) ?? 0));
    const rd = buildRoads(this.meta.roads, (x, z) => this.heightAt(x, z) ?? 0, this.photo); for (const m of [...rd.children]) if ((m as THREE.Mesh).isMesh) splitCells(m as THREE.Mesh, 160, 330);
    this.group.add(rd);
    if (this.gtaShore && this.gtaCls) {
      // nabrzeże betonowe tam, gdzie od lądu jest utwardzona nawierzchnia
      const q: [number, number, number][][] = [];
      for (const line of this.gtaShore) {
        let cur: [number, number, number][] = [];
        for (let k = 0; k < line.length; k++) {
          const [x, z] = line[k], [px, pz] = line[Math.max(0, k - 1)], [nx, nz] = line[Math.min(line.length - 1, k + 1)];
          let tx = nx - px, tz = nz - pz; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
          const s1 = this.gtaCls(x - tz * 2.5, z + tx * 2.5), s2 = this.gtaCls(x + tz * 2.5, z - tx * 2.5);
          const land = s1 === 255 ? s2 : s1;
          if (land >= 1 && land <= 3) cur.push([x, z, Math.max(0.75, this.heightAt(x, z) ?? 0.8)]);
          else { if (cur.length > 2) q.push(cur); cur = []; }
        }
        if (cur.length > 2) q.push(cur);
      }
      this.group.add(buildQuays(q));
    }
    this.group.add(buildQuays(this.meta.quays));
    if (this.gtaCurbs.length) {
      // krawężniki betonowe 20 x 15 cm
      // InstancedMesh: jeden prostopadłościan i macierze zamiast ~80 MB wierzchołków na blok
      const list: THREE.Matrix4[] = [];
      for (const line of this.gtaCurbs) for (let k = 0; k < line.length - 1; k++) {
        const [ax, az] = line[k], [bx, bz] = line[k + 1], L = Math.hypot(bx - ax, bz - az); if (L < 0.05 || L > 4) continue;
        const tx = (bx - ax) / L, tz = (bz - az) / L, y = this.heightAt((ax + bx) / 2, (az + bz) / 2) ?? 0, w = L + 0.04;
        list.push(new THREE.Matrix4().set(tx * w, 0, -tz * 0.2, (ax + bx) / 2, 0, 0.24, 0, y + 0.02, tz * w, 0, tx * 0.2, (az + bz) / 2, 0, 0, 0, 1));
      }
      if (list.length) {
        const m = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: col('#b9b6ae'), roughness: 0.85 }), list.length);
        list.forEach((mx, k) => m.setMatrixAt(k, mx)); m.computeBoundingSphere(); m.name = 'gta-krawezniki'; this.fields.push(toField('krawezniki', m, 75));
      }
    }
    for (const q of this.group.children.filter((o) => o.name === 'blok-nabrzeza')) for (const m of [...q.children]) if ((m as THREE.Mesh).isMesh) { m.layers.enable(1); splitCells(m as THREE.Mesh, 200, 900); }
    this.addCentrumProps();
    const ls = buildLandStuff(this.meta, (x, z) => this.heightAt(x, z) ?? 0);
    ls.children.filter((o) => (o as THREE.InstancedMesh).isInstancedMesh).forEach((o, k) => this.fields.push(toField('lad-' + ls.children.length + '-' + k, o as THREE.InstancedMesh, 420, { shadow: true, mirror: true, cell: 80 })));
    this.group.add(ls);
    // piksele map materiałów i koloru (do rozsiewania kępek trawy)
    const px = (img: HTMLImageElement | ImageBitmap, w = img.width) => { const c = document.createElement('canvas'); c.width = w; c.height = Math.round(img.height * w / img.width); const x = c.getContext('2d', { willReadFrequently: true })!; x.imageSmoothingEnabled = w !== img.width && w <= 512; x.drawImage(img, 0, 0, c.width, c.height); return x.getImageData(0, 0, img.width, img.height).data; };
    this.tintPx = px(tTint.image as HTMLImageElement, 512);
    const gm = new THREE.MeshStandardMaterial({ map: grassTex(), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.95 });
    gm.onBeforeCompile = (sh) => {
      sh.uniforms.uGT = this.gTime;
      sh.vertexShader = 'uniform float uGT;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vec4 iw = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);\n transformed.xz += position.y * position.y * 0.12 * vec2(sin(uGT * 1.7 + iw.x * 0.3 + iw.z * 0.2), cos(uGT * 1.3 + iw.z * 0.25));');
    };
    gm.customProgramCacheKey = () => 'blok-trawa';
    this.grass = new THREE.InstancedMesh(tuftGeo(), gm, 70000);
    this.grass.count = 0; this.grass.frustumCulled = false; this.grass.receiveShadow = true; this.grass.name = 'blok-trawa';
    this.grass.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.group.add(this.grass);
    freeAfterUpload(this.group);
  }

  private super: THREE.Mesh[] = [];
  private chunkMesh(i: number, j: number, step: number, C = 128) {
    const [x0, z0] = this.meta.bounds, n = this.gn, s0 = this.meta.groundStep;
    // zewnętrzny pierścień = fartuch w dół (zakrywa szczeliny między gęstościami); oczka całe pod wodą pomijamy
    const k = step / s0, m = Math.round(C / step) + 3;
    const pos = new Float32Array(m * m * 3), nor = new Float32Array(m * m * 3);
    const at = (c: number, r: number) => this.H[Math.min(n - 1, r) * n + Math.min(n - 1, c)];
    const c0 = Math.round((i * C) / s0), r0 = Math.round((j * C) / s0);
    for (let r = 0; r < m; r++) for (let c = 0; c < m; c++) {
      const rim = r === 0 || c === 0 || r === m - 1 || c === m - 1;
      const gc = c0 + Math.min(m - 3, Math.max(0, c - 1)) * k, gr = r0 + Math.min(m - 3, Math.max(0, r - 1)) * k, o = (r * m + c) * 3;
      pos[o] = x0 + gc * s0; pos[o + 1] = at(gc, gr) - (rim ? 0.6 + step * 0.2 : 0); pos[o + 2] = z0 + gr * s0;
      const dx = (at(Math.min(n - 1, gc + 1), gr) - at(Math.max(0, gc - 1), gr)) / (2 * s0), dz = (at(gc, Math.min(n - 1, gr + 1)) - at(gc, Math.max(0, gr - 1))) / (2 * s0);
      const l = Math.hypot(dx, 1, dz); nor[o] = -dx / l; nor[o + 1] = 1 / l; nor[o + 2] = -dz / l;
    }
    const all = new Uint32Array((m - 1) * (m - 1) * 6); let t = 0;
    for (let r = 0; r < m - 1; r++) for (let c = 0; c < m - 1; c++) {
      const a = r * m + c, b = a + 1, d = a + m, e = d + 1;
      if (pos[a * 3 + 1] < -1 && pos[b * 3 + 1] < -1 && pos[d * 3 + 1] < -1 && pos[e * 3 + 1] < -1) continue;
      all[t++] = a; all[t++] = d; all[t++] = b; all[t++] = b; all[t++] = d; all[t++] = e;
    }
    const idx = all.slice(0, t);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.computeBoundingSphere();
    const ch = C === 128 ? this.chunks.find((c) => c.i === i && c.j === j) : undefined;
    const me = new THREE.Mesh(g, ch?.mat ?? this.mat); me.receiveShadow = true; me.name = `blok-grunt-${i}-${j}-${step}`;
    freeAfterUpload(me);
    this.group.add(me);
    return me;
  }

  private scatterGrass(cx: number, cz: number) {
    const g = this.grass!, ids = this.ids!, tp = this.tintPx!, [x0, z0, x1] = this.meta.bounds, size = x1 - x0;
    const MN = this.idN, idS = size / MN, TN = Math.round(Math.sqrt(tp.length / 4));
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), col = new THREE.Color(), p = new THREE.Vector3(), sc = new THREE.Vector3();
    let n = 0; const R = 95, st = 0.75;
    for (let z = Math.floor((cz - R) / st) * st; z < cz + R && n < g.instanceMatrix.count; z += st) {
      for (let x = Math.floor((cx - R) / st) * st; x < cx + R; x += st) {
        const h1 = hash(x * 1.7, z * 2.3), h2 = hash(z * 3.1, x * 0.7);
        const px = x + (h1 - 0.5) * st, pz = z + (h2 - 0.5) * st;
        const d2 = (px - cx) ** 2 + (pz - cz) ** 2; if (d2 > R * R) continue;
        if (px < x0 || pz < z0 || px >= x1 || pz >= z0 + size) continue;
        const id = ids[Math.floor((pz - z0) / idS) * MN + Math.floor((px - x0) / idS)];
        const dens = id === 9 ? 0.9 : id === 1 ? 0.25 : 0;          // kępki tylko na mokradłach i wysokiej łące
        if (hash(px, pz) > dens * (1 - Math.sqrt(d2) / R * 0.6)) continue;
        const y = this.heightAt(px, pz) ?? 0; if (y < 0.05) continue;
        const ht = (id === 0 ? 0.22 : id === 9 ? 0.9 : 0.55) * (0.7 + 0.6 * h2);
        e.set(0, h1 * 6.28, 0); q.setFromEuler(e); p.set(px, y - 0.03, pz); sc.set(0.8 + h1 * 0.6, ht, 0.8 + h1 * 0.6);
        g.setMatrixAt(n, m4.compose(p, q, sc));
        const ti = (Math.floor((pz - z0) / size * TN) * TN + Math.floor((px - x0) / size * TN)) * 4;
        if (2 * tp[ti + 1] - tp[ti] - tp[ti + 2] < 26) continue;            // tylko tam, gdzie na zdjęciu jest zieleń
        col.setRGB(tp[ti] / 255, tp[ti + 1] / 255, tp[ti + 2] / 255, THREE.SRGBColorSpace);
        const l = 0.3 * col.r + 0.59 * col.g + 0.11 * col.b; col.multiplyScalar(Math.min(2.6, 0.24 / Math.max(0.02, l))).lerp(new THREE.Color(0.3, 0.4, 0.14), 0.35);
        g.setColorAt(n, col);
        n++;
      }
    }
    g.count = n; g.instanceMatrix.needsUpdate = true; if (g.instanceColor) g.instanceColor.needsUpdate = true;
  }

  /** Wybór gęstości fragmentów gruntu wg odległości od kamery. */
  update(cam: THREE.Vector3) {
    this.updateDetail(cam);
    this.gTime.value = performance.now() / 1000;
    if (this.grass) {
      const gy = this.heightAt(cam.x, cam.z);
      if (gy != null && cam.y - gy < 120) {
        if (Math.hypot(cam.x - this.grassAt.x, cam.z - this.grassAt.y) > 18) { this.grassAt.set(cam.x, cam.z); this.scatterGrass(cam.x, cam.z); }
        this.grass.visible = true;
      } else this.grass.visible = false;
    }
    // daleko: jedna rzadka siatka na 4×4 fragmenty zamiast szesnastu (mniej poleceń rysowania)
    const C4 = 512, [bx0, bz0, bx1] = this.meta.bounds, n4 = Math.ceil((bx1 - bx0) / C4), far4 = new Uint8Array(n4 * n4);
    for (let b = 0; b < n4; b++) for (let a = 0; a < n4; a++) {
      const x0 = bx0 + a * C4, z0 = bz0 + b * C4, dd = Math.hypot(Math.max(x0 - cam.x, 0, cam.x - x0 - C4), Math.max(z0 - cam.z, 0, cam.z - z0 - C4)), k = b * n4 + a, on = dd > 620 + cam.y;
      if (on && !this.super[k]) this.super[k] = this.chunkMesh(a, b, 8, C4);
      if (this.super[k]) this.super[k].visible = on; far4[k] = on ? 1 : 0;
    }
    let built = this.chunks.some((c) => c.lod[8] || c.lod[4]) ? 0 : -1e9;
    for (const ch of this.chunks) {
      const d = Math.hypot(cam.x - ch.cx, cam.z - ch.cz) - 90;
      const step = d < (QUALITY.mobile ? -40 : 0) + cam.y * 0.5 ? 1 : d < 230 + cam.y ? 2 : d < 800 ? 4 : 8;
      if (far4[Math.floor(ch.j / 4) * n4 + Math.floor(ch.i / 4)]) { for (const k of [1, 2, 4, 8]) if (ch.lod[k]) ch.lod[k]!.visible = false; continue; }
      if (!ch.lod[step] && built++ < 6) ch.lod[step] = this.chunkMesh(ch.i, ch.j, step);
      const show = ch.lod[step] ? step : [8, 4, 2, 1].find((k) => ch.lod[k]) ?? 0;
      if (this.photo) {
        // zdjęcie 0.125 m do ~260 m od kamery, dalej 0.5 m
        const hiNear = d < 170 + cam.y * 0.8;
        const z = this.gtaZone, inGta = !!z && ch.cx - 64 >= z[0] && ch.cx + 64 <= z[1] && ch.cz - 64 >= z[2] && ch.cz + 64 <= z[3];
        if (hiNear && !inGta && !ch.hi && !ch.hiLoading) {
          ch.hiLoading = true;
          new THREE.TextureLoader().load(this.url(`hi/${ch.i}_${ch.j}.jpg`), (t) => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = this.aniso; t.flipY = false; t.needsUpdate = true; ch.hi = t; ch.hiLoading = false; }, undefined, () => { ch.hiFail = (ch.hiFail ?? 0) + 1; ch.hiLoading = ch.hiFail >= 2; });   // brak pliku: najwyżej dwie próby, nie co klatkę
        }
        if (ch.hi && d > 320 + cam.y) { ch.hi.dispose(); ch.hi = null; }
        ch.tPhoto.value = hiNear && ch.hi ? ch.hi : ch.lo;
      }
      for (const k of [1, 2, 4, 8]) if (ch.lod[k]) ch.lod[k]!.visible = k === show;
      if (ch.lod[1] && d > 260) { this.group.remove(ch.lod[1]); ch.lod[1].geometry.dispose(); ch.lod[1] = undefined; }
    }
  }
}
