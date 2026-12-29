import * as THREE from 'three';
import { QUALITY } from '../core/geo';

// Woda przeniesiona z Bety (gra-beta) i dopasowana do jeziora: 8 fal Gerstnera na siatce wokół kamery, dokładna normalna
// na piksel, mapa drobnych zmarszczek, odbicie nieba (kostka HDR) + lustro planarne, blask słońca GGX, piana grzbietów i brzegu.
// Osłona od brzegu: mapa odległości od lądu (128×128, 8 m) liczona po kawałku wokół gracza — fala gaśnie przy brzegu i w porcie.

const NW = 8, G = 9.81, TAU = Math.PI * 2;
/** długość względna, amplituda względna, odchylenie kierunku, faza startowa */
const W0 = [[2.05, 0.55, -0.16, 0], [1.42, 0.8, 0.22, 1.7], [1, 1, -0.05, 3.9], [0.74, 0.78, 0.38, 5.2], [0.53, 0.56, -0.47, 2.4], [0.37, 0.36, 0.71, 0.9], [0.24, 0.22, -0.92, 4.6], [0.15, 0.13, 1.18, 3.1]];
const SH_N = 128, SH_CELL = 8, SH_SIZE = SH_N * SH_CELL, SH_MAX = 96;     // mapa brzegu: 1024 m, odległość do 96 m
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

