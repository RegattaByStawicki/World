import * as THREE from 'three';
import { QUALITY } from '../core/geo';
import { LodField, type Source } from '../render/field';

// Wspólny las całej mapy (bloki, okolica, kafelki 3D): blisko drzewo z kart liści, dalej uproszczone, w oddali
// obrazek drzewa (2 trójkąty) wypieczony z tego samego modelu w 8 kierunkach — ze światłem słońca z właściwej strony.

const NV = 8, X = 0.78, Y0 = -0.03, Y1 = 1.27;

function impostor(renderer: THREE.WebGLRenderer, geo: THREE.BufferGeometry, mat: THREE.Material, sun: THREE.DirectionalLight, hemi: THREE.HemisphereLight, env: THREE.Texture | null, envI: number) {
  const W = QUALITY.mobile ? 96 : 160, H = QUALITY.mobile ? 128 : 224;
  const rt = new THREE.WebGLRenderTarget(W * NV, H, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
  const sc = new THREE.Scene(); sc.environment = env; sc.environmentIntensity = envI;
  const im = new THREE.InstancedMesh(geo, mat, 1); im.setMatrixAt(0, new THREE.Matrix4()); im.setColorAt(0, new THREE.Color(1, 1, 1)); im.frustumCulled = false; sc.add(im);
  const s = sun.clone(); s.castShadow = false; s.position.copy(sun.position).sub(sun.target.position); s.target.position.set(0, 0, 0); sc.add(s, s.target, hemi.clone());
  const cam = new THREE.OrthographicCamera(-X, X, Y1, Y0, 0.1, 10), old = renderer.getRenderTarget(), cc = renderer.getClearColor(new THREE.Color()), al = renderer.getClearAlpha(), sh = renderer.shadowMap.enabled;
  renderer.shadowMap.enabled = false; renderer.setClearColor(new THREE.Color(0.5, 0.5, 0.45), 0); renderer.setRenderTarget(rt); renderer.clear(); const ac = renderer.autoClear; renderer.autoClear = false;
  for (let i = 0; i < NV; i++) {
    const a = (i / NV) * Math.PI * 2; cam.position.set(Math.sin(a) * 4, 0, Math.cos(a) * 4); cam.lookAt(0, 0, 0);
    rt.viewport.set(i * W, 0, W, H); rt.scissor.set(i * W, 0, W, H); rt.scissorTest = true; renderer.setRenderTarget(rt); renderer.render(sc, cam);
  }
  rt.scissorTest = false; rt.viewport.set(0, 0, W * NV, H); renderer.autoClear = ac; renderer.setRenderTarget(old); renderer.setClearColor(cc, al); renderer.shadowMap.enabled = sh;
  const g = new THREE.PlaneGeometry(1, 1);
  const m = new THREE.ShaderMaterial({ name: 'drzewo-daleko', fog: true, side: THREE.DoubleSide, uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), tImp: { value: rt.texture } }, alphaToCoverage: true,
    vertexShader: `varying vec2 vU; varying vec3 vC;
      #include <fog_pars_vertex>
      void main(){
        vec3 o = instanceMatrix[3].xyz; float w = length(instanceMatrix[0].xyz), h = length(instanceMatrix[1].xyz);
        vec2 d = normalize(cameraPosition.xz - o.xz + 1e-3); float a = atan(d.x, d.y), k = mod(floor(a / 0.7853982 + 0.5), 8.0);
        vec3 r = vec3(d.y, 0.0, -d.x); vec3 p = o + r * (position.x * ${(2 * X).toFixed(3)} * w); p.y += (${Y0.toFixed(3)} + (position.y + 0.5) * ${(Y1 - Y0).toFixed(3)}) * h;
        vU = vec2((k + 0.02 + uv.x * 0.96) / 8.0, uv.y);
        #ifdef USE_INSTANCING_COLOR
          vC = instanceColor.rgb;
        #else
          vC = vec3(1.0);
        #endif
        vec4 mvPosition = viewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `uniform sampler2D tImp; varying vec2 vU; varying vec3 vC;
      #include <fog_pars_fragment>
      void main(){ vec4 t = texture2D(tImp, vU); float a = clamp((t.a - 0.32) / max(fwidth(t.a), 0.12) + 0.5, 0.0, 1.0); if (a < 0.35) discard;
        gl_FragColor = vec4(t.rgb * vC, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }` });
  return { g, m };
}

type Spec = { geo: (conifer: boolean, seed: number, cards?: number) => THREE.BufferGeometry; mat: THREE.Material };
let spec: Spec | null = null; let fields: LodField[] | null = null; const wait: { t: number; M: Float32Array; C: Float32Array; cb: (s: Source) => void }[] = [];
export function setTreeSpec(s: Spec) { spec = s; }
export function initForest(renderer: THREE.WebGLRenderer, sun: THREE.DirectionalLight, hemi: THREE.HemisphereLight, env: THREE.Texture | null, envI: number) {
  if (fields || !spec) return; const q = QUALITY.mobile, S = spec;
  fields = [false, true].map((con) => {
    const near = S.geo(con, con ? 3 : 7), mid = S.geo(con, con ? 3 : 7, 15), im = impostor(renderer, near, S.mat, sun, hemi, env, envI);
    return new LodField(con ? 'las-iglaste' : 'las-lisciaste', [{ geo: near, mat: S.mat, to: q ? 36 : 80, shadow: true }, { geo: mid, mat: S.mat, to: q ? 90 : 210, shadow: !q }, { geo: im.g, mat: im.m, to: q ? 3200 : 7000, mirror: true }], 80);
  });
  for (const w of wait.splice(0)) w.cb(fields[w.t].add(w.M, w.C));
}
/** Grupa drzew jednego typu (0 liściaste, 1 iglaste). show(false) ukrywa, dispose() usuwa. */
export class Trees {
  private s: Source | null = null; private on = true; private dead = false;
  constructor(private t: number, M: Float32Array, C: Float32Array) {
    const cb = (s: Source) => { if (this.dead) fields![t].remove(s); else { this.s = s; s.visible = this.on; } };
    if (fields) cb(fields[t].add(M, C)); else wait.push({ t, M, C, cb });
  }
  show(v: boolean) { if (v === this.on) return; this.on = v; if (this.s) { this.s.visible = v; markFields(); } }
  dispose() { this.dead = true; if (this.s && fields) fields[this.t].remove(this.s); this.s = null; }
}
import { markFields } from '../render/field';
