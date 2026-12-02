import * as THREE from 'three';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

// Potok renderowania (komputer): scena → bufor HDR z głębią (MSAA) → GTAO (cieniowanie otoczenia)
// → woda z odbiciami w przestrzeni ekranu i prześwitem dna (ręczny test głębi) → bloom → gradacja + winieta
// → ACES + sRGB → SMAA → ekran. Woda jest renderowana osobno, bo potrzebuje koloru i głębi sceny.

const GRADE = {
  uniforms: { tDiffuse: { value: null }, uVig: { value: 0.32 }, uSat: { value: 1.12 }, uCon: { value: 0.96 }, uWarm: { value: 0.03 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uVig; uniform float uSat; uniform float uCon; uniform float uWarm; varying vec2 vUv;
    void main(){
      vec4 c = texture2D(tDiffuse, vUv);
      float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
      vec3 col = mix(vec3(l), c.rgb, uSat);
      col = (col - 0.18) * uCon + 0.18;                // kontrast wokol szarosci 18%
      // split toning: cienie w fiolet, swiatla cieple (zlota godzina)
      float lt = clamp(l * 2.0, 0.0, 1.0);
      col = mix(col * vec3(0.86, 0.84, 1.12) + vec3(0.012, 0.008, 0.03), col, lt);
      col += vec3(0.035, 0.015, -0.01) * lt;
      col *= vec3(1.0 + uWarm, 1.0, 1.0 - uWarm);      // lekko cieply ton
      vec2 d = vUv - 0.5; float v = 1.0 - uVig * dot(d, d) * 2.2;
      gl_FragColor = vec4(max(col, 0.0) * v, c.a);
    }`,
};

export class Pipeline {
  private rtScene: THREE.WebGLRenderTarget;
  private rtComp: THREE.WebGLRenderTarget;
  private rtOut: THREE.WebGLRenderTarget;
  private gtao: GTAOPass;
  private bloom: UnrealBloomPass;
  private grade: ShaderPass;
  private output: OutputPass;
  private smaa: SMAAPass;
  enabled = true;
  ao = true;
  bloomOn = true;

  constructor(private renderer: THREE.WebGLRenderer, private scene: THREE.Scene, private camera: THREE.PerspectiveCamera,
    private water: { mesh: THREE.Mesh; uniforms: any }) {
    const w = 1, h = 1;
    const dt = new THREE.DepthTexture(w, h); dt.type = THREE.UnsignedIntType; dt.format = THREE.DepthFormat;
    this.rtScene = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthTexture: dt });
    this.rtComp = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false });
    this.rtOut = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false });
    this.gtao = new GTAOPass(scene, camera, w, h, { depthTexture: dt });
    this.gtao.output = GTAOPass.OUTPUT.Default;
    this.gtao.blendIntensity = 0.9;
    this.gtao.updateGtaoMaterial({ radius: 1.6, distanceExponent: 1.4, thickness: 2.5, scale: 1.25, samples: 12, distanceFallOff: 1 });
    this.gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 12 });
    this.bloom = new UnrealBloomPass(new THREE.Vector2(w, h), 0.14, 0.35, 0.86);
    this.grade = new ShaderPass(GRADE);
    this.output = new OutputPass();
    this.smaa = new SMAAPass();
    // woda: dostaje kolor i głębię sceny
    const u = water.uniforms;
    u.tScene.value = this.rtScene.texture; u.tDepth.value = dt;
    const wm = water.mesh.material as THREE.Material; wm.depthTest = false; wm.depthWrite = false;
  }

  setSize(w: number, h: number) {
    const pr = this.renderer.getPixelRatio(), W = Math.floor(w * pr), H = Math.floor(h * pr);
    this.rtScene.setSize(W, H); this.rtComp.setSize(W, H); this.rtOut.setSize(W, H);
    this.gtao.setSize(W, H); this.bloom.setSize(W, H); this.grade.setSize(W, H); this.output.setSize(W, H); this.smaa.setSize(W, H);
    this.water.uniforms.uRes.value.set(W, H);
  }

  render() {
    const r = this.renderer, cam = this.camera;
    const u = this.water.uniforms, wm = this.water.mesh.material as THREE.Material;
    if (!this.enabled) {
      // tryb prosty: zwykły render, woda z testem głębi i bez odbić
      this.water.mesh.visible = true; wm.depthTest = true; wm.depthWrite = true; u.uHasDepth.value = 0;
      r.setRenderTarget(null); r.render(this.scene, cam); return;
    }
    wm.depthTest = false; wm.depthWrite = false; u.uHasDepth.value = 1;
    u.uNear.value = cam.near; u.uFar.value = cam.far;
    u.uProj.value.copy(cam.projectionMatrix); u.uView.value.copy(cam.matrixWorldInverse);
    // 1) scena bez wody (HDR, MSAA, głębia)
    this.water.mesh.visible = false;
    r.setRenderTarget(this.rtScene); r.clear(); r.render(this.scene, cam);
    // 2) cieniowanie otoczenia → rtComp
    if (this.ao) { this.gtao.render(r, this.rtComp, this.rtScene, 0, false); }
    else { this.copy(this.rtScene, this.rtComp); }
    // 3) woda (odbicia SSR, prześwit dna, ręczny test głębi) na rtComp
    this.water.mesh.visible = true;
    const ac = r.autoClear; r.autoClear = false;
    r.setRenderTarget(this.rtComp); r.render(this.water.mesh, cam);
    r.autoClear = ac;
    // 4) gradacja (HDR), ton ACES + sRGB, bloom na obrazie po tonowaniu (tylko najjaśniejsze), SMAA na ekran
    this.grade.render(r, this.rtOut, this.rtComp, 0, false);
    this.output.render(r, this.rtComp, this.rtOut, 0, false);
    if (this.bloomOn) this.bloom.render(r, null as any, this.rtComp, 0, false);
    this.smaa.renderToScreen = true;
    this.smaa.render(r, null as any, this.rtComp, 0, false);
  }

  private copyPass = new ShaderPass({
    uniforms: { tDiffuse: { value: null } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform sampler2D tDiffuse; varying vec2 vUv; void main(){ gl_FragColor = texture2D(tDiffuse, vUv); }`,
  });
  private copy(src: THREE.WebGLRenderTarget, dst: THREE.WebGLRenderTarget) { this.copyPass.render(this.renderer, dst, src, 0, false); }
}