const WAVES = /* glsl */`
#define NW ${NW}
uniform vec4 uWaveA[NW]; uniform vec4 uWaveB[NW]; uniform vec4 uWaveC[NW];
uniform vec2 uCenter; uniform sampler2D uShore; uniform vec4 uShoreBox;
float shoreDist(vec2 p){
  vec2 uv = (p - uShoreBox.xy) / uShoreBox.zw + 0.5;
  vec2 e = smoothstep(0.0, 0.06, uv) * smoothstep(0.0, 0.06, 1.0 - uv);
  return mix(${SH_MAX.toFixed(1)}, texture2D(uShore, uv).r * ${SH_MAX.toFixed(1)}, e.x * e.y);
}
float shelterAt(float sd){ return 0.10 + 0.90 * smoothstep(0.0, 70.0, sd); }
float waveFade(int i, float d){ float e = uWaveB[i].w; return 1.0 - smoothstep(e * 0.55, e, d); }
vec3 gerstnerDisp(vec2 rest, float distC, float sh){
  vec3 d = vec3(0.0);
  for(int i = 0; i < NW; i++){
    vec4 a = uWaveA[i]; vec4 b = uWaveB[i];
    float f = sh * waveFade(i, distC), th = a.z * dot(a.xy, rest - uCenter) + b.x;
    d.xz += a.xy * (b.y * cos(th) * f); d.y += a.w * sin(th) * f;
  }
  return d;
}
`;
const VERT = /* glsl */`
#include <common>
#include <shadowmap_pars_vertex>
${WAVES}
varying vec3 vWorld; varying vec2 vRest; varying float vDistC; varying float vShore;
void main(){
  vec4 rest4 = modelMatrix * vec4(position, 1.0);
  vec2 rest = rest4.xz; float distC = length(rest - uCenter);
  vShore = shoreDist(rest);
  vec4 worldPosition = vec4(rest4.xyz + gerstnerDisp(rest, distC, shelterAt(vShore)), 1.0);
  vWorld = worldPosition.xyz; vRest = rest; vDistC = distC;
  gl_Position = projectionMatrix * viewMatrix * worldPosition;
  vec3 transformedNormal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
  #include <shadowmap_vertex>
}`;
const FRAG = /* glsl */`
#include <common>
#include <packing>
#include <bsdfs>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
${WAVES}
uniform float uTime; uniform sampler2D uDetail; uniform float uDetailStrength; uniform vec2 uFlowOff;
uniform samplerCube uSkyCube; uniform sampler2D uMirror; uniform mat4 uMirrorMatrix; uniform float uMirrorOn;
uniform vec3 uSunDir; uniform vec3 uSunColor; uniform vec3 uAmbient; uniform vec3 uDeep; uniform vec3 uScatter; uniform vec3 uFogColor; uniform float uFogDensity;
uniform float uHs; uniform float uFoamZ; uniform float uFoamGain;
uniform vec4 uBoat; uniform float uBoatFoam; uniform vec3 uBoatDim; uniform vec4 uSquall[3];
uniform float uHullOn; uniform mat4 uHullInv; uniform vec2 uHullZ; uniform vec3 uHull[24];
varying vec3 vWorld; varying vec2 vRest; varying float vDistC; varying float vShore;
// punkt tafli wewnatrz kadluba: nie rysujemy wody (nie zalewa kokpitu)
bool insideHull(vec3 w){
  vec3 p = (uHullInv * vec4(w, 1.0)).xyz;
  float s = (p.z - uHullZ.x) / (uHullZ.y - uHullZ.x);
  if(s <= 0.0 || s >= 1.0) return false;
  float f = s * 23.0; int i = int(floor(f)); int j = min(i + 1, 23);
  vec3 h = mix(uHull[i], uHull[j], f - float(i));
  float q = abs(p.x) / max(h.x, 0.01);
  if(q >= 0.985) return false;
  return p.y < h.y - 0.01 && p.y > h.z + (h.y - h.z) * pow(q, 2.6);
}
void main(){
  if(uHullOn > 0.5 && vDistC < 200.0 && insideHull(vWorld)) discard;
  float sh = shelterAt(vShore);
  vec2 r = vRest - uCenter;
  float hx = 0.0, hz = 0.0, hgt = 0.0, jxx = 1.0, jzz = 1.0, jxz = 0.0, lxx = 1.0, lzz = 1.0, lxz = 0.0, kq2 = 0.0;
  for(int i = 0; i < NWF; i++){
    vec4 a = uWaveA[i]; vec4 b = uWaveB[i]; vec4 cc = uWaveC[i];
    float f = sh * waveFade(i, vDistC), th = a.z * dot(a.xy, r) + b.x, s = sin(th), c = cos(th);
    float ka = a.z * a.w * f, kq = a.z * b.y * f;
    hx += a.x * ka * c; hz += a.y * ka * c; hgt += a.w * s * f;
    jxx -= kq * a.x * a.x * s; jzz -= kq * a.y * a.y * s; jxz -= kq * a.x * a.y * s; kq2 += kq * kq;
    float s2 = s * cc.x + c * cc.y;
    lxx -= kq * a.x * a.x * s2; lzz -= kq * a.y * a.y * s2; lxz -= kq * a.x * a.y * s2;
  }
  float J = jxx * jzz - jxz * jxz, Jl = lxx * lzz - lxz * lxz;
  vec3 n = normalize(vec3(hz * jxz - jzz * hx, J, jxz * hx - hz * jxx));
  vec3 toCam = cameraPosition - vWorld; float dist = length(toCam); vec3 V = toCam / dist;
  // szkwaly: ciemne plamy na wodzie
  float sq = 0.0;
  for(int i = 0; i < 3; i++){ vec4 q = uSquall[i]; sq += q.w * (1.0 - smoothstep(q.z * 0.35, q.z, length((vWorld.xz - q.xy) * vec2(1.0, 1.0)))); }
  sq = clamp(sq, 0.0, 1.0);
  // drobne zmarszczki plynace z wiatrem
  vec2 q2 = vec2(0.292 * vRest.x - 0.956 * vRest.y, 0.956 * vRest.x + 0.292 * vRest.y);
  vec4 t1 = texture2D(uDetail, (vRest + uFlowOff) * 0.085), t2 = texture2D(uDetail, q2 * 0.031 + uFlowOff.yx * 0.021), t3 = texture2D(uDetail, vRest * 0.0061 - uFlowOff * 0.0035);
  vec2 g2 = t2.xy * 2.0 - 1.0;
  vec2 slope = (t1.xy * 2.0 - 1.0) * 0.55 + vec2(0.292 * g2.x + 0.956 * g2.y, -0.956 * g2.x + 0.292 * g2.y) * 0.8 + (t3.xy * 2.0 - 1.0) * 0.35;
  float dStr = uDetailStrength * mix(1.0, 0.3, smoothstep(30.0, 900.0, dist)) * (1.0 + 1.4 * sq) * (0.45 + 0.55 * sh);
  n = normalize(n - vec3(slope.x, 0.0, slope.y) * dStr);
  float NdV = max(dot(n, V), 0.02);
  // odbicia: niebo + lustro planarne
  vec3 R = reflect(-V, n); R.y = abs(R.y) + 0.02;
  float lod = 0.5 + 3.5 * smoothstep(15.0, 700.0, dist);
  vec3 sky = min(textureLod(uSkyCube, vec3(-R.x, R.y, R.z), lod).rgb, vec3(6.0));
  vec3 refl = sky;
  if(uMirrorOn > 0.5){
    vec4 mc = uMirrorMatrix * vec4(vWorld.x, 0.0, vWorld.z, 1.0);
    if(mc.w > 0.0){
      vec2 muv = mc.xy / mc.w + n.xz * vec2(0.05, 0.10) * (0.25 + 8.0 / (dist + 12.0));
      vec4 m = texture2D(uMirror, clamp(muv, 0.002, 0.998));
      float mk = 0.86 * mix(1.0, 0.5, clamp(uHs * sh / 1.4, 0.0, 1.0)) * (1.0 - 0.4 * clamp(length(slope) * dStr * 2.0, 0.0, 1.0));
      refl = mix(sky, sky * (1.0 - m.a) + m.rgb, mk);
    }
  }
  float fres = (0.02 + 0.98 * pow(1.0 - NdV, 5.0)) * mix(1.0, 0.72, smoothstep(60.0, 1500.0, dist));
  #ifdef SHADOW_WATER
    float shadow = getShadowMask();
  #else
    float shadow = 1.0;
  #endif
  float sunUp = clamp(uSunDir.y * 1.6 + 0.08, 0.0, 1.0); vec3 sunLit = uSunColor * shadow;
  float crest = smoothstep(-0.25, 0.95, hgt / max(uHs, 0.08)), toSun = pow(max(dot(uSunDir, -V) * 0.5 + 0.5, 0.0), 5.0);
  // przy brzegu plytko: jasniejsza, bardziej zielona ton
  float shallow = 1.0 - smoothstep(0.0, 26.0, vShore);
  vec3 body = mix(uDeep, vec3(0.055, 0.075, 0.045), shallow * 0.7) * (uAmbient + sunLit * sunUp * 0.55)
    + uScatter * (uAmbient * (0.10 + 0.18 * crest) + sunLit * (0.05 * sunUp + crest * (0.06 + 0.55 * toSun)));
  // rozblysk slonca (GGX)
  vec3 Hh = normalize(uSunDir + V); float NdH = max(dot(n, Hh), 0.0), VdH = max(dot(V, Hh), 0.0);
  float rough = mix(0.05, 0.19, smoothstep(8.0, 800.0, dist)) * (1.0 + 0.8 * sq), a2 = rough * rough, dd = NdH * NdH * (a2 - 1.0) + 1.0;
  float D = a2 / (PI * dd * dd), Fs = 0.02 + 0.98 * pow(1.0 - VdH, 5.0);
  vec3 col = mix(body, refl, fres) + sunLit * min(D * Fs * 0.25 / max(NdV, 0.12), 26.0);
  col *= 1.0 - 0.30 * sq;
  // piana: grzbiety (jakobian), brzeg, kadlub
  vec4 fa = texture2D(uDetail, (vRest + uFlowOff) * 0.19), fb = texture2D(uDetail, q2 * 0.61 + 0.37);
  float lace = clamp(0.25 + fa.a * 0.45 + fb.a * 0.40 + (fb.b - 0.5) * 0.9 + (fa.b - 0.5) * 0.7, 0.0, 1.0), sig = sqrt(kq2 * 0.5) + 1e-4;
  float crestFoam = smoothstep(uFoamZ, uFoamZ + 0.85, (1.0 - J) / sig + (t3.z - 0.5) * 0.9) + 0.6 * smoothstep(uFoamZ, uFoamZ + 1.05, (1.0 - Jl) / sig + (t3.z - 0.5) * 0.9);
  crestFoam *= uFoamGain * smoothstep(0.30, 0.85, sh);
  float swash = 0.5 + 0.5 * sin(vShore * 1.1 - uTime * 1.15 + t3.z * 5.0);
  float shoreFoam = (1.0 - smoothstep(0.0, 5.0, vShore)) * (0.10 + 0.25 * swash) * step(vDistC, 480.0);
  vec2 bp = vWorld.xz - uBoat.xy; float lon = dot(bp, uBoat.zw), lat = dot(bp, vec2(uBoat.w, -uBoat.z));
  float e = length(vec2(lat / uBoatDim.x, (lon - uBoatDim.z) / uBoatDim.y));
  float hullFoam = smoothstep(0.62, 0.95, e) * (1.0 - smoothstep(0.98, 1.38, e)) * uBoatFoam;
  float foamRaw = clamp(crestFoam + shoreFoam + hullFoam, 0.0, 1.4), laceS = mix(lace, 1.0, clamp((foamRaw - 0.55) * 1.4, 0.0, 0.85));
  float foam = clamp(foamRaw * (0.42 + 0.85 * laceS) - (1.0 - laceS) * 0.12, 0.0, 1.0);
  col = mix(col, vec3(0.93) * (uAmbient * 0.30 + sunLit * (0.10 + 0.24 * max(dot(n, uSunDir), 0.0))), foam);
  col = mix(col, uFogColor, 1.0 - exp(-uFogDensity * uFogDensity * dist * dist));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

function rng(n: number) { return () => { n |= 0; n = (n + 1831565813) | 0; let e = Math.imul(n ^ (n >>> 15), 1 | n); e = (e + Math.imul(e ^ (e >>> 7), 61 | e)) ^ e; return ((e ^ (e >>> 14)) >>> 0) / 4294967296; }; }

/** Kafelkowana mapa zmarszczek: rg = nachylenie, b = wysokość, a = koronka piany (Worley). */
function detailTexture(n: number, aniso: number) {
  const r = rng(20261111), S: { kx: number; ky: number; a: number; ph: number }[] = [];
  for (let i = 0; i < 44; i++) {
    const k = 2 + Math.pow(r(), 1.6) * 30, t = (r() - 0.5) * Math.PI * 1.35, kx = Math.round(Math.sin(t) * k), ky = Math.round(Math.cos(t) * k);
    if (!kx && !ky) continue;
    S.push({ kx, ky, a: (0.25 + 0.75 * Math.cos(t * 0.5) ** 2) / Math.hypot(kx, ky) ** 1.45, ph: r() * TAU });
  }
  const sn = new Float32Array(n * 8), T = sn.length; for (let i = 0; i < T; i++) sn[i] = Math.sin((i / T) * TAU);
  const H = new Float32Array(n * n), X = new Float32Array(n * n), Y = new Float32Array(n * n); let mh = 1e-6, ms = 1e-6;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    let h = 0, gx = 0, gy = 0;
    for (const s of S) { const p = Math.round(((s.kx * x + s.ky * y) / n + s.ph / TAU) * T), a = sn[((p % T) + T) % T], c = sn[(((p + T / 4) % T) + T) % T]; h += s.a * a; gx += s.a * s.kx * c; gy += s.a * s.ky * c; }
    const o = y * n + x; H[o] = h; X[o] = gx; Y[o] = gy; mh = Math.max(mh, Math.abs(h)); ms = Math.max(ms, Math.abs(gx), Math.abs(gy));
  }
  const worley = (c: number, seed: number) => {
    const q = rng(seed), px = new Float32Array(c * c), py = new Float32Array(c * c), o = new Float32Array(n * n); for (let i = 0; i < c * c; i++) { px[i] = q(); py[i] = q(); }
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const u = (x / n) * c, v = (y / n) * c, iu = Math.floor(u), iv = Math.floor(v); let a = 9, b = 9;
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const k = ((iv + j + c) % c) * c + ((iu + i + c) % c), d = Math.hypot(iu + i + px[k] - u, iv + j + py[k] - v); if (d < a) { b = a; a = d; } else if (d < b) b = d; }
      o[y * n + x] = b - a;
    }
    return o;
  };
  const w1 = worley(9, 7), w2 = worley(23, 91), D = new Uint8Array(n * n * 4);
  for (let i = 0; i < n * n; i++) {
    D[i * 4] = 255 * (0.5 + 0.5 * X[i] / ms); D[i * 4 + 1] = 255 * (0.5 + 0.5 * Y[i] / ms); D[i * 4 + 2] = 255 * (0.5 + 0.5 * H[i] / mh);
    D[i * 4 + 3] = 255 * Math.min(1, (1 - Math.min(w1[i] / 0.22, 1)) * 0.75 + (1 - Math.min(w2[i] / 0.3, 1)) * 0.45);
  }
  const t = new THREE.DataTexture(D, n, n); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = aniso; t.needsUpdate = true;
  return t;
}

/** Siatka: gęsta przy kamerze, dalej oczka rosną geometrycznie aż po horyzont. */
function gridGeometry(d0: number, near: number, grow: number, far: number) {
  const s: number[] = []; let o = 0, r = d0; for (; o < near;) s.push((o += d0)); for (; o < far;) s.push((o += r *= grow));
  const L = [...s.map((v) => -v).reverse(), 0, ...s], n = L.length, P = new Float32Array(n * n * 3), I = new Uint32Array((n - 1) * (n - 1) * 6);
  for (let j = 0, a = 0; j < n; j++) for (let i = 0; i < n; i++, a += 3) { P[a] = L[i]; P[a + 2] = L[j]; }
  for (let j = 0, c = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) { const f = j * n + i, x = f + 1, v = f + n, m = v + 1; I.set([f, v, x, x, v, m], c); c += 6; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setIndex(new THREE.BufferAttribute(I, 1)); return g;
}

const WAKE_N = 72;
export interface HullMask { root: THREE.Object3D; z0: number; z1: number; sections: THREE.Vector3[] }

export class Ocean {
  readonly mesh: THREE.Mesh;
  readonly wake: THREE.Mesh;
  readonly uniforms: any;
  readonly mirrorCam = new THREE.PerspectiveCamera();
  mirrorSize = 0;
  private mirror: THREE.WebGLRenderTarget | null = null;
  private k = new Float32Array(NW); private dx = new Float32Array(NW); private dz = new Float32Array(NW); private amp = new Float32Array(NW); private qa = new Float32Array(NW); private om = new Float32Array(NW); private ph = W0.map((w) => w[3]);
  private from = -1; private tws = 10; private hs = 0.3; private lp = 10; private cx = 0; private cz = 0;
  private d0: number;
  private hull: HullMask | null = null;
  // mapa brzegu
  private sx = 1e9; private sz = 1e9; private job: { x: number; z: number; row: number; land: Uint8Array } | null = null; private dist = new Float32Array(SH_N * SH_N).fill(SH_MAX);
  private shoreTex: THREE.DataTexture; private stamp = 0;

  constructor(renderer: THREE.WebGLRenderer, sunDir: THREE.Vector3, fog: THREE.FogExp2, sky: THREE.Texture, private heightAt: (x: number, z: number) => number) {
    this.shoreTex = new THREE.DataTexture(new Uint8Array(SH_N * SH_N).fill(255), SH_N, SH_N, THREE.RedFormat); this.shoreTex.magFilter = this.shoreTex.minFilter = THREE.LinearFilter; this.shoreTex.unpackAlignment = 1; this.shoreTex.needsUpdate = true;
    const V4 = (n: number) => Array.from({ length: n }, () => new THREE.Vector4());
    const waves = { uWaveA: { value: V4(NW) }, uWaveB: { value: V4(NW) }, uWaveC: { value: V4(NW) }, uCenter: { value: new THREE.Vector2() }, uShore: { value: this.shoreTex }, uShoreBox: { value: new THREE.Vector4(0, 0, SH_SIZE, SH_SIZE) } };
    const shared = { uTime: { value: 0 }, uDetail: { value: detailTexture(256, Math.min(8, renderer.capabilities.getMaxAnisotropy())) }, uSunDir: { value: sunDir.clone().normalize() }, uSunColor: { value: new THREE.Color(3.2, 3.02, 2.65) }, uAmbient: { value: new THREE.Color(0.5, 0.65, 0.9) }, uFogColor: { value: fog.color }, uFogDensity: { value: fog.density } };
    this.uniforms = { ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights), ...waves, ...shared, uDetailStrength: { value: 0.3 }, uFlowOff: { value: new THREE.Vector2() }, uSkyCube: { value: sky }, uMirror: { value: null }, uMirrorMatrix: { value: new THREE.Matrix4() }, uMirrorOn: { value: 0 },
      uDeep: { value: new THREE.Color(0.016, 0.042, 0.045) }, uScatter: { value: new THREE.Color(0.03, 0.105, 0.082) }, uHs: { value: 0.3 }, uFoamZ: { value: 3 }, uFoamGain: { value: 1 },
      uBoat: { value: new THREE.Vector4(0, 0, 0, 1) }, uBoatFoam: { value: 0 }, uBoatDim: { value: new THREE.Vector3(1.75, 4.8, 0.1) }, uSquall: { value: V4(3) },
      uHullOn: { value: 0 }, uHullInv: { value: new THREE.Matrix4() }, uHullZ: { value: new THREE.Vector2() }, uHull: { value: Array.from({ length: 24 }, () => new THREE.Vector3()) } };
    const defines: Record<string, any> = { NWF: QUALITY.mobile ? 5 : 8 }; if (!QUALITY.mobile) defines.SHADOW_WATER = 1;
    const mat = new THREE.ShaderMaterial({ name: 'woda', uniforms: this.uniforms, vertexShader: VERT, fragmentShader: FRAG, lights: true, defines });
    this.d0 = QUALITY.mobile ? 1.3 : 0.8;
    this.mesh = new THREE.Mesh(QUALITY.mobile ? gridGeometry(1.3, 24, 1.19, 15000) : gridGeometry(0.8, 34, 1.13, 15000), mat);
    this.mesh.name = 'woda'; this.mesh.frustumCulled = false; this.mesh.receiveShadow = true; this.mesh.renderOrder = 2;
    this.wake = this.buildWake(waves, shared);
    this.setWind(230, 10); this.advance(0);
  }

  /** Wiatr: skąd wieje (stopnie) i siła (węzły). Kierunek fali dochodzi do wiatru powoli. */
  setWind(from: number, tws: number) { if (this.from < 0) this.from = from; this.target = from; this.tws = tws; }
  private target = 0;

  private advance(dt: number) {
    const d = ((this.target - this.from + 540) % 360) - 180; this.from += d * Math.min(dt / 12, 1);
    const hs = clamp(0.03 * this.tws - 0.03, 0.06, 0.62), lp = 5 + this.tws * 0.55, e = dt ? Math.min(dt / 6, 1) : 1;      // jezioro: krótka, stroma fala
    this.hs += (hs - this.hs) * e; this.lp += (lp - this.lp) * e;
    let sum = 0; const c = this.hs / Math.sqrt(8 * W0.reduce((s, w) => s + w[1] * w[1] / 2, 0));
    for (let i = 0; i < NW; i++) {
      const w = W0[i], a = (this.from + 180) * Math.PI / 180 + w[2];
      this.dx[i] = Math.sin(a); this.dz[i] = -Math.cos(a); this.k[i] = TAU / (this.lp * w[0]); this.amp[i] = w[1] * c; this.om[i] = Math.sqrt(G * this.k[i]); sum += this.k[i] * this.amp[i];
    }
    const steep = clamp(0.3 + 0.035 * this.tws, 0.3, 0.9), chi = Math.min(steep / Math.max(sum, 1e-4), 1.3);
    for (let i = 0; i < NW; i++) { this.qa[i] = chi * this.amp[i]; this.ph[i] = (this.ph[i] - this.om[i] * dt) % TAU; }
  }

  /** Wysokość fali w punkcie (te same fale co w shaderze). */
  waveAt(x: number, z: number, n = 5) {
    const sh = 0.1 + 0.9 * THREE.MathUtils.smoothstep(this.shoreAt(x, z), 0, 70); let y = 0;
    for (let i = 0; i < n; i++) y += this.amp[i] * Math.sin(this.k[i] * (this.dx[i] * (x - this.cx) + this.dz[i] * (z - this.cz)) + this.ph[i]);
    return y * sh;
  }
  shoreAt(x: number, z: number) {
    const b = this.uniforms.uShoreBox.value, i = Math.floor(((x - b.x) / SH_SIZE + 0.5) * SH_N), j = Math.floor(((z - b.y) / SH_SIZE + 0.5) * SH_N);
    return i < 0 || j < 0 || i >= SH_N || j >= SH_N ? SH_MAX : this.dist[j * SH_N + i];
  }

  /** Mapa odległości od brzegu wokół punktu: 6 wierszy na klatkę, podmiana dopiero po policzeniu całości. */
  private shore(x: number, z: number, now: number) {
    if (!this.job) {
      if (Math.hypot(x - this.sx, z - this.sz) < 140 && now - this.stamp < 20000) return;
      this.job = { x: Math.round(x / 64) * 64, z: Math.round(z / 64) * 64, row: 0, land: new Uint8Array(SH_N * SH_N) };
    }
    const J = this.job, end = Math.min(SH_N, J.row + (this.sx > 1e8 ? SH_N : 6));
    for (; J.row < end; J.row++) for (let i = 0; i < SH_N; i++) J.land[J.row * SH_N + i] = this.heightAt(J.x + (i + 0.5 - SH_N / 2) * SH_CELL, J.z + (J.row + 0.5 - SH_N / 2) * SH_CELL) > -0.3 ? 1 : 0;
    if (J.row < SH_N) return;
    const N = SH_N, D = this.dist, a = 1, b = Math.SQRT2; for (let i = 0; i < N * N; i++) D[i] = J.land[i] ? 0 : 99;
    for (let y = 0; y < N; y++) for (let q = 0; q < N; q++) { const o = y * N + q; let v = D[o]; if (q) v = Math.min(v, D[o - 1] + a); if (y) { v = Math.min(v, D[o - N] + a); if (q) v = Math.min(v, D[o - N - 1] + b); if (q < N - 1) v = Math.min(v, D[o - N + 1] + b); } D[o] = v; }
    for (let y = N - 1; y >= 0; y--) for (let q = N - 1; q >= 0; q--) { const o = y * N + q; let v = D[o]; if (q < N - 1) v = Math.min(v, D[o + 1] + a); if (y < N - 1) { v = Math.min(v, D[o + N] + a); if (q < N - 1) v = Math.min(v, D[o + N + 1] + b); if (q) v = Math.min(v, D[o + N - 1] + b); } D[o] = v; }
    const T = this.shoreTex.image.data as unknown as Uint8Array; for (let i = 0; i < N * N; i++) { D[i] = Math.min(SH_MAX, D[i] * SH_CELL); T[i] = (D[i] / SH_MAX) * 255; }
    this.shoreTex.needsUpdate = true; this.uniforms.uShoreBox.value.set(J.x, J.z, SH_SIZE, SH_SIZE); this.sx = J.x; this.sz = J.z; this.stamp = now; this.job = null;
  }

  setHull(m: HullMask | null) { this.hull = m; if (m) { this.uniforms.uHull.value.forEach((v: THREE.Vector3, i: number) => v.copy(m.sections[i])); this.uniforms.uHullZ.value.set(m.z0, m.z1); } }
  setBoat(x: number, z: number, fx: number, fz: number, foam: number) { this.uniforms.uBoat.value.set(x, z, fx, fz); this.uniforms.uBoatFoam.value = foam; }

  update(dt: number, cam: THREE.Camera, focus: { x: number; z: number }) {
    const u = this.uniforms, now = performance.now(); u.uTime.value += dt;
    // środek siatki przeskakuje o oczko, fazy fal są przeliczane, żeby woda stała w miejscu
    const nx = Math.round(cam.position.x / this.d0) * this.d0, nz = Math.round(cam.position.z / this.d0) * this.d0;
    for (let i = 0; i < NW; i++) this.ph[i] = (this.ph[i] + this.k[i] * (this.dx[i] * (nx - this.cx) + this.dz[i] * (nz - this.cz))) % TAU;
    this.cx = nx; this.cz = nz; this.mesh.position.set(nx, 0, nz); u.uCenter.value.set(nx, nz);
    this.advance(dt); this.shore(focus.x, focus.z, now);
    const f = this.from * Math.PI / 180, ws = this.tws * 0.5144, F = u.uFlowOff.value; F.x = (F.x + Math.sin(f) * ws * 0.09 * dt) % 4096; F.y = (F.y - Math.cos(f) * ws * 0.09 * dt) % 4096;
    for (let i = 0; i < NW; i++) {
      u.uWaveA.value[i].set(this.dx[i], this.dz[i], this.k[i], this.amp[i]); u.uWaveB.value[i].set(this.ph[i], this.qa[i], this.om[i], clamp(this.lp * W0[i][0] * 22, 60, 520)); u.uWaveC.value[i].set(Math.cos(this.om[i] * 0.45), Math.sin(this.om[i] * 0.45), 0, 0);
    }
    u.uHs.value = this.hs; u.uDetailStrength.value = clamp(0.12 + this.tws * 0.012, 0.14, 0.36); u.uFoamZ.value = clamp(4.3 - this.tws * 0.085, 2.3, 4.2); u.uFoamGain.value = clamp((this.tws - 7) / 8, 0, 1);
    // trzy plamy szkwału dryfujące z wiatrem
    for (let i = 0; i < 3; i++) {
      const T = 95 + i * 23, p = ((u.uTime.value + i * 41) / T) % 1, off = (Math.sin(i * 2.4 + Math.floor((u.uTime.value + i * 41) / T) * 1.7)) * 120, al = (p - 0.5) * 420;
      u.uSquall.value[i].set(focus.x - Math.sin(f) * al + Math.cos(f) * off, focus.z + Math.cos(f) * al + Math.sin(f) * off, 38 + i * 14, 0.55 * Math.sin(Math.PI * p) * clamp(this.tws / 12, 0.3, 1));
    }
    const H = this.hull; u.uHullOn.value = H && H.root.parent?.parent?.visible ? 1 : 0; if (H && u.uHullOn.value) { H.root.updateWorldMatrix(true, false); u.uHullInv.value.copy(H.root.matrixWorld).invert(); }
  }

  // ---------- lustro ----------
  renderMirror(r: THREE.WebGLRenderer, scene: THREE.Scene, cam: THREE.PerspectiveCamera) {
    const u = this.uniforms; u.uMirrorOn.value = 0;
    if (!this.mirrorSize || cam.position.y > 120) return;
    const w = this.mirrorSize, h = Math.max(64, Math.round(w / cam.aspect / 2) * 2);
    if (!this.mirror) { this.mirror = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType }); u.uMirror.value = this.mirror.texture; }
    if (this.mirror.width !== w || this.mirror.height !== h) this.mirror.setSize(w, h);
    // kamera odbita względem y=0: widok = widok kamery * odbicie; przycięcie pod wodą robi płaszczyzna bliska (Lengyel)
    const m = this.mirrorCam; cam.updateMatrixWorld();
    const pos = new THREE.Vector3().setFromMatrixPosition(cam.matrixWorld), fwd = new THREE.Vector3(0, 0, -1).transformDirection(cam.matrixWorld), up = new THREE.Vector3(0, 1, 0).transformDirection(cam.matrixWorld);
    pos.y *= -1; m.position.copy(pos); m.up.set(up.x, -up.y, up.z); m.lookAt(pos.x + fwd.x, pos.y - fwd.y, pos.z + fwd.z); m.updateMatrixWorld(); m.near = cam.near; m.far = cam.far; m.projectionMatrix.copy(cam.projectionMatrix); m.layers.set(1);
    u.uMirrorMatrix.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(m.projectionMatrix).multiply(m.matrixWorldInverse);
    const pl = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0.05).applyMatrix4(m.matrixWorldInverse), c = new THREE.Vector4(pl.normal.x, pl.normal.y, pl.normal.z, pl.constant), e = m.projectionMatrix.elements;
    const q = new THREE.Vector4((Math.sign(c.x) + e[8]) / e[0], (Math.sign(c.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]); c.multiplyScalar(2 / c.dot(q)); e[2] = c.x; e[6] = c.y; e[10] = c.z + 1; e[14] = c.w; m.projectionMatrixInverse.copy(m.projectionMatrix).invert();
    const old = r.getRenderTarget(), auto = r.shadowMap.autoUpdate, bg = scene.background, col = r.getClearColor(new THREE.Color()), al = r.getClearAlpha();
    r.shadowMap.autoUpdate = false; scene.background = null; r.setClearColor(0, 0); r.setRenderTarget(this.mirror); r.clear(); r.render(scene, m);
    r.setRenderTarget(old); r.shadowMap.autoUpdate = auto; scene.background = bg; r.setClearColor(col, al); u.uMirrorOn.value = 1;
  }

  // ---------- kilwater: wstęga leżąca na falach ----------
  private track: { x: number; z: number; s: number; t: number }[] = [];
  private buildWake(waves: any, shared: any) {
    const n = WAKE_N, A = new Float32Array(n * 9 * 3), B = new Float32Array(n * 9 * 3), I: number[] = [];
    for (let i = 0; i < n - 1; i++) for (let j = 0; j < 8; j++) { const a = i * 9 + j; I.push(a, a + 9, a + 1, a + 1, a + 9, a + 10); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(A, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('aW', new THREE.BufferAttribute(B, 3).setUsage(THREE.DynamicDrawUsage)); g.setIndex(I);
    const m = new THREE.ShaderMaterial({ name: 'kilwater', transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { ...waves, ...shared }, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      vertexShader: `${WAVES} attribute vec3 aW; varying vec3 vW; varying vec3 vP;
        void main(){ vec2 p = position.xz; float sd = shoreDist(p); vec3 w = vec3(p.x, 0.02, p.y) + gerstnerDisp(p, length(p - uCenter), shelterAt(sd)); vW = aW; vP = w; gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0); }`,
      // vW: x = polozenie w poprzek [m], y = wiek [s], z = sila; ramiona fali dziobowej rozchodza sie pod katem ok. 19 stopni
      fragmentShader: `uniform sampler2D uDetail; uniform vec3 uSunColor; uniform vec3 uAmbient; uniform vec3 uFogColor; uniform float uFogDensity; varying vec3 vW; varying vec3 vP;
        void main(){ float lat = abs(vW.x), age = vW.y, s = vW.z;
          vec4 fa = texture2D(uDetail, vP.xz * 0.19), fb = texture2D(uDetail, vP.zx * 0.61 + 0.37);
          float lace = clamp(0.22 + fa.a * 0.45 + fb.a * 0.40 + (fb.b - 0.5) * 0.9 + (fa.b - 0.5) * 0.9, 0.0, 1.0);
          float w = 0.55 + age * 0.16, core = (1.0 - smoothstep(w * 0.45, w, lat)) * exp(-age * 0.20);
          float arm = 1.35 + age * 1.05, aw = 0.22 + age * 0.09, ridge = exp(-pow((lat - arm) / aw, 2.0)) * exp(-age * 0.17);
          float f = clamp((core * 1.25 + ridge * 0.75) * s, 0.0, 1.0);
          float a = clamp(f * (0.25 + 1.05 * lace) - (1.0 - lace) * 0.10, 0.0, 0.9);
          float slick = (1.0 - smoothstep(w, w * 2.2, lat)) * exp(-age * 0.08) * s * 0.16;       // wygladzony slad za rufa
          vec3 c = vec3(0.93) * (uAmbient * 0.30 + uSunColor * 0.22);
          float o = a + slick * (1.0 - a); c = mix(uAmbient * 0.35, c, a / max(o, 1e-3));
          float d = distance(vP, cameraPosition); c = mix(c, uFogColor, 1.0 - exp(-uFogDensity * uFogDensity * d * d));
          gl_FragColor = vec4(c, o);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }` });
    const mesh = new THREE.Mesh(g, m); mesh.name = 'kilwater'; mesh.frustumCulled = false; mesh.renderOrder = 3; mesh.visible = false; return mesh;
  }
  /** Punkt śladu (środek jachtu) co klatkę; null = brak jachtu. */
  trail(p: { x: number; z: number; speed: number } | null, dt: number) {
    const T = this.track; if (!p) { T.length = 0; this.wake.visible = false; return; }
    for (const q of T) q.t += dt;
    const s = clamp(Math.abs(p.speed) / 2.6, 0, 1), last = T[1];
    if (last && Math.hypot(p.x - last.x, p.z - last.z) > 60) T.length = 0;           // przeniesienie jachtu
    if (!T.length) T.push({ x: p.x, z: p.z, s, t: 0 }); T[0].x = p.x; T[0].z = p.z; T[0].s = s; T[0].t = 0;
    if (!T[1] || Math.hypot(T[1].x - p.x, T[1].z - p.z) > 0.9) { T.unshift({ x: p.x, z: p.z, s, t: 0 }); if (T.length > WAKE_N) T.pop(); }
    this.wake.visible = T.length > 3; if (!this.wake.visible) return;
    const P = this.wake.geometry.getAttribute('position') as THREE.BufferAttribute, W = this.wake.geometry.getAttribute('aW') as THREE.BufferAttribute;
    for (let i = 0; i < T.length; i++) {
      const a = T[Math.max(0, i - 1)], b = T[Math.min(T.length - 1, i + 1)], q = T[i]; let tx = a.x - b.x, tz = a.z - b.z; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
      const hw = 2.0 + q.t * 1.4, end = clamp((T.length - 1 - i) / 10, 0, 1);
      for (let j = 0; j < 9; j++) { const e = (j / 4 - 1) * hw, o = i * 9 + j; P.setXYZ(o, q.x - tz * e, 0, q.z + tx * e); W.setXYZ(o, e, q.t, q.s * end); }
    }
    P.needsUpdate = W.needsUpdate = true; this.wake.geometry.setDrawRange(0, (T.length - 1) * 48);
  }
}
