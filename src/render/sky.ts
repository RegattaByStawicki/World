import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { QUALITY } from '../core/geo';

// Niebo z Bety (gra-beta): rozpraszanie Preethama + warstwa cumulusów z FBM. Liczone RAZ do kostki HDR:
// ta sama kostka jest tłem, odbiciem w wodzie i światłem otoczenia (na klatkę zostaje jeden odczyt tekstury).

const CLOUDS = /* glsl */`
uniform vec2 uCloudOff; uniform float uCloudCov; uniform vec3 uCloudLit; uniform vec3 uCloudShade; uniform float uGain;
float cH(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float cN(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(cH(i), cH(i + vec2(1.0, 0.0)), u.x), mix(cH(i + vec2(0.0, 1.0)), cH(i + vec2(1.0, 1.0)), u.x), u.y); }
float cFbm(vec2 p){ float a = 0.5, s = 0.0; mat2 R = mat2(0.8, -0.6, 0.6, 0.8);
  for(int i = 0; i < 6; i++){ s += a * cN(p); p = R * p * 2.03 + 17.1; a *= 0.5; } return s; }
float cDens(vec2 p){ vec2 q = vec2(cFbm(p * 0.9 + 3.1), cFbm(p * 0.9 + 8.7)); float f = cFbm(p + q * 1.3);
  return smoothstep(1.0 - uCloudCov, 1.0 - uCloudCov + 0.32, f); }
vec4 cloudLayer(vec3 dir, vec3 sunDir){
  if(dir.y < 0.012) return vec4(0.0);
  vec2 p = dir.xz / (dir.y + 0.06) * 1.6 + uCloudOff;
  float d = cDens(p);
  if(d <= 0.001) return vec4(0.0);
  vec2 ls = normalize(sunDir.xz + 1e-4) * 0.16; float c0 = 1.0 - uCloudCov;
  float d1 = smoothstep(c0, c0 + 0.32, cFbm(p + ls)), d2 = smoothstep(c0, c0 + 0.32, cFbm(p + ls * 2.4));
  float shadow = exp(-(d1 * 1.6 + d2 * 1.1));
  float mu = max(dot(dir, sunDir), 0.0), silver = pow(mu, 10.0) * 2.5 * (1.0 - d * 0.6);
  vec3 col = uCloudShade * (0.55 + 0.45 * (1.0 - d)) + uCloudLit * (shadow * 0.85 + silver);
  return vec4(col, clamp(d * 1.25, 0.0, 1.0) * smoothstep(0.012, 0.14, dir.y));
}
`;

function atmosphere(sunDir: THREE.Vector3) {
  const s = new Sky(), m = s.material, u = m.uniforms;
  u.turbidity.value = 3.2; u.rayleigh.value = 2.1; u.mieCoefficient.value = 0.0045; u.mieDirectionalG.value = 0.82;
  u.sunPosition.value.copy(sunDir); u.cloudCoverage.value = 0; u.showSunDisc.value = 0;
  Object.assign(u, { uCloudOff: { value: new THREE.Vector2(13.7, -4.2) }, uCloudCov: { value: 0.42 }, uCloudLit: { value: new THREE.Color(2.6, 2.5, 2.3) },
    uCloudShade: { value: new THREE.Color(0.9, 1.0, 1.15) }, uGain: { value: 0.46 } });
  const f = m.fragmentShader, out = 'gl_FragColor = vec4( texColor, 1.0 );';
  if (!f.includes(out)) console.warn('niebo: zmieniony shader three.js');
  m.fragmentShader = f.replace('void main() {', CLOUDS + (f.includes('vSunfade') ? '' : 'varying float vSunfade;\n') + 'void main() {').replace(out, `
    vec3 retColor = pow(max(texColor, 0.0), vec3(1.0 / (1.2 + 1.2 * vSunfade)));
    vec4 cl = cloudLayer(direction, vSunDirection);
    retColor = mix(retColor, cl.rgb, cl.a) * uGain;
    gl_FragColor = vec4(retColor, 1.0);`);
  m.toneMapped = false; s.scale.setScalar(1000); s.frustumCulled = false;
  return s;
}

export function buildSky(renderer: THREE.WebGLRenderer, sunDir: THREE.Vector3) {
  const dir = sunDir.clone().normalize(), src = new THREE.Scene(), atm = atmosphere(dir); src.add(atm);
  const bake = (size: number, mips: boolean) => {
    const rt = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType, generateMipmaps: mips, minFilter: mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter, depthBuffer: false });
    new THREE.CubeCamera(1, 5000, rt).update(renderer, src); return rt;
  };
  const show = bake(QUALITY.mobile ? 512 : 1024, false), cube = bake(256, true);
  const pm = new THREE.PMREMGenerator(renderer), env = pm.fromCubemap(cube.texture).texture; pm.dispose();
  // średni kolor przy horyzoncie = kolor mgły (ląd w oddali znika w niebie, bez „krawędzi”)
  const px = new Uint16Array(4 * 256 * 24), hor = new THREE.Color(0, 0, 0); let n = 0;
  for (let f = 0; f < 6; f++) {
    if (f === 2 || f === 3) continue;
    renderer.readRenderTargetPixels(cube, 0, 128, 256, 24, px, f);
    for (let i = 0; i < px.length; i += 16) { hor.r += THREE.DataUtils.fromHalfFloat(px[i]); hor.g += THREE.DataUtils.fromHalfFloat(px[i + 1]); hor.b += THREE.DataUtils.fromHalfFloat(px[i + 2]); n++; }
  }
  hor.multiplyScalar(1 / Math.max(1, n));
  atm.geometry.dispose(); atm.material.dispose();
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { tSky: { value: show.texture }, uSun: { value: dir }, uHor: { value: hor } },
    vertexShader: 'varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix * mat4(mat3(modelViewMatrix)) * vec4(position, 1.0); gl_Position = p.xyww; }',
    fragmentShader: `uniform samplerCube tSky; uniform vec3 uSun; uniform vec3 uHor; varying vec3 vDir;
      void main(){ vec3 d = normalize(vDir);
        vec3 c = textureCube(tSky, vec3(-d.x, max(d.y, 0.002), d.z)).rgb;
        c = mix(uHor, c, smoothstep(-0.01, 0.05, d.y));
        float s = max(dot(d, uSun), 0.0);
        c += vec3(1.0, 0.93, 0.8) * (smoothstep(0.99992, 0.99998, s) * 24.0 + pow(s, 1400.0) * 1.2 + pow(s, 90.0) * 0.12);
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(100, 24, 12), mat);
  mesh.name = 'niebo'; mesh.frustumCulled = false; mesh.renderOrder = -10;
  return { mesh, cube: cube.texture, env, horizon: hor };
}
