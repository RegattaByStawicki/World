import * as THREE from 'three';
import { dataUrl } from '../core/loader';
import type { HullMask } from '../world/ocean';

// Jacht gracza z Bety (kadłub, osprzęt, sternik i załoga) + własne żagle liczone co klatkę: brzuch, skręt, łopot.
// Dane: scripts/prep_yacht.mjs. Fizyka (sim.ts) bez zmian — to tylko wygląd.

interface Lod { pos: [number, number]; nor: [number, number]; col: [number, number]; rm: [number, number]; uv?: [number, number]; idx: [number, number]; n: number }
interface Meta { parts: Record<string, { r: number; lods: Lod[] }>; sails: { main: { pivot: number[] } }; pivot: { boom: number[] } }

const WL = 0.32;      // linia wodna w układzie modelu [m nad dnem kadłuba]
function material() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1, side: THREE.DoubleSide, envMapIntensity: 1.25 });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = 'attribute vec4 aRm; varying vec4 vRm; varying vec3 vLoc;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vRm = aRm; vLoc = (mat3(modelMatrix) * vec3(0.0)) + position;');
    sh.fragmentShader = 'uniform float uR; varying vec4 vRm; varying vec3 vLoc;\n' + sh.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
        if (vRm.z > 0.5) { float y = vLoc.y * uR; if (y < ${(WL + 0.07).toFixed(2)}) diffuseColor.rgb = vec3(0.012, 0.03, 0.07); else if (y < ${(WL + 0.13).toFixed(2)}) diffuseColor.rgb = vec3(0.5, 0.012, 0.012); }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(vRm.x, 0.05, 1.0);').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vRm.y;');
  };
  return m;
}

/** Żagiel jako siatka u×v; kształt nadaje update(). */
class Sail {
  readonly mesh: THREE.Mesh; private NU = 14; private NV = 22;
  constructor(map: THREE.Texture, private chord: (v: number) => number, private luff: (v: number, o: THREE.Vector3) => void, private rise: number, text = false) {
    const n = (this.NU + 1) * (this.NV + 1), uv = new Float32Array(n * 2), ix: number[] = [], W = this.NU + 1;
    for (let j = 0; j <= this.NV; j++) for (let i = 0; i <= this.NU; i++) { uv[(j * W + i) * 2] = i / this.NU; uv[(j * W + i) * 2 + 1] = j / this.NV; if (i < this.NU && j < this.NV) { const a = j * W + i; ix.push(a, a + W, a + 1, a + 1, a + W, a + W + 1); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(ix);
    const m = new THREE.MeshStandardMaterial({ map, roughness: 0.62, side: THREE.DoubleSide, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.10 });
    // napis czytelny z obu burt: po drugiej stronie płótna prostokąt z numerem i nazwą jest odbity
    if (text) m.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `vec2 tuv = vMapUv; if (gl_FrontFacing && tuv.x > 0.195 && tuv.x < 0.635 && tuv.y > 0.375 && tuv.y < 0.70) tuv.x = 0.83 - tuv.x; vec4 sampledDiffuseColor = texture2D(map, tuv); diffuseColor *= sampledDiffuseColor;`); };
    this.mesh = new THREE.Mesh(g, m); this.mesh.castShadow = true; this.mesh.receiveShadow = true; this.mesh.frustumCulled = false; this.mesh.layers.enable(1);
  }
  private key = '';
  update(angle: number, side: number, camber: number, twist: number, flutter: number, time: number) {
    const key = flutter > 0.02 ? '' : `${angle.toFixed(3)}|${side.toFixed(2)}|${camber.toFixed(3)}|${twist.toFixed(3)}`; if (key && key === this.key) return; this.key = key;
    const P = this.mesh.geometry.getAttribute('position') as THREE.BufferAttribute, N = this.mesh.geometry.getAttribute('normal') as THREE.BufferAttribute, W = this.NU + 1, o = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3();
    for (let j = 0; j <= this.NV; j++) {
      const v = j / this.NV, c = this.chord(v), th = angle + side * twist * v * (0.6 + 0.4 * v), s = Math.sin(th), k = Math.cos(th); this.luff(v, o);
      for (let i = 0; i <= this.NU; i++) {
        const u = i / this.NU, belly = Math.sin(Math.PI * Math.pow(u, 0.72)) * camber * c * (1 - 0.25 * v) * (1 - flutter * 0.85);
        const f = flutter * Math.sin(time * 19 - u * 7 + v * 5) * 0.16 * c * u + flutter * Math.sin(time * 31 - u * 13 - v * 9) * 0.05 * c * u, x = side * belly + f;
        P.setXYZ(j * W + i, o.x + s * u * c + k * x, o.y + this.rise * u * (1 - v), o.z + k * u * c - s * x);
      }
    }
    for (let j = 0; j <= this.NV; j++) for (let i = 0; i < W; i++) {
      const i0 = Math.max(0, i - 1), i1 = Math.min(this.NU, i + 1), j0 = Math.max(0, j - 1), j1 = Math.min(this.NV, j + 1);
      a.fromBufferAttribute(P, j * W + i1).sub(b.fromBufferAttribute(P, j * W + i0)); o.fromBufferAttribute(P, j1 * W + i).sub(b.fromBufferAttribute(P, j0 * W + i)); a.cross(o).negate().normalize(); N.setXYZ(j * W + i, a.x, a.y, a.z);
    }
    P.needsUpdate = N.needsUpdate = true;
  }
}

