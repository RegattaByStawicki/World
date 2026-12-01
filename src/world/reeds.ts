import * as THREE from 'three';
import { dataUrl, fetchWithProgress } from '../core/loader';
import { QUALITY } from '../core/geo';

// Trzciny i szuwary: kępy wzdłuż brzegów (dane: scripts/prep_reeds.py — ortofoto GUGiK + OSM).
// Kafelki 1 km wczytywane wokół kamery, jeden InstancedMesh na kafelek. Kępa = 3 skrzyżowane karty
// z teksturą źdźbeł (alphaTest), falowanie na wietrze w shaderze wierzchołków. Telefon: 1/3 kęp, mniejszy zasięg.

const REC = 6;   // int16 x, int16 z (dm), uint8 wysokość (dm), uint8 odcień | 128 = w wodzie

function reedTexture() {
  const W = 256, H = 256;
  const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d')!;
  let s = 12345; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  g.clearRect(0, 0, W, H);
  // źdźbła: od dołu ciemnozielone, wyżej soczysta zieleń, końcówki płowe/słomkowe
  const stalks = 95;
  for (let i = 0; i < stalks; i++) {
    const x0 = 6 + rnd() * (W - 12), e = Math.abs(x0 / W - 0.5) * 2;
    // sylwetka kępy: w środku najwyżej, ku brzegom karty niżej (kępy zlewają się w nierówny pas)
    const top = H * (0.02 + 0.42 * Math.pow(e, 1.6) + rnd() * 0.2), lean = (x0 / W - 0.5) * 30 + (rnd() - 0.5) * 26;
    const grad = g.createLinearGradient(0, H, 0, top);
    const straw = rnd() < 0.55;
    grad.addColorStop(0, '#3d4a25'); grad.addColorStop(0.35, rnd() < 0.5 ? '#5f7a32' : '#6b8538');
    grad.addColorStop(0.8, straw ? '#a5a160' : '#7f9442'); grad.addColorStop(1, straw ? '#d2bf84' : '#a9a868');
    g.strokeStyle = grad; g.lineWidth = 1.3 + rnd() * 1.6; g.lineCap = 'round';
    g.beginPath(); g.moveTo(x0, H); g.quadraticCurveTo(x0 + lean * 0.3, (H + top) / 2, x0 + lean, top); g.stroke();
    // liście: ukośne, wąskie, odchodzą od źdźbła
    for (let k = 0; k < 2; k++) if (rnd() < 0.6) {
      const t = 0.3 + rnd() * 0.45, ly = H - (H - top) * t, lx = x0 + lean * t * t, dir = rnd() < 0.5 ? -1 : 1;
      g.strokeStyle = rnd() < 0.4 ? '#8a9a4a' : '#5d7830'; g.lineWidth = 1.6 + rnd();
      g.beginPath(); g.moveTo(lx, ly); g.quadraticCurveTo(lx + dir * 14, ly - 10, lx + dir * (22 + rnd() * 16), ly + 4 + rnd() * 10); g.stroke();
    }
    // wiecha (kwiatostan) — brązowo-płowa
    if (rnd() < 0.45) {
      g.fillStyle = rnd() < 0.5 ? '#8a6e4c' : '#b49a72';
      g.save(); g.translate(x0 + lean, top + 6); g.rotate(lean * 0.012);
      g.beginPath(); g.ellipse(0, 0, 3.2, 11, 0, 0, Math.PI * 2); g.fill(); g.restore();
    }
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.ClampToEdgeWrapping; t.wrapT = THREE.ClampToEdgeWrapping; t.anisotropy = 4;
  return t;
}

/** Kępa: 3 karty co 60°, każda w 3 segmentach pionowych (gięcie na wietrze). Wysokość 1 (skala instancji). */
function clumpGeometry() {
  const parts: number[] = [], uvs: number[] = [], nrm: number[] = [], idx: number[] = [];
  const Wc = 2.4, SEG = 3;
  for (let c = 0; c < 3; c++) {
    const a = (c / 3) * Math.PI + 0.3, ca = Math.cos(a), sa = Math.sin(a);
    const base = parts.length / 3;
    for (let j = 0; j <= SEG; j++) for (let i = 0; i <= 1; i++) {
      const u = i, v = j / SEG, px = (u - 0.5) * Wc;
      parts.push(px * ca, v, px * sa); uvs.push(u, v);
      // normalne „w górę” — równe oświetlenie z każdej strony, jak kępa roślin
      const n = new THREE.Vector3(-sa * 0.35, 1, ca * 0.35).normalize(); nrm.push(n.x, n.y, n.z);
    }
    for (let j = 0; j < SEG; j++) {
      const r0 = base + j * 2, r1 = r0 + 2;
      idx.push(r0, r0 + 1, r1 + 1, r0, r1 + 1, r1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(parts, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setIndex(idx);
  return g;
}

const WIND = /* glsl */`
  #ifdef USE_INSTANCING
    vec2 ip = instanceMatrix[3].xz;
  #else
    vec2 ip = vec2(0.0);
  #endif
  float kk = position.y * position.y;
  float gust = 0.6 + 0.4 * sin(dot(ip, uWind) * 0.05 - uTime * 0.9);
  float sway = sin(uTime * 1.8 + dot(ip, vec2(0.37, 0.61))) * 0.10 + sin(uTime * 3.1 + ip.x * 0.9) * 0.03;
  transformed.xz += uWind * (0.22 * gust + sway) * kk;
  transformed.y -= 0.05 * kk * gust;`;

export class Reeds {
  private loaded = new Map<string, THREE.InstancedMesh>();
  private pending = new Set<string>();
  private index = new Map<string, number>();
  private tile = 1000;
  private last = 0;
  private geo = clumpGeometry();
  private mat: THREE.MeshStandardMaterial;
  private depthMat: THREE.MeshDepthMaterial;
  readonly group = new THREE.Group();
  private ready = false;

  constructor(scene: THREE.Scene, uTime: { value: number }, private heightAt: (x: number, z: number) => number) {
    const map = reedTexture();
    const uWind = { value: new THREE.Vector2(0.8, 0.6).normalize() };
    const patch = (sh: any) => {
      sh.uniforms.uTime = uTime; sh.uniforms.uWind = uWind;
      sh.vertexShader = 'uniform float uTime;\nuniform vec2 uWind;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + WIND);
    };
    this.mat = new THREE.MeshStandardMaterial({ map, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.92, metalness: 0 });
    this.mat.onBeforeCompile = patch;
    this.depthMat = new THREE.MeshDepthMaterial({ map, alphaTest: 0.42, depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
    this.depthMat.onBeforeCompile = patch;
    this.group.name = 'trzciny';
    scene.add(this.group);
    fetchWithProgress(dataUrl('reeds/index.json'), 'json', () => {}).then((ix: { tile: number; tiles: [number, number, number][] }) => {
      this.tile = ix.tile; for (const [i, j, n] of ix.tiles) this.index.set(`${i}_${j}`, n); this.ready = true;
    }).catch((e) => console.warn('trzciny:', e));
  }

  update(target: THREE.Vector3, camY: number) {
    // z wysoka kępy są niewidoczne (poniżej piksela) — nie rysujemy ich wcale
    this.group.visible = camY < 1400;
    const now = performance.now(); if (!this.ready || now - this.last < 350) return; this.last = now;
    const R = (QUALITY.mobile ? 750 : 1300) + Math.min(camY, 1000) * 0.4;
    const ci = Math.floor(target.x / this.tile), cj = Math.floor(target.z / this.tile), n = Math.ceil(R / this.tile);
    const want: [string, number][] = [];
    for (let j = cj - n; j <= cj + n; j++) for (let i = ci - n; i <= ci + n; i++) {
      const k = `${i}_${j}`; if (!this.index.has(k)) continue;
      const d = this.dist(k, target);
      if (d < R) want.push([k, d]);
    }
    want.sort((a, b) => a[1] - b[1]);
    for (const [k] of want) if (!this.loaded.has(k) && !this.pending.has(k) && this.pending.size < 2) this.load(k);
    for (const [k, m] of this.loaded) if (this.dist(k, target) > R + 900) { this.group.remove(m); m.dispose(); this.loaded.delete(k); }
  }

  private dist(k: string, t: THREE.Vector3) {
    const [i, j] = k.split('_').map(Number);
    // odległość do najbliższego punktu kafelka
    const dx = Math.max(i * this.tile - t.x, 0, t.x - (i + 1) * this.tile), dz = Math.max(j * this.tile - t.z, 0, t.z - (j + 1) * this.tile);
    return Math.hypot(dx, dz);
  }

  private async load(k: string) {
    this.pending.add(k);
    try {
      const buf: ArrayBuffer = await fetchWithProgress(dataUrl(`reeds/r_${k}.bin`), 'arraybuffer', () => {});
      const dv = new DataView(buf);
      const total = Math.floor(buf.byteLength / REC);
      const cnt = QUALITY.mobile ? Math.ceil(total / 3) : total;   // rekordy są przemieszane — 1/3 to równomiernie rzadszy szuwar
      const [i, j] = k.split('_').map(Number);
      const ox = i * this.tile, oz = j * this.tile;
      const mesh = new THREE.InstancedMesh(this.geo, this.mat, cnt);
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
      const col = new THREE.Color();
      for (let r = 0; r < cnt; r++) {
        const o = r * REC;
        const x = ox + dv.getInt16(o, true) / 10, z = oz + dv.getInt16(o + 2, true) / 10;
        const h = dv.getUint8(o + 4) / 10, t = dv.getUint8(o + 5);
        const wet = (t & 128) !== 0, tn = (t & 127) / 127;
        const ground = this.heightAt(x, z);
        // w wodzie: źdźbła wychodzą spod powierzchni; na lądzie: stoją na gruncie (płytko, bo heightmapa daleka jest zgrubna)
        const y = wet || ground < 0 ? -0.35 : Math.min(ground, 2.5) - 0.1;
        const hh = h + (wet ? 0.35 : 0.1);
        const wsc = 0.9 + ((tn * 7.31) % 1) * 0.6;
        q.setFromAxisAngle(up, tn * Math.PI * 6);
        m.compose(p.set(x, y, z), q, s.set(wsc, hh, wsc));
        mesh.setMatrixAt(r, m);
        // odcień: od soczystej zieleni po płową; w wodzie odrobinę ciemniej
        col.setRGB(1.12 + tn * 0.2, 1.15 + tn * 0.08, 1.0 - tn * 0.12).multiplyScalar(wet ? 0.95 : 1.05);
        mesh.setColorAt(r, col);
      }
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      mesh.castShadow = !QUALITY.mobile; mesh.receiveShadow = true;
      mesh.customDepthMaterial = this.depthMat;
      mesh.name = 'trzciny:' + k;
      this.group.add(mesh); this.loaded.set(k, mesh);
    } catch (e) { console.warn('trzciny', k, e); } finally { this.pending.delete(k); }
  }
}
