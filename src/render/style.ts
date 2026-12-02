import * as THREE from 'three';

// Styl „złota godzina” (malarski, pastelowy — jak spokojne gry żeglarskie): niebo z gradientem fiolet → róż → brzoskwinia,
// poświata słońca nisko nad horyzontem, puszyste chmury z ciepłym światłem od spodu, mgła w kolorze horyzontu.

export const PALETTE = {
  zenith: new THREE.Color(0x3f4796),
  mid: new THREE.Color(0x9a86d4),
  horizon: new THREE.Color(0xe7a9cc),
  sunGlow: new THREE.Color(0xffd29a),
  fog: new THREE.Color(0xd4aed3),
  sunLight: new THREE.Color(0xffc99a),
  hemiSky: new THREE.Color(0xb9b3dc),
  hemiGround: new THREE.Color(0x5f6e4c),
  waterDeep: new THREE.Color(0x56578a),
  waterShallow: new THREE.Color(0x8c86ad),
};

const SKY_V = /* glsl */`
  varying vec3 vDir;
  void main() {
    vDir = normalize((modelMatrix * vec4(position, 1.0)).xyz - cameraPosition);
    vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_Position = p.xyww;
  }
`;
const SKY_F = /* glsl */`
  uniform vec3 uZen; uniform vec3 uMid; uniform vec3 uHor; uniform vec3 uGlow; uniform vec3 uSun;
  varying vec3 vDir;
  void main() {
    vec3 d = normalize(vDir);
    float h = max(d.y, 0.0);
    vec3 c = mix(uHor, uMid, smoothstep(0.0, 0.22, h));
    c = mix(c, uZen, smoothstep(0.18, 0.75, h));
    float s = max(dot(d, normalize(uSun)), 0.0);
    // szeroka poswiata + jasne slonce
    c = mix(c, uGlow, pow(s, 6.0) * 0.75 * (1.0 - smoothstep(0.0, 0.5, h)));
    c += uGlow * pow(s, 1800.0) * 1.4 + uGlow * pow(s, 60.0) * 0.25;
    // pasma lekkich cirrusow
    float band = sin(d.x * 7.0 + d.z * 3.0 + d.y * 24.0) * 0.5 + 0.5;
    c = mix(c, uHor * 1.06, band * 0.08 * smoothstep(0.08, 0.45, h));
    if (d.y < 0.0) c = uHor;
    gl_FragColor = vec4(c, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function makeSky(sunDir: THREE.Vector3) {
  const m = new THREE.ShaderMaterial({
    vertexShader: SKY_V, fragmentShader: SKY_F, side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { uZen: { value: PALETTE.zenith }, uMid: { value: PALETTE.mid }, uHor: { value: PALETTE.horizon }, uGlow: { value: PALETTE.sunGlow }, uSun: { value: sunDir } },
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(8000, 48, 24), m);
  mesh.frustumCulled = false; mesh.renderOrder = -10; mesh.name = 'niebo';
  return mesh;
}

/** Puszyste chmury: kłęby z kul, oświetlone od słońca (różowo-brzoskwiniowe), cienie fioletowe. */
export function makeClouds(sunDir: THREE.Vector3, count = 46) {
  let s = 12345; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const pos: number[] = [], col: number[] = [], idx: number[] = [];
  const lit = new THREE.Color(0xffd6c4), shade = new THREE.Color(0x8b74b8), tmp = new THREE.Color();
  const sd = sunDir.clone().normalize();
  for (let c = 0; c < count; c++) {
    const a = r() * Math.PI * 2, d = 1200 + r() * 4200, cx = Math.cos(a) * d, cz = Math.sin(a) * d, cy = 380 + r() * 520;
    const w = 90 + r() * 220, n = 6 + Math.floor(r() * 7);
    for (let k = 0; k < n; k++) {
      const px = cx + (r() - 0.5) * w, py = cy + r() * w * 0.12, pz = cz + (r() - 0.5) * w * 0.4, rad = w * (0.18 + r() * 0.2);
      const g = new THREE.IcosahedronGeometry(rad, 2);
      const p = g.getAttribute('position'), nn = g.getAttribute('normal');
      const off = pos.length / 3;
      for (let i = 0; i < p.count; i++) {
        const nx = nn.getX(i), ny = nn.getY(i), nz = nn.getZ(i);
        const yy = Math.max(p.getY(i) * 0.62, -rad * 0.25);     // spłaszczone od spodu
        pos.push(px + p.getX(i), py + yy, pz + p.getZ(i));
        const l = Math.max(0, nx * sd.x + ny * sd.y + nz * sd.z) * 0.7 + Math.max(0, ny) * 0.35;
        tmp.copy(shade).lerp(lit, Math.min(1, l));
        col.push(tmp.r, tmp.g, tmp.b);
      }
      const ix = g.getIndex();
      if (ix) for (let i = 0; i < ix.count; i++) idx.push(off + ix.getX(i));
      else for (let i = 0; i < p.count; i++) idx.push(off + i);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  const m = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, transparent: true, opacity: 0.96, depthWrite: false });
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = -5; mesh.name = 'chmury';
  return mesh;
}