export class PlayerYacht {
  ready = false;
  mask: HullMask | null = null;
  readonly group = new THREE.Group();
  private boom = new THREE.Group(); private crew = new THREE.Group(); private furl = new THREE.Group();
  private main!: Sail; private jib!: Sail; private side = 1;

  /** Zastępuje prosty model po wczytaniu; przy błędzie zostaje stary jacht. */
  async load(heel: THREE.Group) {
    const tl = new THREE.TextureLoader(), tex = async (f: string, flip = true) => { const r = await fetch(dataUrl('yacht/' + f)); if (!r.ok) throw new Error('jacht: ' + f); const u = URL.createObjectURL(await r.blob()), t = await tl.loadAsync(u); URL.revokeObjectURL(u); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.flipY = flip; t.needsUpdate = true; return t; };
    const [meta, bin, tMain, tJib, tTeak] = await Promise.all([fetch(dataUrl('yacht/yacht.json')).then((r) => r.json() as Promise<Meta>), fetch(dataUrl('yacht/yacht.bin')).then((r) => { if (!r.ok) throw new Error('jacht'); return r.arrayBuffer(); }), tex('main.webp'), tex('jib.webp'), tex('teak.webp', false)]);
    tTeak.wrapS = tTeak.wrapT = THREE.RepeatWrapping;
    const geo = (l: Lod) => {
      const g = new THREE.BufferGeometry(), A = <T extends THREE.TypedArray>(T: new (b: ArrayBuffer, o: number, n: number) => T, [o, len]: [number, number], s: number, norm: boolean) => new THREE.BufferAttribute(new T(bin, o, len / (T as any).BYTES_PER_ELEMENT), s, norm);
      const at = (k: 'pos' | 'nor' | 'col' | 'rm', B: number): [number, number] => [l[k][0], l.n * 4 * B];
      g.setAttribute('position', A(Int16Array, at('pos', 2), 4, false)); g.setAttribute('normal', A(Int8Array, at('nor', 1), 4, true)); g.setAttribute('color', A(Uint16Array, at('col', 2), 4, true)); g.setAttribute('aRm', A(Uint8Array, at('rm', 1), 4, true));
      if (l.uv) g.setAttribute('uv', A(Float32Array, [l.uv[0], l.n * 8], 2, false));
      const wide = l.n >= 65536; g.setIndex(wide ? A(Uint32Array, l.idx, 1, false) : A(Uint16Array, l.idx, 1, false)); return g;
    };
    const part = (key: string, to: THREE.Group) => {
      const p = meta.parts[key], m = material(), old = m.onBeforeCompile; if (key.endsWith(':teak')) m.map = tTeak;
      m.onBeforeCompile = (sh, r) => { sh.uniforms.uR = { value: p.r }; old.call(m, sh, r); }; m.customProgramCacheKey = () => 'jacht' + key;
      p.lods.forEach((l, i) => { const me = new THREE.Mesh(geo(l), m); me.scale.setScalar(p.r); me.name = `jacht-${key}-${i}`; me.castShadow = i === 0; me.receiveShadow = i === 0; if (i) me.layers.set(1); to.add(me); });   // lod 1 tylko w odbiciu
    };
    part('hull', this.group); part('hull:teak', this.group); part('boom', this.boom); part('helm', this.group); part('crew', this.crew);
    const pv = new THREE.Vector3(...(meta.pivot.boom as [number, number, number])); this.boom.position.copy(pv); this.group.add(this.boom, this.crew);
    this.group.position.y = -WL; this.rig();
    const H = 9.1, F = 4.25; this.main = new Sail(tMain, (v) => F * (1 - v) + 0.62 * Math.sin(Math.PI * Math.min(1, v * 1.02)) ** 0.9 + 0.16 * v, (v, o) => o.set(0, 0.1 + v * H, 0.02), 0, true); this.main.mesh.name = 'grot'; this.boom.add(this.main.mesh);
    const tack = new THREE.Vector3(0, 1.62, -4.5), head = new THREE.Vector3(0, 11.0, -1.62); this.jib = new Sail(tJib, (v) => 3.25 * (1 - v) + 0.05, (v, o) => o.lerpVectors(tack, head, v), 0.42); this.jib.mesh.name = 'fok'; this.group.add(this.jib.mesh);
    // żagle zwinięte (silnik): grot na bomie, fok na sztagu
    const cloth = new THREE.MeshStandardMaterial({ color: 0xf0ede4, roughness: 0.8 }), roll = new THREE.Mesh(new THREE.CapsuleGeometry(0.15, 3.6, 4, 10).rotateX(Math.PI / 2).scale(0.8, 1, 1).translate(0, 0.2, 2.05), cloth); roll.castShadow = true; roll.name = 'grot-zwiniety'; this.boom.add(roll);
    const d = head.clone().sub(tack), jr = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.075, d.length(), 8), cloth); jr.position.copy(tack).addScaledVector(d, 0.5); jr.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()); jr.name = 'fok-zwiniety'; this.furl.add(jr); this.group.add(this.furl); this.rolled = [roll, this.furl];
    // przekroje kadłuba (woda nie zalewa kokpitu)
    const L0 = meta.parts.hull.lods[0], R = meta.parts.hull.r, P = new Int16Array(bin, L0.pos[0], L0.n * 4), Q = new Uint8Array(bin, L0.rm[0], L0.n * 4), S = Array.from({ length: 24 }, () => new THREE.Vector3(0, -1, 9)); let z0 = 1e9, z1 = -1e9;
    for (let i = 0; i < L0.n; i++) if (Q[i * 4 + 2] > 100) { z0 = Math.min(z0, P[i * 4 + 2] * R); z1 = Math.max(z1, P[i * 4 + 2] * R); }
    for (let i = 0; i < L0.n; i++) if (Q[i * 4 + 2] > 100) { const f = (P[i * 4 + 2] * R - z0) / (z1 - z0) * 23, x = Math.abs(P[i * 4] * R), y = P[i * 4 + 1] * R; for (const k of [Math.floor(f), Math.min(23, Math.ceil(f))]) { const s = S[k]; s.x = Math.max(s.x, x); s.y = Math.max(s.y, y); s.z = Math.min(s.z, y); } }
    for (let i = 0; i < 24; i++) if (S[i].x === 0) S[i].copy(S[Math.max(0, i - 1)]);
    for (const s of S) { s.x = Math.max(0.02, s.x - 0.03); s.z = Math.max(s.z, -0.6); }
    this.mask = { root: this.group, z0, z1, sections: S };
    for (const c of heel.children) c.visible = false; heel.add(this.group); this.group.traverse((o) => { if (o.name.startsWith('jacht') === false) o.layers.enable(1); });
    this.ready = true;
  }
  private rolled: THREE.Object3D[] = [];
  /** Maszt, salingi, wanty, sztag i achtersztag (w eksporcie z Bety ich nie ma — uproszczenie siatki gubi cienkie rury). */
  private rig() {
    const spar = new THREE.MeshStandardMaterial({ color: 0x23272b, roughness: 0.35, metalness: 0.3 }), wire = new THREE.MeshStandardMaterial({ color: 0x9aa4ab, roughness: 0.4, metalness: 0.7 });
    const add = (m: THREE.Material, a: number[], b: number[], r0: number, r1 = r0, name = 'olinowanie') => { const A = new THREE.Vector3(...(a as [number, number, number])), d = new THREE.Vector3(...(b as [number, number, number])).sub(A), l = d.length(), me = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, l, r0 > 0.03 ? 12 : 5), m); me.position.copy(A).addScaledVector(d, 0.5); me.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()); me.castShadow = r0 > 0.03; me.name = name; this.group.add(me); };
    const z = -1.5, top = 12.75; add(spar, [0, 1.35, z], [0, top, z + 0.12], 0.085, 0.055, 'maszt');
    for (const s of [-1, 1]) { add(spar, [0, 6.6, z + 0.05], [s * 0.95, 6.7, z + 0.3], 0.03, 0.02, 'saling'); add(wire, [s * 1.3, 1.45, z + 0.45], [s * 0.95, 6.7, z + 0.3], 0.011); add(wire, [s * 0.95, 6.7, z + 0.3], [0, 11.2, z + 0.1], 0.011); add(wire, [s * 1.25, 1.45, z + 0.55], [0, 6.6, z + 0.05], 0.011); }
    add(wire, [0, 1.5, -4.62], [0, 11.15, z + 0.03], 0.012); add(wire, [0, 1.35, 4.6], [0, top, z + 0.12], 0.009);
  }

  /** boom i heel w stopniach; side = strona bomu (+1 prawa). */
  pose(p: { boom: number; side: number; flutter: number; engine: boolean; load: number; time: number; dt: number }) {
    if (!this.ready) return; const D = Math.PI / 180, fl = Math.min(1, p.flutter);
    this.side += (p.side - this.side) * (1 - Math.exp(-p.dt * 7));
    this.boom.rotation.y = p.boom * D + fl * 0.02 * Math.sin(p.time * 23);
    this.main.mesh.visible = this.jib.mesh.visible = !p.engine; for (const r of this.rolled) r.visible = p.engine;
    this.crew.scale.x = p.side > 0 ? 1 : -1;
    if (p.engine) return;
    this.main.update(0, this.side, 0.115 - 0.03 * p.load, 0.13 + 0.1 * p.load, fl, p.time);
    this.jib.update(Math.min(Math.abs(p.boom) * 0.8 + 9, 58) * D * this.side, this.side, 0.135 - 0.03 * p.load, 0.15 + 0.1 * p.load, fl, p.time + 0.4);
  }
}
