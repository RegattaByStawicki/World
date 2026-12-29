import * as THREE from 'three';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

// Potok (komputer): scena z wodą → bufor HDR z MSAA 4× → opcjonalnie GTAO w połowie rozdzielczości → bloom z połowy
// rozdzielczości → jeden przebieg końcowy (ACES + łagodna gradacja + winieta + sRGB). Dawny potok miał GTAO w pełnej
// rozdzielczości, śledzenie odbić na ekranie (40 kroków na piksel wody), osobny przebieg wody i SMAA.

const FINAL = {
  uniforms: { tDiffuse: { value: null }, tBloom: { value: null }, uBloom: { value: 0 }, uExp: { value: 1 }, uSat: { value: 1.06 }, uVig: { value: 0.2 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uExp; uniform float uSat; uniform float uVig; varying vec2 vUv;
    vec3 fit(vec3 v){ vec3 a = v * (v + 0.0245786) - 0.000090537, b = v * (0.983729 * v + 0.4329510) + 0.238081; return a / b; }
    void main(){
      vec3 c = max(texture2D(tDiffuse, vUv).rgb, 0.0) * uExp / 0.6;
      c = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777) * c;
      c = fit(c);
      c = clamp(mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602) * c, 0.0, 1.0);
      c = mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, uSat);
      vec2 d = vUv - 0.5; c *= 1.0 - uVig * dot(d, d);
      c = clamp(c, 0.0, 1.0);
      c = mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
      float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
      gl_FragColor = vec4(c + (n - 0.5) / 255.0, 1.0);
    }`,
};

export class Pipeline {
  private rt: THREE.WebGLRenderTarget; private rtAo: THREE.WebGLRenderTarget;
  private gtao: GTAOPass | null = null; private bloom: UnrealBloomPass; private final = new ShaderPass(FINAL);
  private depth: THREE.DepthTexture; private w = 1; private h = 1;
  enabled = true;
  ao = true;
  bloomOn = true;

  constructor(private renderer: THREE.WebGLRenderer, private scene: THREE.Scene, private camera: THREE.PerspectiveCamera) {
    this.depth = new THREE.DepthTexture(1, 1); this.depth.type = THREE.UnsignedIntType;
    this.rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthTexture: this.depth, samples: 4 });
    this.rtAo = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.22, 0.55, 1.6);      // próg w HDR: tylko słońce i jego błysk na wodzie
    this.final.renderToScreen = true;
  }
  setSize(w: number, h: number) { this.w = w; this.h = h; if (this.enabled) this.resize(); }
  private resize() {
    const pr = this.renderer.getPixelRatio(), W = Math.floor(this.w * pr), H = Math.floor(this.h * pr); if (this.rt.width === W && this.rt.height === H) return;
    this.rt.setSize(W, H); this.rtAo.setSize(W, H); this.bloom.setSize(W >> 1, H >> 1); this.gtao?.setSize(W >> 1, H >> 1);
  }
  private makeAo() {
    const g = new GTAOPass(this.scene, this.camera, Math.max(1, this.rt.width >> 1), Math.max(1, this.rt.height >> 1), { depthTexture: this.depth } as any);
    g.output = GTAOPass.OUTPUT.Default; g.blendIntensity = 0.85;
    g.updateGtaoMaterial({ radius: 1.6, distanceExponent: 1.4, thickness: 2.5, scale: 1.2, samples: 8, distanceFallOff: 1 });
    g.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 5, rings: 2, samples: 8 }); return g;
  }
  render() {
    const r = this.renderer;
    if (!this.enabled) { r.setRenderTarget(null); r.render(this.scene, this.camera); return; }
    this.resize();
    r.setRenderTarget(this.rt); r.clear(); r.render(this.scene, this.camera);
    let src = this.rt;
    if (this.ao) { this.gtao ??= this.makeAo(); this.gtao.render(r, this.rtAo, this.rt, 0, false); src = this.rtAo; }
    if (this.bloomOn) this.bloom.render(r, null as any, src, 0, false);
    this.final.uniforms.uExp.value = r.toneMappingExposure;
    this.final.render(r, null as any, src, 0, false);
  }
}
